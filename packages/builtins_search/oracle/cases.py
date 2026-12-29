#!/usr/bin/env python3
"""Record what upstream's `grep`, `rg`, `fd`, `find` and `xargs` answer:

    scripts/offline packages/builtins_search/oracle/cases.py ORACLE SCRATCH TOOL..

ORACLE is the program that `prepare.py` sets up, SCRATCH an empty directory that is removed again.
Writes `../fixtures/TOOL.jsonl`: first the trees of files as `{"tree": name, "files": {..}}`, then one
case a line. Bytes are written as one character each. `@ROOT@` stands for the directory of the tree.
A case with `"fresh"` changes its files and gets a copy of its own.

The cases named after a function are those of upstream's test of that name.
"""

import json
import os
import pathlib
import random
import re
import shutil
import subprocess
import sys

here = pathlib.Path(__file__).resolve().parent
fixtures = here.parent / "fixtures"
UTF8 = {"LC_ALL": "C.UTF-8"}
C = {"LC_ALL": "C"}


def b(x):
    return x if isinstance(x, bytes) else x.encode("utf-8", "surrogateescape")


def text(x):
    return b(x).decode("latin-1")


class Tool:
    def __init__(self, name):
        self.name, self.trees, self.cases = name, {"empty": {}}, []

    def tree(self, name, files):
        """A value is the text of a file, or a dict with `link`, `dir`, `parts` (texts and how often each),
        `size` (of a file with a hole), `fifo`, and `mode` and `mtime` beside a `text`.
        A directory with a mode of its own comes after what is in it."""
        self.trees[name] = files

    def add(self, name, args, stdin=b"", tree="empty", env=None, **more):
        self.cases.append(dict(name=name, args=list(args), stdin=stdin, tree=tree, env=env or {}, **more))

    def rows(self, name, rows, stdin=b"", tree="empty", env=None, **more):
        for args in rows:
            self.add(name, args, stdin, tree, env, **more)


def make(root, files):
    root.mkdir()
    late = []
    for name, value in files.items():
        path = root / os.fsdecode(b(name))
        path.parent.mkdir(parents=True, exist_ok=True)
        # The modes of folders that no entry names must not depend on the umask.
        for above in path.parents:
            if above == root.parent:
                break
            above.chmod(0o775)
        value = value if isinstance(value, dict) else {"text": value}
        if "link" in value:
            path.symlink_to(value["link"])
        elif "dir" in value:
            path.mkdir(exist_ok=True)
        elif "fifo" in value:
            os.mkfifo(path)
        elif "size" in value:
            with open(path, "wb") as f:
                f.truncate(value["size"])
        elif "parts" in value:
            path.write_bytes(b"".join(b(part) * n for part, n in value["parts"]))
        else:
            path.write_bytes(b(value["text"]))
        late.append((path, value))
    for path, value in late:
        if "mode" in value:
            os.chmod(path, value["mode"])
        elif "link" not in value:
            os.chmod(path, 0o755 if "dir" in value else 0o644)
        if "mtime" in value:
            os.utime(path, (value["mtime"], value["mtime"]), follow_symlinks=False)


def spelled(files):
    out = {}
    for name, value in files.items():
        if isinstance(value, dict):
            value = {k: [[text(part), n] for part, n in v] if k == "parts" else text(v) if k in ("text", "link") else v for k, v in value.items()}
        else:
            value = text(value)
        out[text(name)] = value
    return out


def record(tool, oracle, scratch):
    subprocess.run([os.environ.get("OMB_OFFLINE", "scripts/offline"), "--check"], check=True)
    home = scratch / "home"
    env = {"PATH": "/usr/bin:/bin", "HOME": str(home), "ORACLE_SCRATCH": str(scratch), "OMB_OFFLINE": os.environ.get("OMB_OFFLINE", "")}
    for name in ("CONFIG", "CACHE", "DATA", "STATE"):
        env[f"XDG_{name}_HOME"] = str(home / name.lower())
    home.mkdir(parents=True)
    for name, files in tool.trees.items():
        make(scratch / name, files)
    lines, roots = [], []
    for i, case in enumerate(tool.cases):
        root = scratch / case["tree"]
        if case.get("fresh"):
            root = scratch / f"fresh{i}"
            make(root, tool.trees[case["tree"]])
        roots.append(root)
        put = lambda x: b(x).replace(b"@ROOT@", str(root).encode())
        ask = {"argv": [b(tool.name).hex()] + [put(a).hex() for a in case["args"]], "cwd": str(root), "env": {"PATH": "/usr/bin:/bin", **case["env"]}}
        if tool.name == "find":
            ask["env"].setdefault("TZ", "UTC")
        ask["stdin"] = None if case["stdin"] is None else b(case["stdin"]).hex()
        for key in ("stdin_file", "stdout_file"):
            if key in case:
                ask[key] = str(root / case[key])
        lines.append(json.dumps(ask))
    if tool.name == "find":
        env["TZ"] = "UTC"
    done = subprocess.run([oracle], input="\n".join(lines) + "\n", env=env, cwd=scratch, capture_output=True, text=True, timeout=3000)
    answers = [json.loads(line) for line in done.stdout.splitlines()]
    if len(answers) != len(tool.cases):
        at = tool.cases[len(answers)]
        sys.exit(f"{tool.name}: stopped at {at['name']} {at['args']}\n{done.stderr[-2000:]}")
    fixtures.mkdir(exist_ok=True)
    with open(fixtures / f"{tool.name}.jsonl", "w") as out:
        used = {case["tree"] for case in tool.cases}
        for name, files in tool.trees.items():
            if name in used:
                out.write(json.dumps({"tree": name, "files": spelled(files)}) + "\n")
        for case, root, answer in zip(tool.cases, roots, answers):
            back = lambda x: bytes.fromhex(x).replace(str(root).encode(), b"@ROOT@")
            line = {"name": case["name"], "args": [text(a) for a in case["args"]]}
            if case["tree"] != "empty":
                line["tree"] = case["tree"]
            if case["stdin"] is None or case["stdin"]:
                line["stdin"] = None if case["stdin"] is None else text(case["stdin"])
            for key in ("env", "fresh", "stdin_file", "stdout_file"):
                if case.get(key):
                    line[key] = case[key]
            line["status"] = answer["status"]
            printed, said = back(answer["out"]), back(answer["err"])
            if "--json" in case["args"]:
                printed = re.sub(rb'"elapsed(_total)?":\{[^}]*\}', b'"elapsed":0', printed)
            if printed:
                line["out"] = text(printed)
            if said:
                line["err"] = text(said)
            out.write(json.dumps(line) + "\n")
    print(tool.name, len(tool.cases))


def main():
    oracle, scratch = map(pathlib.Path, sys.argv[1:3])
    sys.path.insert(0, str(here))
    for name in sys.argv[3:]:
        tool = Tool(name)
        __import__(f"cases_{name}").add_cases(tool)
        scratch.mkdir()
        try:
            record(tool, oracle.resolve(), scratch.resolve())
        finally:
            for path in scratch.rglob("*"):
                if path.is_dir() and not path.is_symlink():
                    path.chmod(0o755)
            shutil.rmtree(scratch)


if __name__ == "__main__":
    main()
