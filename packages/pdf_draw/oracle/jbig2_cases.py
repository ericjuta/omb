"""Makes a PDF with images in JBIG2, one page for each, with an encoder of its own.

usage: python3 jbig2_cases.py OUT_FILE
"""
import os
import random
import re
import struct
import sys

QE = [(0x5601, 1, 1, 1), (0x3401, 2, 6, 0), (0x1801, 3, 9, 0), (0x0AC1, 4, 12, 0), (0x0521, 5, 29, 0), (0x0221, 38, 33, 0), (0x5601, 7, 6, 1), (0x5401, 8, 14, 0),
      (0x4801, 9, 14, 0), (0x3801, 10, 14, 0), (0x3001, 11, 17, 0), (0x2401, 12, 18, 0), (0x1C01, 13, 20, 0), (0x1601, 29, 21, 0), (0x5601, 15, 14, 1),
      (0x5401, 16, 14, 0), (0x5101, 17, 15, 0), (0x4801, 18, 16, 0), (0x3801, 19, 17, 0), (0x3401, 20, 18, 0), (0x3001, 21, 19, 0), (0x2801, 22, 19, 0),
      (0x2401, 23, 20, 0), (0x2201, 24, 21, 0), (0x1C01, 25, 22, 0), (0x1801, 26, 23, 0), (0x1601, 27, 24, 0), (0x1401, 28, 25, 0), (0x1201, 29, 26, 0),
      (0x1101, 30, 27, 0), (0x0AC1, 31, 28, 0), (0x09C1, 32, 29, 0), (0x08A1, 33, 30, 0), (0x0521, 34, 31, 0), (0x0441, 35, 32, 0), (0x02A1, 36, 33, 0),
      (0x0221, 37, 34, 0), (0x0141, 38, 35, 0), (0x0111, 39, 36, 0), (0x0085, 40, 37, 0), (0x0049, 41, 38, 0), (0x0025, 42, 39, 0), (0x0015, 43, 40, 0),
      (0x0009, 44, 41, 0), (0x0005, 45, 42, 0), (0x0001, 45, 43, 0), (0x5601, 46, 46, 0)]


class Encoder:
    """The arithmetic encoder of annex E."""

    def __init__(self, states=None):
        self.states = {} if states is None else states
        self.start()

    def start(self):
        self.a, self.c, self.ct, self.out = 0x8000, 0, 12, bytearray(b"\0")

    def byte_out(self):
        if self.out[-1] == 0xFF:
            self.out.append((self.c >> 20) & 0xFF)
            self.c &= 0xFFFFF
            self.ct = 7
            return
        if self.c >= 0x8000000:
            self.out[-1] += 1
            if self.out[-1] == 0xFF:
                self.c &= 0x7FFFFFF
                self.out.append((self.c >> 20) & 0xFF)
                self.c &= 0xFFFFF
                self.ct = 7
                return
        self.out.append((self.c >> 19) & 0xFF)
        self.c &= 0x7FFFF
        self.ct = 8

    def bit(self, key, d):
        i, mps = self.states.get(key, (0, 0))
        qe, nmps, nlps, switch = QE[i]
        self.a -= qe
        if d == mps:
            if self.a & 0x8000:
                self.c += qe
                return
            if self.a < qe:
                self.a = qe
            else:
                self.c += qe
            self.states[key] = (nmps, mps)
        else:
            if self.a < qe:
                self.c += qe
            else:
                self.a = qe
            self.states[key] = (nlps, mps ^ switch)
        while not self.a & 0x8000:
            self.a <<= 1
            self.c <<= 1
            self.ct -= 1
            if self.ct == 0:
                self.byte_out()

    def finish(self):
        t = self.c + self.a
        self.c |= 0xFFFF
        if self.c >= t:
            self.c -= 0x8000
        for _ in range(2):
            self.c <<= self.ct
            self.byte_out()
        data = bytes(self.out[1:])
        return data + (b"\xac" if data[-1:] == b"\xff" else b"\xff\xac")

    def integer(self, which, v):
        prev = 1

        def put(d):
            nonlocal prev
            self.bit((which, prev), d)
            prev = prev << 1 | d if prev < 256 else (prev << 1 | d) & 511 | 256
        if v is None:
            for d in (1, 0, 0, 0):
                put(d)
            return
        put(int(v < 0))
        v = abs(v)
        for k, (bits, low, high) in enumerate([(2, 0, 4), (4, 4, 20), (6, 20, 84), (8, 84, 340), (12, 340, 4436), (32, 4436, 1 << 32)]):
            if v < high:
                for d in [1] * k + ([0] if k < 5 else []):
                    put(d)
                for i in reversed(range(bits)):
                    put((v - low) >> i & 1)
                return

    def symbol(self, bits, v):
        prev = 1
        for i in reversed(range(bits)):
            d = v >> i & 1
            self.bit(("id", prev), d)
            prev = prev << 1 | d


class Bits:
    """Bits for codes that are not arithmetic."""

    def __init__(self):
        self.s = ""

    def put(self, v, n):
        self.s += format(v, f"0{n}b") if n else ""

    def align(self):
        self.s += "0" * (-len(self.s) % 8)

    def add(self, data):
        self.align()
        self.s += "".join(format(b, "08b") for b in data)

    def done(self):
        self.align()
        return bytes(int(self.s[i:i + 8], 2) for i in range(0, len(self.s), 8))


def at(p, x, y):
    return p[y][x] if 0 <= y < len(p) and 0 <= x < len(p[y]) else 0


ROWS = {0: [(-2, -2, 2), (-1, -3, 3), (0, -4, -1)], 1: [(-2, -1, 2), (-1, -2, 3), (0, -3, -1)], 2: [(-2, -1, 1), (-1, -2, 2), (0, -2, -1)], 3: [(-1, -3, 2), (0, -4, -1)]}
USUAL = {0: [(3, -1), (-3, -1), (2, -2), (-2, -2)], 1: [(3, -1)], 2: [(2, -1)], 3: [(2, -1)]}
EXTENDED = [(-2, 0), (0, -2), (-2, -1), (-1, -2), (1, -2), (2, -1), (-3, 0), (-4, 0), (2, -2), (3, -1), (-2, -2), (-3, -1)]
TYPICAL = {0: 0x9B25, 1: 0x0795, 2: 0x00E5, 3: 0x0195}


def generic(e, p, template=0, probes=None, typical=False, skip=None):
    places = [(x, y) for y, a, b in ROWS[template] for x in range(a, b + 1)]
    if probes:
        for old, new in zip(EXTENDED if len(probes) == 12 else USUAL[template], probes):
            places[places.index(old)] = ("moved",) + new
        places = [q[1:] if q[0] == "moved" else q for q in places]
    same = False
    for y in range(len(p)):
        if typical:
            now = p[y] == (p[y - 1] if y else [0] * len(p[y]))
            e.bit(("gb", TYPICAL[template]), int(now != same))
            same = now
            if same:
                continue
        for x in range(len(p[y])):
            if skip and skip[y][x]:
                continue
            c = 0
            for dx, dy in places:
                c = c << 1 | at(p, x + dx, y + dy)
            e.bit(("gb", c), p[y][x])


def refine(e, p, old, dx=0, dy=0, template=0, probes=((-1, -1), (-1, -1)), typical=False):
    same = False
    for y in range(len(p)):
        flat = lambda x: len({at(old, x - dx + i, y - dy + j) for i in (-1, 0, 1) for j in (-1, 0, 1)}) == 1
        if typical:
            now = all(not flat(x) or p[y][x] == at(old, x - dx, y - dy) for x in range(len(p[y])))
            e.bit(("gr", 16 if template == 0 else 8), int(now != same))
            same = now
        for x in range(len(p[y])):
            if same and flat(x):
                continue
            q, r = x - dx, y - dy
            if template == 0:
                (ax, ay), (bx, by) = probes
                v = [at(p, x + ax, y + ay), at(p, x, y - 1), at(p, x + 1, y - 1), at(p, x - 1, y), at(old, q + bx, r + by), at(old, q, r - 1), at(old, q + 1, r - 1)]
                v += [at(old, q + i, r) for i in (-1, 0, 1)] + [at(old, q + i, r + 1) for i in (-1, 0, 1)]
            else:
                v = [at(p, x - 1, y - 1), at(p, x, y - 1), at(p, x + 1, y - 1), at(p, x - 1, y), at(old, q, r - 1)] + [at(old, q + i, r) for i in (-1, 0, 1)]
                v += [at(old, q, r + 1), at(old, q + 1, r + 1)]
            c = 0
            for d in v:
                c = c << 1 | d
            e.bit(("gr", c), p[y][x])


STANDARD = {}


def standard(name):
    return STANDARD[name]


def codes(lines):
    """Prefixes by the order of the lines: (length, extra, low, kind)."""
    out, code = [], 0
    for n in range(1, max(l[0] for l in lines) + 1):
        code <<= 1
        for l in lines:
            if l[0] == n:
                out.append((format(code, f"0{n}b"),) + tuple(l[1:]))
                code += 1
    return out


def load_standard():
    texts = {"A": "1:4:0 2:8:16 3:16:272 3:32:65808", "B": "1:0:0 2:0:1 3:0:2 4:3:3 5:6:11 6:32:75 6:0:!0", "D": "1:0:1 2:0:2 3:0:3 4:3:4 5:6:12 5:32:76",
             "F": "2:7:0 3:7:128 3:8:256 4:9:-1024 4:8:-512 4:7:-256 4:5:-32 4:9:512 4:10:1024 5:10:-2048 5:6:-128 5:5:-64 6:32:<-2049 6:32:2048",
             "H": "2:1:0 2:0:!0 3:4:4 4:0:-1 4:4:22 4:5:38 5:0:2 5:6:70 5:7:134 6:0:3 6:1:20 6:7:262 6:10:646 7:0:-2 7:8:390 8:3:-15 8:1:-5 9:1:-7 9:0:-3 9:32:<-16 9:32:1670",
             "K": "1:0:1 2:1:2 4:0:4 4:1:5 5:1:7 5:2:9 6:2:13 7:2:17 7:3:21 7:4:29 7:5:45 7:6:77 7:32:141",
             "N": "1:0:0 3:0:-2 3:0:-1 3:0:1 3:0:2",
             "O": "1:0:0 3:0:-1 3:0:1 4:0:-2 4:0:2 5:1:-4 5:1:3 6:2:-8 6:2:5 7:4:-24 7:4:9 7:32:<-25 7:32:25"}
    for name, text in texts.items():
        STANDARD[name] = codes([(int(a), int(b), int(c.strip("<!")), c[0] if c[0] in "<!" else "") for a, b, c in (p.split(":") for p in text.split())])


def coded(b, table, v):
    for prefix, extra, low, kind in table:
        if v is None and kind == "!":
            b.s += prefix
            return
        if v is not None and (kind == "<" and v <= low or kind == "" and low <= v < low + (1 << extra)):
            b.s += prefix
            b.put(low - v if kind == "<" else v - low, extra)
            return
    raise ValueError(v)


def number_bits(n):
    return (n - 1).bit_length() if n > 1 else 0


def region(p, x, y, how=0):
    return struct.pack(">IIIIB", len(p[0]), len(p), x, y, how)


def signed(pairs):
    return bytes(v & 255 for q in pairs for v in q)


def symbols(new, template=0, known=(), refined=None, export=None, keep=False, use=False, encoder=None, huffman=False):
    """A dictionary. `new` is sorted by height. `refined` gives for each its parts: (number, dx, dy) or a list of (number, s, t, refined)."""
    e = encoder or Encoder()
    b = Bits()
    flags = int(huffman) | (2 if refined else 0) | (0x100 if use else 0) | (0x200 if keep else 0) | template << 10
    head = struct.pack(">H", flags) + (b"" if huffman else signed(USUAL[template])) + (signed([(-1, -1), (-1, -1)]) if refined else b"")
    total = len(known) + len(new)
    everything = list(known) + list(new)
    height, i = 0, 0
    while i < len(new):
        h = len(new[i])
        coded(b, standard("D"), h - height) if huffman else e.integer("dh", h - height)
        height, width, row = h, 0, []
        while i < len(new) and len(new[i]) == h:
            w = len(new[i][0])
            coded(b, standard("B"), w - width) if huffman else e.integer("dw", w - width)
            width = w
            if refined:
                parts = refined[i]
                if isinstance(parts, tuple):
                    n, dx, dy = parts
                    e.integer("ai", 1)
                    e.symbol(number_bits(total), n)
                    e.integer("rdx", dx)
                    e.integer("rdy", dy)
                    refine(e, new[i], everything[n], dx, dy)
                else:
                    e.integer("ai", len(parts))
                    text(e, None, everything, parts, total=total, refines=True)
            elif huffman:
                row.append(new[i])
            else:
                generic(e, new[i], template)
            i += 1
        coded(b, standard("B"), None) if huffman else e.integer("dw", None)
        if huffman:
            coded(b, standard("A"), 0)
            b.align()
            for y in range(h):
                b.s += "".join(str(v) for p in row for v in p[y])
                b.align()
    export = export if export is not None else [0] * len(known) + [1] * len(new)
    on, i = 0, 0
    while i < total:
        n = 0
        while i + n < total and export[i + n] == on:
            n += 1
        coded(b, standard("A"), n) if huffman else e.integer("ex", n)
        i += n
        on ^= 1
    head += struct.pack(">II", sum(export), len(new))
    return head + (b.done() if huffman else e.finish()), e


def text(e, b, everything, parts, total=None, refines=False, strip_bits=0, corner=1, turned=False, more=0):
    """The instances of a text region: rows of (strip, [(number, s, t, refined picture or None)])."""
    total = total or len(everything)
    if parts and not isinstance(parts[0][1], list):
        parts = [(0, parts)]
    step = 1 << strip_bits
    put = lambda which, table, v: coded(b, standard(table), v) if b else e.integer(which, v)
    put("dt", "K", 0) if not b else put("dt", "K", 1)
    base = 0 if not b else -step
    first = 0
    for strip, row in parts:
        put("dt", "K", (strip - base) // step)
        base = strip
        now = None
        for n, s, t, new in row:
            old = everything[n]
            long = len(new or old) if turned else len((new or old)[0])
            if now is None:
                put("fs", "F", s - first)
                first = now = s
            else:
                put("ds", "H", s - now - more)
                now = s
            if strip_bits:
                b.put(t, strip_bits) if b else e.integer("it", t)
            if b:
                b.s += b.ids[n]
            else:
                e.symbol(number_bits(total), n)
            if refines:
                b.put(int(new is not None), 1) if b else e.integer("ri", int(new is not None))
                if new is not None:
                    dw, dh = len(new[0]) - len(old[0]), len(new) - len(old)
                    put("rdw", "N", dw)
                    put("rdh", "N", dh)
                    put("rdx", "N", 0)
                    put("rdy", "N", 0)
                    if b:
                        # Contexts go on over the refinements of a region.
                        own = Encoder(b.states)
                        refine(own, new, old, dw >> 1, dh >> 1)
                        data = own.finish()
                        coded(b, standard("A"), len(data))
                        b.add(data)
                    else:
                        refine(e, new, old, dw >> 1, dh >> 1)
            now += long - 1
        put("ds", "H", None)


def text_region(size, x, y, everything, parts, how=0, huffman=False, refines=False, strip_bits=0, corner=1, turned=False, more=0, black=False, symbol_how=0):
    e, b = Encoder(), None
    flags = int(huffman) | int(refines) << 1 | strip_bits << 2 | corner << 4 | int(turned) << 6 | symbol_how << 7 | int(black) << 9 | (more & 31) << 10
    head = struct.pack(">IIIIB", size[0], size[1], x, y, how) + struct.pack(">H", flags)
    if huffman:
        head += struct.pack(">H", 0)
    if refines:
        head += signed([(-1, -1), (-1, -1)])
    head += struct.pack(">I", sum(len(r) for _, r in parts))
    if huffman:
        b = Bits()
        b.states = {}
        n = max(1, number_bits(len(everything)))
        for i in range(35):
            b.put(1 if i in (n, 32) else 0, 4)
        run = {n: "0", 32: "1"} if n < 32 else None
        lengths = [n] * len(everything)
        i = 0
        while i < len(lengths):
            if i and len(lengths) - i >= 3:
                k = min(6, len(lengths) - i)
                b.s += run[32]
                b.put(k - 3, 2)
                i += k
            else:
                b.s += run[n]
                i += 1
        b.align()
        b.ids = [format(i, f"0{n}b") for i in range(len(everything))]
    text(e, b, everything, parts, refines=refines, strip_bits=strip_bits, corner=corner, turned=turned, more=more)
    return head + (b.done() if b else e.finish())


def segment(number, kind, data, refers=(), page=1, length=None):
    out = struct.pack(">IB", number, kind)
    if len(refers) > 4:
        out += struct.pack(">I", 7 << 29 | len(refers)) + bytes((len(refers) + 8) // 8)
    else:
        out += bytes([len(refers) << 5])
    out += b"".join(struct.pack(">B" if number <= 256 else ">H", r) for r in refers)
    return out + struct.pack(">BI", page, len(data) if length is None else length) + data


def blob(w, h, seed):
    """A picture with lines, a disc and some noise."""
    r = random.Random(seed)
    p = [[0] * w for _ in range(h)]
    for y in range(h):
        for x in range(w):
            d = (x - w / 2) ** 2 / (w / 2.2) ** 2 + (y - h / 2) ** 2 / (h / 2.2) ** 2
            p[y][x] = int(0.45 < d < 1) ^ int(r.random() < 0.02)
    for y in range(h // 4, h // 3):
        p[y] = [1] * w
    return p


GLYPHS = ["01110 10001 10001 11111 10001 10001", "11110 10001 11110 10001 10001 11110", "0111 1000 1000 1000 1000 0111", "111 010 010 010 010 111", "1110001 1001001 1000111 1000011",
          "11111 10000 11110 10000 10000 11111 00001"]


def glyphs(scale=2):
    out = []
    for g in GLYPHS:
        rows = [[int(c) for c in r for _ in range(scale)] for r in g.split() for _ in range(scale)]
        out.append(rows)
    return sorted(out, key=lambda p: (len(p), len(p[0])))


def altered(p, seed, wider=0, higher=0):
    r = random.Random(seed)
    return [[at(p, x, y) ^ int(r.random() < 0.05) for x in range(len(p[0]) + wider)] for y in range(len(p) + higher)]


def fax(p):
    """The fourth group of fax codes. The codes of runs come from page/fax.blood."""
    source = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../page/fax.blood")).read()
    runs = [re.search(f'{n}_CODES: str = "(.*?)"', source)[1].split() for n in ("WHITE", "BLACK")]
    out = Bits()
    width = len(p[0])
    above = [0] * width

    def change(line, x, color):
        """The first pixel from x on that is not of this color."""
        while x < width and line[x] == color:
            x += 1
        return x

    for line in p:
        a0, color = -1, 0
        while a0 < width:
            a1 = change(line, max(a0, 0), color)
            b1 = a0 + 1
            while b1 < width and not (above[b1] != color and (above[b1 - 1] if b1 else 0) == color):
                b1 += 1
            b2 = change(above, b1, 1 - color)
            if b2 < a1:
                out.s += "0001"
                a0 = b2
            elif abs(a1 - b1) <= 3:
                out.s += {0: "1", 1: "011", 2: "000011", 3: "0000011", -1: "010", -2: "000010", -3: "0000010"}[a1 - b1]
                a0, color = a1, 1 - color
            else:
                a2 = change(line, a1, 1 - color)
                out.s += "001" + runs[color][a1 - max(a0, 0)] + runs[1 - color][a2 - a1]
                a0 = a2
        above = line
    out.s += "000000000001" * 2
    return out.done()


def cases():
    """Name, width, height, segments of the globals, segments of the page."""
    load_standard()
    out = []
    w, h = 61, 47
    for template in range(4):
        for typical in (False, True):
            e = Encoder()
            p = blob(w, h, template)
            generic(e, p, template, typical=typical)
            out.append((f"generic {template} {typical}", w, h, b"", segment(1, 38, region(p, 0, 0) + bytes([template << 1 | typical << 3]) + signed(USUAL[template]) + e.finish())))
    for template, probes in [(0, [(-5, -3), (4, -1), (-7, 0), (1, -5)]), (1, [(-6, -2)]), (2, [(5, -4)]), (3, [(-5, 0)]), (0, [(-2, 0), (0, -2), (-2, -1), (-1, -2), (1, -2), (2, -1), (-3, 0), (-6, 0), (2, -4), (3, -1), (-2, -2), (-3, -1)])]:
        e = Encoder()
        p = blob(w, h, 9)
        generic(e, p, template, probes)
        out.append((f"moved {template}", w, h, b"", segment(1, 39, region(p, 0, 0) + bytes([template << 1 | (16 if len(probes) == 12 else 0)]) + signed(probes) + e.finish())))
    # Regions that meet in every way on a black and on a white page, one of them past the edge.
    for flags in (0, 4):
        body = b""
        for how in range(5):
            e = Encoder()
            p = blob(25, 20, how)
            generic(e, p)
            body += segment(how + 1, 38, region(p, 9 * how, 7 * how, how) + b"\0" + signed(USUAL[0]) + e.finish())
        out.append((f"meeting {flags}", w, h, b"", body, flags))
    # A region without a length, on a page without a height.
    e = Encoder()
    p = blob(w, h, 3)
    generic(e, p)
    data = region(p, 0, 0) + b"\0" + signed(USUAL[0]) + e.finish() + struct.pack(">I", h)
    out.append(("open", w, 0xFFFFFFFF, b"", segment(1, 38, data, length=0xFFFFFFFF) + segment(2, 50, struct.pack(">I", h - 1))))
    # Refinements of a stored region and of the page.
    for template in (0, 1):
        for typical in (False, True):
            old = blob(40, 30, 5)
            new = altered(old, 6)
            a, b = Encoder(), Encoder()
            generic(a, old)
            refine(b, new, old, template=template, typical=typical)
            probes = signed([(-1, -1), (-1, -1)]) if template == 0 else b""
            first = region(old, 8, 5) + b"\0" + signed(USUAL[0]) + a.finish()
            second = region(new, 8, 5) + bytes([template | typical << 1]) + probes + b.finish()
            out.append((f"refined {template} {typical}", w, h, b"", segment(1, 36, first) + segment(2, 42, second, (1,))))
    old = blob(40, 30, 5)
    new = altered(old, 6)
    a, b = Encoder(), Encoder()
    generic(a, old)
    refine(b, new, old, probes=((-3, -1), (2, 1)))
    out.append(("refined page", w, h, b"", segment(1, 38, region(old, 8, 5) + b"\0" + signed(USUAL[0]) + a.finish()) + segment(2, 42, region(new, 8, 5, 4) + b"\0" + signed([(-3, -1), (2, 1)]) + b.finish())))
    # Text with every corner, both directions and strips.
    g = glyphs()
    for template in range(4):
        data, _ = symbols(g, template)
        rows = [(16 * k, [((i + k) % 6, 2 + 17 * i, 0, None) for i in range(5)]) for k in range(1, 4)]
        out.append((f"text {template}", 100, 70, segment(1, 0, data, page=0), segment(2, 6, text_region((90, 66), 4, 2, g, rows), (1,))))
    data, _ = symbols(g)
    for corner in range(4):
        for turned in (False, True):
            rows = [(16 * k, [((i + k) % 6, 14 + 15 * i, (i * 3 + k) % 4, None) for i in range(4)]) for k in range(1, 5)]
            out.append((f"corner {corner} {turned}", 100, 90, segment(1, 0, data, page=0), segment(2, 6, text_region((95, 85), 2, 3, g, rows, strip_bits=2, corner=corner, turned=turned, more=-3, symbol_how=2), (1,))))
    # Symbols that refine others, and texts that do.
    more = [altered(g[1], 1), altered(g[2], 2, 2, 0)]
    joined = [[0] * 24 for _ in range(14)]
    both = [(1, 0, 0, None), (3, 12, 0, altered(g[3], 4))]
    new = [altered(g[0], 1), altered(g[1], 2)]
    new = sorted(new, key=len)
    for n, s, t, r in both:
        q = r or (g + new)[n]
        for y in range(len(q)):
            for x in range(len(q[0])):
                if at(joined, s + x, t + y) == 0 and t + y < 14 and s + x < 24:
                    joined[t + y][s + x] = q[y][x]
    second, _ = symbols(new + [joined], known=g, refined=[(0, 0, 0), (1, 0, 0), both], export=[1, 0, 1, 0, 0, 0, 1, 1, 1])
    chosen = [g[0], g[2]] + new + [joined]
    rows = [(20 * k, [((i + k) % 5, 2 + 27 * i, 0, altered(chosen[(i + k) % 5], i, 1, 2) if i % 2 else None) for i in range(3)]) for k in range(1, 4)]
    out.append(("refined symbols", 110, 90, segment(1, 0, data, page=0) + segment(2, 0, second, (1,), page=0), segment(3, 7, text_region((100, 86), 1, 1, chosen, rows, refines=True), (2,))))
    # Contexts that go on in the next dictionary.
    states = {}
    one, e = symbols(g[:3], keep=True)
    kept = {k: v for k, v in e.states.items() if k[0] in ("gb", "gr")}
    two, _ = symbols(g[3:], use=True, encoder=Encoder(kept), known=g[:3], export=[1] * 6)
    rows = [(16 * k, [((i + k) % 6, 2 + 17 * i, 0, None) for i in range(5)]) for k in range(1, 4)]
    out.append(("kept contexts", 100, 70, b"", segment(1, 0, one) + segment(2, 0, two, (1,)) + segment(3, 6, text_region((90, 66), 4, 2, g, rows), (2,))))
    # The same with codes in place of arithmetic.
    data, _ = symbols(g, huffman=True)
    out.append(("codes", 100, 70, segment(1, 0, data, page=0), segment(2, 6, text_region((90, 66), 4, 2, g, rows, huffman=True), (1,))))
    rows = [(16 * k, [((i + k) % 6, 2 + 17 * i, (i + k) % 2, altered(g[(i + k) % 6], i, 1, -1) if i == 2 else None) for i in range(4)]) for k in range(1, 4)]
    out.append(("codes refined", 100, 70, segment(1, 0, data, page=0), segment(2, 6, text_region((90, 66), 4, 2, g, rows, huffman=True, refines=True, strip_bits=1), (1,))))
    # Halftones.
    for template, turned, skip in [(0, 0, False), (1, 90, True), (2, 0, True), (3, 40, False)]:
        count, size = 9, 4
        patterns = [[[int((x * 7 + y * 5) % 16 < 2 * v) for x in range(size)] for y in range(size)] for v in range(count)]
        flat = [sum((p[y] for p in patterns), []) for y in range(size)]
        e = Encoder()
        generic(e, flat, template, [(-size, 0)] + USUAL[template][1:])
        dictionary = bytes([template << 1, size, size]) + struct.pack(">I", count - 1) + e.finish()
        gw, gh = 14, 11
        gray = [[(x * y + 3 * x) % 11 % count for x in range(gw)] for y in range(gh)]
        x0, y0, rx, ry = 0, 256 * 8 if turned else 0, 256 * size, turned * 4
        hidden = [[0] * gw for _ in range(gh)]
        rw, rh = 52, 40
        for m in range(gh):
            for n in range(gw):
                x, y = (x0 + m * ry + n * rx) >> 8, (y0 + m * rx - n * ry) >> 8
                hidden[m][n] = int(x + size <= 0 or x >= rw or y + size <= 0 or y >= rh)
        e = Encoder()
        before = [[0] * gw for _ in range(gh)]
        for j in reversed(range(4)):
            plane = [[0 if skip and hidden[m][n] else gray[m][n] >> j & 1 for n in range(gw)] for m in range(gh)]
            sent = [[0 if skip and hidden[m][n] else plane[m][n] ^ before[m][n] for n in range(gw)] for m in range(gh)]
            generic(e, sent, template, skip=hidden if skip else None)
            before = plane
        body = struct.pack(">IIIIB", rw, rh, 3, 2, 0) + bytes([template << 1 | (8 if skip else 0)]) + struct.pack(">IIiiHH", gw, gh, x0, y0, rx, ry) + e.finish()
        out.append((f"halftone {template}", w, h, segment(1, 16, dictionary, page=0), segment(2, 22, body, (1,))))
    # Fax codes: a region, a dictionary of patterns and the planes of a halftone.
    p = blob(w, h, 21)
    out.append(("fax", w, h, b"", segment(1, 38, region(p, 0, 0) + b"\1" + fax(p))))
    dictionary = bytes([1, size, size]) + struct.pack(">I", count - 1) + fax(flat)
    planes, before = b"", [[0] * gw for _ in range(gh)]
    for j in reversed(range(4)):
        plane = [[v >> j & 1 for v in row] for row in gray]
        planes += fax([[a ^ b for a, b in zip(m, n)] for m, n in zip(plane, before)])
        before = plane
    body = struct.pack(">IIIIB", rw, rh, 3, 2, 0) + b"\1" + struct.pack(">IIiiHH", gw, gh, 0, 0, 256 * size, 0) + planes
    out.append(("fax halftone", w, h, segment(1, 16, dictionary, page=0), segment(2, 22, body, (1,))))
    return out


def pages(all_cases):
    for case in all_cases:
        name, w, h, shared, body = case[:5]
        info = segment(0, 48, struct.pack(">IIIIBH", w, h, 0, 0, case[5] if len(case) > 5 else 0, 0))
        rows = 47 if h == 0xFFFFFFFF else h
        image = f"<< /Type /XObject /Subtype /Image /Width {w} /Height {rows} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /JBIG2Decode /DecodeParms << /JBIG2Globals NEXT 0 R >>"
        yield (w, rows), [(image, info + body), ("<<", shared)]


def write_pdf(pages):
    """Pages that show one image each: their size, and the image's objects as open dictionaries with their data. NEXT is the object after."""
    objects = ["<< /Type /Catalog /Pages 2 0 R >>", None]
    kids = []
    for (w, h), streams in pages:
        first = len(objects) + 1
        content = f"q {w} 0 0 {h} 0 0 cm /I Do Q".encode()
        for head, data in streams + [("<<", content)]:
            objects.append((f"{head.replace('NEXT', str(len(objects) + 2))} /Length {len(data)} >>", data))
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w} {h}] /Resources << /XObject << /I {first} 0 R >> >> /Contents {len(objects)} 0 R >>")
        kids.append(f"{len(objects)} 0 R")
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>"
    out = bytearray(b"%PDF-1.7\n")
    places = []
    for i, o in enumerate(objects):
        places.append(len(out))
        out += f"{i + 1} 0 obj\n".encode()
        out += o.encode() if isinstance(o, str) else o[0].encode() + b"\nstream\n" + o[1] + b"\nendstream"
        out += b"\nendobj\n"
    start = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{p:010} 00000 n \n".encode() for p in places)
    out += f"trailer\n<< /Root 1 0 R /Size {len(objects) + 1} >>\nstartxref\n{start}\n%%EOF\n".encode()
    return bytes(out)


if __name__ == "__main__":
    everything = cases()
    open(sys.argv[1], "wb").write(write_pdf(pages(everything)))
    print("\n".join(f"{i + 1} {c[0]}" for i, c in enumerate(everything)))
