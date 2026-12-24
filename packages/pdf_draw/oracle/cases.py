"""Writes the PDF files of `fixtures/`.

    python3 cases.py OUT_DIR TRUETYPE_FONT JPEG_DIR

Only Python's own library is used. The font and the pictures are files of other packages here; see `README.md`.
"""
import math, random, struct, sys, zlib

OUT, FONT, JPEGS = sys.argv[1:4]


def stream(data, extra="", pack=True):
    if isinstance(data, str):
        data = data.encode("latin-1")
    if pack:
        data = zlib.compress(data, 9)
        extra += " /Filter /FlateDecode"
    return b"<< /Length %d %s >>\nstream\n" % (len(data), extra.encode("latin-1")) + data + b"\nendstream"


class Pdf:
    def __init__(self):
        self.objects = {}

    def add(self, body):
        n = len(self.objects) + 10
        self.objects[n] = body if isinstance(body, bytes) else body.encode("latin-1")
        return f"{n} 0 R"

    def write(self, name, pages, catalog=""):
        """`pages`: content, resources, more entries of the page."""
        kids = []
        for content, resources, more in pages:
            c = self.add(stream(content))
            if "MediaBox" not in more:
                more += " /MediaBox [0 0 200 200]"
            kids.append(self.add(f"<< /Type /Page /Parent 2 0 R /Contents {c} /Resources << {resources} >> {more} >>"))
        self.objects[1] = f"<< /Type /Catalog /Pages 2 0 R {catalog} >>".encode()
        self.objects[2] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>".encode()
        out, at = b"%PDF-1.7\n", {}
        for n in sorted(self.objects):
            at[n] = len(out)
            out += b"%d 0 obj\n" % n + self.objects[n] + b"\nendobj\n"
        start, last = len(out), max(at)
        out += b"xref\n0 1\n0000000000 65535 f \n"
        for n in sorted(at):
            out += b"%d 1\n%010d 00000 n \n" % (n, at[n])
        out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (last + 1, start)
        open(f"{OUT}/{name}.pdf", "wb").write(out)


def paths():
    p = Pdf()
    p.write("paths", [
        ("""1 0 0 rg 10 10 60 40 re f  0 0.5 0 rg 80 10 m 140 10 l 110 60 l h f
0 0 1 rg 150 10 40 40 re 160 20 20 20 re f*  0.5 g 20 70 m 20 110 80 110 80 70 c f
0 G 1 w 100 70 m 100 110 160 110 160 70 c S  5 w 1 J 1 j 20 130 m 50 180 l 80 130 l S
0 J 0 j 90 130 m 120 180 l 150 130 l s  2 J 2 j 3 w 160 130 m 175 180 l 190 130 l S
[6 3] 0 d 0 J 2 w 10 190 m 190 190 l S [4 2 1 2] 1 d 10 195 m 190 195 l S [] 0 d
0.1 w 10 120 m 190 121 l S  10 122.3 80 0.2 re f  0.3 0.7 0.2 rg 0 0 1 RG 4 w 170 80 20 20 re B""", "", ""),
        ("""q 0.7 0.7 -0.7 0.7 100 20 cm 1 0 0 rg 0 0 60 60 re f 0 0 1 RG 2 w 5 5 50 50 re S Q
q 100.3 100.6 50.2 50.4 re W n 0 1 0 rg 0 0 200 200 re f Q
q 40 140 m 70 190 l 10 190 l h W n 0.2 0.2 0.8 rg 0 150 100 25 re f 1 0 1 rg 0 0 100 150 re f Q
q 150 40 30 0 360 re n 1 0 0 1 150 50 cm 25 0 m 25 13.8 13.8 25 0 25 c -13.8 25 -25 13.8 -25 0 c -25 -13.8 -13.8 -25 0 -25 c 13.8 -25 25 -13.8 25 0 c h 12 0 m 12 6.6 6.6 12 0 12 c -6.6 12 -12 6.6 -12 0 c -12 -6.6 -6.6 -12 0 -12 c 6.6 -12 12 -6.6 12 0 c h W* n 0.9 0.6 0.1 rg -30 -30 60 60 re f Q
q 3 0 0 0.4 0 0 cm 6 w 10 200 m 60 230 l S Q""", "", ""),
    ])


STANDARD = ["Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique", "Courier", "Courier-Bold", "Courier-Oblique",
            "Courier-BoldOblique", "Times-Roman", "Times-Bold", "Times-Italic", "Times-BoldItalic", "ZapfDingbats", "Symbol"]


def text():
    p = Pdf()
    fonts = " ".join(f"/F{i} << /Type /Font /Subtype /Type1 /BaseFont /{n} >>" for i, n in enumerate(STANDARD))
    lines = "".join(f"BT /F{i} 11 Tf 10 {186 - 13 * i} Td (Quick brown fox 0123 & jumps) Tj ET\n" for i in range(14))
    fonts2 = ("/A << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> "
              "/B << /Type /Font /Subtype /TrueType /BaseFont /ArialNarrow-Bold /FirstChar 65 /LastChar 70 /Widths [400 420 430 440 450 460] /Encoding /WinAnsiEncoding >> "
              "/C << /Type /Font /Subtype /Type1 /BaseFont /Unknown /FontDescriptor << /Type /FontDescriptor /Flags 2 /FontName /Unknown >> "
              "/Encoding << /BaseEncoding /MacRomanEncoding /Differences [65 /germandbls /Eacute /bullet] >> >>")
    more = """BT /A 24 Tf 10 170 Td (Ab\\351\\374\\200) Tj 2 Tr 0.5 w 1 0 0 RG (Fill) Tj ET
BT 1 Tr /A 30 Tf 10 135 Td (Line) Tj 0 Tr 60 Tz (narrow) Tj 100 Tz 5 Ts 12 Tf (up) Tj ET
BT 0 Tr /B 20 Tf 10 105 Td (ABCDEF) Tj 3 Tc 10 Tw /C 20 Tf (ABC x y) Tj ET
q BT 7 Tr 0 Tc 0 Tw /A 40 Tf 10 60 Td (CLIP) Tj ET 0 0.6 0.9 rg 0 55 200 20 re f 0.9 0.2 0 rg 0 75 200 20 re f Q
BT /A 12 Tf 0.87 0.5 -0.5 0.87 130 20 Tm [(Ro) -300 (ta) 200 (ted)] TJ T* (x) ' ET
BT /A 8 Tf 14 TL 10 40 Td (one) Tj T* (two) Tj 1 2 (three) " ET /A 200 Tf"""
    big = "BT 0.2 0.3 0.6 rg /F8 170 Tf 20 40 Td (g) Tj ET BT 0 g /F0 3 Tf 110 20 Td (tiny words in a row) Tj ET"
    p.write("text", [(lines, f"/Font << {fonts} >>", ""), (more, f"/Font << {fonts2} >>", ""), (big, f"/Font << {fonts} >>", "")])


def type1_font():
    def number(v):
        if -107 <= v <= 107:
            return bytes([v + 139])
        if 108 <= v <= 1131:
            return bytes([(v - 108) // 256 + 247, (v - 108) % 256])
        if -1131 <= v <= -108:
            return bytes([(-v - 108) // 256 + 251, (-v - 108) % 256])
        return b"\xff" + struct.pack(">i", v)

    ops = dict(hstem=1, vstem=3, vmoveto=4, rlineto=5, hlineto=6, vlineto=7, rrcurveto=8, closepath=9, callsubr=10, hsbw=13, endchar=14,
               rmoveto=21, hmoveto=22, vhcurveto=30, hvcurveto=31, div=(12, 12), seac=(12, 6), callothersubr=(12, 16), pop=(12, 17),
               setcurrentpoint=(12, 33))
    ops["return"] = 11

    def code(text):
        out = b""
        for w in text.split():
            if w in ops:
                o = ops[w]
                out += bytes(o) if isinstance(o, tuple) else bytes([o])
            else:
                out += number(int(w))
        return out

    def encrypt(data, key):
        out = bytearray()
        for b in data:
            c = b ^ (key >> 8)
            key = ((c + key) * 52845 + 22719) & 0xFFFF
            out.append(c)
        return bytes(out)

    glyphs = {
        ".notdef": "0 500 hsbw endchar",
        "A": "50 600 hsbw 0 0 rmoveto 200 700 rlineto 100 hlineto 200 -700 rlineto -100 hlineto -50 200 rlineto -200 hlineto -50 -200 rlineto closepath "
             "175 280 rmoveto 75 280 rlineto 75 -280 rlineto closepath endchar",
        "O": "40 700 hsbw 350 vmoveto 200 100 150 200 vhcurveto 200 100 -150 -200 hvcurveto -200 -100 -150 -200 vhcurveto -200 -100 150 200 hvcurveto closepath endchar",
        "acute": "100 300 hsbw 600 vmoveto 100 150 rlineto 80 hlineto -80 -150 rlineto closepath endchar",
        "Aacute": "50 600 hsbw 100 250 150 65 194 seac",
        "F": "60 600 hsbw 1 callsubr 0 0 rmoveto 2 callsubr 100 0 rmoveto 2 callsubr 50 30 rmoveto 2 callsubr 50 20 rmoveto 2 callsubr "
             "50 0 rmoveto 2 callsubr 50 -20 rmoveto 2 callsubr 100 -30 rmoveto 2 callsubr 50 460 0 0 callsubr 300 vlineto -400 hlineto closepath endchar",
    }
    subrs = ["3 0 callothersubr pop pop setcurrentpoint return", "0 1 callothersubr return", "0 2 callothersubr return", "return"]
    private = b"dup /Private 8 dict dup begin /RD {string currentfile exch readstring pop} executeonly def /ND {def} executeonly def /NP {put} executeonly def\n"
    private += b"/BlueValues [] def /lenIV 4 def /password 5839 def\n/Subrs %d array\n" % len(subrs)
    for i, s in enumerate(subrs):
        c = encrypt(b"\0\0\0\0" + code(s), 4330)
        private += b"dup %d %d RD " % (i, len(c)) + c + b" NP\n"
    private += b"ND\n2 index /CharStrings %d dict dup begin\n" % len(glyphs)
    for n, s in glyphs.items():
        c = encrypt(b"\0\0\0\0" + code(s), 4330)
        private += b"/%s %d RD " % (n.encode(), len(c)) + c + b" ND\n"
    private += b"end end readonly put noaccess put dup /FontName get exch definefont pop mark currentfile closefile\n"
    clear = (b"%!PS-AdobeFont-1.0: Made\n11 dict begin /FontName /Made def /PaintType 0 def /FontType 1 def /FontMatrix [0.001 0 0 0.001 0 0] readonly def\n"
             b"/Encoding 256 array 0 1 255 {1 index exch /.notdef put} for dup 65 /A put dup 66 /Aacute put dup 67 /F put dup 79 /O put readonly def\n"
             b"/FontBBox {0 0 800 900} readonly def currentdict end currentfile eexec\n")
    secret = encrypt(b"\1\2\3\4" + private, 55665)
    return clear + secret + b"\n" + (b"0" * 64 + b"\n") * 8 + b"cleartomark\n", len(clear), len(secret)


def fonts():
    p = Pdf()
    data, l1, l2 = type1_font()
    f1 = p.add(stream(data, f"/Length1 {l1} /Length2 {l2} /Length3 0"))
    made = p.add(f"<< /Type /Font /Subtype /Type1 /BaseFont /ABCDEF+Made /FirstChar 65 /LastChar 79 /Widths [600 600 600 0 0 0 0 0 0 0 0 0 0 0 700] "
                 f"/FontDescriptor << /Type /FontDescriptor /FontName /ABCDEF+Made /Flags 4 /FontFile {f1} >> >>")
    font = open(FONT, "rb").read()
    f2 = p.add(stream(font, f"/Length1 {len(font)}"))
    simple = p.add(f"<< /Type /Font /Subtype /TrueType /BaseFont /ABCDEF+Mono /Encoding /WinAnsiEncoding "
                   f"/FontDescriptor << /Type /FontDescriptor /FontName /ABCDEF+Mono /Flags 32 /FontFile2 {f2} >> >>")
    composite = p.add(f"<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Mono /Encoding /Identity-H /DescendantFonts [<< /Type /Font /Subtype /CIDFontType2 "
                      f"/BaseFont /ABCDEF+Mono /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 700 /W [36 [500 900] 40 60 602] /CIDToGIDMap /Identity "
                      f"/FontDescriptor << /Type /FontDescriptor /FontName /ABCDEF+Mono /Flags 4 /FontFile2 {f2} >> >>] >>")
    down = p.add(f"<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Mono /Encoding /Identity-V /DescendantFonts [<< /Type /Font /Subtype /CIDFontType2 "
                 f"/BaseFont /ABCDEF+Mono /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 600 /W2 [38 [-1500 300 900]] /CIDToGIDMap /Identity "
                 f"/FontDescriptor << /Type /FontDescriptor /FontName /ABCDEF+Mono /Flags 4 /FontFile2 {f2} >> >>] >>")
    square = p.add(stream("1000 0 0 0 750 750 d1 0 0 750 750 re f"))
    star = p.add(stream("1000 0 d0 1 0 0 rg 0 0 m 375 750 l 750 0 l f 0 0 1 rg 200 100 200 200 re f"))
    bits = p.add(stream("800 0 0 0 800 800 d1 q 800 0 0 800 0 0 cm BI /W 8 /H 8 /IM true /BPC 1 ID \x81\x42\x24\x18\x18\x24\x42\x81 EI Q"))
    type3 = p.add(f"<< /Type /Font /Subtype /Type3 /FontBBox [0 0 750 750] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /sq {square} /st {star} /bi {bits} >> "
                  f"/Encoding << /Type /Encoding /Differences [97 /sq /st /bi] >> /FirstChar 97 /LastChar 99 /Widths [1000 1000 800] /Resources << >> >>")
    text = "".join(f"{n:04x}" for n in range(36, 52))
    p.write("fonts", [
        ("BT /M 40 Tf 10 150 Td (ABOC) Tj ET BT 0 0.4 0 rg /M 11 Tf 10 130 Td (AAOOBBCC) Tj ET "
         "BT 0 g /S 18 Tf 10 100 Td (Mono: fi {x} 12) Tj ET BT /S 9 Tf 10 85 Td (small text in the mono font) Tj ET "
         f"BT /C 14 Tf 10 60 Td <{text}> Tj ET BT /V 14 Tf 180 150 Td <{text[:20]}> Tj ET "
         "0.8 0.4 0 rg BT /T 20 Tf 10 20 Td (abcab) Tj ET BT /T 5 Tf 130 20 Td (abcab) Tj ET",
         f"/Font << /M {made} /S {simple} /C {composite} /V {down} /T {type3} >>", ""),
    ])


def colors():
    p = Pdf()
    f2 = "<< /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 0.8 1 0.1] /N 1 >>"
    f4 = p.add(stream("{ dup 0.5 mul exch 1 exch sub dup 0.3 gt { 0.9 mul } { pop 0.2 } ifelse 0.1 }", "/FunctionType 4 /Domain [0 1] /Range [0 1 0 1 0 1]"))
    fn = p.add(stream("{ 2 copy add 2 div 3 1 roll 0.5 mul exch }", "/FunctionType 4 /Domain [0 1 0 1] /Range [0 1 0 1 0 1]"))
    f0 = p.add(stream(bytes([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0]), "/FunctionType 0 /Domain [0 1] /Range [0 1 0 1 0 1] /Size [4] /BitsPerSample 8"))
    spaces = {
        "Sep": f"[/Separation /Spot /DeviceCMYK {f2}]", "Ps": f"[/Separation /Other /DeviceRGB {f4}]", "Tab": f"[/Separation /Third /DeviceRGB {f0}]",
        "Two": f"[/DeviceN [/A /B] /DeviceRGB {fn}]", "Lab": "[/Lab << /WhitePoint [0.9642 1 0.8249] /Range [-100 100 -100 100] >>]",
        "Cal": "[/CalRGB << /WhitePoint [0.9505 1 1.089] /Gamma [2.2 2.2 2.2] /Matrix [0.4124 0.2126 0.0193 0.3576 0.7152 0.1192 0.1805 0.0722 0.9505] >>]",
        "Gray": "[/CalGray << /WhitePoint [0.9505 1 1.089] /Gamma 2.2 >>]", "Idx": "[/Indexed /DeviceRGB 3 <ff0000 00ff00 0000ff 808080>]",
    }
    out, x, y = [], 0, 180
    def box(op):
        nonlocal x, y
        out.append(f"{op} {x} {y} 18 18 re f")
        x += 20
        if x >= 200:
            x, y = 0, y - 20
    for c in ["1 0 0 0", "0 1 0 0", "0 0 1 0", "0 0 0 1", "1 1 0 0", "0 1 1 0", "1 0 1 0", "0.3 0.2 0.1 0.4", "1 1 1 1", "0.5 0.5 0.5 0"]:
        box(c + " k")
    for t in [0, 0.2, 0.4, 0.6, 0.8, 1]:
        for n in ["Sep", "Ps", "Tab", "Gray"]:
            box(f"/{n} cs {t} scn")
        box(f"/Two cs {t} {1 - t} scn")
    for c in ["50 0 0", "50 80 0", "50 -80 0", "50 0 80", "50 0 -80", "90 20 20", "20 -20 40", "100 0 0"]:
        box(f"/Lab cs {c} sc")
    for c in ["0.5 0.5 0.5", "1 0 0", "0 1 0", "0 0 1", "0.2 0.6 0.9"]:
        box(f"/Cal cs {c} sc")
    for i in range(4):
        box(f"/Idx cs {i} sc")
    box("0.5 g")
    p.write("colors", [("\n".join(out), "/ColorSpace << " + " ".join(f"/{k} {v}" for k, v in spaces.items()) + " >>", "")])


def shadings():
    p = Pdf()
    line = "<< /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >>"
    curve = "<< /FunctionType 2 /Domain [0 1] /C0 [1 1 0] /C1 [0 0.3 0.5] /N 2.5 >>"
    both = f"<< /FunctionType 3 /Domain [0 1] /Functions [{line} {curve}] /Bounds [0.4] /Encode [0 1 0 1] >>"
    plane = p.add(stream("{ 2 copy mul 3 1 roll }", "/FunctionType 4 /Domain [0 1 0 1] /Range [0 1 0 1 0 1]"))

    def vertices(rows, flag=True):
        out = b""
        for f, x, y, *c in rows:
            out += (bytes([f]) if flag else b"") + struct.pack(">HH", int(x * 655.35), int(y * 655.35)) + bytes(int(v * 255) for v in c)
        return out
    mesh = "/ColorSpace /DeviceRGB /BitsPerCoordinate 16 /BitsPerComponent 8 /Decode [0 100 0 100 0 1 0 1 0 1]"
    free = p.add(stream(vertices([(0, 5, 5, 1, 0, 0), (0, 95, 10, 0, 1, 0), (0, 50, 90, 0, 0, 1), (1, 98, 95, 1, 1, 0), (2, 5, 60, 0, 1, 1)]),
                        f"/ShadingType 4 /BitsPerFlag 8 {mesh}"))
    grid = [(0, 10 + 40 * i + 5 * j, 10 + 40 * j, (i + j) % 2, i / 2, j / 2) for j in range(3) for i in range(3)]
    lattice = p.add(stream(vertices(grid, False), f"/ShadingType 5 /VerticesPerRow 3 {mesh}"))

    def patch(points, colors, flag=0):
        return bytes([flag]) + b"".join(struct.pack(">HH", int(x * 655.35), int(y * 655.35)) for x, y in points) + b"".join(bytes(int(v * 255) for v in c) for c in colors)
    edge = [(10, 10), (0, 35), (25, 60), (10, 90), (35, 98), (60, 75), (90, 90), (98, 60), (75, 35), (90, 10), (60, 0), (35, 25)]
    four = [(1, 0, 0), (0, 1, 0), (0, 0, 1), (1, 1, 0)]
    coons = p.add(stream(patch(edge, four), f"/ShadingType 6 /BitsPerFlag 8 {mesh}"))
    tensor = p.add(stream(patch(edge + [(30, 30), (30, 70), (70, 70), (70, 30)], four), f"/ShadingType 7 /BitsPerFlag 8 {mesh}"))
    shades = {
        "A": f"<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [10 0 90 40] /Function {line} >>",
        "B": f"<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [30 0 70 0] /Extend [true true] /Function {both} >>",
        "C": f"<< /ShadingType 3 /ColorSpace /DeviceRGB /Coords [50 50 5 50 50 45] /Function {both} >>",
        "D": f"<< /ShadingType 3 /ColorSpace /DeviceRGB /Coords [25 50 20 75 50 10] /Extend [true true] /Function {line} >>",
        "E": f"<< /ShadingType 3 /ColorSpace /DeviceRGB /Coords [40 50 10 60 60 40] /Extend [true true] /Function {curve} >>",
        "F": f"<< /ShadingType 1 /ColorSpace /DeviceRGB /Matrix [80 20 -10 80 15 5] /Function {plane} >>",
        "G": free, "H": lattice, "I": coons, "J": tensor,
        "K": f"<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 100 100] /BBox [20 10 80 90] /Function {line} >>",
        "L": f"<< /ShadingType 3 /ColorSpace /DeviceRGB /Coords [20 50 15 80 50 15] /Extend [false true] /Function {line} >>",
    }
    out = []
    for i, n in enumerate(shades):
        out.append(f"q 0.6 0 0 0.6 {5 + 65 * (i % 3)} {135 - 65 * (i // 3) + (0 if i < 12 else 0)} cm 0 0 100 100 re W n /{n} sh Q")
    out[9:] = [o.replace(" cm", " cm", 1) for o in out[9:]]
    pages = [("\n".join(out[:9]), "/Shading << " + " ".join(f"/{k} {v}" for k, v in shades.items()) + " >>", "")]
    out = [f"q 0.9 0 0 0.9 {5 + 100 * (i % 2)} {105 - 100 * (i // 2)} cm 0 0 100 100 re W n /{n} sh Q" for i, n in enumerate("JKL")]
    pages.append(("\n".join(out), pages[0][1], ""))
    p.write("shadings", pages)


def patterns():
    p = Pdf()
    line = "<< /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >>"
    dots = p.add(stream("0 0.5 0.2 rg 2 2 5 5 re f 1 0 0 RG 0 0 m 10 10 l S", "/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 10 10] /XStep 12 /YStep 11 /Resources << >> /Matrix [1 0 0 1 3 2]"))
    plain = p.add(stream("0 0 6 6 re f 6 6 6 6 re f", "/PatternType 1 /PaintType 2 /TilingType 1 /BBox [0 0 12 12] /XStep 12 /YStep 12 /Resources << >>"))
    turned = p.add(stream("0 0 1 rg 0 0 8 4 re f", "/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 10 10] /XStep 10 /YStep 10 /Resources << >> /Matrix [0.8 0.6 -0.6 0.8 0 0]"))
    wide = p.add(stream("0.9 0.5 0 rg 0 0 300 150 re f 1 1 1 rg 40 40 30 30 re f", "/PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 400 400] /XStep 400 /YStep 400 /Resources << >>"))
    shade = f"<< /PatternType 2 /Shading << /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 200 0] /Extend [true true] /Function {line} >> >>"
    font = "/Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> >>"
    p.write("patterns", [(
        "/Pattern cs /Dots scn 10 110 80 80 re f /PCS cs 1 0 0 /Plain scn 110 110 m 190 110 l 150 190 l f 0 0.6 0 /Plain scn 110 160 20 30 re f "
        "/Pattern cs /Turned scn 10 60 80 40 re f /Wide scn 100 60 90 40 re f /Shade scn BT /F 50 Tf 10 15 Td (Text) Tj ET "
        "/Pattern CS /Shade SCN 6 w 140 10 m 190 50 l S /Dots SCN 12 w 140 50 m 190 10 l S",
        f"{font} /ColorSpace << /PCS [/Pattern /DeviceRGB] >> /Pattern << /Dots {dots} /Plain {plain} /Turned {turned} /Wide {wide} /Shade {shade} >>", "")])


BLENDS = ["Normal", "Multiply", "Screen", "Overlay", "Darken", "Lighten", "ColorDodge", "ColorBurn", "HardLight", "SoftLight", "Difference",
          "Exclusion", "Hue", "Saturation", "Color", "Luminosity"]


def transparency():
    p = Pdf()
    states = " ".join(f"/B{i} << /BM /{b} >>" for i, b in enumerate(BLENDS))
    out = []
    for i in range(16):
        x, y = 5 + 48 * (i % 4), 150 - 48 * (i // 4)
        out.append(f"q /B0 gs 0.9 0.6 0.2 rg {x} {y} 30 30 re f 0.2 0.3 0.7 rg {x} {y} 15 15 re f /B{i} gs 0.3 0.8 0.5 rg {x + 8} {y + 8} 30 30 re f Q")
    line = "<< /FunctionType 2 /Domain [0 1] /C0 [0] /C1 [1] /N 1 >>"
    group = "/Type /XObject /Subtype /Form /BBox [0 0 200 200] /Group << /S /Transparency /CS /DeviceGray >>"
    fade = p.add(stream("/S sh", f"{group} /Resources << /Shading << /S << /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 200 0] /Function {line} >> >> >>"))
    half = p.add(stream("/G gs 0 g 100 100 60 60 re f", f"{group} /Resources << /ExtGState << /G << /ca 0.5 >> >> >>"))
    pair = p.add(stream("1 0 0 rg 20 20 60 60 re f 0 0 1 rg 50 50 60 60 re f", "/Type /XObject /Subtype /Form /BBox [0 0 200 200] /Group << /S /Transparency >> /Resources << >>"))
    loose = p.add(stream("1 0 0 rg 20 20 60 60 re f 0 0 1 rg 50 50 60 60 re f", "/Type /XObject /Subtype /Form /BBox [0 0 90 200] /Matrix [0.7 0.2 0 0.7 100 0] /Resources << >>"))
    more = (f"/ExtGState << /H << /ca 0.5 /CA 0.4 >> /L << /SMask << /Type /Mask /S /Luminosity /G {fade} >> >> /A << /SMask << /Type /Mask /S /Alpha /G {half} >> >> "
            f"/N << /SMask /None >> /M << /BM /Multiply /ca 0.8 >> >> /XObject << /Pair {pair} /Loose {loose} >>")
    p.write("transparency", [("\n".join(out), f"/ExtGState << {states} >>", ""), (
        "q /H gs /Pair Do 1 0 0 1 0 0 cm /Loose Do Q q /L gs 0 0.5 0 rg 0 120 200 30 re f 0 G 5 w 0 160 m 200 170 l S Q "
        "q /A gs 0.8 0 0.8 rg 90 90 80 80 re f /N gs 0 180 20 20 re f Q q /M gs 0.9 0.9 0.2 rg 0 40 200 20 re f /Pair Do Q "
        "q /H gs 0 0 1 RG 0.9 0.4 0.1 rg 8 w 140 20 40 40 re B Q", more, "")])


def images():
    p = Pdf()
    r = random.Random(5)
    w = h = 24
    rgb = bytes(v for y in range(h) for x in range(w) for v in (x * 10, y * 10, (x ^ y) * 8 & 255))
    gray = bytes((x * 8 + y * 3) & 255 for y in range(64) for x in range(64))
    image = "/Type /XObject /Subtype /Image"
    soft = p.add(stream(bytes(min(255, x * 11) for y in range(h) for x in range(w)), f"{image} /Width 24 /Height 24 /ColorSpace /DeviceGray /BitsPerComponent 8"))
    small = p.add(stream(bytes([0, 255, 255, 0]), f"{image} /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Interpolate true"))
    bits = bytes(r.randrange(256) for _ in range(4 * 32))
    x = {
        "Rgb": stream(rgb, f"{image} /Width 24 /Height 24 /ColorSpace /DeviceRGB /BitsPerComponent 8"),
        "Smooth": stream(rgb, f"{image} /Width 24 /Height 24 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Interpolate true"),
        "Gray": stream(gray, f"{image} /Width 64 /Height 64 /ColorSpace /DeviceGray /BitsPerComponent 8"),
        "Soft": stream(rgb, f"{image} /Width 24 /Height 24 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask {soft}"),
        "Other": stream(rgb, f"{image} /Width 24 /Height 24 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask {small}"),
        "Bits": stream(bits, f"{image} /Width 32 /Height 32 /ColorSpace /DeviceGray /BitsPerComponent 1"),
        "Stencil": stream(bits, f"{image} /Width 32 /Height 32 /ImageMask true /BitsPerComponent 1"),
        "Listed": stream(bytes(r.randrange(256) for _ in range(8 * 16)), f"{image} /Width 16 /Height 16 /ColorSpace [/Indexed /DeviceRGB 15 <{''.join('%02x%02x%02x' % (i * 17, 255 - i * 17, i * 5) for i in range(16))}>] /BitsPerComponent 4"),
        "Key": stream(rgb, f"{image} /Width 24 /Height 24 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Mask [0 100 0 255 0 255]"),
        "Cmyk": stream(bytes(v for y in range(h) for x in range(w) for v in (x * 10, y * 10, 100, 20)), f"{image} /Width 24 /Height 24 /ColorSpace /DeviceCMYK /BitsPerComponent 8"),
        "Wide": stream(b"".join(struct.pack(">H", v * 257) for v in gray[:32 * 32]), f"{image} /Width 32 /Height 32 /ColorSpace /DeviceGray /BitsPerComponent 16 /Decode [1 0]"),
        "Tall": stream(bytes((x * y) & 255 for y in range(300) for x in range(200)), f"{image} /Width 200 /Height 300 /ColorSpace /DeviceGray /BitsPerComponent 8"),
    }
    names = " ".join(f"/{k} {p.add(v)}" for k, v in x.items())
    out = [f"q 44 0 0 44 {4 + 49 * (i % 4)} {152 - 49 * (i // 4)} cm {'0.8 0.2 0 rg ' if n == 'Stencil' else ''}/{n} Do Q" for i, n in enumerate(x)]
    out.append("q 30 10 -10 30 15 5 cm /Rgb Do Q q 30 10 -10 30 65 5 cm /Smooth Do Q")
    out.append("q 30 0 0 30 110 8 cm BI /W 4 /H 4 /CS /RGB /BPC 8 /F /AHx ID " + "".join("%02x%02x%02x" % (i * 16, 0, 255 - i * 16) for i in range(16)) + "> EI Q 0 g 150 8 30 30 re f")

    def size(data):
        i = 2
        while True:
            m, n = data[i + 1], struct.unpack(">H", data[i + 2:i + 4])[0]
            if m in (0xC0, 0xC1, 0xC2):
                return struct.unpack(">HH", data[i + 5:i + 9])[::-1]
            i += 2 + n
    photos, second = "", []
    for i, (n, space) in enumerate([("baseline", "RGB"), ("gray", "Gray"), ("progressive", "RGB"), ("cmyk-1", "CMYK"), ("ycck", "CMYK"), ("restart", "RGB"), ("444", "RGB")]):
        data = open(f"{JPEGS}/{n}.jpg", "rb").read()
        ref = p.add(stream(data, f"{image} /Width {size(data)[0]} /Height {size(data)[1]} /ColorSpace /Device{space} /BitsPerComponent 8 /Filter /DCTDecode", False))
        photos += f"/J{i} {ref} "
        second.append(f"q 60 0 0 60 {5 + 65 * (i % 3)} {135 - 65 * (i // 3)} cm /J{i} Do Q")
    # Group 4: a white line, a line of 8 white, 16 black and 8 white, the same again by vertical codes, then the end.
    code = "1" + "001" + "10011" + "0000010111"[:10] + "1" + "1" * 3 * 5 + "000000000001000000000001"
    fax = int(code.ljust((len(code) + 7) // 8 * 8, "0"), 2).to_bytes((len(code) + 7) // 8, "big")
    j3 = p.add(stream(fax, f"{image} /Width 32 /Height 7 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 32 /Rows 7 >>", False))
    p.write("images", [("\n".join(out), f"/XObject << {names} >>", ""),
                       ("\n".join(second) + " q 90 0 0 40 75 10 cm /C Do Q", f"/XObject << {photos} /C {j3} >>", "")])


def pages():
    p = Pdf()
    on, off = p.add("<< /Type /OCG /Name (on) >>"), p.add("<< /Type /OCG /Name (off) >>")
    look = p.add(stream("0.2 0.6 1 rg 0 0 50 20 re f 0 G 2 w 1 1 48 18 re S", "/Type /XObject /Subtype /Form /BBox [0 0 50 20] /Resources << >>"))
    note = f"/Annots [<< /Type /Annot /Subtype /Stamp /Rect [20 20 120 60] /AP << /N {look} >> >> << /Type /Annot /Subtype /Stamp /F 2 /Rect [120 20 180 60] /AP << /N {look} >> >>]"
    marks = f"/Properties << /On {on} /Off {off} >>"
    font = "/Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >> >>"
    shape = "0.8 0.9 0.8 rg 0 0 300 300 re f 1 0 0 rg 30 40 50 100 re f 0 g BT /F 20 Tf 30 150 Td (Turned) Tj ET "
    layers = "/OC /On BDC 0 0 1 rg 90 40 30 30 re f EMC /OC /Off BDC 0 1 0 rg 90 80 30 30 re f EMC "
    todo = []
    for turn in (0, 90, 180, 270):
        todo.append((shape + layers, f"{font} {marks}", f"/MediaBox [0 0 220 180] /CropBox [10 20 210 170] /Rotate {turn} {note}"))
    p.write("pages", todo, f"/OCProperties << /OCGs [{on} {off}] /D << /OFF [{off}] >> >>")


for make in (paths, text, fonts, colors, shadings, patterns, transparency, images, pages):
    make()
