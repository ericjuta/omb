"""Make PDFs with tables, charts, tags, underlines and text from right to left, for the comparison with upstream.

    python make_tables.py OUT [COUNT]

Needs reportlab, fpdf2, matplotlib and typst; see `make_pdfs.py` for the words and the fonts.
"""
import datetime, os, random, sys

sys.argv = [sys.argv[0], sys.argv[1], *(sys.argv[2:] or ["4"])]
import importlib.util

spec = importlib.util.spec_from_file_location("words", os.path.join(os.path.dirname(os.path.abspath(__file__)), "make_pdfs.py"))
source = spec.loader.get_source("words").rsplit("\nmain()", 1)[0]
words = {"__name__": "words"}
exec(compile(source, "make_pdfs.py", "exec"), words)
OUT, COUNT, WORDS = words["OUT"], words["COUNT"], words["WORDS"]
sentence, paragraph, title, path = words["sentence"], words["paragraph"], words["title"], words["path"]


def number(r):
    return r.choice([str(r.randint(1, 9999)), f"{r.randint(1, 999)},{r.randint(100, 999)}", f"{r.random() * 100:.1f}%", f"${r.randint(1, 99)}.{r.randint(10, 99)}", f"({r.randint(1, 99)})", "-"])


def rows_of(r, n, m, words_too=True):
    head = [title(r).split(" ")[0] for _ in range(m)]
    out = [head]
    for _ in range(n):
        out.append([" ".join(r.choice(WORDS) for _ in range(r.randint(1, 3)))] + [
            number(r) if not words_too or r.random() < 0.8 else r.choice(WORDS) for _ in range(m - 1)])
    return out


def reportlab_tables(name, r):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    body = ParagraphStyle("b", fontName="Helvetica", fontSize=10, leading=13, spaceAfter=8)
    cell = ParagraphStyle("c", fontName="Helvetica", fontSize=8, leading=10)
    h = ParagraphStyle("h", fontName="Helvetica-Bold", fontSize=15, leading=19, spaceAfter=8)
    story = [Paragraph(title(r), h)]
    for _ in range(6):
        for _ in range(r.randint(0, 2)):
            t = paragraph(r)
            if r.random() < 0.4:
                w = t.split(" ")
                w[1] = "<u>" + w[1]
                w[3] = w[3] + "</u>"
                w[5] = "<strike>" + w[5] + "</strike>"
                t = " ".join(w)
            story.append(Paragraph(t, body))
        m = r.randint(2, 7)
        rows = rows_of(r, r.randint(2, 14), m)
        kind = r.randrange(8)
        style = [("FONTSIZE", (0, 0), (-1, -1), 9)]
        widths = None
        if kind == 0:
            style.append(("GRID", (0, 0), (-1, -1), 0.5, colors.black))
        elif kind == 1:
            style += [("LINEABOVE", (0, 0), (-1, 0), 1, colors.black), ("LINEBELOW", (0, 0), (-1, 0), 0.5, colors.black),
                      ("LINEBELOW", (0, -1), (-1, -1), 1, colors.black)]
        elif kind == 2:
            style.append(("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.whitesmoke, colors.lightgrey]))
        elif kind == 3:
            style += [("BOX", (0, 0), (-1, -1), 1, colors.black), ("BACKGROUND", (0, 0), (-1, 0), colors.lightblue), ("LINEBELOW", (0, 0), (-1, -1), 0.3, colors.grey)]
        elif kind == 4:
            rows = [rows[0]] + [[Paragraph(sentence(r, r.randint(4, 14)), cell) for _ in range(min(m, 3))] for _ in range(4)]
            rows[0] = rows[0][:min(m, 3)]
            widths = [150] * min(m, 3)
            style += [("GRID", (0, 0), (-1, -1), 0.5, colors.black), ("VALIGN", (0, 0), (-1, -1), "TOP")]
        elif kind == 5 and m > 3:
            rows[0][1] = "Both"
            rows[0][2] = ""
            style += [("GRID", (0, 0), (-1, -1), 0.5, colors.black), ("SPAN", (1, 0), (2, 0))]
        elif kind == 6:
            style += [("BACKGROUND", (0, 0), (-1, -1), colors.whitesmoke), ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.white)]
        if r.random() < 0.5:
            style.append(("ALIGN", (1, 0), (-1, -1), "RIGHT"))
        story += [Table(rows, colWidths=widths, style=TableStyle(style)), Spacer(1, 14)]
    SimpleDocTemplate(path(name), pagesize=letter, title=title(r), invariant=1).build(story)


def reportlab_sides(name, r):
    """Two tables beside each other, a form, a chart, and lines drawn by hand."""
    from reportlab.graphics.charts.barcharts import VerticalBarChart
    from reportlab.graphics.shapes import Drawing
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(path(name), pagesize=(612, 792), invariant=1)

    def draw(x, y, widths, rows, step, lines):
        c.setFont("Helvetica", 8)
        for k, row in enumerate(rows):
            at = x
            for w, text in zip(widths, row):
                c.drawString(at + 3, y - k * step - step + 4, text[:int(w / 4.6)])
                at += w
        height = step * len(rows)
        if lines != 1:
            for k in range(len(rows) + 1):
                c.line(x, y - k * step, x + sum(widths), y - k * step)
        if lines == 2:
            at = x
            for w in [0] + widths:
                at += w
                c.line(at, y, at, y - height)
        if lines == 3:
            for k in range(0, len(rows), 2):
                at = x
                for w in widths:
                    c.rect(at, y - (k + 1) * step, w, step)
                    at += w

    for _ in range(3):
        kind = r.randrange(4)
        c.setFont("Helvetica-Bold", 14)
        c.drawString(50, 740, title(r))
        if kind < 2:
            for x in (50, 320):
                draw(x, 700, [90, 50, 50, 50], rows_of(r, 18, 4, False), 16, r.choice([1, 2]))
        elif kind == 2:
            draw(50, 700, [150] + [70] * 5, rows_of(r, 25, 6), r.choice([14, 18, 22]), r.choice([0, 2, 3]))
        else:
            d = Drawing(400, 200)
            b = VerticalBarChart()
            b.x, b.y, b.width, b.height = 40, 30, 320, 150
            b.data = [[r.randint(5, 60) for _ in range(6)] for _ in range(2)]
            b.categoryAxis.categoryNames = [r.choice(WORDS) for _ in range(6)]
            d.add(b)
            d.drawOn(c, 80, 420)
            y = 380
            c.setFont("Helvetica", 10)
            for _ in range(12):
                c.drawString(60, y, sentence(r, 9))
                y -= 14
        c.showPage()
    c.save()


def fpdf_tables(name, r):
    from fpdf import FPDF, FontFace
    p = FPDF()
    p.set_creation_date(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc))
    p.set_title(title(r))
    p.add_page()
    for _ in range(4):
        p.set_font("Helvetica", size=11)
        p.multi_cell(0, 6, paragraph(r, 2).encode("latin-1", "replace").decode("latin-1"), new_x="LMARGIN", new_y="NEXT")
        p.ln(3)
        p.set_font("Helvetica", size=9)
        layout = r.choice(["ALL", "HORIZONTAL_LINES", "MINIMAL", "SINGLE_TOP_LINE", "NONE", "INTERNAL"])
        fill = r.choice([None, 230])
        with p.table(borders_layout=layout, cell_fill_color=fill, cell_fill_mode="ROWS" if fill else "NONE", headings_style=FontFace(emphasis="BOLD")) as t:
            for row in rows_of(r, r.randint(3, 10), r.randint(2, 6)):
                line = t.row()
                for x in row:
                    line.cell(x)
        p.ln(5)
    p.output(path(name))


def typst_tables(name, r):
    import typst
    parts = [f'#set document(title: "{title(r)}", date: none)', '#set page(paper: "a4", numbering: "1")', '#set text(size: 10pt)',
             "#set par(justify: true)", "#show table.cell.where(y: 0): strong"]
    for _ in range(4):
        parts.append("= " + title(r))
        for _ in range(4):
            k = r.randrange(12)
            if k < 5:
                m = r.randint(2, 6)
                rows = rows_of(r, r.randint(2, 9), m)
                how = r.choice(["", "stroke: none,", "stroke: none, fill: (_, y) => if calc.odd(y) { luma(230) },", "stroke: (x, y) => (bottom: 0.5pt),", "inset: 8pt,"])
                where = r.choice(["", "align: right,", "align: (x, _) => if x == 0 { left } else { right },"])
                esc = lambda s: s.replace("$", "\\$").replace("-", "\\-")
                cells = ", ".join("[" + esc(x) + "]" for row in rows[1:] for x in row)
                head = ", ".join("[" + x + "]" for x in rows[0])
                rule = r.choice(["", "table.hline(),"])
                t = f"table(columns: {m}, {how} {where} {rule} table.header({head}), {rule} {cells})"
                parts.append(f"#figure({t}, caption: [{sentence(r, 6)}])" if r.random() < 0.5 else "#" + t)
            elif k == 5:
                parts.append("\n".join(f"{q} " + sentence(r) + ("\n  - " + sentence(r, 5) if r.random() < 0.4 else "") for q in ["-", "-", "-"]))
            elif k == 6:
                parts.append("\n".join("+ " + sentence(r) for _ in range(4)))
            elif k == 7:
                parts.append("#quote(block: true)[" + sentence(r) + "]")
            elif k == 8:
                parts.append("```\nlet x = " + str(r.randint(1, 99)) + "\nprint(x)\n```")
            else:
                w = paragraph(r).split(" ")
                w[1] = "#underline[" + w[1] + " " + w[2] + "]"
                w[4] = "#strike[" + w[4] + "]"
                parts.append(" ".join(w))
        if r.random() < 0.5:
            parts.append("== " + title(r))
            parts.append(paragraph(r))
    compile_typst(name, parts)


def compile_typst(name, parts, fonts=()):
    import typst
    file = os.path.join(OUT, name + ".typ")
    with open(file, "w") as f:
        f.write("\n\n".join(parts))
    typst.compile(file, output=path(name), ignore_system_fonts=True, font_paths=list(fonts))
    os.remove(file)


HEBREW = "שלום עולם ספר בית מים אדם יום לילה ארץ שמש דרך עיר ילד אור זמן חדש גדול קטן טוב".split()
ARABIC = "سلام عالم كتاب بيت ماء رجل يوم ليل أرض شمس طريق مدينة ولد نور زمن جديد كبير صغير لا".split()


def typst_rtl(name, r, fonts):
    letters = r.choice([HEBREW, ARABIC])
    lang = "he" if letters is HEBREW else "ar"
    base = r.random() < 0.7
    parts = ['#set page(paper: "a4")', f'#set text(font: "DejaVu Sans", size: 11pt, lang: "{lang if base else "en"}")']

    def phrase(n):
        w = [r.choice(letters) for _ in range(n)]
        if r.random() < 0.5:
            w[n // 2] = r.choice(["(PDF 2)", "2024", "12.5%", "Unicode text", "[7]", "3-4", '"abc"', "10:30"])
        return " ".join(w)

    for _ in range(3):
        parts.append("= " + phrase(3))
        for _ in range(3):
            k = r.random()
            if k < 0.2:
                parts.append("\n".join("- " + phrase(6) for _ in range(3)))
            elif k < 0.35:
                parts.append("#table(columns: 3, " + ", ".join(f"[{phrase(2)}]" for _ in range(9)) + ")")
            elif base:
                parts.append(". ".join(phrase(r.randint(5, 12)) for _ in range(3)) + ".")
            else:
                parts.append(sentence(r, 6) + " " + phrase(4) + " " + sentence(r, 6))
    compile_typst(name, parts, fonts)


def main():
    import matplotlib
    fonts = os.path.join(os.path.dirname(matplotlib.__file__), "mpl-data", "fonts", "ttf")
    for i in range(COUNT):
        r = random.Random(5000 + i)
        reportlab_tables(f"tab_rl{i}", r)
        reportlab_sides(f"tab_sides{i}", r)
        fpdf_tables(f"tab_fpdf{i}", r)
        typst_tables(f"tab_typst{i}", r)
        typst_rtl(f"rtl_typst{i}", r, [fonts])


main()
