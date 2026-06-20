import json
from pathlib import Path
from zipfile import ZipFile

from docx import Document
from docx.oxml.ns import qn


path = Path(r"C:\Users\Gio\Videos\web or app\KamaraHouse\docs\KamaraHouse_Payroll_Module_Requirements_v1.2.docx")
doc = Document(path)
all_text = "\n".join(
    [p.text for p in doc.paragraphs]
    + [cell.text for table in doc.tables for row in table.rows for cell in row.cells]
)

required = [
    "ვერსია 1.2",
    "დამტკიცებული ბიზნეს და ფინანსური გადაწყვეტილებები",
    "insurance_gross = ROUND(insurance_net / 0.80 / pension_factor, 2)",
    "ხელზე ასაღები",
    "დღიური ტარიფი და ქვე-ჩანაწერები",
    "employee_individual_tariffs",
    "Excel-სა და სისტემას შორის დასაშვები მაქსიმალური სხვაობაა 0.01 ₾",
    "operator როლი სრულად იშლება სისტემიდან",
    "ცალკე Save ღილაკი არ გამოიყენება",
]
forbidden = [
    "ვერსია 1.0",
    "ღია ფინანსური გადაწყვეტილებები",
    "fixed + earned + bonus + meal - insurance",
    "READY",
    "Ready",
    "work_date < end_date",
    "ჟურნალი / რეპორტი / ორივე",
]

geometry_errors = []
for index, table in enumerate(doc.tables, start=1):
    grid = table._tbl.tblGrid
    widths = [int(col.get(qn("w:w"))) for col in grid.findall(qn("w:gridCol"))]
    if widths and sum(widths) != 9360:
        geometry_errors.append({"table": index, "grid_sum": sum(widths)})

numbered = []
for index, paragraph in enumerate(doc.paragraphs):
    num_pr = paragraph._p.pPr.numPr if paragraph._p.pPr is not None else None
    if num_pr is not None and num_pr.numId is not None:
        numbered.append({"paragraph": index, "num_id": int(num_pr.numId.val), "text": paragraph.text[:80]})

with ZipFile(path) as archive:
    bad_crc = archive.testzip()
    members = set(archive.namelist())
    document_xml = archive.read("word/document.xml").decode("utf-8")

result = {
    "file": str(path),
    "size": path.stat().st_size,
    "paragraphs": len(doc.paragraphs),
    "tables": len(doc.tables),
    "headings": sum(1 for p in doc.paragraphs if p.style and p.style.name.startswith("Heading")),
    "required_missing": [text for text in required if text not in all_text],
    "forbidden_present": [text for text in forbidden if text in all_text],
    "geometry_errors": geometry_errors,
    "numbered_paragraphs": len(numbered),
    "numbering_ids": sorted({item["num_id"] for item in numbered}),
    "zip_bad_crc": bad_crc,
    "comments_part": "word/comments.xml" in members,
    "tracked_insertions": document_xml.count("<w:ins>") + document_xml.count("<w:ins "),
    "tracked_deletions": document_xml.count("<w:del>") + document_xml.count("<w:del "),
    "core": {
        "title": doc.core_properties.title,
        "author": doc.core_properties.author,
        "comments": doc.core_properties.comments,
        "created": str(doc.core_properties.created),
        "modified": str(doc.core_properties.modified),
    },
}
print(json.dumps(result, ensure_ascii=False, indent=2))
