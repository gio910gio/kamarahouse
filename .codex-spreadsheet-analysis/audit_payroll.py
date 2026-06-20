import json
import math
import re
import sys
import zipfile
from collections import Counter, defaultdict, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path, PurePosixPath
from xml.etree import ElementTree as ET


MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"


def q(namespace, tag):
    return f"{{{namespace}}}{tag}"


def col_number(cell_ref):
    match = re.match(r"([A-Z]+)", cell_ref)
    value = 0
    for char in match.group(1):
        value = value * 26 + ord(char) - 64
    return value


def col_name(number):
    result = ""
    while number:
        number, remainder = divmod(number - 1, 26)
        result = chr(65 + remainder) + result
    return result


def as_number(value):
    if value in (None, ""):
        return 0.0
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def excel_date(value):
    number = as_number(value)
    if number is None or number <= 0:
        return None
    return (datetime(1899, 12, 30) + timedelta(days=number)).date().isoformat()


def load_shared_strings(archive):
    if "xl/sharedStrings.xml" not in archive.namelist():
        return []
    result = []
    with archive.open("xl/sharedStrings.xml") as stream:
        for _, elem in ET.iterparse(stream, events=("end",)):
            if elem.tag == q(MAIN_NS, "si"):
                result.append("".join(node.text or "" for node in elem.iter(q(MAIN_NS, "t"))))
                elem.clear()
    return result


def read_cell(cell, shared_strings):
    cell_type = cell.get("t")
    if cell_type == "inlineStr":
        inline = cell.find(q(MAIN_NS, "is"))
        value = (
            "".join(node.text or "" for node in inline.iter(q(MAIN_NS, "t")))
            if inline is not None
            else ""
        )
    else:
        value_node = cell.find(q(MAIN_NS, "v"))
        raw = value_node.text if value_node is not None and value_node.text is not None else ""
        if cell_type == "s":
            try:
                value = shared_strings[int(raw)]
            except (ValueError, IndexError):
                value = raw
        elif cell_type == "b":
            value = raw == "1"
        else:
            value = raw

    formula_node = cell.find(q(MAIN_NS, "f"))
    formula = formula_node.text if formula_node is not None and formula_node.text else None
    return {
        "value": value,
        "formula": formula,
        "hasFormula": formula_node is not None,
        "type": cell_type,
        "style": int(cell.get("s", "0") or 0),
    }


def read_sheet(archive, path, shared_strings):
    rows = {}
    hidden_rows = set()
    auto_filter = None
    filter_details = []
    errors = []

    with archive.open(path) as stream:
        for event, elem in ET.iterparse(stream, events=("start", "end")):
            if event == "start" and elem.tag == q(MAIN_NS, "row"):
                row_number = int(elem.get("r", "0") or 0)
                if elem.get("hidden") == "1":
                    hidden_rows.add(row_number)
            elif event == "end" and elem.tag == q(MAIN_NS, "c"):
                ref = elem.get("r")
                row_number = int(re.search(r"\d+", ref).group())
                column_number = col_number(ref)
                cell = read_cell(elem, shared_strings)
                rows.setdefault(row_number, {})[column_number] = cell
                if cell["type"] == "e":
                    errors.append({"cell": ref, "error": cell["value"], "formula": cell["formula"]})
                elem.clear()
            elif event == "end" and elem.tag == q(MAIN_NS, "autoFilter"):
                auto_filter = elem.get("ref")
                for filter_column in elem.findall(q(MAIN_NS, "filterColumn")):
                    detail = {"columnId": int(filter_column.get("colId", "0"))}
                    filters = filter_column.find(q(MAIN_NS, "filters"))
                    if filters is not None:
                        detail["values"] = [
                            item.get("val")
                            for item in filters.findall(q(MAIN_NS, "filter"))
                        ]
                    custom_filters = filter_column.find(q(MAIN_NS, "customFilters"))
                    if custom_filters is not None:
                        detail["custom"] = [
                            {
                                "operator": item.get("operator"),
                                "value": item.get("val"),
                            }
                            for item in custom_filters.findall(q(MAIN_NS, "customFilter"))
                        ]
                    filter_details.append(detail)
                elem.clear()
    return {
        "rows": rows,
        "hiddenRows": hidden_rows,
        "autoFilter": auto_filter,
        "filterDetails": filter_details,
        "errors": errors,
    }


def value_at(sheet, row, column):
    return sheet["rows"].get(row, {}).get(column, {}).get("value", "")


def formula_at(sheet, row, column):
    return sheet["rows"].get(row, {}).get(column, {}).get("formula")


def row_values(sheet, row, max_column):
    return {
        col_name(column): value_at(sheet, row, column)
        for column in range(1, max_column + 1)
        if value_at(sheet, row, column) != ""
    }


def analyze_main(sheet, tariff_map):
    real_rows = []
    duplicate_codes = defaultdict(list)
    group_occurrence = Counter()
    sequence_mismatches = []
    sequence_mismatch_count = 0
    formula_total_mismatches = []
    tariff_mismatches = []
    years = Counter()
    months = Counter()
    employees = Counter()
    descriptions = Counter()
    dates = []
    all_total = 0.0
    visible_total = 0.0
    visible_real_rows = 0
    zero_total_rows = 0
    missing_tariff_rows = 0
    missing_year_month_rows = []
    missing_total_rows = []
    missing_total_count = 0
    missing_total_amount = 0.0
    wrong_nonblank_total_rows = []
    wrong_nonblank_total_count = 0
    hardcoded_base_rate_rows = 0
    formula_base_rate_rows = 0
    formula_base_rate_mismatches = []
    hardcoded_rate_date_range = []
    formula_rate_date_range = []

    for row_number in sorted(sheet["rows"]):
        if row_number < 3:
            continue
        date_value = value_at(sheet, row_number, 4)
        employee = str(value_at(sheet, row_number, 7)).strip()
        description = str(value_at(sheet, row_number, 9)).strip()
        if not employee and not date_value and not description:
            continue

        year = str(value_at(sheet, row_number, 5)).strip()
        month = str(value_at(sheet, row_number, 6)).strip()
        code = str(value_at(sheet, row_number, 3)).strip()
        sequence_value = as_number(value_at(sheet, row_number, 2))
        total_value = as_number(value_at(sheet, row_number, 17))
        base_rate = as_number(value_at(sheet, row_number, 15))
        individual_rate = as_number(value_at(sheet, row_number, 16))
        quantities = [as_number(value_at(sheet, row_number, column)) for column in range(10, 15)]
        q_cell = sheet["rows"].get(row_number, {}).get(17)
        o_cell = sheet["rows"].get(row_number, {}).get(15)

        real_rows.append(row_number)
        years[year] += 1
        months[(year, month)] += 1
        employees[employee] += 1
        descriptions[description] += 1
        converted_date = excel_date(date_value)
        if converted_date:
            dates.append(converted_date)
        if date_value and (not year or not month):
            missing_year_month_rows.append(
                {
                    "row": row_number,
                    "date": converted_date,
                    "employee": employee,
                    "year": year,
                    "month": month,
                    "amount": total_value,
                }
            )

        if code:
            duplicate_codes[code].append(row_number)

        group_key = (year, month, employee)
        group_occurrence[group_key] += 1
        expected_sequence = group_occurrence[group_key]
        if sequence_value is not None and int(sequence_value) != expected_sequence:
            sequence_mismatch_count += 1
            if len(sequence_mismatches) < 50:
                sequence_mismatches.append(
                    {
                        "row": row_number,
                        "employee": employee,
                        "year": year,
                        "month": month,
                        "stored": sequence_value,
                        "expected": expected_sequence,
                        "code": code,
                    }
                )

        if total_value is not None:
            all_total += total_value
            if total_value == 0:
                zero_total_rows += 1
            if row_number not in sheet["hiddenRows"]:
                visible_total += total_value
                visible_real_rows += 1

        if (
            base_rate is not None
            and individual_rate is not None
            and all(value is not None for value in quantities)
        ):
            expected_total = sum(quantities) * (base_rate + individual_rate)
            if expected_total > 0 and (
                q_cell is None or q_cell.get("value", "") == ""
            ):
                missing_total_count += 1
                missing_total_amount += expected_total
                if len(missing_total_rows) < 100:
                    missing_total_rows.append(
                        {
                            "row": row_number,
                            "date": converted_date,
                            "employee": employee,
                            "description": description,
                            "expected": expected_total,
                        }
                    )
            elif total_value is not None and not math.isclose(
                total_value,
                expected_total,
                rel_tol=1e-9,
                abs_tol=1e-6,
            ):
                wrong_nonblank_total_count += 1
                if len(wrong_nonblank_total_rows) < 100:
                    wrong_nonblank_total_rows.append(
                        {
                            "row": row_number,
                            "date": converted_date,
                            "employee": employee,
                            "description": description,
                            "stored": total_value,
                            "expected": expected_total,
                            "formula": q_cell.get("formula") if q_cell else None,
                            "hasFormula": q_cell.get("hasFormula") if q_cell else False,
                        }
                    )

        expected_tariff = tariff_map.get(description)
        if description and expected_tariff is None:
            missing_tariff_rows += 1
        elif expected_tariff is not None and base_rate is not None and o_cell is not None:
            if o_cell.get("hasFormula"):
                formula_base_rate_rows += 1
                if converted_date:
                    formula_rate_date_range.append(converted_date)
                if not math.isclose(
                    base_rate,
                    expected_tariff,
                    rel_tol=1e-9,
                    abs_tol=1e-6,
                ):
                    if len(formula_base_rate_mismatches) < 50:
                        formula_base_rate_mismatches.append(
                            {
                                "row": row_number,
                                "description": description,
                                "storedBaseRate": base_rate,
                                "tariffRate": expected_tariff,
                            }
                        )
            else:
                hardcoded_base_rate_rows += 1
                if converted_date:
                    hardcoded_rate_date_range.append(converted_date)
                if not math.isclose(base_rate, expected_tariff, rel_tol=1e-9, abs_tol=1e-6):
                    if len(tariff_mismatches) < 50:
                        tariff_mismatches.append(
                            {
                                "row": row_number,
                                "description": description,
                                "storedBaseRate": base_rate,
                                "tariffRate": expected_tariff,
                            }
                        )

    duplicate_groups = {
        code: rows for code, rows in duplicate_codes.items() if len(rows) > 1
    }
    duplicate_rows_affected = sum(len(rows) for rows in duplicate_groups.values())

    return {
        "realDataRows": len(real_rows),
        "firstDataRow": min(real_rows) if real_rows else None,
        "lastDataRow": max(real_rows) if real_rows else None,
        "dateRange": {
            "min": min(dates) if dates else None,
            "max": max(dates) if dates else None,
        },
        "uniqueEmployees": len(employees),
        "topEmployeesByEntryCount": employees.most_common(15),
        "uniqueDescriptions": len(descriptions),
        "topDescriptions": descriptions.most_common(15),
        "rowsByYear": years.most_common(),
        "rowsByYearMonth": [
            {"year": key[0], "month": key[1], "rows": count}
            for key, count in sorted(months.items())
        ],
        "allRowsTotal": all_total,
        "visibleRowsTotal": visible_total,
        "visibleRealRows": visible_real_rows,
        "hiddenRealRows": len(real_rows) - visible_real_rows,
        "zeroTotalRows": zero_total_rows,
        "missingTariffRows": missing_tariff_rows,
        "missingYearMonthRows": missing_year_month_rows,
        "missingTotalRowCount": missing_total_count,
        "missingTotalAmount": missing_total_amount,
        "missingTotalRows": missing_total_rows,
        "wrongNonblankTotalRowCount": wrong_nonblank_total_count,
        "wrongNonblankTotalRows": wrong_nonblank_total_rows,
        "baseRateCells": {
            "hardcodedRows": hardcoded_base_rate_rows,
            "formulaRows": formula_base_rate_rows,
            "hardcodedDateRange": {
                "min": min(hardcoded_rate_date_range) if hardcoded_rate_date_range else None,
                "max": max(hardcoded_rate_date_range) if hardcoded_rate_date_range else None,
            },
            "formulaDateRange": {
                "min": min(formula_rate_date_range) if formula_rate_date_range else None,
                "max": max(formula_rate_date_range) if formula_rate_date_range else None,
            },
            "formulaRateMismatchSamples": formula_base_rate_mismatches,
        },
        "duplicateCodeGroups": len(duplicate_groups),
        "duplicateCodeRowsAffected": duplicate_rows_affected,
        "duplicateCodeSamples": [
            {"code": code, "rows": rows}
            for code, rows in list(duplicate_groups.items())[:30]
        ],
        "sequenceMismatchCount": sequence_mismatch_count,
        "sequenceMismatchSamples": sequence_mismatches,
        "tariffMismatchSamples": tariff_mismatches,
    }


def main():
    input_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2])

    with zipfile.ZipFile(input_path) as archive:
        shared_strings = load_shared_strings(archive)
        workbook = ET.fromstring(archive.read("xl/workbook.xml"))
        relationships = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        relationship_map = {
            item.get("Id"): str(
                (PurePosixPath("xl/workbook.xml").parent / item.get("Target")).as_posix()
            )
            for item in relationships.findall(q(PKG_REL_NS, "Relationship"))
        }
        sheet_paths = {}
        sheets_node = workbook.find(q(MAIN_NS, "sheets"))
        for sheet in sheets_node.findall(q(MAIN_NS, "sheet")):
            sheet_paths[sheet.get("name")] = relationship_map[sheet.get(q(REL_NS, "id"))]

        sheets = {
            name: read_sheet(archive, path, shared_strings)
            for name, path in sheet_paths.items()
        }

    tariff_sheet = sheets["ტარიფი 2"]
    tariff_rows = []
    tariff_map = {}
    for row in sorted(tariff_sheet["rows"]):
        description = str(value_at(tariff_sheet, row, 1)).strip()
        rate = as_number(value_at(tariff_sheet, row, 3))
        if description:
            tariff_rows.append(
                {
                    "row": row,
                    "description": description,
                    "category": value_at(tariff_sheet, row, 2),
                    "rate": rate,
                }
            )
            if rate is not None:
                tariff_map[description] = rate

    employee_sheet = sheets["ტარიფები"]
    employee_rows = []
    for row in sorted(employee_sheet["rows"]):
        personal_id = str(value_at(employee_sheet, row, 1)).strip()
        employee = str(value_at(employee_sheet, row, 2)).strip()
        if personal_id or employee:
            employee_rows.append(
                {
                    "row": row,
                    "personalId": personal_id,
                    "employee": employee,
                    "otherValues": row_values(employee_sheet, row, 9),
                }
            )

    main_report = analyze_main(sheets["ტაბელის ჟურნალი."], tariff_map)
    summary_layouts = {}
    for name, max_col in [
        ("ჯამური ხელფასი", 93),
        ("ჯამური ხელფასი აგროსილი", 98),
    ]:
        sheet = sheets[name]
        summary_layouts[name] = {
            "headerRows": [
                {
                    "row": row,
                    "values": row_values(sheet, row, max_col),
                    "formulas": {
                        col_name(column): formula_at(sheet, row, column)
                        for column in range(1, max_col + 1)
                        if formula_at(sheet, row, column)
                    },
                }
                for row in range(1, 6)
            ],
            "lastRows": [
                {
                    "row": row,
                    "values": row_values(sheet, row, max_col),
                    "formulas": {
                        col_name(column): formula_at(sheet, row, column)
                        for column in range(1, max_col + 1)
                        if formula_at(sheet, row, column)
                    },
                }
                for row in range(94, 99)
            ],
            "autoFilter": sheet["autoFilter"],
            "filterDetails": sheet["filterDetails"],
            "errors": sheet["errors"],
        }

    acceptance_sheet = sheets["მით-ჩაბ ამოსაბჭდი"]
    report = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "main": main_report,
        "mainFilter": {
            "range": sheets["ტაბელის ჟურნალი."]["autoFilter"],
            "details": sheets["ტაბელის ჟურნალი."]["filterDetails"],
        },
        "tariffs": {
            "count": len(tariff_rows),
            "rows": tariff_rows,
        },
        "employees": {
            "count": len(employee_rows),
            "rows": employee_rows,
        },
        "acceptanceAct": {
            "parameterRows": [
                {"row": row, "values": row_values(acceptance_sheet, row, 14)}
                for row in [1, 3, 8, 14, 15, 106, 107]
            ],
            "formulaSamples": [
                {
                    "cell": f"{col_name(column)}{row}",
                    "formula": formula_at(acceptance_sheet, row, column),
                    "value": value_at(acceptance_sheet, row, column),
                }
                for row, column in [(16, 2), (16, 3), (16, 12), (106, 12), (107, 12)]
            ],
            "autoFilter": acceptance_sheet["autoFilter"],
            "filterDetails": acceptance_sheet["filterDetails"],
            "errors": acceptance_sheet["errors"],
        },
        "summaries": summary_layouts,
        "errorsBySheet": {
            name: sheet["errors"] for name, sheet in sheets.items() if sheet["errors"]
        },
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(json.dumps(report["main"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
