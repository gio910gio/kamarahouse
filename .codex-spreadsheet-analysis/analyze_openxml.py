import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from xml.etree import ElementTree as ET


NS = {
    "main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "rel": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "pkgrel": "http://schemas.openxmlformats.org/package/2006/relationships",
}


def q(ns, tag):
    return f"{{{NS[ns]}}}{tag}"


def resolve_target(base, target):
    base_path = PurePosixPath(base)
    return str((base_path.parent / target).as_posix())


def cell_value(cell, shared_strings):
    cell_type = cell.get("t")
    if cell_type == "inlineStr":
        inline = cell.find(q("main", "is"))
        if inline is None:
            return ""
        return "".join(node.text or "" for node in inline.iter(q("main", "t")))

    value_node = cell.find(q("main", "v"))
    if value_node is None:
        return ""
    raw = value_node.text or ""

    if cell_type == "s":
        try:
            return shared_strings[int(raw)]
        except (ValueError, IndexError):
            return f"<bad-shared-string:{raw}>"
    if cell_type == "b":
        return raw == "1"
    return raw


def normalize_formula(formula):
    normalized = formula.upper().replace("_XLFN.", "")
    normalized = re.sub(r"(\$?[A-Z]{1,3}\$?)\d+", r"\1#", normalized)
    normalized = re.sub(r"\s+", "", normalized)
    return normalized


def load_shared_strings(archive):
    name = "xl/sharedStrings.xml"
    if name not in archive.namelist():
        return []

    strings = []
    with archive.open(name) as stream:
        for event, elem in ET.iterparse(stream, events=("end",)):
            if elem.tag == q("main", "si"):
                strings.append("".join(node.text or "" for node in elem.iter(q("main", "t"))))
                elem.clear()
    return strings


def parse_sheet(archive, sheet_name, sheet_path, shared_strings):
    formula_count = 0
    nonempty_count = 0
    max_real_row = 0
    max_real_col = 0
    dimension = None
    merged_count = 0
    hidden_rows = 0
    hidden_column_ranges = []
    formulas_by_pattern = Counter()
    formulas_exact = Counter()
    functions = Counter()
    referenced_sheets = Counter()
    external_formula_count = 0
    formulas = []
    row_samples = []
    current_row = None
    current_row_cells = []
    shared_formula_anchors = {}

    function_pattern = re.compile(r"(?<![A-Z0-9_.])([A-Z][A-Z0-9_.]*)\s*\(", re.I)
    sheet_ref_pattern = re.compile(r"(?:'((?:[^']|'')+)'|([A-Za-z0-9_. -]+))!")
    cell_ref_pattern = re.compile(r"([A-Z]{1,3})(\d+)")

    with archive.open(sheet_path) as stream:
        for event, elem in ET.iterparse(stream, events=("start", "end")):
            if event == "start":
                if elem.tag == q("main", "dimension"):
                    dimension = elem.get("ref")
                elif elem.tag == q("main", "row"):
                    current_row = int(elem.get("r", "0") or 0)
                    current_row_cells = []
                    if elem.get("hidden") == "1":
                        hidden_rows += 1
                elif elem.tag == q("main", "col") and elem.get("hidden") == "1":
                    hidden_column_ranges.append(
                        {
                            "min": int(elem.get("min", "0")),
                            "max": int(elem.get("max", "0")),
                        }
                    )
                continue

            if elem.tag == q("main", "c"):
                ref = elem.get("r", "")
                value = cell_value(elem, shared_strings)
                formula_node = elem.find(q("main", "f"))
                formula = None

                if formula_node is not None:
                    formula = formula_node.text or ""
                    formula_type = formula_node.get("t")
                    shared_index = formula_node.get("si")
                    if formula_type == "shared" and formula:
                        shared_formula_anchors[shared_index] = formula
                    elif formula_type == "shared" and not formula:
                        formula = f"<shared-formula:{shared_index}>"

                    formula_count += 1
                    formulas_exact[formula] += 1
                    formulas_by_pattern[normalize_formula(formula)] += 1
                    if "[" in formula and "]" in formula:
                        external_formula_count += 1
                    for function in function_pattern.findall(formula):
                        functions[function.upper().replace("_XLFN.", "")] += 1
                    for match in sheet_ref_pattern.finditer(formula):
                        referenced = (match.group(1) or match.group(2) or "").replace("''", "'")
                        referenced_sheets[referenced] += 1
                    if len(formulas) < 500:
                        formulas.append(
                            {
                                "cell": ref,
                                "formula": formula,
                                "cachedValue": value,
                            }
                        )

                if value != "" or formula_node is not None:
                    nonempty_count += 1
                    match = cell_ref_pattern.fullmatch(ref)
                    if match:
                        letters, row_number = match.groups()
                        col_number = 0
                        for char in letters:
                            col_number = col_number * 26 + ord(char) - 64
                        max_real_row = max(max_real_row, int(row_number))
                        max_real_col = max(max_real_col, col_number)
                    if current_row is not None and len(current_row_cells) < 30:
                        current_row_cells.append(
                            {
                                "cell": ref,
                                "value": value,
                                "formula": formula,
                            }
                        )
                elem.clear()

            elif elem.tag == q("main", "row"):
                if current_row_cells and len(row_samples) < 80:
                    row_samples.append(
                        {
                            "row": current_row,
                            "cells": current_row_cells,
                        }
                    )
                current_row = None
                current_row_cells = []
                elem.clear()

            elif elem.tag == q("main", "mergeCells"):
                merged_count = int(elem.get("count", "0") or 0)
                elem.clear()

    return {
        "name": sheet_name,
        "path": sheet_path,
        "declaredDimension": dimension,
        "actualMaxRow": max_real_row,
        "actualMaxColumn": max_real_col,
        "nonemptyCellCount": nonempty_count,
        "formulaCount": formula_count,
        "externalFormulaCount": external_formula_count,
        "mergedRangeCount": merged_count,
        "hiddenRowCount": hidden_rows,
        "hiddenColumnRanges": hidden_column_ranges,
        "topFunctions": functions.most_common(30),
        "referencedSheets": referenced_sheets.most_common(),
        "topFormulaPatterns": [
            {"count": count, "pattern": pattern}
            for pattern, count in formulas_by_pattern.most_common(40)
        ],
        "topExactFormulas": [
            {"count": count, "formula": formula}
            for formula, count in formulas_exact.most_common(40)
        ],
        "formulaSamples": formulas,
        "rowSamples": row_samples,
        "sharedFormulaAnchors": shared_formula_anchors,
    }


def main():
    input_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2])

    with zipfile.ZipFile(input_path) as archive:
        names = set(archive.namelist())
        shared_strings = load_shared_strings(archive)

        workbook_root = ET.fromstring(archive.read("xl/workbook.xml"))
        rels_root = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        rel_map = {
            rel.get("Id"): resolve_target("xl/workbook.xml", rel.get("Target"))
            for rel in rels_root.findall(q("pkgrel", "Relationship"))
        }

        calc_pr = workbook_root.find(q("main", "calcPr"))
        defined_names = []
        defined_names_node = workbook_root.find(q("main", "definedNames"))
        if defined_names_node is not None:
            for item in defined_names_node.findall(q("main", "definedName")):
                defined_names.append(
                    {
                        "name": item.get("name"),
                        "localSheetId": item.get("localSheetId"),
                        "hidden": item.get("hidden"),
                        "formula": item.text or "",
                    }
                )

        sheets = []
        workbook_sheets = workbook_root.find(q("main", "sheets"))
        for sheet in workbook_sheets.findall(q("main", "sheet")):
            relationship_id = sheet.get(q("rel", "id"))
            sheet_path = rel_map[relationship_id]
            sheets.append(
                {
                    "name": sheet.get("name"),
                    "state": sheet.get("state", "visible"),
                    "sheetId": sheet.get("sheetId"),
                    "relationshipId": relationship_id,
                    "path": sheet_path,
                }
            )

        sheet_reports = []
        for sheet in sheets:
            parsed = parse_sheet(
                archive,
                sheet["name"],
                sheet["path"],
                shared_strings,
            )
            parsed.update(
                {
                    "state": sheet["state"],
                    "sheetId": sheet["sheetId"],
                }
            )
            sheet_reports.append(parsed)

        external_links = sorted(
            name for name in names if name.startswith("xl/externalLinks/")
        )
        pivot_tables = sorted(
            name for name in names if name.startswith("xl/pivotTables/")
        )
        tables = sorted(name for name in names if name.startswith("xl/tables/"))
        charts = sorted(name for name in names if name.startswith("xl/charts/"))
        drawings = sorted(name for name in names if name.startswith("xl/drawings/"))
        connections = "xl/connections.xml" in names
        vba_project = "xl/vbaProject.bin" in names

        report = {
            "input": str(input_path),
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "fileSize": input_path.stat().st_size,
            "sharedStringCount": len(shared_strings),
            "sheetCount": len(sheets),
            "calculation": {
                "mode": calc_pr.get("calcMode") if calc_pr is not None else None,
                "fullCalcOnLoad": (
                    calc_pr.get("fullCalcOnLoad") if calc_pr is not None else None
                ),
                "forceFullCalc": (
                    calc_pr.get("forceFullCalc") if calc_pr is not None else None
                ),
                "iterate": calc_pr.get("iterate") if calc_pr is not None else None,
            },
            "definedNames": defined_names,
            "hasExternalLinks": bool(external_links),
            "externalLinkParts": external_links,
            "tableParts": tables,
            "pivotTableParts": pivot_tables,
            "chartParts": charts,
            "drawingParts": drawings,
            "hasConnections": connections,
            "hasVbaProject": vba_project,
            "sheets": sheet_reports,
        }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(
        json.dumps(
            {
                "output": str(output_path),
                "sheetCount": report["sheetCount"],
                "sheets": [
                    {
                        "name": sheet["name"],
                        "state": sheet["state"],
                        "dimension": sheet["declaredDimension"],
                        "actualMaxRow": sheet["actualMaxRow"],
                        "actualMaxColumn": sheet["actualMaxColumn"],
                        "nonemptyCells": sheet["nonemptyCellCount"],
                        "formulas": sheet["formulaCount"],
                    }
                    for sheet in report["sheets"]
                ],
                "hasExternalLinks": report["hasExternalLinks"],
                "tableCount": len(report["tableParts"]),
                "pivotTableCount": len(report["pivotTableParts"]),
                "chartCount": len(report["chartParts"]),
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
