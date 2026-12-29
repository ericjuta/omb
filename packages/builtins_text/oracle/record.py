#!/usr/bin/env python3
"""Turn cases and the oracle's answers into fixtures: `record.py in.jsonl out.jsonl WORK FIXTURES`.

WORK is the directory the oracle ran in; the tests put their own in its place (`\\R`). FIXTURES gets
one file for each utility and one line for each case, with fields between tabs, each a letter, `=` and
bytes: `a` an argument (the first is the name), `i` standard input, `e` a variable, `f` a file, `d` a
directory, `l` a link, `s` the status, `o` and `r` the two outputs, `c` a file that was written. The
steps that are taken meanwhile have capital letters (`STEPS`).
"""

import collections
import itertools
import json
import pathlib
import sys


STEPS = {"wait": "W", "write": "P", "append": "A", "rename": "N", "remove": "X", "mkdir": "M", "link": "K"}


def step(what, *rest):
    if what == "link":
        rest = rest[::-1]
    return STEPS[what], "=".join(map(str, rest))


def escape(text, work):
    out = []
    for part in text.split(work):
        out.append("".join(
            {"\\": "\\\\", "\t": "\\t", "\n": "\\n", "\r": "\\r"}.get(c) or (c if " " <= c <= "~" else f"\\x{ord(c):02x}") for c in part
        ))
    return "\\R".join(out)


def main():
    asked, answered, work, fixtures = sys.argv[1:]
    files = collections.defaultdict(list)
    for line, answer in itertools.zip_longest(open(asked), open(answered)):
        if line is None or answer is None:
            raise ValueError("case and answer counts differ")
        case, got = json.loads(line), json.loads(answer)
        fields = [("a", a) for a in case["argv"]]
        if case.get("stdin"):
            fields.append(("i", case["stdin"]))
        fields += [("e", f"{k}={v}") for k, v in case.get("env", {}).items()]
        for name, content in case.get("files", {}).items():
            if name.endswith("/"):
                fields.append(("d", name[:-1]))
            elif name.startswith("@"):
                fields.append(("l", f"{name[1:]}={content}"))
            else:
                fields.append(("f", f"{name}={content}"))
        fields += [step(*s) for s in case.get("steps", [])]
        fields.append(("s", str(got["status"])))
        fields += [(key, got[name]) for key, name in (("o", "out"), ("r", "err")) if got[name]]
        fields += [("c", f"{k}={v}") for k, v in got.get("files", {}).items()]
        files["tail_follow" if case.get("steps") else case["argv"][0]].append("\t".join(f"{k}={escape(v, work)}" for k, v in fields) + "\n")
    for name, lines in files.items():
        (pathlib.Path(fixtures) / f"{name}.txt").write_text("".join(lines), "ascii")


main()
