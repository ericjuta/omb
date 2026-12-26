"""What omp and omb remember of a project: with the same files both must send the same first request.

    python3 memory.py <empty scratch directory> <directory of the installed omp> <omb program>

The model is played on 127.0.0.1. Whole requests are compared but for what `model_view.py` shows to differ without a memory too.
"""
import json, os, subprocess, sys

import replay
from replay import M, done, norm

FILES = {
    "architecture.md": "## Matching\n- Do not impose a hard cap on match limits. X over Y — Y was tried.\n\n",
    "product.md": "- `/clear` keeps the queue, also with <b>tags</b> and {{braces}}.\r\n- Café \U0001f600\n",
    "style.md": " \n",
}
HEAD = "Project decision memory (sharpshooter)."
ON = "memory:\n  backend: sharpshooter\n"
failed = []


def check(what, good, seen=""):
    print(("ok   " if good else "FAIL ") + what)
    if not good:
        failed.append(what)
        print("     " + str(seen)[:3000].replace("\n", "\n     "))


def bank(d):
    """The directory of the project's decisions, by omp's own rule."""
    cwd = os.path.realpath(d + "/w")
    out = subprocess.run(["bun", "--no-install", "-e", "console.log(Bun.hash(process.argv[1]).toString(36))", cwd], capture_output=True, text=True, check=True)
    return f"{d}/h/.omp/agent/memories/sharpshooter/w-{out.stdout.strip()}"


def put(files):
    def prepare(d):
        os.makedirs(bank(d), exist_ok=True)
        for name, text in files.items():
            path = bank(d) + "/" + name
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", newline="") as f:
                f.write(text)
    return prepare


def first(program, name, given, files, args=()):
    r = replay.run(f"{replay.WORK}/{'omp' if program == 'omp' else 'omb'}/{name}", program, [done], ["-p", *M, *args, "Say hello"], given, put(files) if files else None)
    check(f"{name}: {'omp' if program == 'omp' else 'omb'} sends one request and ends well", r["code"] == 0 and len(r["requests"]) == 1, (r["code"], len(r["requests"]), r["err"]))
    body = r["requests"][0]["body"] if r["requests"] else {"system": [], "messages": []}
    return [norm(b["text"], r["dir"]) for b in body["system"]], norm(json.dumps(body["messages"]), r["dir"]), r["err"]


def block(system):
    """The block of the memory, and what stands before and behind it in the part of the prompt that has it."""
    for text in system:
        if HEAD in text:
            before, _, rest = text.partition(HEAD)
            cut = [rest.index(mark) for mark in ("\n\n## User Instructions", "\n\n<critical>", "\n\n## MCP") if mark in rest]
            at = min(cut) if cut else len(rest)
            return HEAD + rest[:at], before[-200:], rest[at:]
    return None


def same(name, given, files, args=(), has=True):
    a, b = [first(p, name, given, files, args) for p in ("omp", OMB)]
    check(f"{name}: {'both have the block' if has else 'neither has a block'}", (block(a[0]) is not None) == has == (block(b[0]) is not None), (block(a[0]), block(b[0])))
    if has and block(a[0]) and block(b[0]):
        for i, part in enumerate(("block", "text before it", "text behind it")):
            check(f"{name}: the same {part}", block(a[0])[i] == block(b[0])[i], json.dumps([block(a[0])[i], block(b[0])[i]], indent=1, ensure_ascii=False))
    check(f"{name}: the same messages", a[1] == b[1], (a[1], b[1]))


def main():
    mine = {"h/.omp/agent/config.yml": ON}
    same("none", mine, {}, has=False)
    same("files", mine, FILES)
    same("append", {**mine, "h/.omp/agent/APPEND_SYSTEM.md": "Be kind.\n", "w/AGENTS.md": "# Project\nUse tabs.\n"}, FILES)
    same("limit", {"h/.omp/agent/config.yml": ON + "sharpshooter:\n  injectionTokenLimit: 50\n"}, FILES)
    same("no_tools", mine, FILES, ["--no-tools"], has=False)
    same("project_off", {**mine, "w/.omp/config.yml": "memory:\n  backend: off\n"}, FILES, has=False)
    # A project that turns one on: omp does it, omb does not and says so.
    system, _, err = first(OMB, "project_on", {"w/.omp/config.yml": ON}, FILES)
    check("project_on: omb leaves it off and says so", block(system) is None and "memory.backend sharpshooter" in err and "your own settings only" in err, (system, err))
    print(f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, replay.OMP, OMB = [os.path.abspath(x) for x in sys.argv[1:]]
    os.makedirs(replay.WORK, exist_ok=True)
    main()
