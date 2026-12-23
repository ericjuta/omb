#!/usr/bin/env python3
"""Write cases for the oracle: `cases.py COUNT [SEED] > in.jsonl`, COUNT random ones for each utility.

`cases.py FIXTURE.. > in.jsonl` writes the calls of fixture files again, to record them anew.
Bytes are the characters U+0000 to U+00FF.
"""

import json
import random
import re
import sys


def latin(text):
    return text.encode().decode("latin1") if isinstance(text, str) else text.decode("latin1")


def case(argv, stdin="", files=None, env=None, answer=None):
    out = {"argv": [latin(a) for a in argv], "stdin": latin(stdin)}
    if files:
        out["files"] = {k: latin(v) for k, v in files.items()}
    if env:
        out["env"] = env
    if answer is not None:
        out["answer"] = answer
    return out


def some(r, chance, *words):
    return list(words) if r.random() < chance else []


def strings(r):
    pieces = [b"abc", b"abcdef", b"xy", b" \t", b"\n", b"\r\x0b\x0c", b"\0", b"\0\0\0", b"\x7f", b"\xff", b"\xc3\xa9", b"\xe2\x82\xac",
              b"\xf0\x9f\x98\x80", b"\xe2\x82", b"\xc0\x80", b"\xed\xa0\x80", b"\xf4\x90\x80\x80"]
    text = b"".join(r.choice(pieces) for _ in range(r.randint(0, 30)))
    if r.random() < 0.3:
        text = text.decode("latin1").encode(r.choice(["utf-16-le", "utf-16-be", "utf-32-le", "utf-32-be"])) + b"x" * r.randint(0, 3)
    argv = ["strings"]
    argv += some(r, 0.5, *r.choice([["-n", str(r.randint(0, 6))], [f"-{r.randint(1, 9)}"], [f"--bytes={r.randint(1, 5)}"], [f"-n0x{r.randint(1, 9)}"]]))
    argv += some(r, 0.4, "-e" + r.choice("sSblBL"))
    argv += some(r, 0.4, "-U" + r.choice("dlixeh"))
    argv += some(r, 0.4, r.choice(["-to", "-tx", "-td", "-o", "--radix=d"]))
    argv += some(r, 0.3, "-w") + some(r, 0.3, "-f") + some(r, 0.1, "-s", r.choice(["", "|", "\n\n"]))
    r.shuffle(argv[1:])
    if r.random() < 0.3:
        return case(argv + some(r, 0.5, "-"), text)
    return case(argv + ["in"] + some(r, 0.2, "nope") + some(r, 0.2, "sub") + some(r, 0.2, "in"), "", {"in": text, "sub/": ""})


LETTERS = "abcdefg"


def word(r, most, odd=True):
    if odd and r.random() < 0.08:
        return r.choice(["中文字", "e\u0301e\u0301x", "👨\u200d👩\u200d👧ab", "\x1b[31mred\x1b[0m", "a\x1bMbc", "\x01x", "a b"[::2], "🇬🇧z", "\\", '"q"', "0", "no", "12", "-1.5"])
    return "".join(r.choice(LETTERS) for _ in range(r.randint(1, most)))


def column(r):
    if r.random() < 0.2:
        lines = [r.choice(["", " ", "\t"]) if r.random() < 0.1 else word(r, 12) + (" " + word(r, 4) if r.random() < 0.2 else "") for _ in range(r.randint(0, 25))]
        argv = ["column"] + some(r, 0.8, "-c", r.choice([str(r.randint(0, 90)), "unlimited"])) + some(r, 0.4, "-x") + some(r, 0.4, "-S", str(r.randint(0, 5))) + some(r, 0.3, "-L")
        return case(argv, "\n".join(lines) + r.choice(["\n", ""]))
    n = r.randint(1, 5)
    comma = r.random() < 0.4
    rows = []
    for _ in range(r.randint(1, 7)):
        cells = [word(r, 9) if not comma or r.random() < 0.8 else "" for _ in range(r.randint(1, n))]
        rows.append(("," if comma else r.choice([" ", "\t", "  "])).join(cells))
    if r.random() < 0.1:
        rows.insert(r.randint(0, len(rows)), r.choice(["", "  "]))
    argv = ["column", "-t"] + some(r, 1.0 if comma else 0, "-s", ",") + some(r, 0.7, "-c", str(r.randint(0, 40)))
    named = r.random()
    columns = r.randint(1, 5)
    if named < 0.3:
        argv += ["-N", ",".join(word(r, 5, False) if r.random() < 0.9 else r.choice(["", "-1", "2", "1-2"]) for _ in range(columns))]
    elif named < 0.6:
        for _ in range(columns):
            parts = some(r, 0.7, "name=" + word(r, 5, False)) + some(r, 0.3, f"width={r.randint(0, 12)}")
            parts += some(r, 0.2, r.choice(["right", "trunc", "wrap", "noextreme", "hide", "strictwidth"]))
            parts += some(r, 0.3, "json=" + r.choice(["string", "number", "boolean", "array-string", "array-number", "x"]))
            argv += ["-C", ",".join(parts)]

    def picks():
        return ",".join(r.choice([str(r.randint(1, n)), str(r.randint(0, 6)), "-1", "-2", f"{r.randint(1, 3)}-{r.randint(1, 5)}", f"-{r.randint(1, 4)}--1", "-", word(r, 1, False), ""]) for _ in range(r.randint(1, 2)))

    for option in "RTWEH":
        argv += some(r, 0.2, "-" + option, "0" if r.random() < 0.2 else picks())
    argv += some(r, 0.15, "-O", picks()) + some(r, 0.2, "-m") + some(r, 0.2, "-d") + some(r, 0.1, "-L") + some(r, 0.1, "-e")
    argv += some(r, 0.2, "-o", r.choice(["|", "", " ", "é", "\t"])) + some(r, 0.1, "-l", str(r.randint(1, 4)))
    argv += some(r, 0.2, "-J") + some(r, 0.05, "-n", "Rows")
    if r.random() < 0.25:
        ids = [f"{i} {r.randint(0, 7)} {word(r, 6)}" for i in range(1, r.randint(2, 9))]
        r.shuffle(ids)
        rows, argv = ids, [a for a in argv if a not in ("-s", ",")] + ["-r", r.choice("123"), "-i", "1", "-p", "2"]
    env = {}
    if "-e" in argv:
        env["LINES"] = str(r.randint(1, 4))
    return case(argv, "\n".join(rows) + r.choice(["\n", "\n", ""]), env=env)


def env(r):
    pieces = ["a", "b c", "A=1", "'", '"', "\\", "\\_", "\\c", "\\n", "\\t", "\\#", "#", "$", "${V}", "${NOPE}", "${EMPTY}", " ", "  ", "-i", "-u V", "-S", "-v", "é", "\\q", "'x y'", '"x y"', "\t"]
    names = ["A=1", "B=x y", "V=2", "=x", "C=it's", "D=", "F=\xe9\x01", "PWD=/p"]
    options = ["-i", "-", "-0", "-v", "-vi", "-uV", "-u", "-C", "-Csub", "-a", "-az", "--env0-from=v", "--env0-from=bad", "--env0-from=raw", "--", "--default-signal=USR1", "--ignore-signal=TERM",
               "--block-signal=KILL", "--block-signal=35", "--default-signal=foo", "--default-signal=", "--list-signal-handling", "-i x", "--unset", "--deb", "--nul"]
    argv = ["env"]
    for _ in range(r.randint(0, 5)):
        pick = r.random()
        if pick < 0.5:
            argv.append(r.choice(options))
        elif pick < 0.75:
            argv.append(r.choice(["-S", "-vS", "-iS", "--split-string="]) + "".join(r.choice(pieces) for _ in range(r.randint(1, 5))))
        else:
            argv.append(r.choice(names))
    argv += [r.choice(names) for _ in range(r.randint(0, 2))] + some(r, 0.6, "prog", "a b") + some(r, 0.1, "-i")
    variables = {"V": "v w", "EMPTY": "", "K": "k"} | ({"PWD": "/x"} if r.random() < 0.3 else {})
    style = r.random()
    if style < 0.2:
        variables["QUOTING_STYLE"] = r.choice(["literal", "shell", "shell-always", "c", "escape", "bad"])
    if r.random() < 0.3:
        variables["LC_ALL"] = "C.UTF-8"
    files = {"v": b"A=1\0B=x y\0V=3\0A=2\0", "bad": b"A=1", "raw": b"foo\0=x\0\0A=\xff\0", "sub/": ""}
    return case(argv, "", files, variables, r.choice([None, 0, 3, -15, "NotFound", "PermissionDenied", "NoExec"]))


def unescape(field):
    return re.sub(r"\\(x..|.)", lambda m: chr(int(m[1][1:], 16)) if m[1][0] == "x" and len(m[1]) == 3 else {"t": "\t", "n": "\n", "r": "\r"}.get(m[1], m[1]), field)


def recorded(line):
    out = {"argv": [], "stdin": ""}
    for part in line.rstrip("\n").split("\t"):
        kind, value = part[0], unescape(part[2:])
        name, _, rest = value.partition("=")
        if kind == "a":
            out["argv"].append(value)
        elif kind == "i":
            out["stdin"] = value
        elif kind == "e":
            out.setdefault("env", {})[name] = rest.encode("latin1").decode()
        elif kind == "f":
            out.setdefault("files", {})[name] = rest
        elif kind == "d":
            out.setdefault("files", {})[value + "/"] = ""
        elif kind == "l":
            out.setdefault("files", {})["@" + name] = rest
        elif kind == "n":
            out["answer"] = int(value) if value.lstrip("-").isdigit() else value
    return out


def main():
    if not sys.argv[1].isdigit():
        for path in sys.argv[1:]:
            for line in open(path):
                print(json.dumps(recorded(line)))
        return
    r = random.Random(int(sys.argv[2]) if len(sys.argv) > 2 else 1)
    for make in (strings, column, env):
        for _ in range(int(sys.argv[1])):
            print(json.dumps(make(r)))


main()
