from pathlib import Path
from zipfile import ZipFile

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph


NEW_PATH = Path(r"C:\Users\Gio\OneDrive\WEB or APPS\kamarahouse\KamaraHouse_Payroll_v1_1.docx")
OLD_PATH = Path(
    r"C:\Users\Gio\Videos\web or app\KamaraHouse\docs"
    r"\KamaraHouse_Payroll_Module_Requirements_v1.0.docx"
)


def iter_blocks(document):
    body = document.element.body
    for child in body.iterchildren():
        if child.tag.endswith("}p"):
            yield Paragraph(child, document)
        elif child.tag.endswith("}tbl"):
            yield Table(child, document)


def text_stats(path):
    document = Document(path)
    paragraph_text = [p.text.strip() for p in document.paragraphs if p.text.strip()]
    table_text = [
        cell.text.strip()
        for table in document.tables
        for row in table.rows
        for cell in row.cells
        if cell.text.strip()
    ]
    headings = [
        (p.style.name if p.style else "(no style)", p.text.strip())
        for p in document.paragraphs
        if p.style and p.style.name.startswith("Heading")
    ]
    return document, paragraph_text, table_text, headings


new_doc, new_paragraphs, new_cells, new_headings = text_stats(NEW_PATH)
old_doc, old_paragraphs, old_cells, old_headings = text_stats(OLD_PATH)

print("SUMMARY")
print(
    {
        "new": {
            "paragraphs": len(new_doc.paragraphs),
            "tables": len(new_doc.tables),
            "headings": len(new_headings),
            "text_chars": sum(map(len, new_paragraphs + new_cells)),
            "sections": len(new_doc.sections),
        },
        "old": {
            "paragraphs": len(old_doc.paragraphs),
            "tables": len(old_doc.tables),
            "headings": len(old_headings),
            "text_chars": sum(map(len, old_paragraphs + old_cells)),
            "sections": len(old_doc.sections),
        },
    }
)

print("\nCORE_PROPERTIES")
core = new_doc.core_properties
print(
    {
        "title": core.title,
        "subject": core.subject,
        "author": core.author,
        "last_modified_by": core.last_modified_by,
        "revision": core.revision,
        "created": core.created,
        "modified": core.modified,
    }
)

with ZipFile(NEW_PATH) as archive:
    members = set(archive.namelist())
    document_xml = archive.read("word/document.xml").decode("utf-8", errors="replace")
    print("\nOOXML")
    print(
        {
            "tracked_insertions": document_xml.count("<w:ins"),
            "tracked_deletions": document_xml.count("<w:del"),
            "comments_part": "word/comments.xml" in members,
            "footnotes_part": "word/footnotes.xml" in members,
            "endnotes_part": "word/endnotes.xml" in members,
            "document_protection": "<w:documentProtection" in document_xml,
        }
    )

print("\nDOCUMENT_CONTENT")
table_number = 0
for block_number, block in enumerate(iter_blocks(new_doc), start=1):
    if isinstance(block, Paragraph):
        text = block.text.strip()
        if text:
            style_name = block.style.name if block.style else "(no style)"
            print(f"P{block_number:03d} [{style_name}] {text}")
    else:
        table_number += 1
        print(f"T{table_number:02d} rows={len(block.rows)} cols={len(block.columns)}")
        for row_number, row in enumerate(block.rows, start=1):
            values = [" ".join(cell.text.split()) for cell in row.cells]
            print(f"  R{row_number:02d}: " + " || ".join(values))
