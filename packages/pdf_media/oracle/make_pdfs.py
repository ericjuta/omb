"""Make the PDFs that the oracle and this package both read.

    python make_pdfs.py OUT [COUNT]

Needs reportlab, fpdf2, pikepdf, matplotlib, typst and pycairo. All text is made here from a list of words; the fonts are the
standard ones of PDF, those that come with matplotlib (Bitstream Vera licence) and with typst (OFL and GUST licences).
"""
import os, random, sys, textwrap

OUT = sys.argv[1]
COUNT = int(sys.argv[2]) if len(sys.argv) > 2 else 6
os.makedirs(OUT, exist_ok=True)
WORDS = """the of and to in is that for it as was with be by on not he his but at are this have from or had an they which one you were
all her she there would their we him been has when who will no more if out so up said what its about than into them can only other
time new some could these two may first then do any like my now over such our man me even most made after also did many off before
must well back through years much where your way down should because long each just state those people too mister how little good
world make very year still see own work men day get here old between both life being under three never know same last another while
us might great go come since against right came take used himself few house american use place during high without again home around
small however found mrs part school general thought system program question government number course office efficient waffle flight
different official affidavit character structure measurement temperature development analysis experiment observation""".split()


def sentence(r, n=None):
    n = n or r.randint(5, 18)
    w = [r.choice(WORDS) for _ in range(n)]
    if n > 8 and r.random() < 0.5:
        w[n // 2] += ","
    if r.random() < 0.15:
        w[r.randrange(n)] = str(r.randint(2, 2024))
    s = " ".join(w)
    return s[0].upper() + s[1:] + r.choice(["."] * 8 + ["?", "!"])


def paragraph(r, n=None):
    return " ".join(sentence(r) for _ in range(n or r.randint(2, 6)))


def title(r):
    return " ".join(w.capitalize() for w in (r.choice(WORDS) for _ in range(r.randint(2, 5))))


def path(name):
    return os.path.join(OUT, name + ".pdf")


def reportlab_flow(name, r, font="Helvetica", columns=1, pages=3, furniture=False, table=False, size=10.5, justify=False):
    from reportlab.lib.enums import TA_JUSTIFY
    from reportlab.lib.pagesizes import A4, letter
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import BaseDocTemplate, Frame, ListFlowable, ListItem, PageTemplate, Paragraph, Spacer, Table, TableStyle
    bold = {"Helvetica": "Helvetica-Bold", "Times-Roman": "Times-Bold", "Courier": "Courier-Bold"}[font]
    body = ParagraphStyle("b", fontName=font, fontSize=size, leading=size * 1.25, spaceAfter=size * 0.8, alignment=TA_JUSTIFY if justify else 0)
    h1 = ParagraphStyle("h1", fontName=bold, fontSize=size * 1.8, leading=size * 2.2, spaceAfter=size)
    h2 = ParagraphStyle("h2", fontName=bold, fontSize=size * 1.3, leading=size * 1.6, spaceBefore=size, spaceAfter=size * 0.6)
    page = r.choice([A4, letter])
    doc = BaseDocTemplate(path(name), pagesize=page, title=title(r), author="omb", invariant=1)
    margin, gap = 60, 20
    width = (page[0] - 2 * margin - gap * (columns - 1)) / columns
    frames = [Frame(margin + i * (width + gap), 70, width, page[1] - 150, leftPadding=0, rightPadding=0) for i in range(columns)]
    running = title(r) + " and other " + title(r)

    def on_page(c, d):
        if furniture:
            c.setFont(font, 8)
            c.drawString(margin, page[1] - 40, running)
            c.drawCentredString(page[0] / 2, 35, str(d.page))

    doc.addPageTemplates([PageTemplate(id="p", frames=frames, onPage=on_page)])
    story = [Paragraph(title(r), h1)]
    for i in range(pages * 7 * columns):
        k = r.random()
        if k < 0.15:
            story.append(Paragraph(title(r), h2))
        elif k < 0.25:
            story.append(ListFlowable([ListItem(Paragraph(sentence(r), body)) for _ in range(r.randint(2, 5))], bulletType=r.choice(["bullet", "1"])))
        elif k < 0.32 and table:
            rows = [[r.choice(WORDS) if (a == 0 or b == 0) else str(r.randint(1, 9999)) for b in range(4)] for a in range(5)]
            style = [("GRID", (0, 0), (-1, -1), 0.5, (0, 0, 0))] if r.random() < 0.5 else []
            story += [Table(rows, style=TableStyle(style)), Spacer(1, 12)]
        else:
            text = paragraph(r)
            if r.random() < 0.3:
                w = text.split(" ")
                w[2] = "<b>" + w[2] + "</b>"
                w[4] = "<i>" + w[4] + "</i>"
                text = " ".join(w)
            story.append(Paragraph(text, body))
    doc.build(story)


def reportlab_raw(name, r):
    """Text set with explicit positions, spacing, render modes, rotation, scripts and clips."""
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(path(name), pagesize=(612, 792), invariant=1)
    c.setTitle("Raw: " + title(r))
    for page in range(3):
        y = 730
        for _ in range(18):
            t = c.beginText(72, y)
            f = r.choice(["Helvetica", "Times-Roman", "Courier", "Times-Italic", "Helvetica-Bold"])
            t.setFont(f, r.choice([9, 10, 11, 12, 14]))
            t.setCharSpace(r.choice([0, 0, 0, 0.3, -0.2, 1.5]))
            t.setWordSpace(r.choice([0, 0, 2, 5]))
            t.setHorizScale(r.choice([100, 100, 90, 120]))
            t.textOut(sentence(r, r.randint(3, 9)))
            if r.random() < 0.3:
                t.setRise(4)
                t.setFont(f, 6)
                t.textOut(str(r.randint(1, 30)))
                t.setRise(0)
            c.drawText(t)
            y -= r.choice([14, 16, 18, 30])
        if page == 1:
            c.saveState()
            c.translate(560, 200)
            c.rotate(90)
            c.setFont("Helvetica", 9)
            c.drawString(0, 0, "Along the edge " + sentence(r, 4))
            c.restoreState()
        c.showPage()
    c.save()


def fpdf_doc(name, r, unicode_font=None):
    from fpdf import FPDF
    import datetime
    d = FPDF()
    d.set_creation_date(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc))
    d.set_title(title(r))
    if unicode_font:
        d.add_font("U", "", unicode_font)
    for _ in range(3):
        d.add_page()
        d.set_font("U" if unicode_font else "Times", size=16)
        d.cell(0, 12, title(r), new_x="LMARGIN", new_y="NEXT")
        d.set_font("U" if unicode_font else "Times", size=11)
        for _ in range(5):
            text = paragraph(r)
            if unicode_font:
                text = text.replace("the", "thé").replace("and", "и").replace("for", "für").replace(" with", " \u201cwith\u201d").replace("official", "o\ufb03cial")
            d.multi_cell(0, 6, text)
            d.ln(3)
    d.output(path(name))


def matplotlib_doc(name, r, kind):
    import matplotlib
    matplotlib.use("pdf")
    import datetime
    import matplotlib.pyplot as plt
    matplotlib.rcParams["pdf.fonttype"] = kind
    fig = plt.figure(figsize=(8.27, 11.69))
    y = 0.95
    for _ in range(8):
        for line in textwrap.wrap(paragraph(r, 2), 80):
            fig.text(0.08, y, line, fontsize=10, family=r.choice(["DejaVu Sans"]))
            y -= 0.014
        y -= 0.012
    ax = fig.add_axes([0.1, 0.05, 0.5, 0.15])
    ax.plot([r.random() for _ in range(10)])
    ax.set_title(title(r))
    fig.savefig(path(name), metadata={"CreationDate": datetime.datetime(2026, 1, 1), "Title": title(r)})
    plt.close(fig)


def cairo_doc(name, r, family):
    import cairo
    s = cairo.PDFSurface(path(name), 595, 842)
    s.set_metadata(cairo.PDF_METADATA_TITLE, title(r))
    s.set_metadata(cairo.PDF_METADATA_CREATE_DATE, "2026-01-01T00:00:00Z")
    c = cairo.Context(s)
    for _ in range(2):
        y = 70
        c.select_font_face(family, cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
        c.set_font_size(18)
        c.move_to(60, y)
        c.show_text(title(r))
        y += 30
        c.set_font_size(11)
        while y < 740:
            c.select_font_face(family, r.choice([cairo.FONT_SLANT_NORMAL, cairo.FONT_SLANT_ITALIC]), cairo.FONT_WEIGHT_NORMAL)
            for line in textwrap.wrap(paragraph(r), 78):
                c.move_to(60, y)
                c.show_text(line)
                y += 14
            y += 10
        c.show_page()
    s.finish()


def typst_doc(name, r, columns=1, math=False, table=False, lang=False):
    import typst
    parts = [f'#set document(title: "{title(r)}", date: none)', f"#set page(paper: \"a4\", columns: {columns}, numbering: \"1\")",
             '#set text(font: "%s", size: %dpt)' % (r.choice(["Libertinus Serif", "New Computer Modern"]), r.choice([10, 11])), "#set par(justify: true)",
             "#set heading(numbering: \"1.1\")" if r.random() < 0.5 else ""]
    for _ in range(4 * columns):
        parts.append("= " + title(r))
        for _ in range(3):
            k = r.random()
            if k < 0.2:
                parts.append("== " + title(r))
            if k < 0.35:
                parts.append("\n".join("- " + sentence(r) for _ in range(3)))
            elif k < 0.45 and math:
                parts.append("The value $x^2 + y_1 = sum_(i=1)^n a_i / 2$ is used. $ integral_0^1 f(x) dif x = 3 $")
            elif k < 0.55 and table:
                cells = ", ".join(f"[{r.choice(WORDS)}]" for _ in range(12))
                parts.append(f"#table(columns: 4, {cells})")
            else:
                text = paragraph(r)
                w = text.split(" ")
                w[1] = "*" + w[1] + "*"
                parts.append(" ".join(w) + (" Größe, ça va, naïve, Привет мир, αβγ." if lang else "") + "\n")
    source = os.path.join(OUT, name + ".typ")
    with open(source, "w") as f:
        f.write("\n\n".join(parts))
    typst.compile(source, output=path(name), ignore_system_fonts=True)
    os.remove(source)


def rewrite(source, name, **how):
    import pikepdf
    with pikepdf.open(path(source)) as p:
        p.save(path(name), **how)


def damage(source, name, how):
    data = bytearray(open(path(source), "rb").read())
    if how == "xref":
        at = data.rfind(b"startxref")
        data = data[:at] + b"startxref\n12345\n%%EOF\n"
    elif how == "cut":
        data = data[: data.rfind(b"startxref")]
    elif how == "junk":
        data = b"junk before the file\r\n" + data
    elif how == "tail":
        data = data + b"\n<html>" + b"x" * 3000
    elif how == "length":
        data = data.replace(b"/Length ", b"/Length 9", 1)
    with open(path(name), "wb") as f:
        f.write(data)


def handmade(name, contents, resources, extra=(), title_text=None):
    """A PDF written object by object."""
    objects = ["<< /Type /Catalog /Pages 2 0 R >>", None]
    kids = []
    for c in contents:
        n = len(objects) + 1
        kids.append(f"{n} 0 R")
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << {resources} >> /Contents {n + 1} 0 R >>")
        objects.append((b"<< /Length %d >>\nstream\n" % len(c)) + c + b"\nendstream")
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>"
    base = len(objects)
    for e in extra:
        objects.append(e(base) if callable(e) else e)
    info = ""
    if title_text:
        objects.append(f"<< /Title ({title_text}) >>")
        info = f" /Info {len(objects)} 0 R"
    out = b"%PDF-1.4\n"
    at = []
    for i, o in enumerate(objects):
        at.append(len(out))
        out += b"%d 0 obj\n" % (i + 1) + (o if isinstance(o, bytes) else o.encode("latin-1")) + b"\nendobj\n"
    x = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(at) + 1) + b"".join(b"%010d 00000 n \n" % a for a in at)
    out += f"trailer\n<< /Size {len(at) + 1} /Root 1 0 R{info} >>\nstartxref\n{x}\n%%EOF\n".encode()
    with open(path(name), "wb") as f:
        f.write(out)


def small_ones(r):
    f = "/Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding %s >> >>"
    win = f % "/WinAnsiEncoding"

    def lines(rows):
        return b"BT /F1 12 Tf 72 720 Td 15 TL " + b" ".join(b"(" + x + b") Tj T*" for x in rows) + b" ET"

    text = [sentence(r, 9).encode() for _ in range(12)]
    handmade("hand_plain", [lines(text), lines(text[::-1])], win, title_text="Plain (made) by hand" .replace("(", "\\(").replace(")", "\\)"))
    handmade("hand_empty", [b""], win)
    handmade("hand_octal", [lines([b"Caf\\351 na\\357ve \\223quoted\\224 text \\226 dash of the day", b"Second line of the page is here"] + text)], win)
    handmade("hand_differences", [lines([b"Ab\\001c\\002 fi and fl made from names of glyphs"] + text)], f % "<< /BaseEncoding /WinAnsiEncoding /Differences [1 /fi /eacute 65 /Omega] >>")
    rows = b"BT /F1 10 Tf "
    for i in range(12):
        for k in range(4):
            rows += b"1 0 0 1 %d %d Tm (%s) Tj " % (72 + 120 * k, 700 - 18 * i, (r.choice(WORDS) if k == 0 else str(r.randint(10, 9999))).encode())
    handmade("hand_table", [rows + b"ET"], win)
    kern = b"BT /F1 12 Tf 72 700 Td "
    for i in range(12):
        words = sentence(r, 8).split(" ")
        kern += b"[" + b" -250 ".join(b"(" + w[:2].encode() + b") -10 (" + w[2:].encode() + b")" for w in words) + b"] TJ 0 -16 Td "
    handmade("hand_kerned", [kern + b"ET"], win)
    hidden = b"q 612 0 0 792 0 0 cm /Im Do Q BT 3 Tr /F1 12 Tf 72 700 Td (Hidden text of a scan that nobody sees at all 1234567890) Tj ET"
    image = b"<< /Type /XObject /Subtype /Image /Width 1000 /Height 1000 /ColorSpace /DeviceGray /BitsPerComponent 1 /Length 0 >>\nstream\n\nendstream"
    handmade("hand_scan", [hidden], win + " /XObject << /Im 5 0 R >>", [image])
    handmade("hand_image_only", [b"q 612 0 0 792 0 0 cm /Im Do Q"], win + " /XObject << /Im 5 0 R >>", [image])
    handmade("hand_mixed", [lines(text), hidden], win + " /XObject << /Im 7 0 R >>", [image])
    form = b"<< /Type /XObject /Subtype /Form /BBox [0 0 400 400] /Matrix [1 0 0 1 72 300] /Resources << " + win.encode() + b" >> /Length %d >>\nstream\n" % 60
    inner = lines([b"Text in a form", b"and more of it"]).replace(b"72 720", b"10 350").ljust(60)
    form = form.replace(b"/Length 60", b"/Length %d" % len(inner)) + inner + b"\nendstream"
    handmade("hand_form", [lines(text[:5]) + b" /Fm Do"], win + " /XObject << /Fm 5 0 R >>", [form])


def cid_doc(name, r):
    """Chinese, Japanese and Korean by predefined CMaps, with no font in the file."""
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(path(name), pagesize=(595, 842), invariant=1)
    texts = [("HeiseiMin-W3", "日本語の文書を読みます。これは二行目の文章です。漢字とかなとカナ。"), ("STSong-Light", "这是一个中文文件。我们阅读这些文字，然后写出来。"),
             ("MSung-Light", "這是一個中文文件。我們閱讀這些文字，然後寫出來。"), ("HYSMyeongJo-Medium", "이것은 한국어 문서입니다. 우리는 이 글을 읽습니다.")]
    for font, text in texts:
        pdfmetrics.registerFont(UnicodeCIDFont(font))
        y = 760
        for i in range(12):
            c.setFont(font, 12)
            k = r.randint(0, 6)
            c.drawString(70, y, text[k:] + text[:k])
            y -= 20
        c.showPage()
    c.save()


def old_cid_doc(name):
    """Codes of Shift-JIS, GBK, Big5 and KSC under the CMaps of their time."""
    fonts, content = "", b"BT 14 TL 72 720 Td "
    for i, (cmap, order, codec, text) in enumerate([("90ms-RKSJ-H", "Japan1", "cp932", "日本語の文書を読みます"), ("GBK-EUC-H", "GB1", "gbk", "这是一个中文文件"),
                                                    ("ETen-B5-H", "CNS1", "big5", "這是一個中文文件"), ("KSCms-UHC-H", "Korea1", "cp949", "이것은 한국어 문서입니다"),
                                                    ("UniJIS-UTF16-H", "Japan1", "utf-16-be", "日本語の文書を読みます")]):
        fonts += (f"/F{i} << /Type /Font /Subtype /Type0 /BaseFont /X{i} /Encoding /{cmap} /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /X{i}"
                  f" /CIDSystemInfo << /Registry (Adobe) /Ordering ({order}) /Supplement 2 >> /DW 1000 >>] >> ")
        for _ in range(4):
            content += b"/F%d 12 Tf <%s> Tj T* " % (i, text.encode(codec).hex().encode())
    handmade(name, [content + b"ET"], "/Font << " + fonts + ">>")


def rtl_doc(name, r, font):
    from fpdf import FPDF
    import datetime
    d = FPDF()
    d.set_creation_date(datetime.datetime(2026, 1, 1, tzinfo=datetime.timezone.utc))
    d.add_font("U", "", font)
    d.add_page()
    d.set_font("U", size=12)
    for _ in range(12):
        d.cell(0, 8, "זהו משפט פשוט בעברית עם 25 מילים", new_x="LMARGIN", new_y="NEXT", align="R")
    d.output(path(name))


def without_unicode(source, name):
    """The same file with no `/ToUnicode`, so that only the font programs tell the characters."""
    import pikepdf
    with pikepdf.open(path(source)) as p:
        for o in p.objects:
            if isinstance(o, pikepdf.Dictionary) and "/ToUnicode" in o:
                del o["/ToUnicode"]
        p.save(path(name))


def main():
    r = random.Random(20261223)
    small_ones(r)
    import matplotlib
    dejavu = os.path.join(os.path.dirname(matplotlib.__file__), "mpl-data", "fonts", "ttf", "DejaVuSans.ttf")
    for i in range(COUNT):
        q = random.Random(1000 + i)
        f = ["Helvetica", "Times-Roman", "Courier"][i % 3]
        reportlab_flow(f"rl_plain{i}", q, f, pages=2, justify=i % 2 == 1)
        reportlab_flow(f"rl_furniture{i}", q, f, pages=5, furniture=True, size=q.choice([9, 10, 11, 12]))
        reportlab_flow(f"rl_columns{i}", q, f, columns=2, pages=2, size=9, justify=True)
        reportlab_flow(f"rl_table{i}", q, f, pages=2, table=True)
        reportlab_raw(f"rl_raw{i}", q)
        fpdf_doc(f"fpdf{i}", q)
        fpdf_doc(f"fpdf_unicode{i}", q, dejavu)
        matplotlib_doc(f"mpl_type3_{i}", q, 3)
        matplotlib_doc(f"mpl_type42_{i}", q, 42)
        cairo_doc(f"cairo{i}", q, ["DejaVu Sans", "FreeSerif", "Liberation Sans"][i % 3])
        typst_doc(f"typst{i}", q, lang=i % 2 == 0)
        typst_doc(f"typst_columns{i}", q, columns=2)
        typst_doc(f"typst_math{i}", q, math=True, table=True)
    import pikepdf
    rewrite("rl_plain0", "aes256", encryption=pikepdf.Encryption(owner="o", user="", R=6))
    rewrite("rl_plain1", "aes128", encryption=pikepdf.Encryption(owner="o", user="", R=4))
    rewrite("rl_plain2", "rc4", encryption=pikepdf.Encryption(owner="o", user="", R=3, aes=False, metadata=False))
    rewrite("rl_plain0", "locked", encryption=pikepdf.Encryption(owner="o", user="secret", R=6))
    rewrite("typst0", "object_streams", object_stream_mode=pikepdf.ObjectStreamMode.generate)
    rewrite("fpdf0", "linear", linearize=True)
    cid_doc("cjk_predefined", r)
    old_cid_doc("cjk_old")
    rtl_doc("rtl", r, dejavu)
    for source in ["fpdf_unicode0", "mpl_type42_0", "mpl_type3_0", "cairo0", "cairo1", "typst0", "typst1", "typst_math0"]:
        without_unicode(source, "untold_" + source)
    for how in ["xref", "cut", "junk", "tail", "length"]:
        damage("rl_plain0", "broken_" + how, how)


main()
