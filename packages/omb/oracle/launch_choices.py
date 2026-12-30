"""Runs a built omb with `-p` and a scripted model, and looks at what the options that choose the work and its model send: `--plan-yolo`, `--fork`,
`--models` and `--skills`.

    python3 launch_choices.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, sys

import replay

failed = []
PLAN = "# Door\n\n1. Oil the hinge\n"
SONNET, HAIKU = "anthropic/claude-sonnet-4-5", "anthropic/claude-haiku-4-5"
calls = [0]


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-5000:].replace("\n", "\n    "), flush=True)


def call(name, args):
    calls[0] += 1
    return replay.msg([("text", ["Working."]), ("tool", f"toolu_c{calls[0]:02d}", name, args)], "tool_use")


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    replay.WORK = work
    judge = [{**step, "when": [replay.JUDGE]} for step in [replay.said("low")] * 8]

    def play(name, script, args, files=None):
        r = replay.run(f"{work}/{name}", program, [*script, *judge], args, files or {})
        r["bodies"] = [b for b in (q["body"] for q in r["requests"]) if isinstance(b, dict) and "messages" in b and replay.JUDGE not in json.dumps(b)]
        return r

    seen = lambda r: (r["code"], r["out"], r["err"], [b.get("model") for b in r["bodies"]])
    tools = lambda b: [t["name"] for t in b.get("tools", [])]
    says = lambda b: json.dumps(b["messages"])

    r = play("yolo", [call("write", {"path": "a.txt", "content": "changed\n"}), call("write", {"path": "local://door-plan.md", "content": PLAN}), call("propose", {"title": "door"}), call("write", {"path": "b.txt", "content": "built\n"}), replay.said("Built it.")],
             ["--model", SONNET, "--yolo", "--plan-yolo", "--plan-yolo-into", HAIKU, "-p", "Fix the door"], {"w/a.txt": "one\n"})
    b = r["bodies"]
    check("--plan-yolo plans, and the answer is that of the work", r["code"] == 0 and r["out"] == "Built it.\n" and len(b) == 5, seen(r))
    check("no file of the project changes before there is a plan", open(r["dir"] + "/w/a.txt").read() == "one\n" and "read-only" in says(b[1]), says(b[1]) if len(b) > 1 else "")
    check("the first model plans, and the other one works", ["haiku" in x["model"] for x in b] == [False, False, False, True, True], seen(r))
    check("which has the plan and no `propose`", len(b) == 5 and "propose" in tools(b[0]) and "propose" not in tools(b[3]) and "Oil the hinge" in says(b[3]) and os.path.exists(r["dir"] + "/w/b.txt"), tools(b[-1]) if b else "")
    check("stderr says so", "Plan-yolo: plan approved, switched to" in r["err"], r["err"])
    r = play("words", [replay.said("I have no plan.")] * 5, ["--model", SONNET, "--yolo", "--plan-yolo", "--plan-yolo-into", HAIKU, "-p", "Fix the door"])
    check("without a plan nothing is carried out", all("haiku" not in x["model"] for x in r["bodies"]) and "has not proposed a plan" in r["err"], seen(r))

    r = play("first", [replay.said("Hello to you.")], ["--model", SONNET, "-p", "Remember the hinge"])
    old = r["sessions"][0] if r["sessions"] else ""
    r = play("fork", [replay.said("The hinge.")], ["--fork", "old.jsonl", "-p", "What was it?"], {"w/old.jsonl": old})
    check("--fork goes on with the conversation and its model", r["code"] == 0 and len(r["bodies"]) == 1 and "Remember the hinge" in says(r["bodies"][0]) and "sonnet" in r["bodies"][0]["model"], seen(r))
    check("in a file of its own, and the old one stays as it was", open(r["dir"] + "/w/old.jsonl").read() == old and len(r["sessions"]) == 1 and '"parentSession"' in r["sessions"][0], r["sessions"])
    r = play("gone", [], ["--fork", "nobody", "-p", "hi"])
    check("a session that is not there is said", r["code"] != 0 and 'Session "nobody" not found.' in r["err"] and not r["bodies"], seen(r))

    r = play("models", [replay.said("Small.")], ["--models", HAIKU + "," + SONNET, "-p", "hi"])
    check("the first of --models answers", r["code"] == 0 and len(r["bodies"]) == 1 and "haiku" in r["bodies"][0]["model"], seen(r))
    r = play("none", [], ["--models", "nobody/x", "-p", "hi"])
    check("and nobody when none is there", r["code"] != 0 and not r["bodies"] and "--models nobody/x" in r["err"], seen(r))

    skill = lambda name: f"---\nname: {name}\ndescription: The use of {name} is this.\n---\n{name}\n"
    r = play("skills", [replay.said("Yes.")], ["--model", SONNET, "--skills", "door-*", "-p", "hi"], {f"h/.omp/agent/skills/{n}/SKILL.md": skill(n) for n in ("door-oil", "window-wash")})
    system = json.dumps(r["bodies"][0].get("system", "")) if r["bodies"] else ""
    check("--skills leaves the others out", "door-oil" in system and "window-wash" not in system, seen(r))

    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
