"""Prints the standard code tables of JBIG2 for page/jbig2.blood from the trees of hayro-jbig2.

usage: python3 jbig2_tables.py HAYRO_JBIG2_DIR
"""
import re
import sys

text = open(f"{sys.argv[1]}/src/huffman_tables_generated.rs").read()
for name in "ABCDEFGHIJKLMNO":
    start = text.index(f"const TABLE_{name}:")
    body = text[start:text.index("];", start + 60)]
    nodes = []
    for m in re.finditer(r"N::Intermediate \{ zero: (.*?), one: (.*?) \}|N::Leaf\(L \{ range_low: (-?\d+), range_length: (\d+), is_lower: (\w+), is_out_of_band: (\w+) \}\)|N::Empty", body):
        if m[1]:
            nodes.append([int(v[1]) if (v := re.search(r"nz\((\d+)\)", s)) else None for s in (m[1], m[2])])
        elif m[3]:
            nodes.append((int(m[3]), int(m[4]), "<" if m[5] == "true" else "!" if m[6] == "true" else ""))
        else:
            nodes.append(None)
    out = []
    def walk(i, code):
        n = nodes[i]
        if isinstance(n, tuple):
            out.append((len(code), code, n))
        else:
            for bit, k in enumerate(n):
                if k is not None:
                    walk(k, code + str(bit))
    walk(0, "")
    out.sort()
    print('    "' + " ".join(f"{l}:{n[1]}:{n[2]}{n[0]}" for l, _, n in out) + '",')
