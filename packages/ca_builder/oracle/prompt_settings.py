"""Records the first requests of omp under the settings that change them, into `fixtures/prompt_settings.json`.
`prompt_settings_tests.blood` makes the same trees and compares.

    python3 prompt_settings.py <work directory> <directory of the installed omp 19.8.11>

The work directory must be a scratch directory. See `prompt_context.py` for what the runs can reach.
"""
import json, os, sys
import prompt_context as P
from prompt_context import M, case, done, portable, replay

LONG = {f"w/many/f{i:02}.txt": "x" * i for i in range(20)}
WIDE = {f"w/d{a:02}/e{b}/f{c}": "" for a in range(11) for b in range(3) for c in range(3)}
TREE = {"w/a.txt": "one\n", "w/B.txt": "x" * 2048, "w/src/main.ts": "", "w/src/lib/deep/er/no.ts": "", "w/src/lib/AGENTS.md": "Lib.\n", "w/src/lib/deep/AGENTS.md": "Deep.\n", "w/dist/out.js": "", "w/node_modules/m/AGENTS.md": "No.\n",
        "w/.hidden/AGENTS.md": "Hidden.\n", "w/skipped/x": "", "w/.gitignore": "skipped/\n", "w/\u00e9t\u00e9.md": "", "w/AGENTS.md": "Root.\n"}
SHOWS = "includeWorkspaceTree: true\n"
# Without --tools a request would have tools that omb lacks.
CASES = {
    "tree": case(TREE, config=SHOWS),
    "tree of a long directory": case({**TREE, **LONG}, config=SHOWS),
    "tree with too many lines": case(WIDE, config=SHOWS),
    "tree without context files": case(TREE, config=SHOWS, args=["--no-context-files"]),
    "tree of an empty directory": case({}, config=SHOWS),
    "no model": case({}, config="includeModelInPrompt: false\n"),
    "inline tools": case({}, config="inlineToolDescriptors: \"on\"\n"),
    "inline tools with an own prompt": case({}, config="inlineToolDescriptors: \"on\"\n", args=["--system-prompt", "You are a poet."]),
    "tools as text": case({}, config="tools:\n  format: glm\n"),
    "tools as text turned off": case({}, config="tools:\n  format: glm\n  textToolCalls: false\n"),
}
# Every entry has a time of its own: the later its name, the older it is.
FIRST = 1767225600


def prepare(c):
    before = P.prepare(c)

    def go(d):
        before(d)
        names = sorted(os.path.join(root, name) for root, dirs, files in os.walk(d + "/w") for name in dirs + files)
        # Directories last: a time set in them would change theirs.
        for i, name in sorted(enumerate(names), key=lambda x: -x[0]):
            os.utime(name, (FIRST - 60 * i, FIRST - 60 * i))
    return go


# A session that somebody reads: `-p` has no personality.
READ = {
    "personality": case({}),
    "friendly": case({}, config="personality: friendly\n"),
    "pragmatic": case({}, config="personality: pragmatic\n"),
    "no personality": case({}, config="personality: none\n"),
    "own personality": case({"h/.omp/agent/PERSONALITY.md": "  Speak like a sailor.\n"}, config="personality: friendly\n"),
    "own personality turned off": case({"h/.omp/agent/PERSONALITY.md": "Speak like a sailor.\n"}, config="personality: none\n"),
}


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, replay.OMP = [os.path.abspath(x) for x in sys.argv[1:]]
    os.makedirs(replay.WORK, exist_ok=True)
    P.use_scratch_programs()
    texts, cases = [], []
    for i, (name, c) in enumerate([*CASES.items(), *READ.items()]):
        d = f"{replay.WORK}/set{i}"
        c = {**c, "read": name in READ}
        if c["read"]:
            r = replay.run(d, "omp", [done], ["--mode", "rpc"] + M + P.TOOLS, c["files"], prepare(c), stdin=json.dumps({"type": "prompt", "message": "Say hello"}) + "\n")
        else:
            r = replay.run(d, "omp", [done], ["-p", "--mode", "json"] + M + P.TOOLS + c["args"] + ["Say hello"], c["files"], prepare(c))
        if not r["requests"]:
            raise SystemExit(f"{name}: no request: {r['err'][:400]}")
        body = r["requests"][0]["body"]
        # What follows them is of the agent loop: how to write calls as text.
        blocks = []
        for b in body["system"][:2]:
            text = portable(b["text"], d)
            if text not in texts:
                texts.append(text)
            blocks.append(f"t{texts.index(text)}")
        tools = body.get("tools") or []
        cases.append({"name": name, **c, "blocks": blocks, "tools": len(tools), "described": any(t.get("description") for t in tools)})
        print(cases[-1])
    with open(P.HERE + "/../fixtures/prompt_settings.json", "w") as f:
        json.dump({"texts": {f"t{i}": t for i, t in enumerate(texts)}, "cases": cases}, f, indent=1, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":
    main()
