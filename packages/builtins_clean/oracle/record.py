#!/usr/bin/env python3
"""Turn cases and the oracle's answers into fixtures: `record.py in.jsonl out.jsonl WORK FIXTURES`.

WORK is the directory the oracle ran in; the tests put their own in its place (`\\R`). FIXTURES gets
one file for each utility and one line for each case, with fields between tabs, each a letter, `=` and
bytes: `a` an argument (the first is the name), `i` standard input, `e` a variable, `f` a file, `d` a
directory, `l` a link, `n` how commands end, `s` the status, `o` and `r` the two outputs, `k` a
command that was run (`command_text`).
"""

import collections
import json
import pathlib
import sys


def escape(text, work):
    out = []
    for part in text.split(work):
        out.append("".join(
            {"\\": "\\\\", "\t": "\\t", "\n": "\\n", "\r": "\\r"}.get(c) or (c if " " <= c <= "~" else f"\\x{ord(c):02x}") for c in part
        ))
    return "\\R".join(out)


def latin(text):
    return text.encode().decode("latin1")


def command_text(ran, work):
    """The parts of a command, each a letter and its text, with a line feed behind each."""
    parts = ["a" + a for a in ran["argv"]]
    if ran["argv0"] is not None:
        parts.append("n" + ran["argv0"])
    if ran["dir"] is not None:
        dir = ran["dir"]
        parts.append("d" + (dir if dir.startswith("/") else f"{work}/{dir}" if dir else work))
    for change in ran["env"]:
        if not change:
            parts.append("C")
        elif len(change) == 1:
            parts.append("R" + change[0])
        else:
            parts.append("S" + change[0] + "\0" + change[1])
    return "".join(p + "\n" for p in parts)


def main():
    asked, answered, work, fixtures = sys.argv[1:]
    files = collections.defaultdict(list)
    for line, answer in zip(open(asked), open(answered), strict=True):
        case, got = json.loads(line), json.loads(answer)
        fields = [("a", a) for a in case["argv"]]
        if case.get("stdin"):
            fields.append(("i", case["stdin"]))
        fields += [("e", f"{k}={latin(v)}") for k, v in case.get("env", {}).items()]
        for name, content in case.get("files", {}).items():
            if name.endswith("/"):
                fields.append(("d", name[:-1]))
            elif name.startswith("@"):
                fields.append(("l", f"{name[1:]}={content}"))
            else:
                fields.append(("f", f"{name}={content}"))
        if case.get("answer") is not None:
            fields.append(("n", str(case["answer"])))
        fields.append(("s", str(got["status"])))
        fields += [(key, got[name]) for key, name in (("o", "out"), ("r", "err")) if got[name]]
        fields += [("k", command_text(ran, work)) for ran in got.get("ran", [])]
        files[case["argv"][0]].append("\t".join(f"{k}={escape(v, work)}" for k, v in fields) + "\n")
    for name, lines in files.items():
        (pathlib.Path(fixtures) / f"{name}.txt").write_text("".join(lines), "ascii")


main()
