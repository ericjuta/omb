"""Records what `read` of omp answers for `skill://` and `rule://` addresses, into `fixtures/skill_urls.json`.
`skill_urls_tests.blood` makes the same tree and reads the same addresses.

    python3 skill_urls.py <work directory> <directory of the installed omp 19.8.11>

The same rules as for `prompt_context.py`, which has the trees.
"""
import json, os, re, sys
import prompt_context
from prompt_context import ALL, HERE, case, portable, prepare, replay, skill, use_scratch_programs
from replay import M, done, tool

LONG = "".join(f"Line {i}\n" for i in range(1, 1201))
FILES = {
    **ALL,
    "w/.omp/skills/demo/ref/one.md": "# One\nFirst.\nSecond.\nThird.\n", "w/.omp/skills/demo/ref/data.json": '{"a": 1}\n', "w/.omp/skills/demo/ref/a b.txt": "Blank.\n",
    "w/.omp/skills/demo/..odd.md": "Odd.\n", "w/.omp/skills/demo/run.sh": "echo hi\n", "w/.omp/skills/demo/long.md": LONG, "w/outside.md": "Outside.\n",
    "w/.omp/skills/demo/ref/deep/x.md": "Deep.\n", "w/shelf/linked/SKILL.md": skill("linked", "Linked into place"), "w/shelf/linked/more.md": "More.\n",
}
LINKS = {"w/.omp/skills/demo/ref/out.md": "../../../../outside.md", "w/.omp/skills/demo/ref/gone.md": "nowhere.md", "w/.omp/skills/linked": "../../shelf/linked", "w/.omp/skills/demo/up": "../../.."}
ADDRESSES = [
    "skill://demo", "skill://demo/", "skill://demo:1-2", "skill://demo:raw", "skill://demo:-1", "skill://demo/SKILL.md", "skill://demo/ref/one.md", "skill://demo/ref/one.md:2-3", "skill://demo/ref/one.md:2",
    "skill://demo/ref/one.md:raw:2-3", "skill://demo/ref/one.md:90", "skill://demo/ref/data.json", "skill://demo/ref/a%20b.txt", "skill://demo/run.sh", "skill://demo/long.md:1190-", "skill://demo/long.md",
    "skill://demo/ref", "skill://demo/ref/", "skill://demo/ref/deep", "skill://demo/none.md", "skill://demo/run.sh/x", "skill://demo/ref/gone.md", "skill://demo/ref/out.md", "skill://demo/up/outside.md",
    "skill://demo/../lines/SKILL.md", "skill://demo/%2e%2e/lines/SKILL.md", "skill://demo/..%2flines/SKILL.md", "skill://demo/..odd.md", "skill://demo//etc/hostname", "skill://demo/%2Fetc%2Fhostname",
    "skill://demo/%zz", "skill://demo/%00", "skill://demo/a%5C..%5Cb", "skill://demo?x=1", "skill://demo#x", "skill://", "skill:///x", "skill://nosuch", "skill://nosuch/ref/one.md", "skill://Demo", "SKILL://demo",
    "skill://agent/demo", "skill://agent/demo/SKILL.md", "skill://agent", "skill://secret", "skill://nothing", "skill://linked", "skill://linked/more.md", "skill://claude-one", "skill://mine", "skill://lines",
    "rule://always", "rule://api", "rule://api:1", "rule://api:raw", "rule://api/x", "rule://main", "rule://mine", "rule://watch", "rule://broken", "rule://bare", "rule://other", "rule://nosuch", "rule://", "rule://ts-no-any",
]
CASES = {
    "all": case(FILES, links=LINKS),
    "nothing": case(FILES, links=LINKS, args=["--no-skills", "--no-rules"]),
    "turned off": case(FILES, links=LINKS, config="skillful: false\nttsr:\n  builtinRules: false\n  disabledRules: [api]\ndisabledExtensions: [\"skill:demo\"]\nskills:\n  manualSkills: [slow]\n"),
}
FEW = ["skill://demo", "skill://slow", "skill://lines", "rule://api", "rule://always", "rule://watch", "rule://nosuch"]


def answers(request):
    out = []
    for m in request["body"]["messages"]:
        for x in m["content"] if isinstance(m["content"], list) else []:
            if x["type"] == "tool_result":
                text = x["content"] if isinstance(x["content"], str) else "\n---\n".join(y.get("text", f"<{y['type']}>") for y in x["content"])
                out.append((x.get("is_error", False), text))
    return out


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.WORK, replay.OMP = [os.path.abspath(x) for x in sys.argv[1:]]
    use_scratch_programs()
    cases = []
    for name, c in CASES.items():
        d = f"{replay.WORK}/u{len(cases)}"
        asked = ADDRESSES if name == "all" else FEW
        calls = tool(*[("read", {"path": a}) for a in asked])
        r = replay.run(d, "omp", [calls, done], ["-p", "--mode", "json", "--cwd", f"{d}/{c['cwd']}"] + M + ["--tools", "read"] + c["args"] + ["Go"], c["files"], prepare(c))
        got = answers(r["requests"][1]) if len(r["requests"]) > 1 else []
        if len(got) != len(asked):
            raise SystemExit(f"{name}: {len(got)} answers to {len(asked)} calls: {r['err'][:400]}")
        cases.append({"name": name, **c, "reads": [{"path": a, "error": bad, "text": portable(text, d)} for a, (bad, text) in zip(asked, got)]})
    with open(HERE + "/../fixtures/skill_urls.json", "w") as f:
        json.dump({"cases": cases}, f, indent=1, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":
    main()
