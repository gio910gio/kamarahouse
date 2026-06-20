from __future__ import annotations

import json
import sys
import zipfile
from collections import Counter
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn
from docx.table import Table
from docx.text.paragraph import Paragraph


def iter_blocks(document: Document):
    body = document.element.body
    for child in body.iterchildren():
        if child.tag == qn("w:p"):
            yield Paragraph(child, document)
        elif child.tag == qn("w:tbl"):
            yield Table(child, document)


def clean_text(value: str) -> str:
    return " ".join(value.replace("\xa0", " ").split())


def paragraph_payload(paragraph: Paragraph) -> dict:
    xml = paragraph._p
    all_text = "".join(node.text or "" for node in xml.iter(qn("w:t")))
    deleted_text = "".join(node.text or "" for node in xml.iter(qn("w:delText")))
    return {
        "type": "paragraph",
        "style": paragraph.style.name if paragraph.style else "",
        "text": clean_text(all_text),
        "deleted_text": clean_text(deleted_text),
    }


def table_payload(table: Table, index: int) -> dict:
    rows = []
    for row in table.rows:
        rows.append([clean_text(cell.text) for cell in row.cells])
    return {
        "type": "table",
        "index": index,
        "rows": rows,
        "row_count": len(table.rows),
        "column_count": len(table.columns),
    }


def xml_counts(path: Path) -> dict:
    needles = {
        "insertions": b"<w:ins",
        "deletions": b"<w:del",
        "comment_ranges": b"<w:commentRangeStart",
        "fields": b"<w:fldChar",
        "hyperlinks": b"<w:hyperlink",
        "drawings": b"<w:drawing",
        "page_breaks": b'w:type="page"',
    }
    result = {key: 0 for key in needles}
    result["comments_part"] = False
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        result["comments_part"] = "word/comments.xml" in names
        for name in names:
            if name.endswith(".xml"):
                data = archive.read(name)
                for key, needle in needles.items():
                    result[key] += data.count(needle)
    return result


def main() -> None:
    source = Path(sys.argv[1])
    output = Path(sys.argv[2])
    document = Document(source)

    blocks = []
    table_index = 0
    for block in iter_blocks(document):
        if isinstance(block, Paragraph):
            payload = paragraph_payload(block)
            if payload["text"] or payload["deleted_text"]:
                blocks.append(payload)
        else:
            table_index += 1
            blocks.append(table_payload(block, table_index))

    style_counts = Counter(
        block["style"] for block in blocks if block["type"] == "paragraph"
    )
    sections = []
    for index, section in enumerate(document.sections, start=1):
        sections.append(
            {
                "index": index,
                "page_width_inches": section.page_width.inches,
                "page_height_inches": section.page_height.inches,
                "top_margin_inches": section.top_margin.inches,
                "bottom_margin_inches": section.bottom_margin.inches,
                "left_margin_inches": section.left_margin.inches,
                "right_margin_inches": section.right_margin.inches,
            }
        )

    core = document.core_properties
    result = {
        "source": str(source),
        "paragraph_count": len(document.paragraphs),
        "table_count": len(document.tables),
        "style_counts": dict(style_counts),
        "sections": sections,
        "core_properties": {
            "title": core.title,
            "subject": core.subject,
            "author": core.author,
            "last_modified_by": core.last_modified_by,
            "created": core.created.isoformat() if core.created else None,
            "modified": core.modified.isoformat() if core.modified else None,
            "revision": core.revision,
        },
        "xml_counts": xml_counts(source),
        "blocks": blocks,
    }
    output.write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
    )


if __name__ == "__main__":
    main()
