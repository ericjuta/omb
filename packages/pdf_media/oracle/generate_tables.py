#!/usr/bin/env python3
"""Write `tables.blood` and `cmap_tables.blood` from the sources of pdf-inspector 1.27.1 and lopdf 0.45.0.

    generate_tables.py <pdf-inspector-1.27.1> <lopdf-0.45.0> <output directory>
"""
import base64, os, re, sys, zlib

PI, LO, OUT = sys.argv[1:4]


def read(path):
    return open(path, encoding="utf-8").read()


def char(lit):
    lit = lit.strip()[1:-1]
    m = re.fullmatch(r"\\u\{([0-9A-Fa-f_]+)\}", lit)
    if m:
        return int(m.group(1), 16)
    if lit.startswith("\\"):
        return {"n": 10, "t": 9, "r": 13, "'": 39, '"': 34, "\\": 92, "0": 0}[lit[1]]
    assert len(lit) == 1, lit
    return ord(lit)


CHAR = r"'(?:\\u\{[^}]*\}|\\.|[^'\\])'"


def wrap(items, width=118):
    out, line = [], "   "
    for item in items:
        if len(line) + len(item) + 2 > width:
            out.append(line)
            line = "   "
        line += " " + item + ","
    out.append(line)
    return "\n".join(out)


def words(text, width=100):
    """A long string constant, cut into lines by a list of parts."""
    parts = [text[i : i + 4000] for i in range(0, len(text), 4000)]
    return "[\n" + "".join('    "%s",\n' % p for p in parts) + "]", len(parts)


o = '''/// Tables of glyph names, encodings and widths. Written by `oracle/generate_tables.py`; do not edit.
///
/// From pdf-inspector 1.27.1 (MIT, `LICENSE-pdf-inspector`) and lopdf 0.45.0 (MIT, `LICENSE-lopdf`). The glyph names are
/// Adobe's Glyph List (BSD, `LICENSE-adobe`), the widths Adobe's metrics of the 14 standard fonts.
namespace omb_pdf_media

'''

src = read(PI + "/src/glyph_names.rs")
src = src[: src.index("pub fn glyph_to_char")]
names = {}
for m in re.finditer(r'm\.insert\(\s*"([^"]+)",\s*(' + CHAR + r")", src):
    names[m.group(1)] = char(m.group(2))
text = " ".join("%s %x" % kv for kv in sorted(names.items()))
body, n = words(text)
o += "/// Name and code point in turns. A name may be cut between two parts.\npub const GLYPH_NAMES: [str; %d] = %s\npub const GLYPH_NAME_COUNT: u64 = %d\n\n" % (n, body, len(names))

glyphs = {}
for m in re.finditer(r"(0x[0-9A-Fa-f]+)\s*=\s*\[([^\]]*)\]", read(LO + "/src/encodings/glyphnames.rs")):
    for name in m.group(2).split(","):
        glyphs[name.strip()] = int(m.group(1), 16)
maps = read(LO + "/src/encodings/mappings.rs")
for const, name in [
    ("STANDARD_ENCODING", "STANDARD_ENCODING"), ("WIN_ANSI_ENCODING", "WIN_ANSI_ENCODING"), ("MAC_ROMAN_ENCODING", "MAC_ROMAN_ENCODING"),
    ("MAC_EXPERT_ENCODING", "MAC_EXPERT_ENCODING"), ("PDF_DOC_ENCODING", "PDF_DOC_ENCODING"),
]:
    s = maps[maps.index("pub const %s:" % const) :]
    s = s[s.index("= [") + 3 : s.index("];")]
    values = [0 if v.startswith("None") else glyphs[re.search(r"Glyph::(\w+)", v).group(1)] for v in re.findall(r"None|Some\([^)]*\)", s)]
    assert len(values) == 256, (const, len(values))
    o += "pub const %s: [u16; 256] = [\n%s\n]\n\n" % (name, wrap(map(str, values)))

base14 = read(PI + "/src/extractor/base14.rs")
base14 = base14[: base14.index("#[cfg(test)]\nmod tests")]


def static(name):
    s = base14[base14.index("static %s:" % name) :]
    return s[s.index("&[\n") + 2 : s.index("];")]


for name in ["COURIER", "HELVETICA", "HELVETICA_BOLD", "TIMES_ROMAN", "TIMES_BOLD", "TIMES_ITALIC", "TIMES_BOLDITALIC", "SYMBOL", "ZAPFDINGBATS"]:
    pairs = [(char(a), int(b)) for a, b in re.findall(r"\((" + CHAR + r"),\s*(\d+)\)", static(name))]
    assert pairs == sorted(pairs) and len(pairs) > 90, name
    o += "/// Character and width in turns, sorted.\npub const %s_WIDTHS: [u16; %d] = [\n%s\n]\n\n" % (name, 2 * len(pairs), wrap(str(v) for p in pairs for v in p))
for name in ["SYMBOL_ENCODING", "ZAPFDINGBATS_ENCODING"]:
    table = [0] * 256
    for a, b in re.findall(r"\((0x[0-9A-Fa-f]+),\s*(" + CHAR + r")\)", static(name)):
        table[int(a, 16)] = char(b)
    o += "pub const %s: [u16; 256] = [\n%s\n]\n\n" % (name, wrap(map(str, table)))

mac = read(PI + "/src/mac_glyph_order.rs")
s = mac[mac.index("MAC_GLYPH_NAMES") :]
s = s[s.index("= [") : s.index("];")]
order = re.findall(r'"([^"]+)"', s)
assert len(order) == 258, len(order)
o += "/// The standard Macintosh order of glyphs.\npub const MAC_GLYPH_NAMES: [str; 258] = [\n%s\n]\n\n" % wrap('"%s"' % x for x in order)

mirror = [(char(a), char(b)) for a, b in re.findall(r"^\s*\((" + CHAR + r"),\s*(" + CHAR + r")\)", read(PI + "/src/bidi_mirroring.rs"), re.M)]
assert mirror == sorted(mirror) and len(mirror) > 300
o += "/// Unicode's `Bidi_Mirroring_Glyph`: character and image in turns, sorted.\npub const MIRRORING: [u16; %d] = [\n%s\n]\n" % (2 * len(mirror), wrap(str(v) for p in mirror for v in p))
open(OUT + "/tables.blood", "w", encoding="utf-8").write(o)

# The CMaps: those that PDF 32000-1 lists in table 118, the maps from CIDs to Unicode, and what they build on.
WANTED = """GB-EUC GBpc-EUC GBK-EUC GBKp-EUC GBK2K UniGB-UCS2 UniGB-UTF16 B5pc HKscs-B5 ETen-B5 ETenms-B5 CNS-EUC UniCNS-UCS2
UniCNS-UTF16 83pv-RKSJ 90ms-RKSJ 90msp-RKSJ 90pv-RKSJ Add-RKSJ EUC Ext-RKSJ UniJIS-UCS2 UniJIS-UCS2-HW UniJIS-UTF16 KSC-EUC
KSCms-UHC KSCms-UHC-HW KSCpc-EUC UniKS-UCS2 UniKS-UTF16 UniJIS2004-UTF16 UniGB-UTF8 UniCNS-UTF8 UniJIS-UTF8 UniKS-UTF8 GBT-EUC GBT GB KSC
CNS1 CNS2 H V Adobe-GB1-UCS2 Adobe-CNS1-UCS2 Adobe-Japan1-UCS2 Adobe-Korea1-UCS2""".split()
have = {f[:-6]: open(PI + "/external/bcmaps/" + f, "rb").read() for f in os.listdir(PI + "/external/bcmaps") if f.endswith(".bcmap")}


def uses(data):
    """The name after `usecmap`."""
    m = re.search(rb"\xe1([\x01-\x20])", data[:200])
    return data[m.end() : m.end() + m.group(1)[0]].decode() if m else None


chosen = set()
todo = [n for w in WANTED for n in (w, w + "-H", w + "-V") if n in have]
while todo:
    n = todo.pop()
    if n in chosen:
        continue
    chosen.add(n)
    base = uses(have[n])
    if base:
        assert base in have, (n, base)
        todo.append(base)
c = '''/// Adobe's CMaps in the binary form of pdf.js, as pdf-inspector 1.27.1 carries them (`external/bcmaps`). Written by
/// `oracle/generate_tables.py`; do not edit. Copyright 1990-2015 Adobe Systems, BSD, see `LICENSE-adobe`.
///
/// One zlib stream for each collection, in Base64. `CMAP_NAMES` gives for each map its collection, start and length in it.
namespace omb_pdf_media

'''
groups = [("Japan", []), ("GB", []), ("CNS", []), ("Korea", [])]


def group(n):
    if n in ("Adobe-GB1-UCS2",) or n.startswith(("GB", "UniGB")):
        return 1
    if n.startswith(("Adobe-CNS1", "UniCNS", "CNS", "B5", "HK", "ET")):
        return 2
    if n.startswith(("Adobe-Korea1", "UniKS", "KSC")):
        return 3
    return 0


entries = []
for n in sorted(chosen):
    groups[group(n)][1].append(n)
total = 0
for g, (label, members) in enumerate(groups):
    blob = b""
    for n in members:
        entries.append('"%s %d %d %d"' % (n, g, len(blob), len(have[n])))
        blob += have[n]
    packed = base64.b64encode(zlib.compress(blob, 9)).decode()
    total += len(packed)
    body, n = words(packed)
    c += "pub const CMAPS_%s: [str; %d] = %s\npub const CMAPS_%s_SIZE: u64 = %d\n\n" % (label.upper(), n, body, label.upper(), len(blob))
c += "pub const CMAP_NAMES: [str; %d] = [\n%s\n]\n\n" % (len(entries), wrap(sorted(entries)))

korea = re.findall(r"\(\s*(\d+|0x[0-9a-fA-F]+)\s*,\s*(0x[0-9a-fA-F]+|\d+)\s*\)", read(PI + "/src/adobe_korea1.rs"))
pairs = [(int(a, 0), int(b, 0)) for a, b in korea]
assert len(pairs) > 17000, len(pairs)
table = dict(pairs)
raw = b"".join(table.get(i, 0).to_bytes(2, "big") for i in range(max(table) + 1))
body, n = words(base64.b64encode(zlib.compress(raw, 9)).decode())
c += "/// CID to Unicode of Adobe-Korea1, two bytes each, packed like the maps; 0 for none.\npub const KOREA1: [str; %d] = %s\npub const KOREA1_SIZE: u64 = %d\n" % (n, body, len(raw))
open(OUT + "/cmap_tables.blood", "w", encoding="utf-8").write(c)
print(len(names), "names,", len(chosen), "maps,", total, "bytes of maps in Base64; left out:", " ".join(sorted(set(have) - chosen)))
