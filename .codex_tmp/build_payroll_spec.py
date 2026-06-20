from pathlib import Path
from datetime import datetime

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(r"C:\Users\Gio\Videos\web or app\KamaraHouse")
OUTPUT_DIR = ROOT / "docs"
OUTPUT_PATH = OUTPUT_DIR / "KamaraHouse_Payroll_Module_Requirements_v1.2.docx"

FONT = "Sylfaen"
BLUE = "2E74B5"
DARK_BLUE = "1F4D78"
NAVY = "17365D"
MUTED = "667085"
LIGHT_GRAY = "F2F4F7"
BLUE_GRAY = "E8EEF5"
CALLOUT = "F4F6F9"
WHITE = "FFFFFF"
RED = "9B1C1C"
GOLD = "7A5A00"
GREEN = "2E6B3E"
BLACK = "000000"
TABLE_WIDTH_DXA = 9360
TABLE_INDENT_DXA = 120


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=80, start=120, bottom=80, end=120):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for margin, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{margin}"))
        if node is None:
            node = OxmlElement(f"w:{margin}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_repeat_table_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def set_row_cant_split(row):
    tr_pr = row._tr.get_or_add_trPr()
    cant_split = OxmlElement("w:cantSplit")
    cant_split.set(qn("w:val"), "true")
    tr_pr.append(cant_split)


def set_table_geometry(table, widths_dxa, indent_dxa=TABLE_INDENT_DXA):
    if sum(widths_dxa) != TABLE_WIDTH_DXA:
        raise ValueError(f"Table widths must total {TABLE_WIDTH_DXA}: {widths_dxa}")

    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    table.autofit = False
    tbl_pr = table._tbl.tblPr

    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(TABLE_WIDTH_DXA))
    tbl_w.set(qn("w:type"), "dxa")

    tbl_ind = tbl_pr.find(qn("w:tblInd"))
    if tbl_ind is None:
        tbl_ind = OxmlElement("w:tblInd")
        tbl_pr.append(tbl_ind)
    tbl_ind.set(qn("w:w"), str(indent_dxa))
    tbl_ind.set(qn("w:type"), "dxa")

    tbl_layout = tbl_pr.find(qn("w:tblLayout"))
    if tbl_layout is None:
        tbl_layout = OxmlElement("w:tblLayout")
        tbl_pr.append(tbl_layout)
    tbl_layout.set(qn("w:type"), "fixed")

    grid = table._tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for width in widths_dxa:
        grid_col = OxmlElement("w:gridCol")
        grid_col.set(qn("w:w"), str(width))
        grid.append(grid_col)

    for row in table.rows:
        for index, cell in enumerate(row.cells):
            width = widths_dxa[index]
            cell.width = Inches(width / 1440)
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_w = tc_pr.find(qn("w:tcW"))
            if tc_w is None:
                tc_w = OxmlElement("w:tcW")
                tc_pr.append(tc_w)
            tc_w.set(qn("w:w"), str(width))
            tc_w.set(qn("w:type"), "dxa")
            set_cell_margins(cell)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER


def set_run_font(run, size=None, bold=None, color=None, italic=None):
    run.font.name = FONT
    run._element.get_or_add_rPr()
    for key in ("ascii", "hAnsi", "eastAsia", "cs"):
        run._element.rPr.rFonts.set(qn(f"w:{key}"), FONT)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic
    if color is not None:
        run.font.color.rgb = RGBColor.from_string(color)
    lang = run._element.rPr.find(qn("w:lang"))
    if lang is None:
        lang = OxmlElement("w:lang")
        run._element.rPr.append(lang)
    lang.set(qn("w:val"), "ka-GE")


def set_paragraph_font(paragraph, size=10.5, color=BLACK):
    for run in paragraph.runs:
        set_run_font(run, size=size, color=color)


def configure_styles(doc):
    styles = doc.styles

    normal = styles["Normal"]
    normal.font.name = FONT
    normal._element.rPr.rFonts.set(qn("w:ascii"), FONT)
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), FONT)
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    normal._element.rPr.rFonts.set(qn("w:cs"), FONT)
    normal.font.size = Pt(10.5)
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.10

    heading_specs = {
        "Heading 1": (16, BLUE, 16, 8),
        "Heading 2": (13, BLUE, 12, 6),
        "Heading 3": (11.5, DARK_BLUE, 8, 4),
        "Heading 4": (10.5, NAVY, 6, 3),
    }
    for name, (size, color, before, after) in heading_specs.items():
        style = styles[name]
        style.font.name = FONT
        style._element.rPr.rFonts.set(qn("w:ascii"), FONT)
        style._element.rPr.rFonts.set(qn("w:hAnsi"), FONT)
        style._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
        style._element.rPr.rFonts.set(qn("w:cs"), FONT)
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor.from_string(color)
        style.font.bold = True
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    for name in ("List Bullet", "List Number"):
        style = styles[name]
        style.font.name = FONT
        style._element.rPr.rFonts.set(qn("w:ascii"), FONT)
        style._element.rPr.rFonts.set(qn("w:hAnsi"), FONT)
        style._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
        style._element.rPr.rFonts.set(qn("w:cs"), FONT)
        style.font.size = Pt(10.5)
        style.paragraph_format.left_indent = Inches(0.5)
        style.paragraph_format.first_line_indent = Inches(-0.25)
        style.paragraph_format.space_after = Pt(4)
        style.paragraph_format.line_spacing = 1.10

    caption = styles["Caption"]
    caption.font.name = FONT
    caption._element.rPr.rFonts.set(qn("w:ascii"), FONT)
    caption._element.rPr.rFonts.set(qn("w:hAnsi"), FONT)
    caption._element.rPr.rFonts.set(qn("w:eastAsia"), FONT)
    caption._element.rPr.rFonts.set(qn("w:cs"), FONT)
    caption.font.size = Pt(9)
    caption.font.color.rgb = RGBColor.from_string(MUTED)


def add_text(doc, text, bold_prefix=None, italic=False, color=BLACK, after=6):
    paragraph = doc.add_paragraph()
    paragraph.paragraph_format.space_after = Pt(after)
    if bold_prefix and text.startswith(bold_prefix):
        first = paragraph.add_run(bold_prefix)
        set_run_font(first, size=10.5, bold=True, color=color)
        rest = paragraph.add_run(text[len(bold_prefix):])
        set_run_font(rest, size=10.5, italic=italic, color=color)
    else:
        run = paragraph.add_run(text)
        set_run_font(run, size=10.5, italic=italic, color=color)
    return paragraph


def add_bullet(doc, text, level=0):
    paragraph = doc.add_paragraph(style="List Bullet")
    paragraph.paragraph_format.left_indent = Inches(0.5 + level * 0.25)
    paragraph.paragraph_format.first_line_indent = Inches(-0.25)
    run = paragraph.add_run(text)
    set_run_font(run, size=10.5)
    return paragraph


def create_restarted_numbering(doc):
    numbering = doc.part.numbering_part.element
    style_num_id = int(doc.styles["List Number"].element.pPr.numPr.numId.val)
    source_num = next(
        node
        for node in numbering.findall(qn("w:num"))
        if int(node.get(qn("w:numId"))) == style_num_id
    )
    abstract_num_id = source_num.find(qn("w:abstractNumId")).get(qn("w:val"))
    used_ids = [int(node.get(qn("w:numId"))) for node in numbering.findall(qn("w:num"))]
    new_num_id = max(used_ids, default=0) + 1

    num = OxmlElement("w:num")
    num.set(qn("w:numId"), str(new_num_id))
    abstract = OxmlElement("w:abstractNumId")
    abstract.set(qn("w:val"), abstract_num_id)
    num.append(abstract)
    level_override = OxmlElement("w:lvlOverride")
    level_override.set(qn("w:ilvl"), "0")
    start_override = OxmlElement("w:startOverride")
    start_override.set(qn("w:val"), "1")
    level_override.append(start_override)
    num.append(level_override)
    numbering.append(num)
    return new_num_id


def add_number(doc, text):
    paragraph = doc.add_paragraph(style="List Number")
    if getattr(doc, "_restart_numbering", True):
        doc._active_numbering_id = create_restarted_numbering(doc)
        doc._restart_numbering = False
    p_pr = paragraph._p.get_or_add_pPr()
    num_pr = p_pr.get_or_add_numPr()
    num_pr.get_or_add_ilvl().val = 0
    num_pr.get_or_add_numId().val = doc._active_numbering_id
    run = paragraph.add_run(text)
    set_run_font(run, size=10.5)
    return paragraph


def add_heading(doc, text, level=1):
    doc._restart_numbering = True
    paragraph = doc.add_paragraph(text, style=f"Heading {level}")
    for run in paragraph.runs:
        set_run_font(run)
    return paragraph


def add_callout(doc, label, text, kind="info"):
    colors = {
        "info": (CALLOUT, NAVY),
        "warning": ("FFF4CE", GOLD),
        "risk": ("FDECEC", RED),
        "success": ("EAF4EC", GREEN),
    }
    fill, color = colors[kind]
    table = doc.add_table(rows=1, cols=1)
    table.style = "Table Grid"
    set_table_geometry(table, [TABLE_WIDTH_DXA])
    cell = table.cell(0, 0)
    set_cell_shading(cell, fill)
    paragraph = cell.paragraphs[0]
    paragraph.paragraph_format.space_after = Pt(0)
    label_run = paragraph.add_run(f"{label}: ")
    set_run_font(label_run, size=10.5, bold=True, color=color)
    text_run = paragraph.add_run(text)
    set_run_font(text_run, size=10.5, color=BLACK)
    doc.add_paragraph().paragraph_format.space_after = Pt(1)
    return table


def add_table(doc, headers, rows, widths_dxa, header_fill=LIGHT_GRAY, font_size=9.2):
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    header = table.rows[0]
    set_repeat_table_header(header)
    set_row_cant_split(header)
    for index, text in enumerate(headers):
        cell = header.cells[index]
        set_cell_shading(cell, header_fill)
        paragraph = cell.paragraphs[0]
        paragraph.paragraph_format.space_after = Pt(0)
        paragraph.paragraph_format.keep_with_next = True
        paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
        run = paragraph.add_run(str(text))
        set_run_font(run, size=font_size, bold=True, color=NAVY)

    for row_values in rows:
        row = table.add_row()
        set_row_cant_split(row)
        for index, value in enumerate(row_values):
            cell = row.cells[index]
            paragraph = cell.paragraphs[0]
            paragraph.paragraph_format.space_after = Pt(0)
            run = paragraph.add_run("" if value is None else str(value))
            set_run_font(run, size=font_size, color=BLACK)
    set_table_geometry(table, widths_dxa)
    doc.add_paragraph().paragraph_format.space_after = Pt(1)
    return table


def add_page_field(paragraph):
    run = paragraph.add_run()
    fld_char_1 = OxmlElement("w:fldChar")
    fld_char_1.set(qn("w:fldCharType"), "begin")
    instr_text = OxmlElement("w:instrText")
    instr_text.set(qn("xml:space"), "preserve")
    instr_text.text = " PAGE "
    fld_char_2 = OxmlElement("w:fldChar")
    fld_char_2.set(qn("w:fldCharType"), "end")
    run._r.append(fld_char_1)
    run._r.append(instr_text)
    run._r.append(fld_char_2)
    set_run_font(run, size=8.5, color=MUTED)


def configure_page(doc):
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.right_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)
    section.different_first_page_header_footer = True

    header = section.header
    paragraph = header.paragraphs[0]
    paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
    paragraph.paragraph_format.space_after = Pt(0)
    run = paragraph.add_run("KamaraHouse | სახელფასო და გამომუშავების მოდული")
    set_run_font(run, size=8.5, bold=True, color=MUTED)

    footer = section.footer
    paragraph = footer.paragraphs[0]
    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    paragraph.paragraph_format.space_after = Pt(0)
    label = paragraph.add_run("გვერდი ")
    set_run_font(label, size=8.5, color=MUTED)
    add_page_field(paragraph)


def add_cover(doc):
    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(42)

    kicker = doc.add_paragraph()
    kicker.paragraph_format.space_after = Pt(6)
    run = kicker.add_run("პროდუქტისა და სისტემის მოთხოვნების სპეციფიკაცია")
    set_run_font(run, size=11, bold=True, color=BLUE)

    title = doc.add_paragraph()
    title.paragraph_format.space_after = Pt(8)
    run = title.add_run("ხელფასებისა და შესრულებული სამუშაოების მოდული")
    set_run_font(run, size=25, bold=True, color=NAVY)

    subtitle = doc.add_paragraph()
    subtitle.paragraph_format.space_after = Pt(24)
    run = subtitle.add_run(
        "ყოველდღიური სამუშაოების ჟურნალი, თვის რეპორტი, დახურვა, ხელახალი გახსნა და აუდიტი"
    )
    set_run_font(run, size=13, color=MUTED)

    add_table(
        doc,
        ["პარამეტრი", "მნიშვნელობა"],
        [
            ["პროექტი", "KamaraHouse"],
            ["დოკუმენტის ტიპი", "Business Requirements + Functional Specification + Technical Handoff"],
            ["ვერსია", "1.2"],
            ["სტატუსი", "დეველოპმენტისთვის მზად - ბიზნეს და ფინანსური წესები დამტკიცებულია"],
            ["თარიღი", "7 ივნისი, 2026"],
            ["სამიზნე სტეკი", "React 19, Vite 8, React Router 7, Supabase/PostgreSQL, RLS"],
        ],
        [2160, 7200],
        header_fill=BLUE_GRAY,
        font_size=9.5,
    )

    add_callout(
        doc,
        "დოკუმენტის მიზანი",
        "ეს დოკუმენტი არის დეველოპერისთვის გადასაცემი ერთიანი წყარო. მოთხოვნა, რომელიც აქ არ არის აღწერილი ან ღია გადაწყვეტილებად არის მონიშნული, არ უნდა განხორციელდეს ვარაუდით.",
        "info",
    )

    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(18)
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run("შიდა გამოყენებისთვის")
    set_run_font(r, size=9, bold=True, color=MUTED)
    p.add_run().add_break(WD_BREAK.PAGE)


def add_document_map(doc):
    add_heading(doc, "დოკუმენტის რუკა", 1)
    add_text(
        doc,
        "დოკუმენტი დაყოფილია ბიზნეს წესებად, ეკრანების სპეციფიკაციად, მონაცემთა მოდელად, უსაფრთხოებად, ტესტირებად და განვითარების გეგმად.",
    )
    items = [
        ("I", "პროდუქტის ხედვა და შეთანხმებული წესები"),
        ("II", "როლები, უფლებები და ბიზნეს პროცესები"),
        ("III", "ეკრანები, ფორმები და ვალიდაციები"),
        ("IV", "მონაცემთა მოდელი, API და უსაფრთხოება"),
        ("V", "მიგრაცია, ტესტირება და acceptance criteria"),
        ("VI", "დეველოპმენტის ეტაპები და დამტკიცებული გადაწყვეტილებები"),
    ]
    add_table(doc, ["ნაწილი", "შინაარსი"], items, [1200, 8160], header_fill=LIGHT_GRAY)
    add_callout(
        doc,
        "სავალდებულო წაკითხვა",
        "თავი 37 შეიცავს პროდუქტის მფლობელთან შეთანხმებულ საბოლოო ბიზნეს და ფინანსურ გადაწყვეტილებებს. წინააღმდეგობის შემთხვევაში თავი 37 არის პრიორიტეტული წყარო.",
        "info",
    )


def add_part(doc, title):
    p = doc.add_paragraph()
    p.add_run().add_break(WD_BREAK.PAGE)
    paragraph = doc.add_paragraph()
    paragraph.paragraph_format.space_before = Pt(100)
    paragraph.paragraph_format.space_after = Pt(10)
    run = paragraph.add_run(title)
    set_run_font(run, size=22, bold=True, color=NAVY)
    line = doc.add_paragraph()
    line.paragraph_format.space_after = Pt(0)
    run = line.add_run("KamaraHouse Payroll Module")
    set_run_font(run, size=10, bold=True, color=BLUE)
    line.add_run().add_break(WD_BREAK.PAGE)


def build_document():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    doc = Document()
    configure_styles(doc)
    configure_page(doc)
    core = doc.core_properties
    core.title = "KamaraHouse - ხელფასებისა და შესრულებული სამუშაოების მოდული"
    core.subject = "Business and functional requirements specification"
    core.author = "KamaraHouse"
    core.keywords = "payroll, journal, monthly report, Supabase, React, audit"
    core.comments = "Version 1.2"
    core.created = datetime(2026, 6, 7, 0, 0, 0)
    core.modified = datetime(2026, 6, 7, 0, 0, 0)

    add_cover(doc)
    add_document_map(doc)

    add_part(doc, "I. პროდუქტის ხედვა და შეთანხმებული წესები")

    add_heading(doc, "1. აღმასრულებელი შეჯამება", 1)
    add_text(
        doc,
        "სისტემის მიზანია Excel-ზე დაფუძნებული სახელფასო პროცესის ჩანაცვლება კონტროლირებადი ვებ-მოდულით. მოდულის ძირითადი წყაროა ყოველდღიური სამუშაოების ჟურნალი. ჟურნალის საფუძველზე სისტემა ლაივ რეჟიმში ითვლის თანამშრომლის თვის გამომუშავებას და აერთიანებს მას ფიქსირებულ ხელფასთან, დაზღვევასთან, კვებასთან და ბონუსთან.",
    )
    add_text(
        doc,
        "თვის დასრულებისას ბუღალტერი ამზადებს რეპორტს და ხურავს თვეს. დახურვა ერთ ტრანზაქციაში კეტავს როგორც თვის რეპორტს, ისე იმავე თვის ჟურნალის ჩანაწერებს. დახურული მონაცემების ცვლილება დასაშვებია მხოლოდ ბუღალტრის მოთხოვნისა და ადმინისტრატორის ან დირექტორის დადასტურების შემდეგ.",
    )
    add_callout(
        doc,
        "მთავარი პრინციპი",
        "ღია თვე არის სამუშაო სივრცე; დახურული თვე არის ფინანსური ჩანაწერი. დახურული პერიოდის არც ერთი მნიშვნელობა არ იცვლება ჩუმად.",
        "success",
    )

    add_heading(doc, "2. შეთანხმებული ბიზნეს გადაწყვეტილებები", 1)
    agreed = [
        "ჟურნალი შეიცავს ყოველდღიურ სამუშაო ჩანაწერებს და წარმოადგენს გამომუშავების პირველწყაროს.",
        "თვის რეპორტში თითო თანამშრომელზე ჩანს ფიქსირებული ხელფასი, გამომუშავება, დაზღვევა, კვება, ბონუსი და ხელზე ასაღები თანხა.",
        "ახალი თვის შექმნისას წინა დახურული თვიდან კოპირდება ფიქსირებული ხელფასი, დაზღვევა და კვება; ბონუსი იწყება 0-ით.",
        "გამომუშავება არასოდეს კოპირდება. ღია თვეში ის ლაივ რეჟიმში ითვლება მიმდინარე თვის ჟურნალიდან.",
        "კვება წინა დახურული თვიდან კოპირდება და ღია თვეში შეიძლება შეიცვალოს; ბონუსი ყოველ ახალ თვეში ხელით ივსება.",
        "თვის დახურვისას იკეტება რეპორტიც და იმავე კალენდარული თვის ჟურნალიც.",
        "დახურული თვის გახსნის მოთხოვნას აგზავნის ბუღალტერი და უთითებს მიზეზს.",
        "გახსნის მოთხოვნას ადასტურებს ან უარყოფს ადმინისტრატორი ან დირექტორი.",
        "დადასტურების შემდეგ ცვლილება შეუძლია ნებისმიერ ბუღალტერს; გახსნის ნებართვა ყოველთვის ერთდროულად მოიცავს ჟურნალსა და რეპორტს.",
        "ცვლილების შემდეგ ბუღალტერი თვეს ხელახლა ხურავს; წინა დახურული ვერსია ისტორიაში რჩება.",
        "თანამშრომელი ჟურნალში ასარჩევად ჩანს მხოლოდ იმ თარიღებზე, როდესაც მისი სამუშაო პერიოდი მოქმედებს.",
        "გათავისუფლების თარიღი ნამუშევარ დღედ ითვლება. მაგალითად, 02.06.2026 ნიშნავს, რომ ბოლო დასაშვები სამუშაო თარიღია 02.06.2026.",
        "თანამშრომელი თვის რეპორტში შედის, თუ თვის განმავლობაში ერთი დღე მაინც იყო აქტიური; დაწყებისა და დასრულების საზღვრები ორივე ინკლუზიურია.",
        "არააქტიური თანამშრომელი საერთო თანამშრომლების სიაში და ისტორიაში რჩება; მხოლოდ ახალ პერიოდებში აღარ გადაიტანება.",
    ]
    for item in agreed:
        add_bullet(doc, item)

    add_heading(doc, "3. არსებული Excel პროცესის შეფასება", 1)
    add_text(
        doc,
        "საწყისი Excel ფაილის ანალიზმა აჩვენა 7 ფურცელი, დაახლოებით 62,500 ფორმულა, 6,087 ფაქტობრივი ჩანაწერი, 20 გამოყენებული თანამშრომელი და 47 სამუშაოს აღწერა. მონაცემები მოიცავს 2025 წლის 1 იანვრიდან 2026 წლის 31 მაისამდე პერიოდს.",
    )
    add_table(
        doc,
        ["Excel კომპონენტი", "ახალი სისტემის შესაბამისი მოდული"],
        [
            ["ტაბელის ჟურნალი", "ყოველდღიური სამუშაოების ჟურნალი"],
            ["ტარიფი 2", "სამუშაოების და ტარიფების ცნობარი"],
            ["ტარიფები", "თანამშრომლების ცნობარი და საიდენტიფიკაციო მონაცემები"],
            ["ჯამური ხელფასი", "თვის რეპორტი"],
            ["ჯამური ხელფასი აგროსილი", "სამომავლო დარიცხული/საგადასახადო გაანგარიშება, თუ დამტკიცდება"],
            ["მიღება-ჩაბარების აქტი", "თანამშრომლის დეტალური სამუშაოების PDF/ბეჭდვადი ანგარიში"],
            ["HIDE", "სისტემური მნიშვნელობები; მომხმარებლისთვის ცალკე ფურცელი აღარ იქნება"],
        ],
        [2700, 6660],
    )
    add_callout(
        doc,
        "რატომ არ უნდა დაკოპირდეს Excel-ის ფორმულები პირდაპირ",
        "Excel-ში აღმოჩნდა დუბლირებული ხელოვნური კოდები, დაკარგული ფორმულები, ხელით შეცვლილი თანხები და VLOOKUP-ზე დამოკიდებული რეპორტები. ახალ სისტემაში ჩანაწერის იდენტიფიკაცია ხდება UUID-ით, თანხის გამოთვლა სერვერზე, ხოლო დახურვა და აუდიტი მონაცემთა ბაზის წესებით.",
        "risk",
    )

    add_heading(doc, "4. მიზნები და წარმატების საზომები", 1)
    objectives = [
        ["სიზუსტე", "გამომუშავება ყოველთვის იანგარიშება ჟურნალის მოქმედი ჩანაწერებიდან და ტარიფის snapshot-იდან."],
        ["კონტროლი", "დახურული თვის ცვლილება შეუძლებელია დადასტურებული გახსნის პროცესის გარეშე."],
        ["ისტორია", "ყოველი ცვლილება, მოთხოვნა, დადასტურება და დახურვა ინახება ავტორითა და დროით."],
        ["სიჩქარე", "ახალი თვე იქმნება წინა თვიდან ფიქსირებული ხელფასის, დაზღვევისა და კვების ავტომატური გადატანით; ბონუსი იწყება 0-ით."],
        ["გამჭვირვალობა", "რეპორტის თითოეული გამომუშავების თანხიდან შესაძლებელია შესაბამის ჟურნალის ჩანაწერებზე გადასვლა."],
        ["მიგრაციის სანდოობა", "Excel-დან იმპორტირებული თანხები მოწმდება თანამშრომლისა და თვის ჭრილში."],
    ]
    add_table(doc, ["მიზანი", "გაზომვადი შედეგი"], objectives, [2100, 7260])

    add_heading(doc, "5. ფუნქციური ფარგლები", 1)
    add_heading(doc, "5.1 MVP-ში შედის", 2)
    for item in [
        "თანამშრომლების სამუშაო პერიოდების მართვა.",
        "სამუშაოების და მოქმედების პერიოდით განსაზღვრული ტარიფების ცნობარი.",
        "ყოველდღიური ჟურნალის შექმნა, რედაქტირება, ძიება და ფილტრაცია.",
        "თანამშრომლის თარიღზე აქტიურობის ავტომატური შემოწმება.",
        "თვის რეპორტის შექმნა და წინა დახურული თვიდან ფიქსირებული ხელფასის, დაზღვევისა და კვების გადატანა.",
        "გამომუშავების ლაივ აგრეგაცია ჟურნალიდან.",
        "კვების კორექტირება და ბონუსის ხელით შევსება.",
        "საშემოსავლო და საპენსიო პროცენტების თარიღობრივი, ვერსირებული პარამეტრები.",
        "დღიური ტარიფი სავალდებულო აღწერითი ქვე-ჩანაწერებით.",
        "თვის დახურვა, გახსნის მოთხოვნა, დადასტურება/უარყოფა და ხელახალი დახურვა.",
        "დახურული ვერსიების snapshot-ები და სრული audit trail.",
        "Excel/PDF ექსპორტი და თანამშრომლის სამუშაოების დეტალური ამონაწერი.",
        "როლებზე დაფუძნებული წვდომა Supabase RLS-ის დონეზე.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "5.2 MVP-ის გარეთ", 2)
    for item in [
        "საქართველოს საგადასახადო დეკლარაციის ავტომატური გაგზავნა.",
        "ბანკის სახელფასო ფაილის პირდაპირი ინტეგრაცია.",
        "შვებულების, ავადმყოფობისა და სამუშაო დროის სრული HR სისტემა.",
        "ბანკის ავტომატური გადარიცხვის ფაილი და შემოსავლების სამსახურში დეკლარაციის გაგზავნა.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "6. ტერმინები", 1)
    add_table(
        doc,
        ["ტერმინი", "განმარტება"],
        [
            ["ღია თვე", "პერიოდი, რომლის ჟურნალისა და რეპორტის რედაქტირება ნებადართულია შესაბამისი როლისთვის."],
            ["დახურული თვე", "ფინანსურად დასრულებული პერიოდი; ჟურნალი და რეპორტი უცვლელია."],
            ["გამომუშავება", "მიმდინარე თვის მოქმედი ჟურნალის ჩანაწერების თანხების ჯამი თანამშრომლის მიხედვით."],
            ["Snapshot", "დახურვის მომენტში გაყინული მნიშვნელობების ვერსია."],
            ["სამუშაო პერიოდი", "თანამშრომლის დანიშვნის თარიღიდან გათავისუფლების თარიღამდე დროის მონაკვეთი."],
            ["აქტიურობა თარიღზე", "start_date ≤ work_date და end_date არ არის მითითებული ან work_date ≤ end_date."],
            ["გახსნის მოთხოვნა", "ბუღალტრის დასაბუთებული მოთხოვნა დახურული თვის დროებით გასახსნელად."],
        ],
        [2200, 7160],
    )

    add_part(doc, "II. როლები, უფლებები და ბიზნეს პროცესები")

    add_heading(doc, "7. როლები და უფლებები", 1)
    add_table(
        doc,
        ["მოქმედება", "ბუღალტერი", "ადმინი", "დირექტორი", "მენეჯერი", "თანამშრომელი"],
        [
            ["ღია ჟურნალის ნახვა", "კი", "კი", "კი", "არა", "არა"],
            ["ღია ჟურნალის შექმნა/ცვლილება", "კი", "კი", "კი", "არა", "არა"],
            ["სრული თვის რეპორტის ნახვა", "კი", "კი", "კი", "არა", "არა"],
            ["საკუთარი დახურული რეპორტის ნახვა", "კი", "კი", "კი", "არა", "კი"],
            ["რეპორტის ხელით შესავსები ველები", "კი", "კი", "კი", "არა", "არა"],
            ["თვის დახურვა", "კი", "კი", "კი", "არა", "არა"],
            ["გახსნის მოთხოვნის გაგზავნა", "კი", "არა", "არა", "არა", "არა"],
            ["გახსნის მოთხოვნის დადასტურება", "არა", "კი", "კი", "არა", "არა"],
            ["გახსნილ თვეში ფინანსური ცვლილება", "კი", "კი", "კი", "არა", "არა"],
            ["თანამშრომლის სამუშაო პერიოდების მართვა", "არა", "კი", "არა", "არა", "არა"],
            ["ტარიფებისა და ერთეულების მართვა", "კი", "კი", "კი", "არა", "არა"],
            ["საგადასახადო პარამეტრების მართვა", "არა", "კი", "კი", "არა", "არა"],
            ["PDF/Excel ექსპორტი", "კი", "კი", "კი", "არა", "არა"],
            ["აუდიტის ნახვა", "კი", "კი", "კი", "არა", "არა"],
        ],
        [2860, 1300, 1300, 1300, 1300, 1300],
        font_size=7.8,
    )
    add_callout(
        doc,
        "უსაფრთხოების მოთხოვნა",
        "უფლების შეზღუდვა უნდა მოქმედებდეს არა მხოლოდ ღილაკების დამალვით, არამედ PostgreSQL RLS პოლიტიკებითა და SECURITY DEFINER RPC ფუნქციებით.",
        "warning",
    )

    add_heading(doc, "8. თანამშრომლის სიცოცხლის ციკლი", 1)
    add_heading(doc, "8.1 დანიშვნა", 2)
    for item in [
        "ადმინისტრატორი ქმნის ან ააქტიურებს თანამშრომლის პროფილს.",
        "სავალდებულოა სამუშაო პერიოდის დაწყების თარიღი.",
        "გათავისუფლების თარიღი ცარიელია, სანამ თანამშრომელი მუშაობს.",
        "ერთი თანამშრომლის ორი სამუშაო პერიოდი ერთმანეთს არ უნდა ფარავდეს.",
        "ერთ თანამშრომელს ერთდროულად შეიძლება ჰქონდეს მხოლოდ ერთი ღია სამუშაო პერიოდი.",
        "დაწყებისა და დასრულების თარიღები ნამუშევარ დღეებად ითვლება; end_date ინკლუზიურია.",
        "ნაწილობრივ თვეში ფიქსირებული ხელფასი კალენდარული დღეების პროპორციით ითვლება, ორივე საზღვრის ჩათვლით.",
        "ნაწილობრივ თვეში დაზღვევა და კვება სრულად ირიცხება და არ პროპორცირდება.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "8.2 გათავისუფლება", 2)
    add_text(
        doc,
        "გათავისუფლების თარიღი ინკლუზიური საზღვარია. თუ მითითებულია 02.06.2026, თანამშრომელი აქტიურია 02.06.2026-ის ჩათვლით და 03.06.2026-დან ჟურნალში აღარ ჩანს.",
    )
    add_table(
        doc,
        ["შემთხვევა", "ივნისის რეპორტი", "ივლისის რეპორტი", "ჟურნალში არჩევა 02.06.2026"],
        [
            ["გათავისუფლება 02.06.2026", "შედის", "არ შედის", "დაშვებულია"],
            ["დანიშვნა 15.06.2026", "შედის", "შედის, თუ კვლავ აქტიურია", "15 ივნისამდე არ ჩანს"],
            ["არააქტიური 31.05.2026-დან", "არ შედის", "არ შედის", "დაბლოკილია"],
        ],
        [2500, 2100, 2100, 2660],
        font_size=8.7,
    )

    add_heading(doc, "8.3 სამუშაო პერიოდის შეცვლის კონტროლი", 2)
    for item in [
        "თარიღის ცვლილებამდე სისტემა ამოწმებს, არსებობს თუ არა ახალ საზღვარს გარეთ დარჩენილი ჟურნალის ჩანაწერები.",
        "თუ კონფლიქტი არსებობს ღია თვეში, ცვლილება იბლოკება და ჩანს ჩანაწერების სია.",
        "თუ კონფლიქტი დახურულ თვეშია, ჯერ უნდა გაიხსნას შესაბამისი თვე დამტკიცებული პროცესით.",
        "სამუშაო პერიოდის ისტორია არ იშლება; ცვლილება სრულად იწერება აუდიტში.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "9. ტარიფების მართვა", 1)
    add_text(
        doc,
        "ტარიფი უნდა იყოს დროით ვერსირებული. ძველი ჟურნალის თანხა არ უნდა შეიცვალოს იმის გამო, რომ დღეს სამუშაოს ახალი ფასი მიენიჭა.",
    )
    add_table(
        doc,
        ["ველი", "ტიპი", "ვალიდაცია", "შენიშვნა"],
        [
            ["სამუშაოს დასახელება", "ტექსტი", "სავალდებულო, უნიკალური მოქმედ ვერსიაში", "მაგ. ჭრა (2-3 სმ ფილები)"],
            ["საზომი ერთეული", "სია", "სავალდებულო", "ცალი, კვ.მ, გრძ.მ, კუბ.მ, დღე და მომხმარებლის მიერ დამატებული ერთეულები"],
            ["ტარიფი", "Decimal(14,4)", "≥ 0; ინდივიდუალურ დანამატთან ჯამი > 0", "ფინანსური დამრგვალება ბოლოს 2 ნიშნამდე"],
            ["მოქმედების დაწყება", "თარიღი", "სავალდებულო", "effective_from"],
            ["მოქმედების დასრულება", "თარიღი", "start-ზე მეტი", "effective_to ექსკლუზიურია"],
            ["სტატუსი", "აქტიური/არააქტიური", "სავალდებულო", "ახალ ჟურნალში არჩევის კონტროლი"],
        ],
        [2400, 1700, 2360, 2900],
        font_size=8.8,
    )
    add_callout(
        doc,
        "Snapshot წესი",
        "ჟურნალის შენახვისას ჩანაწერში ინახება tariff_id, tariff_rate_snapshot და unit_snapshot. შემდგომი ტარიფის ცვლილება ძველ ჩანაწერს არ გადაანგარიშებს.",
        "info",
    )
    add_heading(doc, "9.1 ინდივიდუალური ტარიფები", 2)
    for item in [
        "ინდივიდუალური ტარიფები ინახება ცალკე ცხრილში: თანამშრომელი, სამუშაო ან დღიური ტარიფის ტიპი, +ტარიფი, ამოქმედების თარიღი და მიზეზი.",
        "თუ ინდივიდუალური ტარიფი არ არსებობს, მისი მნიშვნელობა არის 0.",
        "ერთ თანამშრომელს ერთ სამუშაოზე ერთ თარიღში მხოლოდ ერთი მოქმედი ინდივიდუალური ტარიფი შეიძლება ჰქონდეს; ახალი ვერსია ძველს ანაცვლებს.",
        "ინდივიდუალური ტარიფი შეიძლება იყოს უარყოფითი მხოლოდ სავალდებულო მიზეზით, მაგრამ საერთო და ინდივიდუალური ტარიფების ჯამი ყოველთვის 0-ზე მეტი უნდა იყოს.",
        "ჟურნალის ძველი ჩანაწერი ინარჩუნებს საერთო და ინდივიდუალური ტარიფების snapshot-ებს.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "9.2 საზომი ერთეულები", 2)
    add_table(
        doc,
        ["ერთეული", "რაოდენობის სიზუსტე", "მაგალითი"],
        [
            ["ცალი", "0 ათწილადი", "1"],
            ["კვ.მ", "მაქს. 4 ათწილადი", "12.3456"],
            ["გრძ.მ", "მაქს. 2 ათწილადი", "23.45"],
            ["კუბ.მ", "მაქს. 4 ათწილადი", "12.3456"],
            ["ახალი ერთეული", "ბუღალტერი ირჩევს 0-4 ათწილადს", "კონფიგურირებადი"],
        ],
        [2400, 3000, 3960],
    )
    add_text(
        doc,
        "ახალი საზომი ერთეულის დამატება შეუძლია ბუღალტერს, ადმინისტრატორსა და დირექტორს. გამოყენებული ერთეული აღარ იშლება; მხოლოდ ითიშება ახალი ჩანაწერებისთვის.",
    )

    add_heading(doc, "10. ყოველდღიური სამუშაოების ჟურნალი", 1)
    add_heading(doc, "10.1 ჩანაწერის შექმნის პროცესი", 2)
    steps = [
        "მომხმარებელი ირჩევს სამუშაოს თარიღს.",
        "სისტემა აჩვენებს მხოლოდ იმ თარიღზე აქტიურ თანამშრომლებს.",
        "მომხმარებელი ირჩევს თანამშრომელს, დაკვეთას/პროექტს და ან ჩვეულებრივ სამუშაოს, ან დღიური ტარიფის ტიპს.",
        "სისტემა ავტომატურად ტვირთავს საზომ ერთეულსა და იმ თარიღზე მოქმედ ტარიფს.",
        "მომხმარებელი უთითებს დადებით რაოდენობას; ინდივიდუალური დანამატი იტვირთება შესაბამისი ცნობარიდან.",
        "სისტემა სერვერზე ითვლის თანხას და ინახავს ჩანაწერს.",
        "რეპორტის ღია თვის გამომუშავება ავტომატურად განახლდება.",
    ]
    for step in steps:
        add_number(doc, step)

    add_heading(doc, "10.2 ჟურნალის თანხის ფორმულა", 2)
    add_callout(
        doc,
        "ფორმულა",
        "line_amount = ROUND(quantity × (tariff_rate_snapshot + individual_rate), 2). თუ სხვადასხვა საზომი ერთეული ერთ ჩანაწერში აღარ იქნება დაშვებული, quantity ერთიანი ველია და Excel-ის J:N სვეტების ჯამის საჭიროება ქრება.",
        "info",
    )
    add_text(
        doc,
        "ფინანსური მნიშვნელობები უნდა გამოითვალოს PostgreSQL ფუნქციით ან trigger-ით. Frontend მხოლოდ წინასწარ აჩვენებს შედეგს; საბოლოო წყარო მონაცემთა ბაზაა.",
    )
    add_text(
        doc,
        "ერთ თანამშრომელზე, ერთ თარიღსა და ერთ სამუშაოზე მხოლოდ ერთი ჩვეულებრივი ჩანაწერი შეიძლება არსებობდეს. განმეორებითი ჩანაწერი იბლოკება და მომხმარებელმა არსებული რაოდენობა უნდა შეცვალოს. ერთ დღეს სხვადასხვა სამუშაოს ჩანაწერები დაშვებულია.",
    )

    add_heading(doc, "10.3 ჟურნალის შეცვლა", 2)
    for item in [
        "თანამშრომლის ან თარიღის ცვლილებისას აქტიურობა თავიდან მოწმდება.",
        "სამუშაოს ან თარიღის ცვლილებისას მოქმედი ტარიფი თავიდან იტვირთება; მომხმარებელს ეჩვენება, შეიცვალა თუ არა ფასი.",
        "დახურული თვის ჩანაწერის update/delete იბლოკება მონაცემთა ბაზის დონეზე.",
        "ხელახლა გახსნილ თვეში ცვლილება შეუძლია ნებისმიერ ბუღალტერს, ადმინისტრატორს ან დირექტორს.",
        "წაშლა არის soft delete; ჩანაწერი ეკრანიდან იმალება, მაგრამ audit/history-ში უცვლელად რჩება.",
        "სერვერის მიერ გამოთვლილი თანხის ხელით შეცვლა დასაშვებია მხოლოდ სავალდებულო მიზეზით და სრული audit old/new ჩანაწერით.",
        "ჩანაწერის თარიღი უნდა იყოს ღია ან ხელახლა გახსნილი თვის ფარგლებში, არ უნდა იყოს მომავალი; დღევანდელი და წარსული თარიღები დაშვებულია.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "10.4 დღიური ტარიფი და ქვე-ჩანაწერები", 2)
    for item in [
        "ერთ თანამშრომელს ერთ თარიღზე შეიძლება ჰქონდეს მხოლოდ ერთი დღიური ტარიფის ჩანაწერი; რაოდენობა ყოველთვის 1 დღეა.",
        "დღიური თანხა არის ROUND(1 × (daily_rate_snapshot + individual_daily_rate_snapshot), 2).",
        "თუ დღიური ჩანაწერი არსებობს, იმავე თანამშრომელზე და თარიღზე სხვა ანაზღაურებადი სამუშაო ჩანაწერი იბლოკება.",
        "დღიურ ჩანაწერს სავალდებულოდ უნდა ჰქონდეს მინიმუმ ერთი ქვე-ჩანაწერი: შესრულებული სამუშაო, რაოდენობა და საზომი ერთეული.",
        "ქვე-ჩანაწერები მხოლოდ შესრულების აღრიცხვაა და დღიურ თანხას აღარ ემატება.",
        "ქვე-ჩანაწერის სამუშაო შეიძლება აირჩეს საერთო სიიდან ან ჩაიწეროს ხელით. ხელით შეყვანისას სისტემა ეკითხება მომხმარებელს, დაემატოს თუ არა სამუშაო საერთო სიაში.",
        "ერთ დღიურ ჩანაწერში ერთი და იგივე სამუშაო ორჯერ ვერ ჩაიწერება; რაოდენობები ერთ ჩანაწერში ერთიანდება.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "11. თვის რეპორტის შექმნა", 1)
    add_heading(doc, "11.1 რეპორტში თანამშრომლის მოხვედრის წესი", 2)
    add_callout(
        doc,
        "წესი",
        "თანამშრომელი შედის თვეში, თუ მისი სამუშაო პერიოდი იკვეთება თვის პერიოდთან: start_date ≤ month_end და (end_date IS NULL ან end_date ≥ month_start).",
        "info",
    )
    for item in [
        "თანამშრომელი, რომელიც თვის შუაში დაინიშნა, შედის მიმდინარე თვეში.",
        "თანამშრომელი, რომელიც თვის შუაში წავიდა, შედის მიმდინარე თვეში.",
        "თანამშრომელი, რომლის სამუშაო პერიოდი მიმდინარე თვეს არ კვეთს, რეპორტში არ შედის.",
        "არააქტიური თანამშრომელი თანამშრომლების საერთო სიაში და წინა რეპორტებში რჩება.",
        "თუ თანამშრომელს მიმდინარე თვეში კანონიერად შექმნილი ჟურნალის ჩანაწერი აქვს, ის რეპორტიდან ვერ გაქრება სტატუსის შემდგომი ცვლილებით.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "11.2 წინა თვიდან გადატანა", 2)
    add_table(
        doc,
        ["ველი", "ახალ თვეში წყარო", "რედაქტირებადობა", "შენიშვნა"],
        [
            ["ფიქსირებული ხელფასი", "წინა დახურული რეპორტის ბოლო ვერსია", "კი, ღია თვეში", "პირველ თვეში ხელით"],
            ["დაზღვევა", "წინა დახურული რეპორტის ბოლო ვერსია", "კი, ღია თვეში", "პირველ თვეში ხელით"],
            ["გამომუშავება", "მიმდინარე თვის ჟურნალი", "არა", "ლაივ მნიშვნელობა დახურვამდე"],
            ["კვება", "წინა დახურული რეპორტის ბოლო ვერსია", "კი, ღია თვეში", "პირველ თვეში ხელით"],
            ["ბონუსი", "0", "კი", "ყოველ თვეში ხელით ივსება"],
            ["დარიცხული ხელფასი", "დამტკიცებული ფორმულა", "არა", "კომპანიის მიერ გადახდილი benefits-ის gross-up-ით"],
            ["ხელზე ასაღები", "დამტკიცებული ფორმულა", "არა", "დაზღვევა და კვება ნაღდ თანხაში არ შედის"],
        ],
        [2100, 2860, 1760, 2640],
        font_size=8.4,
    )
    add_callout(
        doc,
        "კოპირების სემანტიკა",
        "ფიქსირებული ხელფასი, დაზღვევა და კვება ახალ თვეში ფიზიკურად კოპირდება. თუ წყარო თვე ხელახლა გაიხსნა და დაიხურა, ღია მომდევნო თვეში ეს სამი მნიშვნელობა ავტომატურად გადაიწერება; უკვე დახურული მომდევნო თვე უცვლელი რჩება.",
        "info",
    )

    add_heading(doc, "11.3 წინა თვე არ არსებობს", 2)
    for item in [
        "თუ ეს პირველი რეპორტია, ფიქსირებული ხელფასი, დაზღვევა და კვება შეიძლება შეივსოს ხელით ან Excel იმპორტით.",
        "თუ წინა თვე არსებობს, მაგრამ დახურული არ არის, ახალი თვის ავტომატური შექმნა იბლოკება.",
        "თუ თანამშრომელი ახალია და წინა რეპორტში არ არსებობდა, მისი ფიქსირებული ხელფასი, დაზღვევა და კვება ხელით ივსება.",
        "თუ თანამშრომელი მიმდინარე თვეში არააქტიურია, მისი წინა მნიშვნელობები არ კოპირდება.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "12. თვის დახურვა", 1)
    add_heading(doc, "12.1 დახურვამდე სავალდებულო შემოწმებები", 2)
    checks = [
        ["აქტიური თანამშრომლები", "ყველა საჭირო თანამშრომელი რეპორტშია."],
        ["ჟურნალის ვალიდაცია", "არ არსებობს უთარიღო, უთანამშრომლო, უტარიფო ან უარყოფითი რაოდენობის ჩანაწერი."],
        ["დაკარგული თანხა", "ყველა ჩანაწერს აქვს სერვერზე გამოთვლილი თანხა."],
        ["ცარიელი თანხები", "ცარიელი fixed/insurance/meal/bonus ავტომატურად განიხილება 0-ად, დამატებითი გაფრთხილების გარეშე."],
        ["ფორმულა", "ხელზე ასაღები თანხა წარმატებით ითვლება ყველა თანამშრომელზე."],
        ["არაუარყოფითი net", "ხელზე ასაღები თანხა შეიძლება იყოს 0, მაგრამ არ შეიძლება იყოს უარყოფითი."],
        ["გახსნილი მოთხოვნა", "არ არსებობს იმავე თვის სხვა აქტიური გახსნის მოთხოვნა."],
    ]
    add_table(doc, ["შემოწმება", "დახურვის პირობა"], checks, [2600, 6760])

    add_heading(doc, "12.2 ატომური დახურვის პროცესი", 2)
    for step in [
        "ბუღალტერი, ადმინისტრატორი ან დირექტორი აჭერს „თვის დახურვას“ და ხედავს შემაჯამებელ მაჩვენებლებს.",
        "სისტემა ხელახლა ითვლის გამომუშავებას მონაცემთა ბაზაში.",
        "იქმნება რეპორტის ხაზების snapshot-ები და თვის ვერსია.",
        "payroll_month სტატუსი ხდება CLOSED.",
        "იმავე YYYY-MM პერიოდის ჟურნალის update/insert/delete იკეტება.",
        "ინახება დახურვის ავტორი, დრო, ვერსია და ჯამები.",
        "ოპერაცია სრულდება ერთ PostgreSQL transaction-ში; ნაწილობრივი დახურვა დაუშვებელია.",
    ]:
        add_number(doc, step)

    add_heading(doc, "13. დახურული თვის ხელახალი გახსნა", 1)
    add_heading(doc, "13.1 მოთხოვნა", 2)
    for item in [
        "მოთხოვნას ქმნის მხოლოდ ბუღალტერი.",
        "მიზეზი სავალდებულოა და უნდა შეიცავდეს მინიმუმ 10 სიმბოლოს.",
        "გახსნის მოთხოვნა ყოველთვის ერთდროულად ხსნის ჟურნალსა და რეპორტს.",
        "ერთ თვეზე ერთდროულად შეიძლება არსებობდეს მხოლოდ ერთი აქტიური მოთხოვნა.",
        "მოთხოვნის შექმნა თვეს ავტომატურად არ ხსნის.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "13.2 დადასტურება ან უარყოფა", 2)
    add_table(
        doc,
        ["მოქმედი პირი", "მოქმედება", "შედეგი"],
        [
            ["ადმინისტრატორი ან დირექტორი", "ადასტურებს", "თვე გადადის REOPENED სტატუსში; ცვლილების უფლება აქვს ნებისმიერ ბუღალტერს, ადმინისტრატორს ან დირექტორს."],
            ["ადმინისტრატორი ან დირექტორი", "უარყოფს", "თვე რჩება CLOSED; უარყოფის კომენტარი სავალდებულოა."],
            ["ბუღალტერი", "აუქმებს საკუთარ pending მოთხოვნას", "თვე რჩება CLOSED; მოთხოვნა ინახება ისტორიაში."],
        ],
        [2500, 1800, 5060],
        font_size=8.8,
    )

    add_heading(doc, "13.3 ცვლილება და ხელახალი დახურვა", 2)
    for step in [
        "დადასტურების შემდეგ ნებისმიერ ბუღალტერს, ადმინისტრატორს ან დირექტორს შეუძლია შეცვალოს შესაბამისი თვის ჟურნალი და რეპორტი.",
        "ყველა ცვლილება უკავშირდება reopen_request_id-ს.",
        "ეკრანზე მუდმივად ჩანს, რომ თვე ხელახლა გახსნილია და ვინ დაამტკიცა.",
        "თვე დროის შეზღუდვის გარეშე რჩება REOPENED მდგომარეობაში, სანამ ბუღალტერი, ადმინისტრატორი ან დირექტორი ხელახლა არ დახურავს.",
        "იქმნება ახალი version_number; წინა snapshot არ იშლება.",
        "გახსნის მოთხოვნა ხდება COMPLETED და ინახავს ახალ დახურვის ვერსიას; შემაჯამებელი კომენტარი სავალდებულო არ არის, რადგან ყველა ცვლილება ცალკე audit-შია.",
        "ხელახალი დახურვის შემდეგ ღია მომდევნო თვეში fixed/insurance/meal ავტომატურად გადაიწერება, დახურული მომდევნო თვე კი უცვლელი დარჩება.",
    ]:
        add_number(doc, step)

    add_heading(doc, "14. სტატუსების მოდელი", 1)
    add_table(
        doc,
        ["სტატუსი", "აღწერა", "რედაქტირება"],
        [
            ["DRAFT", "ახალი ან მიმდინარე თვის სამუშაო რეპორტი.", "ბუღალტერი, ადმინისტრატორი და დირექტორი."],
            ["CLOSED", "ფინანსურად დახურული და snapshot-ირებული თვე.", "არავის."],
            ["REOPEN_REQUESTED", "ბუღალტრის მოთხოვნა ელოდება პასუხს.", "არავის; თვე დახურული რჩება."],
            ["REOPENED", "დადასტურებული სამუშაო მდგომარეობა ხელახალ დახურვამდე.", "ბუღალტერი, ადმინისტრატორი და დირექტორი."],
        ],
        [1800, 4700, 2860],
    )
    add_callout(
        doc,
        "აკრძალული გადასვლა",
        "CLOSED -> DRAFT პირდაპირი update დაუშვებელია. გადასვლა შესაძლებელია მხოლოდ CLOSED -> REOPEN_REQUESTED -> REOPENED გზით, დადასტურებული RPC ოპერაციებით.",
        "risk",
    )

    add_part(doc, "III. ეკრანები, ფორმები და ვალიდაციები")

    add_heading(doc, "15. ნავიგაცია და ინფორმაციული არქიტექტურა", 1)
    add_table(
        doc,
        ["მენიუ", "ქვეგვერდი", "ძირითადი მომხმარებელი"],
        [
            ["ჟურნალი", "სამუშაოების ჟურნალი", "ბუღალტერი, ადმინი, დირექტორი"],
            ["ხელფასები", "თვის რეპორტები", "ბუღალტერი, დირექტორი, ადმინი"],
            ["ხელფასები", "გახსნის მოთხოვნები", "ბუღალტერი, დირექტორი, ადმინი"],
            ["თანამშრომლები", "თანამშრომლის ბარათი და სამუშაო პერიოდები", "ადმინი"],
            ["ცნობარი", "სამუშაოები, საერთო/ინდივიდუალური/დღიური ტარიფები და ერთეულები", "ბუღალტერი, ადმინი, დირექტორი"],
            ["ისტორია", "სახელფასო აუდიტი", "ბუღალტერი, დირექტორი, ადმინი"],
            ["ჩემი ხელფასი", "საკუთარი დახურული თვის სრული დეტალი", "თანამშრომელი"],
        ],
        [1900, 4200, 3260],
    )

    add_heading(doc, "16. ეკრანი: სახელფასო Dashboard", 1)
    add_heading(doc, "16.1 მიზანი", 2)
    add_text(
        doc,
        "ერთ ეკრანზე აჩვენოს მიმდინარე პერიოდის მდგომარეობა, დახურვის მზადყოფნა და მოქმედების მომთხოვნი საკითხები.",
    )
    add_heading(doc, "16.2 კომპონენტები", 2)
    for item in [
        "პერიოდის არჩევა: წელი და თვე.",
        "სტატუსის ბეჯი: Draft, Closed, Reopen Requested ან Reopened.",
        "KPI ბარათები: თანამშრომლების რაოდენობა, გამომუშავება, ფიქსირებული ჯამი, ბონუსი, კვება, დაზღვევა, ხელზე ასაღები ჯამი.",
        "პრობლემების ბლოკი: დაკარგული ტარიფი, არააქტიური თანამშრომლის ჩანაწერი, არასრული რეპორტის ხაზი, pending მოთხოვნა.",
        "მოქმედებები: რეპორტის გახსნა, ჟურნალის გახსნა, დახურვა ან გახსნის მოთხოვნა - სტატუსისა და როლის მიხედვით.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "17. ეკრანი: სამუშაოების ჟურნალი", 1)
    add_heading(doc, "17.1 სიის სვეტები", 2)
    add_table(
        doc,
        ["სვეტი", "აღწერა", "ფილტრი"],
        [
            ["თარიღი", "სამუშაოს ფაქტობრივი თარიღი", "დიაპაზონი/თვე"],
            ["თანამშრომელი", "სახელი და გვარი", "ძიება/სია"],
            ["დაკვეთა/პროექტი", "არსებულ შეკვეთასთან კავშირი ან ცარიელი", "ძიება"],
            ["სამუშაო", "ტარიფის ცნობარიდან", "სია"],
            ["რაოდენობა", "Decimal", "მინ-მაქს"],
            ["ერთეული", "ტარიფის snapshot", "სია"],
            ["ტარიფი", "იმ თარიღზე მოქმედი ფასი", "მინ-მაქს"],
            ["ინდ. დანამატი", "დამატებითი ერთეულის ფასი", "მინ-მაქს"],
            ["თანხა", "სერვერზე გამოთვლილი", "მინ-მაქს"],
            ["სტატუსი", "ღია/დახურული პერიოდი", "სია"],
            ["შენიშვნა", "თავისუფალი ტექსტი", "ძიება"],
        ],
        [1700, 3500, 4160],
        font_size=8.7,
    )

    add_heading(doc, "17.2 „ჩანაწერის დამატება/რედაქტირება“ ფორმა", 2)
    add_table(
        doc,
        ["ველი", "UI კონტროლი", "სავალდებულო", "ქცევა/ვალიდაცია"],
        [
            ["თარიღი", "Date picker", "კი", "დახურული თვე არ აირჩევა; ცვლილებისას თანამშრომელი თავიდან მოწმდება."],
            ["თანამშრომელი", "Searchable select", "კი", "ჩანს მხოლოდ არჩეულ თარიღზე აქტიური თანამშრომლები."],
            ["დაკვეთა", "Searchable select", "არა", "ირჩევა არსებული Orders მოდულიდან."],
            ["სამუშაო", "Searchable select", "კი", "ჩანს იმ თარიღზე მოქმედი სამუშაო/ტარიფი."],
            ["რაოდენობა", "Numeric input", "კი", "> 0; მაქს. 4 ათწილადი."],
            ["ერთეული", "Read-only", "კი", "ივსება ტარიფიდან."],
            ["ტარიფი", "Read-only", "კი", "snapshot; ხელით override მხოლოდ ცალკე უფლებებით."],
            ["ინდ. დანამატი", "Read-only", "არა", "თარიღზე მოქმედი ინდივიდუალური ტარიფის snapshot; უარყოფითს ცნობარში სავალდებულო მიზეზი აქვს."],
            ["თანხა", "Calculated read-only", "კი", "საბოლოოდ ითვლის DB."],
            ["შენიშვნა", "Textarea", "არა", "მაქს. 1000 სიმბოლო."],
        ],
        [1750, 1800, 1300, 4510],
        font_size=8.2,
    )

    add_heading(doc, "17.3 შეცდომის შეტყობინებები", 2)
    for item in [
        "„არჩეულ თარიღზე თანამშრომელი არ არის აქტიური.“",
        "„არჩეული თვე დახურულია. ცვლილებისთვის შექმენით გახსნის მოთხოვნა.“",
        "„არჩეულ სამუშაოს ამ თარიღზე მოქმედი ტარიფი არ აქვს.“",
        "„რაოდენობა უნდა იყოს ნულზე მეტი.“",
        "„ჩანაწერი შეიცვალა სხვა მომხმარებლის მიერ. განაახლეთ გვერდი.“",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "18. ეკრანი: თვის რეპორტების სია", 1)
    add_table(
        doc,
        ["სვეტი", "აღწერა"],
        [
            ["პერიოდი", "YYYY-MM და ქართული თვის სახელი."],
            ["სტატუსი", "ფერადი სტატუსის ბეჯი."],
            ["თანამშრომლები", "რეპორტის ხაზების რაოდენობა."],
            ["გამომუშავება", "ჟურნალიდან დათვლილი ან დახურული snapshot-ის ჯამი."],
            ["ხელზე ასაღები", "რეპორტის საბოლოო ჯამი."],
            ["ვერსია", "ბოლო დახურული revision."],
            ["დახურა", "მომხმარებელი და დრო."],
            ["მოქმედება", "გახსნა, მოთხოვნა, დადასტურება ან ექსპორტი."],
        ],
        [2300, 7060],
    )

    add_heading(doc, "19. ეკრანი: თვის რეპორტის დეტალი", 1)
    add_heading(doc, "19.1 ცხრილის სვეტები", 2)
    add_table(
        doc,
        ["სვეტი", "წყარო", "რედაქტირება"],
        [
            ["თანამშრომელი", "თანამშრომლების ცნობარი", "არა"],
            ["პირადი ნომერი", "თანამშრომლის პროფილი", "არა; უფლებებით დაიფაროს საჭიროებისას"],
            ["ფიქსირებული ხელფასი", "წინა დახურული თვე ან ხელით", "ბუღალტერი/ადმინი/დირექტორი ღია თვეში"],
            ["გამომუშავება", "ჟურნალის SUM თანამშრომელი+თვე", "არა; clickable breakdown"],
            ["დაზღვევა", "წინა დახურული თვე ან ხელით", "ბუღალტერი/ადმინი/დირექტორი ღია თვეში"],
            ["კვება", "წინა დახურული თვე ან ხელით", "ბუღალტერი/ადმინი/დირექტორი ღია თვეში"],
            ["ბონუსი", "ხელით; ახალ თვეში 0", "ბუღალტერი/ადმინი/დირექტორი ღია თვეში"],
            ["დარიცხული ხელფასი", "დამტკიცებული ფორმულა", "არა"],
            ["ხელზე ასაღები", "დამტკიცებული ფორმულა", "არა"],
            ["შენიშვნა", "ხელით", "ბუღალტერი ღია თვეში"],
        ],
        [2100, 4200, 3060],
        font_size=8.7,
    )
    add_heading(doc, "19.2 ქცევა", 2)
    for item in [
        "გამომუშავების უჯრაზე დაჭერა ხსნის ამ თანამშრომლის მიმდინარე თვის ჟურნალის ჩანაწერებს.",
        "ღია თვეში ჟურნალის ცვლილება ავტომატურად აახლებს გამომუშავებას და საბოლოო თანხას.",
        "დახურულ თვეში ჩანს მხოლოდ snapshot; ცოცხალი journal query არ ცვლის ფინანსურ შედეგს.",
        "რედაქტირებადი უჯრები მკაფიოდ განსხვავდება გამოთვლილი უჯრებისგან.",
        "რეპორტის ყოველი ცვლილება ავტომატურად ინახება; ცალკე Save ღილაკი არ გამოიყენება.",
        "ცხრილის ქვედა ნაწილში ჩანს ყველა ფინანსური სვეტის ჯამი.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "20. დიალოგები და პროცესის ფორმები", 1)
    add_heading(doc, "20.1 „ახალი თვის შექმნა“", 2)
    add_table(
        doc,
        ["ველი/ინფორმაცია", "ქცევა"],
        [
            ["პერიოდი", "ირჩევა წელი და თვე; დუბლიკატი იბლოკება."],
            ["წინა პერიოდი", "სისტემა აჩვენებს წყარო რეპორტს და მის სტატუსს."],
            ["თანამშრომლების რაოდენობა", "აქტიურობის გადაკვეთის წესით გამოთვლილი preview."],
            ["ახალი თანამშრომლები", "ცალკე სია; ფიქსირებული/დაზღვევა/კვება ხელით ან Excel იმპორტით ივსება."],
            ["აღარ აქტიური თანამშრომლები", "ცალკე სია; წინა მონაცემები არ გადმოვა."],
            ["ღილაკი", "„შექმნა“ აქტიურდება მხოლოდ მაშინ, როცა წინა თვე დახურულია ან ეს პირველი თვეა."],
        ],
        [2600, 6760],
    )

    add_heading(doc, "20.2 „თვის დახურვა“", 2)
    add_table(
        doc,
        ["ბლოკი", "შინაარსი"],
        [
            ["ჯამები", "თანამშრომლები, გამომუშავება, ფიქსირებული, დაზღვევა, კვება, ბონუსი, ხელზე ასაღები."],
            ["შემოწმებები", "Pass/Fail სია თითოეულ დახურვის წესზე."],
            ["დადასტურება", "Checkbox: „ვადასტურებ, რომ მონაცემები გადამოწმებულია“."],
            ["შედეგი", "ატომური დახურვა და snapshot version-ის შექმნა."],
        ],
        [2600, 6760],
    )

    add_heading(doc, "20.3 „გახსნის მოთხოვნა“", 2)
    add_table(
        doc,
        ["ველი", "ვალიდაცია"],
        [
            ["პერიოდი", "Read-only, დახურული თვე."],
            ["ცვლილების ტიპი", "ფიქსირებული მნიშვნელობა: ჟურნალი და რეპორტი ერთად."],
            ["მიზეზი", "სავალდებულო, მინ. 10, მაქს. 2000 სიმბოლო."],
            ["სავარაუდო ჩანაწერები", "არასავალდებულო კონკრეტული თანამშრომელი/Journal ID."],
            ["დანართი", "სამომავლო; MVP-ში არა."],
        ],
        [2600, 6760],
    )

    add_heading(doc, "20.4 „მოთხოვნის დადასტურება/უარყოფა“", 2)
    for item in [
        "აჩვენებს მოთხოვნის ავტორს, მიზეზს, პერიოდს და მიზნობრივ მონაცემებს.",
        "დადასტურებისას სურვილისამებრ კომენტარი; უარყოფისას კომენტარი სავალდებულო.",
        "დადასტურებამდე სისტემა ხელახლა ამოწმებს, რომ თვე კვლავ დახურულია და სხვა აქტიური მოთხოვნა არ არსებობს.",
        "დამადასტურებელი არ შეიძლება იყოს მოთხოვნის ავტორი, თუნდაც მომხმარებელს რამდენიმე როლი ჰქონდეს.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "21. ეკრანი: თანამშრომლის ბარათი", 1)
    add_table(
        doc,
        ["სექცია", "ველები"],
        [
            ["პირადი ინფორმაცია", "სახელი, გვარი, პირადი ნომერი, ტელეფონი, ელფოსტა."],
            ["სისტემური როლი", "employee/accountant/admin/director/manager/specialist და აქტიურობა; operator სრულად ამოღებულია."],
            ["სამუშაო პერიოდები", "დაწყება, დასრულება, სტატუსი, შემქმნელი, ცვლილების დრო."],
            ["სახელფასო საწყისი", "პირველი თვის ფიქსირებული, დაზღვევა და კვება - სურვილისამებრ template მნიშვნელობები."],
            ["ისტორია", "წინა სამუშაო პერიოდები და აუდიტის ჩანაწერები."],
        ],
        [2600, 6760],
    )

    add_heading(doc, "22. ეკრანი: გახსნის მოთხოვნების რიგი", 1)
    add_table(
        doc,
        ["სვეტი", "აღწერა"],
        [
            ["პერიოდი", "დახურული თვე."],
            ["მოთხოვნის ავტორი", "ბუღალტერი."],
            ["მიზეზი", "მოკლე preview და სრული გახსნა."],
            ["ტიპი", "ჟურნალი და რეპორტი ერთად."],
            ["შექმნის დრო", "თბილისის დროის სარტყელი."],
            ["სტატუსი", "Pending/Approved/Rejected/Completed/Cancelled."],
            ["გადაწყვეტილება", "ადმინის ან დირექტორის მოქმედებები."],
        ],
        [2300, 7060],
    )

    add_heading(doc, "23. ეკრანი: აუდიტი და ვერსიები", 1)
    for item in [
        "ფილტრები: პერიოდი, თანამშრომელი, entity type, მოქმედება, მომხმარებელი, თარიღის დიაპაზონი.",
        "თითო update-ზე ჩანს ძველი და ახალი მნიშვნელობა გასაგები field label-ებით.",
        "თვის ვერსიების შედარება: Version 1 vs Version 2.",
        "გახსნის მოთხოვნის სრული ჯაჭვი: requester -> approver -> editor -> recloser.",
        "აუდიტის ჩანაწერი არ რედაქტირდება და არ იშლება აპლიკაციიდან.",
    ]:
        add_bullet(doc, item)
    add_heading(doc, "23.1 თანამშრომლის საკუთარი დახურული ანგარიში", 2)
    for item in [
        "ყველა თანამშრომელს აქვს employee როლი და სისტემაში შესვლის შესაძლებლობა.",
        "თანამშრომელი ხედავს მხოლოდ საკუთარ დახურულ თვეებს და სრულ დეტალს: სამუშაოებს, რაოდენობებს, ტარიფებს, ბონუსს, კვებას, დაზღვევას, დარიცხულ და ხელზე ასაღებ თანხებს.",
        "ღია თვის მონაცემი თანამშრომლისთვის არ ჩანს.",
        "თანამშრომელს PDF/Excel ჩამოტვირთვა და სხვა თანამშრომლის მონაცემებზე წვდომა არ აქვს.",
        "თვის დახურვისას თანამშრომელს ავტომატური შეტყობინება არ ეგზავნება.",
    ]:
        add_bullet(doc, item)

    add_part(doc, "IV. მონაცემთა მოდელი, API და უსაფრთხოება")

    add_heading(doc, "24. არსებული ტექნიკური გარემო", 1)
    add_text(
        doc,
        "სპეციფიკაცია მორგებულია მიმდინარე KamaraHouse რეპოზიტორიაზე. Frontend იყენებს React 19-ს, Vite 8-ს, React Router 7-სა და Supabase JS-ს. Backend არის Supabase/PostgreSQL Auth, RLS, migrations, RPC/Edge Functions და audit_logs.",
    )
    add_text(
        doc,
        "რეპოზიტორიაში უკვე არსებობს profiles, app_role, audit_logs, employee_employment_periods, pension_enrolled და თანამშრომლების მართვის გვერდი. ახალი მოდული უნდა დაემატოს არსებულ არქიტექტურაში, დუბლირებული auth/employee სისტემის შექმნის გარეშე.",
    )
    add_callout(
        doc,
        "არსებული სქემის სავალდებულო მიგრაცია",
        "მიმდინარე app_role-ში employee არ არსებობს და operator კვლავ არის. Payroll-ის დაწყებამდე უნდა დაემატოს employee, სრულად ამოიღოს operator და განახლდეს არსებული user role მონაცემები, auth trigger-ები, constants და RLS. employee_employment_periods უნდა გამკაცრდეს overlap-ის DB constraint-ითა და ინკლუზიური end_date წესით.",
        "warning",
    )

    add_heading(doc, "25. რეკომენდებული მონაცემთა მოდელი", 1)
    add_heading(doc, "25.1 ძირითადი ცხრილები", 2)
    add_table(
        doc,
        ["ცხრილი", "დანიშნულება", "ძირითადი ველები"],
        [
            ["employee_employment_periods", "თანამშრომლის აქტიურობა თარიღზე", "employee_id, start_date, end_date"],
            ["measurement_units", "საზომი ერთეულები და რაოდენობის სიზუსტე", "code, name, decimal_places 0..4, is_active"],
            ["work_types", "სამუშაოების ცნობარი", "id, name, unit_id, is_active"],
            ["work_tariffs", "ტარიფის დროითი ვერსიები", "work_type_id, rate, effective_from, effective_to"],
            ["daily_rate_types", "დღიური ტარიფების ცნობარი", "id, name, rate, effective_from, effective_to, is_active"],
            ["employee_individual_tariffs", "თანამშრომლის +ტარიფის ვერსიები", "employee_id, work_type_id/daily_rate_type_id, rate_delta, reason, effective dates"],
            ["payroll_journal_entries", "ყოველდღიური შესრულებული სამუშაო", "work_date, employee_id, order_id, work_type_id, quantity, snapshots, amount"],
            ["payroll_daily_subentries", "დღიური ტარიფის აღწერითი სამუშაოები", "journal_entry_id, work_type_id/manual_name, quantity, unit_snapshot"],
            ["payroll_months", "თვის სათაური და სტატუსი", "year, month, status, version, closed_by, closed_at"],
            ["payroll_month_lines", "ღია რეპორტის თანამშრომლის ხაზი", "employee_id, fixed, earned, insurance, meal, bonus, gross_accrued, net_cash"],
            ["payroll_policy_versions", "საშემოსავლო/საპენსიო პარამეტრები", "income_tax_rate, pension_rate, effective_month, changed_by"],
            ["payroll_report_versions", "დახურული რეპორტის ვერსიის სათაური", "payroll_month_id, version_number, totals, closed metadata"],
            ["payroll_report_line_snapshots", "დახურული ხაზების immutable snapshot", "version_id, employee data, component amounts"],
            ["payroll_reopen_requests", "გახსნის workflow", "month_id, requester, reason, status, approver, decision"],
            ["payroll_export_logs", "კონფიდენციალური ექსპორტის ჟურნალი", "month_id, format, draft_or_closed, exported_by, exported_at"],
            ["audit_logs", "ყველა ცვლილების ისტორია", "old_values, new_values, user_id, request linkage"],
        ],
        [2450, 3000, 3910],
        font_size=8.2,
    )

    add_heading(doc, "25.2 payroll_journal_entries", 2)
    add_table(
        doc,
        ["ველი", "PostgreSQL ტიპი", "Constraint/ინდექსი"],
        [
            ["id", "uuid", "PK, gen_random_uuid()"],
            ["work_date", "date", "NOT NULL; index"],
            ["employee_id", "uuid", "FK profiles; composite index with work_date"],
            ["order_id", "uuid", "Nullable FK orders"],
            ["work_type_id", "uuid", "FK work_types"],
            ["quantity", "numeric(14,4)", "> 0"],
            ["unit_snapshot", "text/enum", "NOT NULL"],
            ["tariff_id", "uuid", "FK work_tariffs"],
            ["tariff_rate_snapshot", "numeric(14,4)", ">= 0"],
            ["individual_rate_snapshot", "numeric(14,4)", "default 0; უარყოფითი დასაშვებია, თუ საბოლოო ტარიფი > 0"],
            ["amount", "numeric(14,2)", "DB-calculated"],
            ["amount_override", "numeric(14,2)", "nullable; reason required; final amount >= 0"],
            ["entry_kind", "enum", "WORK ან DAILY"],
            ["note", "text", "max length enforced"],
            ["reopen_request_id", "uuid", "required when closed month was reopened"],
            ["created_by/updated_by", "uuid", "auth.uid()"],
            ["created_at/updated_at/deleted_at", "timestamptz", "audit and soft delete"],
        ],
        [2500, 2200, 4660],
        font_size=8.2,
    )

    add_heading(doc, "25.3 payroll_months და ხაზები", 2)
    add_table(
        doc,
        ["ობიექტი", "სავალდებულო წესები"],
        [
            ["payroll_months", "UNIQUE(year, month); month 1..12; status enum; lock_version ოპტიმისტური კონკურენციისთვის."],
            ["payroll_month_lines", "UNIQUE(payroll_month_id, employee_id); bonus შეიძლება უარყოფითი იყოს მიზეზით; net_cash >= 0."],
            ["earned_amount", "ღია თვეში view/RPC-ით დათვლილი; დახურვისას snapshot-ში კოპირებული."],
            ["source_previous_line_id", "ფიქსირებული/დაზღვევის/კვების გადატანის წყაროს traceability."],
            ["manual field metadata", "last_edited_by და last_edited_at ან audit_logs-ის სავალდებულო trigger."],
        ],
        [2700, 6660],
    )

    add_heading(doc, "26. მონაცემთა ბაზის სავალდებულო წესები", 1)
    db_rules = [
        "Journal insert/update ამოწმებს თანამშრომლის აქტიურობას work_date-ზე.",
        "Journal insert/update ამოწმებს, რომ შესაბამისი payroll_month CLOSED ან REOPEN_REQUESTED არ არის.",
        "REOPENED თვეში journal/report update ნებადართულია accountant/admin/director-ისთვის და მოქმედ approved request-თან კავშირით.",
        "Journal amount გამოითვლება DB-ში და client-ის გამოგზავნილი amount არ არის სანდო წყარო.",
        "ერთი employee+work_date+work_type ჩვეულებრივი ჩანაწერი უნიკალურია; სხვადასხვა work_type იმავე დღეს დაშვებულია.",
        "ერთი employee+work_date დღიური ჩანაწერი უნიკალურია და იმავე თარიღის სხვა ანაზღაურებად ჩანაწერებს გამორიცხავს.",
        "დღიურ ჩანაწერს მინიმუმ ერთი payroll_daily_subentry უნდა ჰქონდეს; ქვე-ჩანაწერი თანხაში არ მონაწილეობს.",
        "work_tariffs და employee_individual_tariffs-ის მოქმედი პერიოდები ერთსა და იმავე გასაღებზე არ უნდა გადაიკვეთოს.",
        "measurement_units.decimal_places განსაზღვრავს quantity scale-ს; quantity ყოველთვის > 0.",
        "Payroll close არის ერთ transaction-ში შესრულებული RPC.",
        "Close/reclose RPC იღებს idempotency_key-ს; იგივე key-ის განმეორებით გამოძახება აბრუნებს უკვე დასრულებულ შედეგს.",
        "ერთი თვე შეიძლება დაიხუროს მხოლოდ ერთხელ თითო version_number-ზე.",
        "ერთი თვის ერთი აქტიური reopen request - partial unique index.",
        "ერთი თანამშრომლის employment periods ერთმანეთს არ ფარავს - DB exclusion constraint; end_date >= start_date და საზღვრები ინკლუზიურია.",
        "employee_employment_periods-ზე პირდაპირი DML არ უნდა აუვლიდეს DB validation-ს.",
        "Delete ფინანსურ ცხრილებზე არის soft delete მხოლოდ ღია ან REOPENED თვეში.",
        "ყველა თანხა ინახება NUMERIC ტიპით; float/double precision დაუშვებელია.",
    ]
    for item in db_rules:
        add_bullet(doc, item)

    add_heading(doc, "27. RPC/API კონტრაქტები", 1)
    add_table(
        doc,
        ["RPC/Endpoint", "Caller", "დანიშნულება"],
        [
            ["create_payroll_month(year, month)", "accountant/admin/director", "ქმნის თვეს, ავტომატურად ამატებს ყველა აქტიურ თანამშრომელს, კოპირებს fixed/insurance/meal-ს და bonus-ს აყენებს 0-ზე."],
            ["upsert_payroll_journal_entry(payload)", "accountant/admin/director", "ამოწმებს აქტიურობას, პერიოდს, დუბლიკატს, ტარიფებს და ითვლის თანხას."],
            ["upsert_payroll_daily_entry(payload, subentries)", "accountant/admin/director", "ინახავს 1 დღიან ჩანაწერს და მინიმუმ ერთ აღწერით ქვე-ჩანაწერს."],
            ["get_payroll_month_report(month_id)", "authorized viewer", "აბრუნებს ხაზებს, ლაივ earned-ს და validation flags-ს."],
            ["autosave_payroll_manual_value(payload)", "accountant/admin/director", "ავტომატურად ინახავს fixed, insurance, meal, bonus და note ცვლილებას optimistic lock-ით."],
            ["validate_payroll_month(month_id)", "accountant/admin/director", "აბრუნებს დახურვის blocking checks-ს; ცარიელი თანხა განიხილება 0-ად."],
            ["close_payroll_month(month_id, expected_lock_version, idempotency_key)", "accountant/admin/director", "ქმნის snapshot-ს და კეტავს თვეს."],
            ["request_payroll_reopen(month_id, reason)", "accountant", "ქმნის ჟურნალისა და რეპორტის ერთობლივ pending მოთხოვნას."],
            ["decide_payroll_reopen(request_id, decision, comment)", "admin/director", "ადასტურებს ან უარყოფს მოთხოვნას."],
            ["reclose_payroll_month(month_id, request_id, idempotency_key)", "accountant/admin/director", "ქმნის ახალ ვერსიას, ასრულებს მოთხოვნას და აახლებს ღია მომდევნო თვის carry-forward ველებს."],
            ["import_payroll_month_preview(file)", "accountant/admin/director", "აბრუნებს გადაწერის preview-ს; შეცდომისას არაფერს წერს."],
            ["commit_payroll_month_import(import_id)", "accountant/admin/director", "დადასტურების შემდეგ ატომურად გადაწერს ღია თვის შესაბამის მონაცემებს."],
            ["compare_payroll_versions(month_id, a, b)", "management/accountant", "აბრუნებს ცვლილებების diff-ს."],
        ],
        [3400, 1800, 4160],
        font_size=8.0,
    )

    add_heading(doc, "28. უსაფრთხოება და RLS", 1)
    add_heading(doc, "28.1 პრინციპები", 2)
    for item in [
        "Frontend role check არის UX, არა უსაფრთხოების საზღვარი.",
        "ყველა ფინანსურ ცხრილზე RLS ჩართულია.",
        "დახურვა/გახსნა/update წესები სრულდება RPC-ში და DB constraint-ებში.",
        "პირადი ნომერი ჩანს მხოლოდ უფლებამოსილ როლებს.",
        "manager-სა და warehouse_manager-ს სახელფასო მონაცემებზე წვდომა არ აქვთ.",
        "employee ხედავს მხოლოდ საკუთარ CLOSED snapshot-ს და ვერ ხედავს ღია თვეს.",
        "operator როლი სრულად იშლება enum-იდან, UI-დან, auth trigger-იდან და არსებული მინიჭებებიდან მიგრაციის გზით.",
        "სრული პირადი ნომერი ჩანს accountant/admin/director-ის ეკრანსა და ექსპორტში; ყველა ექსპორტი audit-ში იწერება.",
        "audit_logs insert ხდება trigger-ით; ჩვეულებრივ მომხმარებელს update/delete grant არ აქვს.",
        "SECURITY DEFINER ფუნქციები იყენებს ფიქსირებულ search_path-ს და შიგნით ამოწმებს როლს.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "28.2 კონკურენტული ცვლილებები", 2)
    add_text(
        doc,
        "payroll_months და რეპორტის ხაზები უნდა იყენებდეს optimistic locking-ს. Update შეიცავს expected lock_version-ს; mismatch-ის შემთხვევაში მომხმარებელს ეცნობება, რომ მონაცემი სხვამ შეცვალა.",
    )

    add_heading(doc, "29. აუდიტი და ვერსიონირება", 1)
    add_table(
        doc,
        ["მოვლენა", "აუცილებელი audit მონაცემი"],
        [
            ["ჟურნალის შექმნა/ცვლილება/წაშლა", "ავტორი, დრო, old/new, მიზეზი თუ delete, reopen_request_id თუ შესაბამისია."],
            ["რეპორტის ხელით ველი", "თანამშრომელი, კომპონენტი, old/new, ავტორი, დრო."],
            ["თვის დახურვა", "ვერსია, ჯამები, checks შედეგი, დახურვის ავტორი."],
            ["გახსნის მოთხოვნა", "ავტორი, მიზეზი, ტიპი, დრო."],
            ["გადაწყვეტილება", "დამადასტურებელი, approve/reject, კომენტარი, დრო."],
            ["ხელახალი დახურვა", "ახალი ვერსია, წინა ვერსიასთან diff, request_id."],
            ["სამუშაო პერიოდის ცვლილება", "ძველი/ახალი თარიღები და კონფლიქტების შემოწმების შედეგი."],
            ["თანხის ხელით override", "საწყისი თანხა, ახალი თანხა, სავალდებულო მიზეზი, ავტორი და დრო."],
            ["უარყოფითი bonus/ინდივიდუალური ტარიფი", "მნიშვნელობა, სავალდებულო მიზეზი, ავტორი და დრო."],
            ["PDF/Excel ექსპორტი", "ავტორი, დრო, თვე, ფორმატი და DRAFT/CLOSED სტატუსი."],
        ],
        [2800, 6560],
    )

    add_heading(doc, "30. ფინანსური გამოთვლების არქიტექტურა", 1)
    add_text(
        doc,
        "ფინანსური ფორმულა უნდა იყოს ცენტრალიზებული და ვერსირებული. React კომპონენტებში სხვადასხვა ფორმულის გამეორება დაუშვებელია.",
    )
    add_callout(
        doc,
        "დამტკიცებული ფორმულები",
        "tax_factor = 0.80; pension_factor = 0.98 თუ pension_enrolled = true, სხვა შემთხვევაში 1.00. დაზღვევა და კვება კომპანიის მიერ გადახდილი net benefit-ებია და დარიცხულ ხელფასში gross-up-ით შედის, მაგრამ ხელზე ასაღებ თანხაში აღარ ემატება.",
        "success",
    )
    add_table(
        doc,
        ["მოთხოვნა", "რეალიზაცია"],
        [
            ["ერთიანი ფორმულა", "PostgreSQL function ან versioned payroll policy."],
            ["ფორმულის ვერსია", "დახურულ snapshot-ში ინახება policy_version."],
            ["Benefit gross-up", "insurance_gross = ROUND(insurance_net / 0.80 / pension_factor, 2); meal_gross ანალოგიურად."],
            ["დარიცხული ხელფასი", "gross_accrued = fixed + earned + bonus + insurance_gross + meal_gross."],
            ["ხელზე ასაღები", "net_cash = ROUND(fixed × 0.80 × pension_factor,2) + ROUND(earned × 0.80 × pension_factor,2) + ROUND(bonus × 0.80 × pension_factor,2)."],
            ["დამრგვალება", "თითო კომპონენტი ცალ-ცალკე მრგვალდება 0.01-მდე და შემდეგ იკრიბება."],
            ["ნაწილობრივი თვე", "prorated_fixed = fixed × inclusive_employed_calendar_days / calendar_days_in_month; benefit-ები სრულად რჩება."],
            ["უარყოფითი ბონუსი", "დასაშვებია მხოლოდ მიზეზით; net_cash შეიძლება იყოს 0, მაგრამ არა უარყოფითი."],
            ["ცვლილება მომავალში", "საგადასახადო policy ინახება effective_month-ით; თვის შიგნით შეცვლილი პროცენტი მოქმედებს მთელ იმ თვეზე."],
            ["ძველი თვე", "არ გადაიანგარიშება ახალი პოლიტიკით."],
        ],
        [2700, 6660],
    )
    add_text(
        doc,
        "საწყისი პარამეტრებია საშემოსავლო 20% და საპენსიო 2%. მათ შეცვლა შეუძლია მხოლოდ ადმინისტრატორს ან დირექტორს. საპენსიო სტატუსი იკითხება თანამშრომლის არსებულ insured employee სიაში მითითებული „დიახ/არა“ მნიშვნელობიდან და დახურვისას snapshot-ად ინახება.",
    )

    add_part(doc, "V. მიგრაცია, ტესტირება და Acceptance Criteria")

    add_heading(doc, "31. Excel-დან მონაცემთა მიგრაცია", 1)
    add_heading(doc, "31.1 იმპორტის ეტაპები", 2)
    for step in [
        "Excel-ის უცვლელი ასლის არქივირება და hash-ის შენახვა.",
        "თანამშრომლების სახელებისა და პირადი ნომრების ნორმალიზაცია.",
        "სამუშაოების აღწერების mapping ახალ work_types ცნობართან.",
        "ტარიფების ისტორიული ვერსიების განსაზღვრა თარიღების მიხედვით.",
        "ჟურნალის თითო ხაზის იმპორტი საკუთარი UUID-ით; Excel-ის ხელოვნური CODE არ გამოიყენება primary key-ად.",
        "დაკარგული წელი/თვე მიიღება თარიღიდან მხოლოდ დადასტურებული წესით.",
        "დაკარგული/ხელით შეცვლილი თანხები იტვირთება exception report-ში და არ სწორდება ჩუმად.",
        "თანამშრომელი+თვე ჯამების reconciliation Excel-სა და სისტემას შორის.",
        "იმპორტამდე ჩანს ყველა გადასაწერი ცვლილების preview და საჭიროა მომხმარებლის დადასტურება.",
        "იმპორტი ღია თვის არსებულ მონაცემებს გადაწერს; ერთი შეცდომიანი მწკრივიც მთლიან ოპერაციას ატომურად აჩერებს.",
        "ბუღალტრის sign-off და მხოლოდ შემდეგ production cutover.",
    ]:
        add_number(doc, step)

    add_heading(doc, "31.2 მიგრაციის გამონაკლისების ანგარიში", 2)
    add_table(
        doc,
        ["კატეგორია", "ქცევა"],
        [
            ["დუბლირებული Excel CODE", "ყველა ხაზი ცალკე UUID-ით; დუბლიკატი მხოლოდ warning metadata-ში."],
            ["დაკარგული Q თანხა", "სავარაუდო თანხა ცალკე სვეტში; ბუღალტრის დადასტურებამდე არ ჩაითვალოს ოფიციალურად."],
            ["დაკარგული წელი/თვე", "თარიღიდან აღდგენა და exception log."],
            ["ხელით ჩაწერილი ძველი ტარიფი", "ინახება snapshot-ად; მიმდინარე ცნობარი არ გადააწერს."],
            ["უცნობი თანამშრომელი", "მთლიანი იმპორტი იბლოკება mapping-ის გარეშე; ნაწილობრივი ჩაწერა არ ხდება."],
            ["უცნობი სამუშაო", "იქმნება mapping task; ავტომატური fuzzy match საბოლოო გადაწყვეტილება არ არის."],
        ],
        [2900, 6460],
    )

    add_heading(doc, "32. Acceptance Criteria", 1)
    criteria = [
        ["AC-01", "ახალი თვე", "ყველა აქტიური თანამშრომელი ავტომატურად ემატება; fixed/insurance/meal კოპირდება, bonus = 0 და earned = 0."],
        ["AC-02", "ლაივ გამომუშავება", "ღია თვეში Journal entry-ის დამატების შემდეგ შესაბამის თანამშრომელზე earned ავტომატურად იცვლება."],
        ["AC-03", "აქტიურობა", "02.06.2026 გათავისუფლებული თანამშრომელი 02.06.2026-ის journal select-ში ჩანს, 03.06.2026-ში აღარ ჩანს."],
        ["AC-04", "თვეში მოხვედრა", "იგივე თანამშრომელი ივნისის რეპორტში არის, ივლისის რეპორტში არა."],
        ["AC-05", "დახურვა", "Close-ის შემდეგ report და იმ თვის journal insert/update/delete იბლოკება."],
        ["AC-06", "გახსნის მოთხოვნა", "Accountant-ის მოთხოვნის გარეშე admin/director ვერ გახსნის პერიოდს პირდაპირ."],
        ["AC-07", "დადასტურება", "Approved request-ის შემდეგ ნებისმიერ accountant-ს, admin-ს ან director-ს შეუძლია ჟურნალისა და რეპორტის შეცვლა."],
        ["AC-08", "ხელახალი დახურვა", "იქმნება Version 2; Version 1 უცვლელი და ხელმისაწვდომია შედარებისთვის."],
        ["AC-09", "ტარიფის snapshot", "ტარიფის ახალი ფასი ძველ journal entry-ს არ ცვლის."],
        ["AC-10", "DB დაცვა", "API-ის პირდაპირი გამოძახებით დახურული თვის შეცვლა უარყოფილია RLS/RPC-ით."],
        ["AC-11", "აუდიტი", "ყველა ფინანსურ ცვლილებაზე ჩანს old/new, actor, timestamp და მიზეზი/request."],
        ["AC-12", "მიგრაცია", "იმპორტის ჯამების მაქსიმალური სხვაობაა 0.01 ₾; შეცდომიანი მწკრივისას არაფერი ჩაიწერება."],
        ["AC-13", "დღიური ტარიფი", "ერთი დღიური ჩანაწერი ითვლის მხოლოდ daily+individual თანხას, მოითხოვს ქვე-ჩანაწერს და ბლოკავს იმავე დღის სხვა paid entry-ს."],
        ["AC-14", "ინდივიდუალური ტარიფი", "ახალი +ტარიფი effective date-დან ანაცვლებს ძველს; ძველი journal snapshot უცვლელია."],
        ["AC-15", "თანამშრომლის ხედვა", "employee ხედავს მხოლოდ საკუთარ CLOSED დეტალს და ვერ ახორციელებს ექსპორტს."],
        ["AC-16", "ფორმულა", "პენსიის დიახ/არა მიხედვით gross-up და net_cash ზუსტად ემთხვევა თავი 30-ის ფორმულებს, თითო კომპონენტის 0.01-მდე დამრგვალებით."],
    ]
    add_table(doc, ["ID", "სცენარი", "მოსალოდნელი შედეგი"], criteria, [1000, 2200, 6160], font_size=8.4)

    add_heading(doc, "33. საკვანძო ტესტ-სცენარები", 1)
    scenarios = [
        ["T-01", "თანამშრომელი დაინიშნა 15 ივნისს", "ჟურნალში არ ჩანს 14 ივნისს; ჩანს 15 ივნისს; შედის ივნისის რეპორტში."],
        ["T-02", "თანამშრომელი წავიდა 2 ივნისს", "ჩანს 1 და 2 ივნისს; არ ჩანს 3 ივნისს; ივნისში შედის, ივლისში არა."],
        ["T-03", "ტარიფი შეიცვალა 10 ივნისს", "9 ივნისის ჩანაწერი ძველი ტარიფით, 10 ივნისის ახალი ტარიფით."],
        ["T-04", "წინა თვე Draft-ია", "შემდეგი თვის ავტომატური შექმნა იბლოკება."],
        ["T-05", "თვე დაიხურა", "ყველა ცვლილების მცდელობა DB-დანაც უარყოფილია."],
        ["T-06", "გახსნა უარყოფილია", "თვე რჩება Closed; კომენტარი ისტორიაშია."],
        ["T-07", "გახსნა დადასტურდა", "Accountant ცვლის ჩანაწერს; earned და net ახლდება; reclose ქმნის ახალ ვერსიას."],
        ["T-08", "ორი მომხმარებელი ერთ ხაზს ცვლის", "მეორე update იღებს concurrency conflict-ს."],
        ["T-09", "Employment end date უკან გადაწიეს", "სისტემა ბლოკავს, თუ საზღვარს გარეთ ჩანაწერები რჩება."],
        ["T-10", "Journal entry წაიშალა reopened თვეში", "მიზეზი და request_id აუდიტში ინახება; რეპორტის earned მცირდება."],
        ["T-11", "ერთი სამუშაო ორჯერ იმავე დღეს", "მეორე ჩანაწერი იბლოკება; არსებული რაოდენობა უნდა შეიცვალოს."],
        ["T-12", "დღიური ჩანაწერი ქვე-ჩანაწერის გარეშე", "შენახვა იბლოკება; მინიმუმ ერთი აღწერითი სამუშაოა საჭირო."],
        ["T-13", "უარყოფითი ბონუსი", "მიზეზის გარეშე იბლოკება; მიზეზითაც იბლოკება, თუ net_cash < 0."],
        ["T-14", "ივნისი reclose, ივლისი ღიაა", "ივლისის fixed/insurance/meal ავტომატურად გადაიწერება; bonus და earned უცვლელია."],
        ["T-15", "ივნისი reclose, ივლისი დახურულია", "ივლისის snapshot უცვლელი რჩება."],
        ["T-16", "Excel-ში ერთი არასწორი მწკრივი", "preview აჩვენებს შეცდომას და არც ერთი მწკრივი არ ჩაიწერება."],
    ]
    add_table(doc, ["ID", "პირობა", "მოსალოდნელი შედეგი"], scenarios, [1000, 3000, 5360], font_size=8.2)

    add_heading(doc, "34. არაფუნქციური მოთხოვნები", 1)
    add_table(
        doc,
        ["კატეგორია", "მოთხოვნა"],
        [
            ["Performance", "Journal list server-side pagination; ინდექსირებული employee/date/month queries; სრული ცხრილების client-side load დაუშვებელია."],
            ["Reliability", "Close/reopen transaction-ები idempotent და retry-safe უნდა იყოს."],
            ["Timezone", "UI და audit timestamps - Asia/Tbilisi; ფინანსური პერიოდი date-ზეა, არა UTC timestamp-ზე."],
            ["Accessibility", "ფორმები კლავიატურით მართვადი; labels, focus states, error summary."],
            ["Localization", "ქართული UI; კოდებში სტაბილური ინგლისური enum მნიშვნელობები."],
            ["Export", "ღია თვეზე PDF/Excel DRAFT ნიშნით, დახურულზე snapshot-იდან; ავტორი, დრო, თვე, ფორმატი და სტატუსი ინახება."],
            ["Observability", "RPC შეცდომების structured logging; reopen/close failure alert."],
            ["Backup", "Supabase backup პოლიტიკა და დახურული ვერსიების აღდგენის ტესტი."],
            ["Privacy", "პირადი ნომრის masking არასაჭირო როლებისთვის და ექსპორტის კონტროლი."],
        ],
        [2200, 7160],
    )

    add_part(doc, "VI. დეველოპმენტის გეგმა და დამტკიცებული გადაწყვეტილებები")

    add_heading(doc, "35. რეკომენდებული განვითარების ეტაპები", 1)
    add_table(
        doc,
        ["ეტაპი", "მიწოდება", "გასასვლელი კრიტერიუმი"],
        [
            ["0. დამტკიცებული წესების ტექნიკური გადატანა", "ფორმულა, როლები, DB constraints და migration plan", "თავი 37-ის ყველა წესი ასახულია schema/RPC ტესტებში."],
            ["1. მონაცემთა ბაზის ბირთვი", "Enums, tables, constraints, indexes, RLS, audit triggers", "DB tests ამტკიცებს lock/role წესებს."],
            ["2. თანამშრომელი და ტარიფები", "Employment validation, effective tariffs", "თარიღზე არჩევის ტესტები გადის."],
            ["3. სახელფასო ჟურნალი", "Journal UI + RPC + filters + breakdown", "Amount და closed-month დაცვა გადის."],
            ["4. თვის რეპორტი", "Create month, carry-forward, live earned, manual fields", "AC-01..AC-04 გადის."],
            ["5. დახურვა და გახსნა", "Snapshots, approval queue, reclose/version compare", "AC-05..AC-11 გადის."],
            ["6. მიგრაცია და ექსპორტი", "Excel import, reconciliation, PDF/Excel", "ბუღალტრის sign-off."],
            ["7. Production hardening", "Load test, backup test, monitoring, documentation", "Release checklist დასრულებულია."],
        ],
        [1900, 3900, 3560],
        font_size=8.2,
    )

    add_heading(doc, "36. დეველოპერისთვის სამუშაო პაკეტები", 1)
    add_table(
        doc,
        ["Epic", "ძირითადი დავალებები"],
        [
            ["PAY-01 Schema", "Migrations, enums, constraints, indexes, seed/reference data."],
            ["PAY-02 Security", "RLS matrix, RPC role checks, personal data masking."],
            ["PAY-03 Journal", "List, form, active employee query, tariff snapshot, amount calculation."],
            ["PAY-04 Month setup", "Eligible employee query, carry-forward, new hire handling."],
            ["PAY-05 Report", "Editable components, live earned aggregation, totals, breakdown."],
            ["PAY-06 Close", "Validation engine, snapshot/version, journal lock."],
            ["PAY-07 Reopen", "Request/approval/reject/reopened editing/reclose."],
            ["PAY-08 Audit", "Human-readable diffs, version comparison, exports."],
            ["PAY-09 Migration", "Excel parser, mapping, exception report, reconciliation."],
            ["PAY-10 QA", "Unit, DB integration, RLS, E2E, migration and regression tests."],
        ],
        [2200, 7160],
    )

    add_heading(doc, "37. დამტკიცებული ბიზნეს და ფინანსური გადაწყვეტილებები", 1)
    add_callout(
        doc,
        "საბოლოო და პრიორიტეტული წესები",
        "ეს თავი ასახავს 2026 წლის 7 ივნისს პროდუქტის მფლობელთან დაზუსტებულ გადაწყვეტილებებს. დოკუმენტის სხვა ნაწილთან წინააღმდეგობის შემთხვევაში გამოიყენება ამ თავის წესი.",
        "success",
    )
    add_heading(doc, "37.1 ფინანსური კომპონენტები", 2)
    add_table(
        doc,
        ["საკითხი", "დამტკიცებული წესი"],
        [
            ["ფიქსირებული და გამომუშავება", "ორივე ცალკე კომპონენტია და ყოველთვის ემატება."],
            ["დაზღვევა და კვება", "კომპანია იხდის; დარიცხულ ხელფასში net benefit-ის gross-up-ით შედის, ხელზე ასაღებ თანხაში არ შედის."],
            ["საშემოსავლო/საპენსიო", "საწყისი განაკვეთებია 20% და 2%; თარიღობრივი პარამეტრებია და შეცვლა მხოლოდ admin/director-ს შეუძლია."],
            ["საპენსიო წყარო", "თანამშრომლის არსებულ დაზღვეულთა სიაში მითითებული „დიახ/არა“; დახურვისას snapshot."],
            ["ბონუსი", "Gross თანხაა; ახალ თვეში 0. უარყოფითი დასაშვებია მხოლოდ განმარტებით და net_cash ვერ გახდება უარყოფითი."],
            ["დამრგვალება", "თითო კომპონენტი ცალკე მრგვალდება 0.01-მდე და შემდეგ იკრიბება."],
            ["ცარიელი ფინანსური ველი", "გაფრთხილების გარეშე განიხილება 0-ად."],
        ],
        [2700, 6660],
        font_size=8.6,
    )

    add_heading(doc, "37.2 თვის შექმნა და ნაწილობრივი თვე", 2)
    for item in [
        "შემდეგი თვის შექმნა იბლოკება, სანამ წინა თვე CLOSED არ არის.",
        "ახალი თვის შექმნისას ყველა აქტიური თანამშრომელი ავტომატურად ემატება და ვერ იშლება, თუნდაც მისი თანხა 0 იყოს.",
        "წინა დახურული თვიდან კოპირდება fixed/insurance/meal; earned = 0 და bonus = 0.",
        "პირველ თვეში ან ახალ თანამშრომელზე fixed/insurance/meal ივსება ხელით ან Excel იმპორტით.",
        "თვის შუაში დაწყების ან დასრულებისას fixed კალენდარული დღეების პროპორციით ითვლება; დაწყებისა და დასრულების დღეები ორივე ითვლება.",
        "ნაწილობრივ თვეში insurance და meal სრულად რჩება.",
        "თუ ჟურნალის ჩანაწერი არ არსებობს, earned = 0; სხვა კომპონენტები ჩვეულებრივი წესით ითვლება.",
        "ღია თვის ყველა ხელით ცვლილება autosave-ით ინახება; Save ღილაკი არ არსებობს.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "37.3 ჟურნალი, საერთო და ინდივიდუალური ტარიფები", 2)
    for item in [
        "ჩვეულებრივ სამუშაოზე თანხაა quantity × (საერთო ტარიფი + ინდივიდუალური ტარიფი).",
        "ტარიფები სამუშაოს თარიღის მიხედვით მოქმედებს; ახალი ვერსია ძველ ჩანაწერს არ ცვლის.",
        "ინდივიდუალური ტარიფები ცალკე ცნობარია employee + work/daily-rate type + delta + effective date პრინციპით.",
        "უარყოფითი individual delta საჭიროებს მიზეზს; საბოლოო ერთეულის ფასი ყოველთვის 0-ზე მეტია.",
        "ერთ თანამშრომელზე, თარიღსა და სამუშაოზე მხოლოდ ერთი ჩანაწერია; სხვა სამუშაოები იმავე დღეს დაშვებულია.",
        "დღიური ტარიფის ჩანაწერი არის 1 დღე, ერთ თარიღზე მხოლოდ ერთი და იმავე დღის სხვა paid work-ს ბლოკავს.",
        "დღიურ ჩანაწერს სავალდებულოდ აქვს მინიმუმ ერთი აღწერითი ქვე-ჩანაწერი; ქვე-ჩანაწერები ანაზღაურებაში აღარ მონაწილეობს.",
        "ხელით გამოთვლილი amount override დასაშვებია მიზეზით და audit old/new ჩანაწერით.",
        "Journal delete არის soft delete; ისტორია არ იშლება.",
        "რაოდენობა ყოველთვის 0-ზე მეტია; მომავალი თარიღი აკრძალულია, ღია ან REOPENED თვის დღევანდელი/წარსული თარიღი დაშვებულია.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "37.4 Reopen, snapshot და მომდევნო თვე", 2)
    for item in [
        "Reopen მოთხოვნას ქმნის accountant, მიზეზით; approve/reject შეუძლია admin-ს ან director-ს.",
        "დამტკიცებული Reopen ყოველთვის ერთად ხსნის ჟურნალსა და რეპორტს.",
        "ცვლილება შეუძლია ნებისმიერ accountant/admin/director-ს და დროის ავტომატური ლიმიტი არ არსებობს.",
        "Reclose ქმნის ახალ immutable snapshot ვერსიას; წინა ვერსია უცვლელი რჩება.",
        "Reclose-ის შემაჯამებელი კომენტარი სავალდებულო არ არის, რადგან ყველა ცვლილება audit-ში ცალკე იწერება.",
        "თუ მომდევნო თვე ღიაა, წყარო თვის reclose ავტომატურად გადაწერს მის fixed/insurance/meal მნიშვნელობებს, ხელით ცვლილების მიუხედავად.",
        "თუ მომდევნო თვე უკვე დახურულია, მისი snapshot უცვლელი რჩება.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "37.5 როლები და კონფიდენციალურობა", 2)
    for item in [
        "operator როლი სრულად იშლება სისტემიდან; საჭიროა enum/user-role/auth-trigger/UI მიგრაცია.",
        "ყველა თანამშრომელს აქვს employee როლი და ხედავს მხოლოდ საკუთარ სრულ CLOSED ანგარიშს.",
        "employee ვერ ხედავს ღია თვეს, ვერ ახორციელებს ექსპორტს და დახურვის შეტყობინებას არ იღებს.",
        "manager და warehouse_manager Payroll მონაცემებს ვერ ხედავენ.",
        "accountant/admin/director მართავენ ტარიფებს, ფინანსურ ველებსა და ექსპორტს; Close შეუძლია სამივე როლს.",
        "ექსპორტში accountant/admin/director ხედავს სრულ პირად ნომერს; ექსპორტის ავტორი, დრო, თვე, ფორმატი და სტატუსი audit-ში ინახება.",
        "ღია თვის PDF/Excel ექსპორტი დაშვებულია მკაფიო DRAFT ნიშნით; CLOSED ექსპორტი snapshot-იდან იქმნება.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "37.6 Excel იმპორტი", 2)
    for item in [
        "პირველი თვის შევსება შეიძლება როგორც ხელით, ისე Excel-იდან.",
        "იმპორტი არსებულ ღია-თვის მონაცემებს გადაწერს, მაგრამ მხოლოდ ცვლილებების preview-სა და მომხმარებლის დადასტურების შემდეგ.",
        "ერთი არასწორი ან უცნობი მწკრივიც მთლიან იმპორტს აჩერებს; ნაწილობრივი commit დაუშვებელია.",
        "Excel-სა და სისტემას შორის დასაშვები მაქსიმალური სხვაობაა 0.01 ₾.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "38. Definition of Done", 1)
    for item in [
        "ყველა acceptance criterion ავტომატურად ან დოკუმენტირებული manual QA-ით გავლილია.",
        "RLS და RPC permission tests მოიცავს ყველა როლს და პირდაპირ API მცდელობებს.",
        "დახურვა/გახსნა/ხელახალი დახურვა დატესტილია concurrency შემთხვევებით.",
        "Excel migration reconciliation დამტკიცებულია ბუღალტრის მიერ.",
        "დახურული snapshot-ის PDF/Excel ექსპორტი ემთხვევა ეკრანზე ნაჩვენებ ჯამებს.",
        "Audit trail აჩვენებს სრულ old/new ისტორიას და version diff-ს.",
        "Production backup/restore პროცედურა გამოცდილია.",
        "ტექნიკური README, DB diagram, RPC contracts და მომხმარებლის მოკლე ინსტრუქცია განახლებულია.",
        "არ არსებობს ღია Critical/High severity დეფექტი.",
    ]:
        add_bullet(doc, item)

    add_heading(doc, "39. დეველოპმენტის handoff checklist", 1)
    checklist_rows = [
        ["ბიზნეს წესები", "პროდუქტის მფლობელი", "თავი 2 და 37 დამტკიცებულია"],
        ["ფინანსური ფორმულა", "ბუღალტერი", "კომპონენტების ნიშნები და დამრგვალება დამტკიცებულია"],
        ["UX", "პროდუქტის მფლობელი", "ეკრანები 16-23 შეთანხმებულია"],
        ["DB", "Backend developer", "Schema/RLS/RPC design review დასრულებულია"],
        ["მიგრაცია", "ბუღალტერი + developer", "Mapping და exception handling დამტკიცებულია"],
        ["QA", "QA/Product", "AC და test scenarios შეტანილია test plan-ში"],
        ["Release", "Admin/Director", "Pilot month და rollback plan დამტკიცებულია"],
    ]
    add_table(doc, ["არტეფაქტი", "პასუხისმგებელი", "მზადყოფნის ნიშანი"], checklist_rows, [2500, 2200, 4660])

    add_heading(doc, "დანართი A. ფორმულებისა და წესების მოკლე ცნობარი", 1)
    add_table(
        doc,
        ["წესი", "გამოსახულება"],
        [
            ["თანამშრომელი აქტიურია თარიღზე", "start_date ≤ work_date AND (end_date IS NULL OR work_date ≤ end_date)"],
            ["თანამშრომელი შედის თვეში", "start_date ≤ month_end AND (end_date IS NULL OR end_date ≥ month_start)"],
            ["ჟურნალის თანხა", "ROUND(quantity × (tariff_rate_snapshot + individual_rate), 2)"],
            ["გამომუშავება", "SUM(active journal amount WHERE employee_id = X AND work_date in month)"],
            ["Benefit gross-up", "ROUND(net_benefit / 0.80 / pension_factor, 2)"],
            ["დარიცხული ხელფასი", "fixed + earned + bonus + insurance_gross + meal_gross"],
            ["ხელზე ასაღები", "Σ ROUND(component × 0.80 × pension_factor, 2), component ∈ {fixed, earned, bonus}"],
            ["ახალი თვის გადატანა", "COPY previous closed fixed_salary, insurance, meal; bonus = 0; earned = 0"],
            ["დახურვა", "Snapshot + status CLOSED + journal month lock ერთ transaction-ში"],
        ],
        [3100, 6260],
        font_size=8.7,
    )

    add_heading(doc, "დანართი B. საბოლოო პრინციპები", 1)
    for item in [
        "ისტორიული ფინანსური მონაცემი არ იცვლება მიმდინარე ცნობარის ცვლილებით.",
        "დახურული თვე არ იხსნება ერთი ღილაკით და მიზეზის გარეშე.",
        "როლები UI-სა და მონაცემთა ბაზაში ერთნაირად მოქმედებს.",
        "ყველა თანხას აქვს წყარო: წინა snapshot, ჟურნალი, ხელით შეყვანა ან ფორმულა.",
        "ყველა ცვლილებას აქვს ავტორი, დრო, მიზეზი და, საჭიროებისას, დამადასტურებელი.",
        "Excel არის მიგრაციის წყარო, მაგრამ ახალი სისტემის ლოგიკის ნიმუში მხოლოდ იქ, სადაც ის შემოწმებულია.",
    ]:
        add_bullet(doc, item)

    add_callout(
        doc,
        "დოკუმენტის დასრულება",
        "ვერსია 1.2 ასახავს 2026 წლის 7 ივნისამდე შეთანხმებულ მოთხოვნებს და მიმდინარე KamaraHouse ტექნიკურ გარემოს.",
        "success",
    )

    doc.save(OUTPUT_PATH)
    print(OUTPUT_PATH)


if __name__ == "__main__":
    build_document()
