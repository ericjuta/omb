#!/usr/bin/env python3
"""suite.py TESTDATA_DIR OUT: the regex crate's own test data as one line for each test.

Tab-separated: name, flags, line terminator, start, end, limit, haystack, matches, patterns...
Flags: i = case-insensitive, B = Unicode off, Y = bytes, A = anchored, E = must not compile,
S = a set, where the matches are the numbers of the patterns that match.
Left out, as the crate's own runners leave them out: earliest and overlapping spans, leftmost
matches of several patterns, and all-matches mode for one pattern.
"""
import glob, os, re, sys, tomllib

def esc(b):
    return "".join("\\\\" if c == 92 else chr(c) if 32 <= c < 127 else "\\x%02X" % c for c in b)

def unescape(s):
    """regex-test's `unescape`: \\xNN, \\n, \\r, \\t, \\0, \\\\ and \\UNNNNNNNN over bytes."""
    out, i, d = bytearray(), 0, s.encode()
    simple = {b"n": b"\n", b"r": b"\r", b"t": b"\t", b"0": b"\0", b"\\": b"\\"}
    while i < len(d):
        if d[i : i + 1] != b"\\":
            out += d[i : i + 1]; i += 1; continue
        k = d[i + 1 : i + 2]
        if k == b"x":
            out.append(int(d[i + 2 : i + 4], 16)); i += 4
        elif k in simple:
            out += simple[k]; i += 2
        else:
            raise ValueError(s)
    return bytes(out)

def bounds(b):
    return (b["start"], b["end"]) if isinstance(b, dict) else tuple(b)

def span(m):
    return "-" if m == [] else "%d-%d" % tuple(m)

def groups(m):
    if isinstance(m, dict):
        m = m.get("spans", m.get("span"))
    return ",".join(map(span, m)) if m and isinstance(m[0], list) else span(m)

src, out = sys.argv[1:]
lines, skipped = [], 0
for path in sorted(glob.glob(src + "/**/*.toml", recursive=True)):
    group = os.path.relpath(path, src)[:-5]
    if group == "regex-lite":
        continue  # for the ASCII-only crate of that name; `regex` never loads it
    for t in tomllib.load(open(path, "rb")).get("test", []):
        pats = t["regex"] if isinstance(t["regex"], list) else [t["regex"]]
        kind, search = t.get("match-kind", "leftmost-first"), t.get("search-kind", "leftmost")
        hay = unescape(t["haystack"]) if t.get("unescape") else t["haystack"].encode()
        lo, hi = bounds(t.get("bounds", (0, len(hay))))
        is_set = kind == "all" and search == "overlapping" and not t.get("anchored") and (lo, hi) == (0, len(hay)) and t.get("utf8", True)
        single = len(pats) == 1 and kind == "leftmost-first" and search == "leftmost"
        if not (is_set or single):
            skipped += 1
            continue
        flags = "".join(f for f, on in [("i", t.get("case-insensitive")), ("B", not t.get("unicode", True)), ("Y", not t.get("utf8", True)),
            ("A", t.get("anchored")), ("E", not t.get("compiles", True)), ("S", is_set)] if on)
        term = unescape(t.get("line-terminator", "\n"))
        if is_set:
            want = ",".join(map(str, sorted({m["id"] if isinstance(m, dict) else 0 for m in t["matches"]})))
        else:
            want = ";".join(map(groups, t["matches"]))
        lines.append("\t".join([group + "/" + t["name"], flags, str(term[0]), str(lo), str(hi), str(t.get("match-limit", 0)), esc(hay), want]
            + [esc(p.encode()) for p in pats]))
open(out, "w").write("\n".join(lines) + "\n")
print(len(lines), "written,", skipped, "left out")
