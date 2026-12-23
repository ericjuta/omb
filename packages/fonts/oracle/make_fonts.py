"""Make the fonts of `fixtures/` and what fontTools says about them. All glyphs are boxes drawn here.

    python make_fonts.py ../fixtures
"""
import io, os, sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._c_m_a_p import CmapSubtable

out = sys.argv[1]
NAMES = [".notdef", "space", "A", "B", "eacute", "f_i", "uni4E00", "box.alt", "u1F600", "both"]
CHARS = {0x20: "space", 0x41: "A", 0x42: "B", 0xE9: "eacute", 0xFB01: "f_i", 0x4E00: "uni4E00", 0x1F600: "u1F600"}
WIDTHS = {n: 200 + 37 * i for i, n in enumerate(NAMES)}


def box(pen, i):
    pen.moveTo((10, 0))
    pen.lineTo((10, 100 + i))
    pen.lineTo((90 + i, 100 + i))
    pen.lineTo((90 + i, 0))
    pen.closePath()


def table(platform, encoding, form, mapping):
    t = CmapSubtable.newSubtable(form)
    t.platformID, t.platEncID, t.format, t.language, t.cmap = platform, encoding, form, 0, mapping
    if form == 12:
        t.reserved = t.length = t.nGroups = 0
    return t


def finish(b):
    b.setupHorizontalMetrics({n: (WIDTHS[n], 0) for n in NAMES})
    b.setupHorizontalHeader(ascent=800, descent=-200)
    b.setupNameTable({"familyName": "Omb Boxes", "styleName": "Bold"})
    b.setupOS2(usWeightClass=700, fsSelection=0x20 | 1, version=4)
    b.font["head"].created = b.font["head"].modified = 3_800_000_000
    b.font.recalcTimestamp = False


def truetype():
    b = FontBuilder(1000, isTTF=True)
    b.setupGlyphOrder(NAMES)
    b.setupCharacterMap(CHARS)
    glyphs = {}
    for i, n in enumerate(NAMES):
        p = TTGlyphPen(glyphs)
        if n == "both":
            p.addComponent("A", (1, 0, 0, 1, 0, 0))
            p.addComponent("B", (1, 0, 0, 1, 100, 0))
        elif n != "space":
            box(p, i)
        glyphs[n] = p.glyph()
    b.setupGlyf(glyphs)
    finish(b)
    b.setupPost(isFixedPitch=1, italicAngle=-12, keepGlyphNames=True)
    small = {c: n for c, n in CHARS.items() if c < 0x10000}
    mac = {0x20: "space", 0x41: "A", 0x42: "B", 0x8E: "eacute"}
    b.font["cmap"].tables = [table(1, 0, 0, mac), table(3, 0, 6, {0xF041: "A", 0xF042: "B"}), table(3, 1, 4, small), table(3, 10, 12, CHARS)]
    b.save(os.path.join(out, "boxes.ttf"))


def cff(cid):
    b = FontBuilder(1000, isTTF=False)
    b.setupGlyphOrder(NAMES)
    b.setupCharacterMap(CHARS)
    strings = {}
    for i, n in enumerate(NAMES):
        p = T2CharStringPen(WIDTHS[n], None)
        if n != "space":
            box(p, i)
        strings[n] = p.getCharString()
    b.setupCFF("OmbBoxes", {"FullName": "Omb Boxes"}, strings, {})
    finish(b)
    b.setupPost()
    f = b.font
    if cid:
        from fontTools.cffLib import FDArrayIndex, FDSelect, FontDict
        top = f["CFF "].cff.topDictIndex[0]
        cs = top.CharStrings
        fd = FontDict()
        fd.Private, fd.FontName = top.Private, "OmbBoxes-0"
        fd.setCFF2(False) if hasattr(fd, "setCFF2") else None
        array = FDArrayIndex()
        array.strings, array.GlobalSubrs = None, top.GlobalSubrs
        array.append(fd)
        select = FDSelect()
        select.format, select.gidArray = 3, [0] * len(NAMES)
        order = [".notdef"] + ["cid%05d" % (100 + 7 * i) for i in range(1, len(NAMES))]
        for a, c in zip(NAMES, order):
            if a != c:
                cs.charStrings[c] = cs.charStrings.pop(a)
        top.ROS, top.CIDCount, top.FDArray, top.FDSelect, top.charset = ("Adobe", "Identity", 0), 65535, array, select, order
        del top.Private
        cs.fdArray, cs.fdSelect = array, select
        for name in ("Encoding",):
            if hasattr(top, name):
                delattr(top, name)
    data = io.BytesIO()
    f["CFF "].cff.compile(data, f, isCFF2=False)
    with open(os.path.join(out, "boxes-cid.cff" if cid else "boxes.cff"), "wb") as o:
        o.write(data.getvalue())
    if not cid:
        f.save(os.path.join(out, "boxes.otf"))


truetype()
cff(False)
cff(True)
font = TTFont(os.path.join(out, "boxes.ttf"))
with open(os.path.join(out, "boxes.txt"), "w") as o:
    for i, n in enumerate(font.getGlyphOrder()):
        drawn = font["glyf"][n].numberOfContours != 0
        o.write(f"glyph {i} {n} {font['hmtx'][n][0]} {str(drawn).lower()}\n")
    for t in font["cmap"].tables:
        for c, n in sorted(t.cmap.items()):
            o.write(f"cmap {t.platformID} {t.platEncID} {c} {font.getGlyphID(n)}\n")
