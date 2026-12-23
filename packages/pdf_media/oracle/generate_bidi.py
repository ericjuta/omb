"""Write `bidi_tables.blood`: classes and brackets from the crate unicode-bidi 0.3.18, mirrored characters from pdf-inspector 1.27.1.

    python generate_bidi.py UNICODE_BIDI_SOURCE PDF_INSPECTOR_SOURCE OUT
"""
import re, sys

tables = open(sys.argv[1] + "/src/char_data/tables.rs").read()
mirrors = open(sys.argv[2] + "/src/bidi_mirroring.rs").read()
CLASSES = ["L", "R", "AL", "EN", "ES", "ET", "AN", "CS", "NSM", "BN", "B", "S", "WS", "ON"]
hexed = r"'\\u\{([0-9a-fA-F]+)\}'"
body = tables[tables.index("bidi_class_table:"):tables.index("bidi_pairs_table")]
ranges = [(int(a, 16), int(b, 16), c) for a, b, c in re.findall(hexed + r",\s*" + hexed + r",\s*([A-Z]+)\)", body)]
out, at = [], 0
for a, b, c in ranges:
    if a > at:
        out.append((at, 0))
    # Marks that embed or isolate count as BN.
    out.append((a, CLASSES.index(c) if c in CLASSES else 9))
    at = b + 1
out.append((at, 0))
merged = []
for a, c in out:
    if not merged or merged[-1][1] != c:
        merged.append((a, c))
pairs = [(int(a, 16), int(b, 16), int(n, 16) if n else int(a, 16)) for a, b, n in re.findall(
    r"\(" + hexed + r",\s*" + hexed + r",\s*(?:None|Some\(" + hexed + r"\))\)", tables[tables.index("bidi_pairs_table"):])]
mirrored = [(int(a, 16), int(b, 16)) for a, b in re.findall(hexed + r",\s*" + hexed, mirrors)]


def array(name, doc, values, kind="u32"):
    lines, line = [], "   "
    for v in values:
        t = f" {v:#x},"
        if len(line) + len(t) > 150:
            lines.append(line)
            line = "   "
        line += t
    return f"/// {doc}\nconst {name}: [{kind}; {len(values)}] = [\n" + "\n".join(lines + [line]) + "\n]\n"


with open(sys.argv[3], "w") as f:
    f.write("""/// Direction classes, brackets and mirrored characters. Written by `oracle/generate_bidi.py`; do not edit.
///
/// The data is Unicode's (`LICENSE-unicode`), taken from unicode-bidi 0.3.18 (`LICENSE-unicode-bidi`) and pdf-inspector 1.27.1
/// (`LICENSE-pdf-inspector`).
namespace omb_pdf_media

""")
    f.write("\n".join([
        array("BIDI_CLASSES", "Where a class starts, shifted by four bits, and the class.", [a << 4 | c for a, c in merged]),
        array("BIDI_BRACKETS", "Opening, closing, and the opening one that both stand for.", [x for p in pairs for x in p]),
        array("BIDI_MIRRORED", "A character shifted by 32 bits, and its mirror.", [a << 32 | b for a, b in mirrored], "u64")]))
