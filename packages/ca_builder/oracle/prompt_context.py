"""Records the system blocks of omp's first request for trees with context files, rules and skills, into
`fixtures/prompt_context.json`. `prompt_context_tests.blood` makes the same trees and compares.

    python3 prompt_context.py <work directory> <directory of the installed omp 19.8.11>

The work directory must be a scratch directory. Homes, environment and the model on 127.0.0.1 are those of
`packages/omb/oracle/replay.py`; nothing of the user's omp is read, and no request leaves the machine.
"""
import json, os, re, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE + "/../../omb/oracle")
import replay
from replay import M, done

TOOLS = ["--tools", "read,write,edit,grep,glob,bash"]
RULE = "---\ndescription: {}\n{}---\n{}\n"


def rule(description, body, more=""):
    return RULE.format(description, more, body)


def skill(name, description, more=""):
    return f"---\nname: {name}\ndescription: {description}\n{more}---\nDo {name}.\n"


MINE, OURS = "# Mine\nBe kind.\n", "# Project\nUse tabs.\n"
RULES = {
    "w/.omp/rules/always.md": rule("Style", "Write short lines.\n\n- One\n- Two", "alwaysApply: true\n"),
    "w/.omp/rules/api.md": rule("How the API is named", "Use nouns.", 'globs: ["src/**/*.ts", "*.d.ts"]\n'),
    "w/.omp/rules/bare.md": "Nobody sees this.\n",
    "w/.omp/rules/other.md": rule("Only for the reviewer", "Review.", "agents: reviewer\n"),
    "w/.omp/rules/main.md": rule("Only for the main agent", "Lead.", "agents: main\n"),
    "w/.omp/rules/watch.md": rule("Watched", "No foo.", 'condition: "foo\\\\("\n'),
    "w/.omp/rules/broken.md": rule("Broken trigger", "No bar.", 'condition: "bar("\n'),
    "w/.omp/rules/nowhere.md": rule("Trigger without a place", "No baz.", 'condition: "baz"\nscope: "!!"\n'),
    "h/.omp/agent/rules/mine.md": rule("My own habit", "Say please."),
    "h/.omp/agent/rules/api.md": rule("Hidden by the project's", "Use verbs."),
    "h/.omp/agent/rules/ever.md": rule("Mine for ever", "Stay calm.", "alwaysApply: true\n"),
}
SKILLS = {
    "w/.omp/skills/demo/SKILL.md": skill("demo", "A demo skill"),
    "w/.omp/skills/lines/SKILL.md": skill("lines", ">\n  Folded over\n  two lines, with  blanks and <b>&amp;</b> é"),
    "w/.omp/skills/secret/SKILL.md": skill("secret", "Not listed", "hide: true\n"),
    "w/.omp/skills/nothing/SKILL.md": "---\nname: nothing\n---\nNo description.\n",
    "h/.omp/agent/skills/mine/SKILL.md": skill("mine", "Of the user"),
    "h/.omp/agent/skills/demo/SKILL.md": skill("demo", "Hidden by the project's"),
    "h/.omp/agent/skills/slow/SKILL.md": skill("slow", "On request"),
    "w/.claude/skills/claude-one/SKILL.md": skill("claude-one", "Of Claude Code"),
    "w/.agents/skills/agents-one/SKILL.md": skill("agents-one", "Of all agents"),
}
TEMPLATE = 'TOOLS={{ tools | join(",") }} MODEL={{ model }} SKILLS={% for s in skills %}{{ s.name }};{% endfor %} NONE=[{{ nothing }}]\n'
ALL = {"w/AGENTS.md": OURS, "h/.omp/agent/AGENTS.md": MINE, **RULES, **SKILLS}


def case(files, cwd="w", args=(), config="", git=("w",), links=None, modes=None, dirs=()):
    files = dict(files)
    if config:
        files["h/.omp/agent/config.yml"] = config
    return {"files": files, "cwd": cwd, "args": list(args), "git": list(git), "links": links or {}, "modes": modes or {}, "dirs": list(dirs)}


CASES = {
    "bare": case({}),
    "project file": case({"w/AGENTS.md": OURS}),
    "user file": case({"h/.omp/agent/AGENTS.md": MINE}),
    "both files": case({"w/AGENTS.md": OURS, "h/.omp/agent/AGENTS.md": MINE}),
    "nested": case({"w/AGENTS.md": OURS, "w/a/AGENTS.md": "In a.\n", "w/a/b/AGENTS.md": "In b.\n", "w/a/b/c/AGENTS.md": "Below.\n", "w/z/AGENTS.md": "Beside.\n"}, cwd="w/a/b"),
    "above the repository": case({"h/AGENTS.md": "Home.\n", "h/ws/AGENTS.md": "Workspace.\n", "h/ws/repo/AGENTS.md": OURS}, cwd="h/ws/repo", git=("h/ws/repo",)),
    "names of other programs": case({"w/AGENTS.md": OURS, "w/CLAUDE.md": "For Claude.\n", "w/.claude/CLAUDE.md": "Hidden Claude.\n", "w/.omp/AGENTS.md": "Of omp.\n", "w/.agents/AGENTS.md": "Of agents.\n", "h/.agents/AGENTS.md": "User's agents.\n"}),
    "extra names": case({"w/AGENTS.md": OURS, "w/TEAM.md": "Team.\n", "h/.omp/agent/TEAM.md": "My team.\n"}, config="contextFiles:\n  extra: [TEAM.md]\n"),
    "repeated": case({"w/AGENTS.md": "Use tabs.\n\nNo dates.\n", "w/a/AGENTS.md": "Intro.\n\nUse tabs.\n\nNo dates.\n", "h/.omp/agent/AGENTS.md": "Intro.\n", "w/.omp/rules/r.md": rule("x", "No dates.", "alwaysApply: true\n")}, cwd="w/a"),
    "links": case({"w/real.md": "Real.\n", "w/a/AGENTS.md": "In a.\n"}, cwd="w/a", links={"w/AGENTS.md": "real.md", "w/a/CLAUDE.md": "AGENTS.md"}),
    "imports": case({"w/AGENTS.md": "See @docs/one.md and @missing.md\n\n```\n@docs/one.md\n```\nmail a@b.c `@docs/one.md`\n", "w/docs/one.md": "One, then @two.md", "w/docs/two.md": "two."}),
    "not readable": case({"w/AGENTS.md": OURS, "w/a/AGENTS.md": "Locked.\n", "w/a/b/x": "x", "h/.omp/agent/AGENTS.md": ""}, cwd="w/a/b", modes={"w/a/AGENTS.md": 0}, dirs=["w/a/b/AGENTS.md"], links={"w/a/b/CLAUDE.md": "gone.md"}),
    "escapes": case({"w/AGENTS.md": "{{ x }} {% if y %} </file> & < > \"q\"\n\n\n\n<tag>\n\n  text\n\n</tag>\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nlet a = 1\n\n\nopen()\n", "w/a & b/AGENTS.md": "Inside.\r\nWindows.\r\n"}, cwd="w/a & b"),
    "rules": case(RULES),
    "watching off": case(RULES, config="ttsr:\n  enabled: false\n"),
    "rules turned off": case(RULES, config="ttsr:\n  builtinRules: false\n  disabledRules: [always, mine, watch]\ndisabledExtensions: [\"rule:ever\"]\n"),
    "skills": case(SKILLS),
    "manual skills": case(SKILLS, config="skills:\n  manualSkills: [slow, \"claude-*\"]\n  ignoredSkills: [mine]\n"),
    "skills turned off": case(SKILLS, config="skills:\n  enabled: false\n"),
    "skills not listed": case(SKILLS, config="skillful: false\n"),
    "one skill turned off": case(SKILLS, config="disabledExtensions: [\"skill:demo\"]\nskills:\n  enableAgentsProject: false\n"),
    "all": case(ALL),
    "no skills": case(ALL, args=["--no-skills"]),
    "no rules": case(ALL, args=["--no-rules"]),
    "no context files": case(ALL, args=["--no-context-files"]),
    "nothing": case(ALL, args=["--no-skills", "--no-rules", "--no-context-files"]),
    "SYSTEM.md": case({**ALL, "w/.omp/SYSTEM.md": "Be a pirate. See @more.md\n\nWrite short lines.\n", "w/.omp/more.md": "Arr {{ model }}.", "h/.omp/agent/SYSTEM.md": "Hidden by the project's.\n"}),
    "SYSTEM.md of the user": case({"h/.omp/agent/SYSTEM.md": "Of the user.\n", "h/.omp/agent/SYSTEM_TEMPLATE.md": TEMPLATE}),
    "SYSTEM.md above": case({"w/.omp/SYSTEM.md": "From above.\n", "h/.omp/agent/SYSTEM_TEMPLATE.md": TEMPLATE, "w/a/x": "x"}, cwd="w/a"),
    "SYSTEM.md of .agents": case({"w/.agents/SYSTEM.md": "Of all agents.\n", "w/a/x": "x"}, cwd="w/a"),
    "template": case({**SKILLS, "w/.omp/SYSTEM_TEMPLATE.md": TEMPLATE, "h/.omp/agent/SYSTEM.md": "Hidden.\n"}),
    "template beside a text": case({"w/.omp/SYSTEM_TEMPLATE.md": TEMPLATE, "w/.omp/SYSTEM.md": "The text wins.\n"}),
    "broken template": case({"w/.omp/SYSTEM_TEMPLATE.md": "{% if tools %}"}),
    "template that fails": case({"w/.omp/SYSTEM_TEMPLATE.md": "{{ tools | nosuchfilter }}"}),
    "blank template": case({"w/.omp/SYSTEM_TEMPLATE.md": " \n\t", "h/.omp/agent/SYSTEM.md": "Of the user.\n"}),
    "template for a model": case({"h/short.md": "SHORT", "h/long.md": "LONG {{ model }}"}, config="systemPromptTemplates:\n  claude: ~/short.md\n  anthropic/claude: ~/long.md\n"),
    "template for a model is missing": case({}, config="systemPromptTemplates:\n  claude: ~/none.md\n"),
    "template for a model is blank": case({"h/blank.md": " \n"}, config="systemPromptTemplates:\n  claude: ~/blank.md\n"),
    "APPEND_SYSTEM.md": case({"w/.omp/APPEND_SYSTEM.md": "Last: @end.md\n", "w/.omp/end.md": "the end {{ x }}.", "h/.omp/agent/APPEND_SYSTEM.md": "Hidden.\n", "w/AGENTS.md": OURS}),
    "APPEND_SYSTEM.md of the user": case({"h/.omp/agent/APPEND_SYSTEM.md": "Mine.\n"}),
    "APPEND_SYSTEM.md above": case({"w/.omp/APPEND_SYSTEM.md": "Not looked for.\n", "w/a/x": "x"}, cwd="w/a"),
    "options before files": case({"w/.omp/SYSTEM.md": "Not this.\n", "w/.omp/APPEND_SYSTEM.md": "Nor this.\n"}, args=["--system-prompt", "", "--append-system-prompt", ""]),
    "options with files": case({"w/sys.md": "From a file @x.md\n", "w/app.md": "Added @x.md\n", "w/x.md": "imported"}, args=["--system-prompt", "sys.md", "--append-system-prompt", "app.md"]),
    "option with a template": case({"w/t.md": TEMPLATE, "w/.omp/SYSTEM.md": "Not this.\n"}, args=["--system-prompt-template", "t.md"]),
    "own prompt": case(ALL, args=["--system-prompt", "You are a poet.\n\nWrite short lines.", "--append-system-prompt", "Stay calm."]),
}


def prepare(c):
    def go(d):
        for name in c["dirs"]:
            os.makedirs(f"{d}/{name}")
        for name, target in c["links"].items():
            os.symlink(target, f"{d}/{name}")
        for name in c["git"]:
            os.makedirs(f"{d}/{name}/.git", exist_ok=True)
        os.makedirs(f"{d}/{c['cwd']}", exist_ok=True)
        for name, mode in c["modes"].items():
            os.chmod(f"{d}/{name}", mode)
    return go


def portable(text, d):
    text = text.replace(os.path.realpath(d), "@ROOT@").replace(d, "@ROOT@")
    inside = lambda m: m[1] + "".join(line + "\n" for line in m[2].split("\n") if line.startswith("- Model:")) + m[3]
    return re.sub(r"(<workstation>\n)(.*?)(</workstation>)", inside, text, flags=re.S)


def use_scratch_programs():
    """Without the user's programs, which the prompt mentions when it finds them."""
    tools = replay.WORK + "/bin"
    os.makedirs(tools, exist_ok=True)
    if not os.path.exists(tools + "/bun"):
        os.symlink(os.path.realpath(shutil.which("bun")), tools + "/bun")
    os.environ["PATH"] = tools + ":/usr/bin:/bin"


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.WORK, replay.OMP = [os.path.abspath(x) for x in sys.argv[1:]]
    use_scratch_programs()
    texts, cases = [], []
    for name, c in CASES.items():
        d = f"{replay.WORK}/{len(cases)}"
        r = replay.run(d, "omp", [done], ["-p", "--mode", "json", "--cwd", f"{d}/{c['cwd']}"] + M + TOOLS + c["args"] + ["Say hello"], c["files"], prepare(c))
        if not r["requests"]:
            raise SystemExit(f"{name}: no request: {r['err'][:400]}")
        blocks, marks = [], []
        for block in r["requests"][0]["body"]["system"]:
            text = portable(block["text"], d)
            if text not in texts:
                texts.append(text)
            blocks.append(f"t{texts.index(text)}")
            marks.append("cache_control" in block)
        for path in c["modes"]:
            os.chmod(f"{d}/{path}", 0o600)
        cases.append({"name": name, **c, "err": portable(r["err"], d), "blocks": blocks, "cache_marks": marks})
        print(name, blocks, marks, r["err"][:200].strip())
    with open(HERE + "/../fixtures/prompt_context.json", "w") as f:
        json.dump({"texts": {f"t{i}": t for i, t in enumerate(texts)}, "cases": cases}, f, indent=1, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":
    main()
