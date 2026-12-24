"""Make `../../fixtures/frames_faces.ttc`: small faces that differ in what the choice of a face looks at. The first
one has curves, contours that start off the curve and glyphs made of others at odd scales, the last one curves of CFF;
the rest have boxes.

    python3 make_faces.py > ../../fixtures/frames_faces.ttc
"""
import random, struct, sys

rnd = random.Random(5)


def u16(*v):
    return b"".join(struct.pack(">H", x & 0xFFFF) for x in v)


def u32(*v):
    return struct.pack(">%dI" % len(v), *v)


def simple(contours):
    """A glyph from contours of (x, y, on)."""
    points = [p for c in contours for p in c]
    ends, n = [], -1
    for c in contours:
        n += len(c)
        ends.append(n)
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    out = u16(len(contours), min(xs), min(ys), max(xs), max(ys), *ends, 0) + bytes(p[2] for p in points)
    for v in (xs, ys):
        out += u16(*[b - a for a, b in zip([0] + v, v)])
    return out + b"\0" * (-len(out) % 4)


def box(x0, y0, x1, y1):
    return simple([[(x0, y0, 1), (x0, y1, 1), (x1, y1, 1), (x1, y0, 1)]])


def composite(parts):
    out = u16(-1, 0, 0, 0, 0)
    for i, (gid, flags, args, scale) in enumerate(parts):
        out += u16(flags | (0x20 if i + 1 < len(parts) else 0), gid, *args, *[round(s * 16384) for s in scale])
    return out + b"\0" * (-len(out) % 4)


def cmap12(mapping):
    groups = [(c, c, g) for c, g in sorted(mapping.items())]
    return u16(12, 0) + u32(16 + 12 * len(groups), 0, len(groups)) + b"".join(u32(*g) for g in groups)


def cmap(records):
    head, body = u16(0, len(records)), b""
    for platform, encoding, data in records:
        head += u16(platform, encoding) + u32(4 + 8 * len(records) + len(body))
        body += data
    return head + body


def names(families, ps, mac=False):
    records = [(3, 1, lang, 1, f.encode("utf-16be")) for f, lang in families]
    records.append((1, 0, 0, 6, ps.encode("mac-roman")) if mac else (3, 1, 0x409, 6, ps.encode("utf-16be")))
    head, body = u16(0, len(records), 6 + 12 * len(records)), b""
    for platform, encoding, lang, ident, text in records:
        head += u16(platform, encoding, lang, ident, len(text), len(body))
        body += text
    return head + body


def font(glyphs, mapping, families, ps, weight=400, italic=False, oblique=False, stretch=5, mono=False, units=1000, up=800, down=-200, records=None,
         mac=False, typo=None):
    glyf, loca = b"", [0]
    for g in glyphs:
        glyf += g
        loca.append(len(glyf))
    n = len(glyphs)
    selection = (1 if italic else 0) | (0x200 if oblique else 0) | (0x80 if typo else 0)
    ta, td = typo or (up, down)
    os2 = u16(4, 500, weight, stretch) + b"\0" * 54 + u16(selection, 32, 0xFFFF, ta, td, 0, 900, 200) + b"\0" * 18
    return {
        b"OS/2": os2[:96],
        b"cmap": cmap(records or [(3, 10, cmap12(mapping))]),
        b"glyf": glyf,
        b"head": u32(0x10000, 0, 0, 0x5F0F3CF5) + u16(0, units) + b"\0" * 16 + u16(0, 0, 1000, 1000, 0, 8, 2, 1, 0),
        b"hhea": u32(0x10000) + u16(up, down) + b"\0" * 26 + u16(n),
        b"hmtx": b"".join(u16(600 if mono else 400 + 31 * (i % 13), 0) for i in range(n)),
        b"loca": u32(*loca),
        b"maxp": u32(0x10000) + u16(n) + b"\0" * 26,
        b"name": names(families, ps, mac),
        b"post": u32(0x30000, 0, 0, 1 if mono else 0) + b"\0" * 16,
    }


def boxes(chars, *args, **more):
    glyphs, mapping = [box(100, 0, 500, 700)], {}
    for i, c in enumerate(chars):
        mapping[ord(c)] = len(glyphs)
        glyphs.append(box(40 + 7 * i, -60 + 13 * i, 420 + 5 * i, 500 + 9 * i))
    return font(glyphs, mapping, *args, **more)


def odd():
    glyphs = [box(100, 0, 500, 700)]
    for i in range(60):
        contours = []
        for _ in range(rnd.randint(1, 3)):
            n = rnd.randint(1, 14)
            contours.append([(rnd.randint(-150, 1100), rnd.randint(-250, 950), rnd.random() < 0.55) for _ in range(n)])
        glyphs.append(simple(contours))
    for i in range(30):
        parts = []
        for _ in range(rnd.randint(1, 3)):
            kind = rnd.randint(0, 3)
            flags = [3, 3 | 8, 3 | 0x40, 3 | 0x80][kind]
            scale = [rnd.uniform(-1.2, 1.2) for _ in range([0, 1, 2, 4][kind])]
            # Some parts are made of parts themselves.
            gid = rnd.randint(1, len(glyphs) - 1)
            parts.append((gid, flags, (rnd.randint(-200, 200), rnd.randint(-200, 200)), scale))
        glyphs.append(composite(parts))
    mapping = {(0x21 if i < 40 else 0x4E00) + i: i + 1 for i in range(len(glyphs) - 1)}
    return font(glyphs, mapping, [("Odd Shapes", 0x409)], "OddShapes", weight=950, stretch=2)


def index(items):
    """An INDEX of a CFF font, with offsets of two bytes."""
    if not items:
        return u16(0)
    at, offsets = 1, [1]
    for d in items:
        at += len(d)
        offsets.append(at)
    return u16(len(items)) + b"\x02" + u16(*offsets) + b"".join(items)


def number(v):
    return b"\x1c" + u16(v)


def curves():
    """A CFF font of random contours."""
    strings = []
    for _ in range(50):
        s, x, y = b"", 0, 0
        for _ in range(rnd.randint(1, 3)):
            nx, ny = rnd.randint(-100, 900), rnd.randint(-200, 900)
            s += number(nx - x) + number(ny - y) + b"\x15"
            x, y = nx, ny
            for _ in range(rnd.randint(1, 6)):
                curved = rnd.random() < 0.7
                for _ in range(3 if curved else 1):
                    nx, ny = rnd.randint(-100, 1000), rnd.randint(-200, 900)
                    s += number(nx - x) + number(ny - y)
                    x, y = nx, ny
                s += b"\x08" if curved else b"\x05"
        strings.append(s + b"\x0e")
    head = b"\x01\x00\x04\x02" + index([b"OddCurves"])
    private = b"\x8b\x14"  # defaultWidthX 0
    size = len(head) + len(index([b"\0" * 11])) + 2 + 2
    chars = index(strings)
    top = number(size) + b"\x11" + number(len(private)) + number(size + len(chars)) + b"\x12"
    cff = head + index([top]) + u16(0) + u16(0) + chars + private
    mapping = {0x21 + i: i for i in range(1, len(strings))}
    out = font([b""] * len(strings), mapping, [("Odd Curves", 0x409)], "OddCurves", weight=950, stretch=2, typo=(0, 0), up=0, down=0)
    del out[b"glyf"], out[b"loca"]
    out[b"CFF "] = cff
    return out


L, W = "AbM.\u00b7\u00e9", "\u6f22\u5b57"
US, DE, JP = 0x409, 0x407, 0x411
unicode_map = {ord("A"): 1, 0xE9: 2}
FACES = [
    odd(),
    boxes(L, [("Menlo", US)], "Menlo-Bold", weight=700),
    boxes(L, [("DejaVu Sans Mono", US)], "DejaVuSansMono", mono=True),
    boxes(L, [("DejaVu Sans Mono", US)], "DejaVuSansMono-Oblique", mono=True, oblique=True),
    boxes(L, [("DejaVu Sans", US)], "DejaVuSans"),
    boxes(L + W, [("Noto Sans CJK JP", US)], "NotoSansCJKjp-Bold", weight=700),
    boxes(L + W, [("Noto Sans CJK JP", US)], "NotoSansCJKjp-Regular"),
    boxes(L + W, [("Noto Sans CJK SC", US)], "NotoSansCJKsc-Regular"),
    boxes(W, [("WenQuanYi Zen Hei", US)], "WenQuanYiZenHei"),
    boxes(L + W, [("Arial Unicode MS", US)], "ArialUnicodeMS"),
    boxes(L + W, [("Aardvark", US)], "Aardvark-B"),
    boxes(L + W, [("Aardvark", US)], "Aardvark-A"),
    boxes(L + W, [("Aardvark Mono", US)], "AardvarkMono", mono=True),
    boxes(L + W, [("Aardvark Condensed", US)], "AardvarkCondensed", stretch=3),
    boxes(L + W, [("Zebra", US)], "Zebra-Light", weight=300),
    boxes(L + W, [("Zebra", US)], "Zebra-Medium", weight=500),
    boxes(L + W, [("Zebra", US)], "Zebra-Italic", italic=True),
    boxes(L + W, [("Menlo Fallback", US)], ".LastResort"),
    boxes(L + W, [("last resort high", US)], "Hidden"),
    boxes(L + W, [("Zulu", DE), ("Noto Sans", US)], "NotoSans-Regular"),
    boxes(L + W, [("\u7b49\u5e45", JP), ("Yu Gothic UI", DE)], "YuGothic", mac=True),
    boxes(L[:4], [("Consolas", US)], "Consolas", mono=True),
    # A character of the Macintosh's table leads past the last glyph: the face is refused.
    font([box(1, 1, 9, 9)] * 3, {}, [("Liberation Mono", US)], "Refused", mono=True,
         records=[(1, 0, u16(6, 12, 0, 0x41, 1, 7)), (3, 10, cmap12(unicode_map))]),
    # Only the Macintosh's table has the letter b.
    font([box(1, 1, 9, 9)] * 4, {}, [("Liberation Mono", US)], "MacOnly", mono=True,
         records=[(1, 0, u16(6, 14, 0, 0x61, 2, 3, 3)), (3, 10, cmap12(unicode_map))]),
    # The letter b has a glyph without an outline.
    font([box(1, 1, 900, 900), box(9, 9, 700, 800), b""], {ord("A"): 1, ord("b"): 2}, [("Menlo", US)], "Blank", up=0, down=0, typo=(700, -300)),
    # The better table comes second and lacks what the first has.
    font([box(1, 1, 900, 900), box(9, 9, 700, 800), box(9, 9, 300, 300)], {}, [("Menlo", US)], "TwoTables",
         records=[(0, 3, u16(6, 14, 0, 0x61, 2, 1, 1)), (3, 10, cmap12(unicode_map))]),
    curves(),
]

count = len(FACES)
at = 12 + 4 * count
offsets, body = [], b""
for tables in FACES:
    offsets.append(at + len(body))
    head = (b"OTTO" if b"CFF " in tables else u32(0x10000)) + u16(len(tables), 128, 3, 32)
    where = at + len(body) + 12 + 16 * len(tables)
    data = b""
    for tag, d in sorted(tables.items()):
        head += tag + u32(0, where + len(data), len(d))
        data += d + b"\0" * (-len(d) % 4)
    body += head + data
sys.stdout.buffer.write(b"ttcf" + u32(0x10000, count, *offsets) + body)
