from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import openpyxl
from openpyxl.utils.cell import range_boundaries


WORKBOOK_PATH = Path(".codex_tmp/ORDER_FORM_F_PD_03A_02.xlsx")
OUTPUT_PATH = Path(".codex_tmp/order_form_lists.json")


def cell_value_to_text(value):
    if value is None:
        return ""
    return str(value).strip()


def normalize_range_ref(range_ref, max_row):
    range_ref = range_ref.strip()
    column_only = re.match(r"^\$?([A-Z]{1,3}):\$?([A-Z]{1,3})$", range_ref, flags=re.IGNORECASE)
    if column_only:
        start_col, end_col = column_only.groups()
        return f"${start_col.upper()}$1:${end_col.upper()}${max_row}"
    return range_ref


def sheet_range_values(wb, sheet_name, range_ref, limit=2000):
    if sheet_name not in wb.sheetnames:
        return []

    ws = wb[sheet_name]
    range_ref = normalize_range_ref(range_ref, ws.max_row)
    try:
        min_col, min_row, max_col, max_row = range_boundaries(range_ref)
    except ValueError:
        return []

    rows = []
    count = 0
    for row in ws.iter_rows(min_row=min_row, max_row=max_row, min_col=min_col, max_col=max_col, values_only=True):
        text_row = [cell_value_to_text(value) for value in row]
        if any(text_row):
            rows.append(text_row)
            count += 1
        if count >= limit:
            break
    return rows


def parse_sheet_range(expr):
    expr = expr.strip()
    match = re.match(r"^'((?:[^']|'')+)'!(.+)$", expr)
    if match:
        return match.group(1).replace("''", "'"), match.group(2)

    if "!" in expr:
        sheet_name, range_ref = expr.split("!", 1)
        return sheet_name.strip("'"), range_ref

    return None, None


def defined_name_destinations(wb, name):
    defined = wb.defined_names.get(name)
    if defined is None:
        return []

    try:
        return list(defined.destinations)
    except Exception:
        return []


def is_range_like(expr):
    if re.match(r"^\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?$", expr, flags=re.IGNORECASE):
        return True
    if re.match(r"^\$?[A-Z]{1,3}:\$?[A-Z]{1,3}$", expr, flags=re.IGNORECASE):
        return True
    return False


def resolve_list_formula(wb, values_wb, formula, current_sheet_name=None):
    if not formula:
        return {"kind": "empty", "values": []}

    raw = str(formula).strip()
    expr = raw[1:] if raw.startswith("=") else raw

    if expr.startswith('"') and expr.endswith('"'):
        values = [part.strip() for part in expr[1:-1].split(",") if part.strip()]
        return {"kind": "inline", "values": values}

    sheet_name, range_ref = parse_sheet_range(expr)
    if sheet_name and range_ref:
        values = sheet_range_values(values_wb, sheet_name, range_ref)
        return {
            "kind": "range",
            "source": f"{sheet_name}!{range_ref}",
            "values": values,
        }

    if current_sheet_name and is_range_like(expr):
        values = sheet_range_values(values_wb, current_sheet_name, expr)
        return {
            "kind": "range",
            "source": f"{current_sheet_name}!{expr}",
            "values": values,
        }

    destinations = defined_name_destinations(wb, expr)
    if destinations:
        all_values = []
        sources = []
        for sheet_name, range_ref in destinations:
            sources.append(f"{sheet_name}!{range_ref}")
            all_values.extend(sheet_range_values(values_wb, sheet_name, range_ref))
        return {"kind": "defined_name", "name": expr, "sources": sources, "values": all_values}

    return {"kind": "unresolved", "formula": raw, "values": []}


def sheet_preview(ws, max_rows=30, max_cols=12):
    rows = []
    row_count = 0
    for row in ws.iter_rows(values_only=True):
        text_row = [cell_value_to_text(value) for value in row[:max_cols]]
        if any(text_row):
            rows.append(text_row)
            row_count += 1
        if row_count >= max_rows:
            break
    return rows


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    wb = openpyxl.load_workbook(WORKBOOK_PATH, data_only=False, read_only=False)
    values_wb = openpyxl.load_workbook(WORKBOOK_PATH, data_only=True, read_only=False)

    data_validations = []
    for ws in wb.worksheets:
        for dv in ws.data_validations.dataValidation:
            resolved = (
                resolve_list_formula(wb, values_wb, dv.formula1, ws.title)
                if dv.type == "list"
                else {"kind": dv.type, "values": []}
            )
            data_validations.append(
                {
                    "sheet": ws.title,
                    "range": str(dv.sqref),
                    "type": dv.type,
                    "formula1": dv.formula1,
                    "formula2": dv.formula2,
                    "resolved": resolved,
                }
            )

    defined_names = []
    for name, defined in wb.defined_names.items():
        defined_names.append(
            {
                "name": name,
                "text": defined.attr_text,
                "destinations": [f"{sheet}!{ref}" for sheet, ref in defined_name_destinations(wb, name)],
            }
        )

    sheets = []
    for ws in wb.worksheets:
        values_ws = values_wb[ws.title]
        sheets.append(
            {
                "name": ws.title,
                "state": ws.sheet_state,
                "max_row": ws.max_row,
                "max_column": ws.max_column,
                "preview": sheet_preview(values_ws),
            }
        )

    result = {
        "workbook": str(WORKBOOK_PATH),
        "sheet_names": wb.sheetnames,
        "sheets": sheets,
        "defined_names": defined_names,
        "data_validations": data_validations,
    }

    OUTPUT_PATH.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(
        {
            "sheets": [{"name": sheet["name"], "state": sheet["state"], "rows": sheet["max_row"], "cols": sheet["max_column"]} for sheet in sheets],
            "defined_name_count": len(defined_names),
            "data_validation_count": len(data_validations),
            "list_validation_count": sum(1 for item in data_validations if item["type"] == "list"),
            "output": str(OUTPUT_PATH),
        },
        ensure_ascii=False,
        indent=2,
    ))


if __name__ == "__main__":
    main()
