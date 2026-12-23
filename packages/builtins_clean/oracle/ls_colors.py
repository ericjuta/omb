#!/usr/bin/env python3
"""Ask the installed GNU `ls` how it reads LS_COLORS: `ls_colors.py SCRATCH > fixtures/ls_colors.txt`.

A line is the text and what `ls` made of it, with a tab between them: `v` and the value of `*q`, which
stands around a file named `xq`; `u` and the key it does not know; `b` when it calls the text
unparsable, and `a` when it takes it and shows colours in another way. For a text `*KEY=1` the answer
`k` has the key, which `ls` showed by colouring a file with that end. Bytes beyond printable ASCII are
`\\xHH`.
"""

import os
import re
import shutil
import subprocess
import sys

SCRATCH = sys.argv[1]
VALUES = [rb"\a\b\e\f\n\r\t\v\_\?", rb"\x" + b"", b"1", b"", b"=2", b"1=2", b"\xff\x01", b"1\n"]
VALUES += [b"\\" + e for e in (b"", b"0", b"1", b"12", b"123", b"1234", b"400", b"777", b"8", b"9", b"18", b"189", b"0601", b"00000000000101", b"7x", b"x4", b"x41",
                               b"x412", b"xg", b"xgg", b"xG1", b"xfF", b"X41", b"X", b"x00000000000000041", b"q", b"\\", b"\\1", b":", b":x", b"=", b"=x", b"\xff", b"\n",
                               b"^A", b"^", b"E", b"N", b"s", b"d", b'"', b"*", b"?1", b"_x", b"a7", b"061\\062", b"1:di=2", b"x4:x")]
VALUES += [b"^" + e for e in (b"", b"A", b"a", b"@", b"?", b"?x", b"[", b"_", b"`", b"~", b"z", b"{", b"|", b"}", b"^", b"\\", b"\\n", b"\\1", b"1", b":", b"=", b" ", b">",
                              b"/", b"\xff", b"\x7f", b"\x01")] + [b"a^", b"x\\", b"a:b"]
TEXTS = [b"*q=" + v for v in VALUES]
TEXTS += [b"*q=1:", b":*q=1", b"::*q=1::", b"*q", b"*q:", b"*", b"=1", b"q=1", b"di", b"di=:*q=1", b"d=1", b"d", b"d=", b"dx", b"dx=", b"dx=1", b"dx=^1", b"di=^1", b"dx=1:*q=1",
          b"*q=1:dx=1", b"*q=1:zz", b"*q=1:z", b"*q=1:di", b"*q=1:di:", b"*q=1:di1=2", b"DI=1", b"di =1", b" di=1", b"*q=1:*q=2", b"\\*q=1", b"\xff\xfe=1", b"\xffx", b"z\x01=1",
          b"d:=1", b":d:=1", b"*q:=1", b"==1", b"===1", b"*q=1:=:=2", b"\\d=1", b"^A=1", b"01=1", b"*q=1:*\\=2", b"*q=1:*^=2", b"*q=1:*^1=2", b"*q=1:*\\x4:x=2"]
TEXTS += [bytes([a, b]) + b"=3:*q=1" for a in range(97, 123) for b in range(97, 123)]
KEYS = [b"q", b"\\q", b"\\x2b", b"\\053", b"\\1012", b"\\=", b"\\:", b"\\=x", b"\\e", b"\\n", b"\\_", b"\\?", b"^A", b"^?", b"^[", b"^^", b"\\\\", b"\\*", b"*", b"\\xe9", b"\xe9", b"a\\x4ab", b".tar"]


def ls(text, name):
    done = subprocess.run(["/usr/bin/ls", "--color=always", name], env={b"LS_COLORS": text, b"LC_ALL": b"C"}, capture_output=True, cwd=SCRATCH, check=True)
    return done.stdout, done.stderr


def escape(raw):
    return "".join(chr(b) if 32 <= b < 127 and b != 92 else f"\\x{b:02x}" for b in raw)


def unquote(shown):
    return re.sub(rb"\\([0-7]{3}|.)", lambda m: bytes([int(m[1], 8)]) if len(m[1]) == 3 else m[1], shown)


def answer(text):
    out, err = ls(text, b"xq")
    if named := re.search(rb"unrecognized prefix: '(.*)'\n", err, re.S):
        return "u" + escape(unquote(named[1]))
    if err:
        return "b"
    shown = re.fullmatch(rb".*\x1b\[(.*)mxq\x1b\[0m\n", out, re.S)
    return "v" + escape(shown[1]) if shown else "a"


def key_answer(text):
    """The bytes a key stands for, found by asking about every file name it could mean."""
    for name in candidates(text):
        path = os.path.join(os.fsencode(SCRATCH), b"x" + name)
        open(path, "w").close()
        colored = b"\x1b[1m" in ls(b"*" + text + b"=1", b"x" + name)[0]
        os.remove(path)
        if colored:
            return "k*" + escape(name)
    raise SystemExit(f"no name fits {text}")


def candidates(text):
    # `ls` takes a key in any case, so names in small letters come first.
    singles = [bytes([b]) for b in range(255, 0, -1) if b != 47]
    yield from singles
    for tail in (b"x", b"?", b"tar", b"b"):
        yield from (s + tail for s in singles)
    yield from (b"a" + s for s in singles)


shutil.rmtree(SCRATCH, ignore_errors=True)
os.makedirs(SCRATCH)
open(os.path.join(SCRATCH, "xq"), "w").close()
for one in TEXTS:
    print(f"{escape(one)}\t{answer(one)}")
for one in KEYS:
    print(f"{escape(b'*' + one + b'=1')}\t{key_answer(one)}")
shutil.rmtree(SCRATCH)
