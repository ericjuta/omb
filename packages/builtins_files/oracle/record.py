#!/usr/bin/env python3
r"""Turn cases and the oracle's answers into fixtures: "record.py in.jsonl out.jsonl FIXTURES".

FIXTURES gets one file for each utility and one line for each case, with fields between tabs, each a
letter, "=" and bytes: "a" an argument (the first is the name), "n" one of a second call in the same tree, "i" standard input, "e" a variable, "s"
the status, "o" and "r" the two outputs, "f" a line of the tree afterwards. A line with only "t" fields
is the tree of the calls below it: its entries, their parts between unit separators (U+001F). "\R" and "\S" are the two directories of the case.
"""

import collections
import json
import pathlib
import sys


def escape(text):
    out = []
    i = 0
    while i < len(text):
        c = text[i]
        if text[i:i + 2] in ("\\R", "\\S"):
            out.append(text[i:i + 2])
            i += 2
            continue
        out.append({"\\": "\\\\", "\t": "\\t", "\n": "\\n", "\r": "\\r"}.get(c) or (c if " " <= c <= "~" else f"\\x{ord(c):02x}"))
        i += 1
    return "".join(out)


def main():
    asked, answered, fixtures = sys.argv[1:]
    files = collections.defaultdict(list)
    trees = {}
    for line, answer in zip(open(asked), open(answered), strict=True):
        case, got = json.loads(line), json.loads(answer)
        fields = [("a", a) for a in case["argv"]]
        fields += [("n", a) for a in case.get("then", [])]
        if case.get("stdin"):
            fields.append(("i", case["stdin"]))
        fields += [("e", f"{k}={v}") for k, v in case.get("env", {}).items()]
        fields.append(("s", str(got["status"])))
        fields += [(key, got[name]) for key, name in (("o", "out"), ("r", "err")) if got[name]]
        fields += [("f", f) for f in got["after"]]
        name, tree = case["argv"][0], [("t", "\x1f".join(map(str, e))) for e in case.get("tree", [])]
        if trees.get(name) != tree:
            trees[name] = tree
            files[name].append("\t".join(f"{k}={escape(v)}" for k, v in tree) + "\n")
        files[name].append("\t".join(f"{k}={escape(v)}" for k, v in fields) + "\n")
    for name, lines in files.items():
        (pathlib.Path(fixtures) / f"{name}.txt").write_text("".join(lines), "ascii")


main()
