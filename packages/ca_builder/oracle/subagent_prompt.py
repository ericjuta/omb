"""Records fixtures/subagent_prompt.json: the system blocks of an agent that `task` starts in omp 19.8.11.

    python3 subagent_prompt.py <work directory> <directory of the installed omp 19.8.11>

The work directory must be a scratch directory. The main agent calls `task` once; the first request that has the
text of the agent `checker` in its system blocks is kept, and the last block of it is what the caller of
`build_system_prompt` gives as `last_block`.
"""
import json, os, sys
import prompt_context as P
from prompt_context import M, case, done, portable, replay, rule

BODY = "You check things, and only that."
AGENT = f"---\nname: checker\ndescription: Checks\ntools: read, write, edit, grep, glob, bash\n---\n{BODY}\n"
FILES = {
    "w/.omp/agents/checker.md": AGENT, "w/AGENTS.md": "Of the project.\n", "w/a/agents.md": "In small letters.\n", "w/TEAM.md": "Of the team.\n", "h/.omp/agent/AGENTS.md": "Of the user.\n",
    "w/.omp/skills/demo/SKILL.md": "---\nname: demo\ndescription: A demo skill\n---\nDo it.\n",
    "w/.omp/rules/all.md": rule("For all", "All read this.", "alwaysApply: true\n"),
    "w/.omp/rules/main.md": rule("For the main agent", "Only main reads this.", "alwaysApply: true\nagents: main\n"),
    "w/.omp/rules/checker.md": rule("For the checker", "Only the checker reads this.", "alwaysApply: true\nagents: Checker\n"),
    "w/.omp/rules/listed.md": rule("Listed for the checker", "Body.", "agents: checker\n"),
}
TEAM = "contextFiles:\n  extra: [TEAM.md]\n"
CASES = {
    "subagent": case(FILES, config=TEAM, cwd="w/a"),
    "subagent with texts of the user": case({**FILES, "w/.omp/SYSTEM.md": "Be a pirate.\n", "h/.omp/agent/APPEND_SYSTEM.md": "Say arr.\n"}, config=TEAM),
    "subagent with a template": case({**FILES, "w/.omp/SYSTEM_TEMPLATE.md": P.TEMPLATE}, config=TEAM),
}
CALL = ("task", {"context": "Test", "tasks": [{"name": "One", "agent": "checker", "task": "Say hello", "solutionSpace": "one"}]})


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.WORK, replay.OMP = [os.path.abspath(x) for x in sys.argv[1:]]
    P.use_scratch_programs()
    cases = []
    for i, (name, c) in enumerate(CASES.items()):
        d = f"{replay.WORK}/sub{i}"
        r = replay.run(d, "omp", [replay.tool(CALL), done], ["-p", "--mode", "json", "--cwd", f"{d}/{c['cwd']}"] + M + ["Go"], c["files"], P.prepare(c))
        blocks = next((s for s in ([b["text"] for b in q["body"].get("system", [])] for q in r["requests"]) if any(BODY in b for b in s)), None)
        if blocks is None:
            raise SystemExit(f"{name}: no request of the agent in {len(r['requests'])}: {r['err'][:400]} {r['out'][-1500:]}")
        cases.append({"name": name, **c, "blocks": [portable(b, d) for b in blocks]})
        print(name, [len(b) for b in blocks])
    with open(P.HERE + "/../fixtures/subagent_prompt.json", "w") as f:
        json.dump({"cases": cases}, f, indent=1, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":
    main()
