#!/usr/bin/env python3
"""Writes ../magic_data.blood from upstream's copy of the rules:
python3 packages/builtins_file/magic/embed.py ~/.cache/omb/oh-my-pi/crates/builtins/src/file/magic.txt

What is alike stands together, so that `zstd` finds it: `Rules.unpack` in magic_db.blood puts the lines together again.
Run it with zstd 1.5; magic_tests.blood holds the hash of the text."""

import collections
import hashlib
import pathlib
import re
import subprocess
import sys

here = pathlib.Path(__file__).resolve().parent
LINE = re.compile(rb"(>*)(\S+)\s+(\S+)\s+((?:\\.|\S)+)\s*(.*)$", re.S)
WORDS = (b"string", b"pstring", b"search", b"regex", b"lestring", b"bestring", b"use", b"name", b"ustring", b"guid")

rows = []
for line in pathlib.Path(sys.argv[1]).read_bytes().split(b"\n"):
    if not line or line.startswith(b"#"):
        continue
    if line.startswith(b"!:"):
        key, value = (line[2:].split(None, 1) + [b""])[:2]
        rows.append((b"!", b"", key, b"", value))
    else:
        level, *rest = LINE.match(line).groups()
        rows.append((bytes([48 + len(level)]), *rest))

# The most frequent types are one byte, from 128 on.
counted = collections.Counter(row[2] for row in rows).most_common(120)
types = {one: bytes([128 + i]) for i, (one, _) in enumerate(counted)}
kinds = b"".join(row[0] + types.get(row[2], row[2] + b"\n") for row in rows)
rules = [row for row in rows if row[0] != b"!"]


def column(some):
    return b"".join(one + b"\n" for one in some)


columns = [
    column(types),
    kinds,
    column(row[1] for row in rules),
    column(row[3] for row in rules if not row[2].startswith(WORDS)),
    column(row[3] for row in rules if row[2].startswith(WORDS)),
    column(row[4] for row in rows if row[0] == b"!"),
    column(row[4] for row in rules),
]
text = b"".join(
    b"!:" + row[2] + b"\t" + row[4] + b"\n" if row[0] == b"!" else b">" * (row[0][0] - 48) + b"\t".join(row[1:]) + b"\n"
    for row in rows
)
packed = subprocess.run(
    ["zstd", "-22", "--ultra", "--no-check", "--zstd=wlog=20,clog=24,hlog=24,slog=22,mml=3,tlen=999,strat=9", "-c"],
    input=b"".join(columns),
    capture_output=True,
    check=True,
).stdout


def literal(data):
    out = []
    for b in data:
        out.append(chr(b) if 32 <= b < 127 and b not in b'"\\$' else f"\\x{b:02x}")
    return "".join(out)


out = [
    "/// The rules of file 5.41. Written by `magic/embed.py`; do not edit.",
    "namespace omb_builtins_file",
    "",
    "/// How long each column is.",
    f"const MAGIC_COLUMNS: [u64; {len(columns)}] = [{', '.join(str(len(one)) for one in columns)}]",
    "",
    f"const MAGIC_TEXT_SIZE: u64 = {len(text)}",
    f'const MAGIC_TEXT_SHA256: str = "{hashlib.sha256(text).hexdigest()}"',
    "",
    "/// The columns, from one zstd frame. It is not in base64, which would add a third to the program.",
    "fn magic_columns() -> Vec<u8> {",
    f'    std.compress.zstd.decompress(b"{literal(packed)}", {sum(map(len, columns))}) catch {{ _ => [] }}',
    "}",
]
(here.parent / "magic_data.blood").write_text("\n".join(out) + "\n")
print(f"{len(text)} bytes in {len(rows)} lines, {len(packed)} packed")
