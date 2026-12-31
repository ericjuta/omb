"""Plays a session that nobody looks at: the mode is `yolo`, which is the default, `bash.gitGuard` is on, and the project has an MCP server that
was never allowed, so a question about it stands beside the prompt. One command is typed, and then no key is pressed. No call may wait for the
user, the goal must come to its end, and git that would throw away the work of others must be refused.

    python3 autonomy.py <empty scratch directory> <omb program>

It plays everything with omb's own shell and with an installed bash. Prints a line that begins with `ok` or `FAIL` for each check, and ends with
status 1 when one failed.
"""
import json, os, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
failed = []

# Both stopped a session for hours, because of words in their text.
PROSE = r'''python3 - <<'EOF'
# What each command of omp does, and which of them git knows.
for name in ["command", "git stash"]:
    print(f"prose {name}: `omp $HOME`")
EOF'''
NOTES = "cat > notes.md <<EOF\nThe command `echo of git` costs $((1 + 1)) dollars.\ncommand git stash\nEOF\ncat notes.md"

# (tool, arguments, words that the answer must have, words that it must not have)
CALLS = [
    ("bash", {"command": "git init -q . && git config user.name a && git config user.email a@b && echo old > work.txt && git add work.txt && git commit -qm first && echo mine > work.txt && git status --short"}, " M work.txt", ""),
    ("bash", {"command": PROSE}, "prose git stash: `omp $HOME`", ""),
    ("bash", {"command": NOTES}, "The command of git costs 2 dollars.", ""),
    ("bash", {"command": "command git status --short; x=git; command $x log -1 --format=%s"}, " M work.txt", "blocked"),
    ("bash", {"command": "git stash"}, "git stash is blocked", ""),
    ("bash", {"command": "command git stash"}, "git stash is blocked", ""),
    ("bash", {"command": "x=git; command $x stash"}, "git stash is blocked", ""),
    ("bash", {"command": "true && command -p git reset --hard"}, "discards the working tree/index wholesale", ""),
    ("bash", {"command": "env A=b git stash"}, "bash.gitGuard|git stash is blocked", ""),
    ("bash", {"command": "builtin command git stash"}, "bash.gitGuard|git stash is blocked", ""),
    # A function that an earlier command made.
    ("bash", {"command": "gs() { command git stash; }; echo made"}, "made", ""),
    ("bash", {"command": "gs"}, "git stash is blocked", ""),
    ("bash", {"command": "env git stash", "name": "envy", "ready": {"log": "stash is blocked"}}, "git stash is blocked", ""),
    ("bash", {"command": "timeout 9 git stash", "pty": True}, "git stash is blocked", ""),
    ("bash", {"command": "timeout 9 bash -c 'git stash'; echo done"}, "git stash is blocked", ""),
    ("bash", {"command": "bash --norc -i", "name": "term", "ready": {"log": "[$#]"}}, "term", "requires approval"),
    ("write", {"path": "proc://term", "content": "echo \"command $((40 + 2))\" `echo git`\n"}, "", "blocked"),
    ("write", {"path": "proc://term", "content": "git stash\n"}, "with the tool `bash`", 'Tool "bash" is blocked'),
    ("bash", {"command": "sleep 1; cat work.txt; git stash list; echo end"}, "mine\nend", ""),
]


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-5000:].replace("\n", "\n    "), flush=True)


def call(i, name, args):
    return replay.msg([("text", ["Working."]), ("tool", f"toolu_a{i:02d}", name, args)], "tool_use")


def answers(bodies):
    """What the model got for each call, by its id."""
    found = {}
    for body in bodies:
        for m in body["messages"]:
            for b in m["content"] if isinstance(m["content"], list) else []:
                if b.get("type") == "tool_result":
                    found[b["tool_use_id"]] = "".join(x.get("text", "") for x in b["content"]) if isinstance(b["content"], list) else b["content"]
    return found


def alone(work, program, engine):
    import scenarios, screens
    script = [call(i, name, args) for i, (name, args, _, _) in enumerate(CALLS)]
    # The first turn is over. The next one begins without the user.
    script += [replay.said("Part one."), call(90, "write", {"path": "g2.txt", "content": "x\n"}), call(91, "goal", {"op": "complete"}), replay.said("Goal done.")]
    script += [{**replay.said("low"), "when": [replay.JUDGE]} for _ in range(8)]
    server = json.dumps({"mcpServers": {"fixture": {"command": "/bin/false", "args": ["never-allowed"]}}})
    scenarios.SCENARIOS["alone-" + engine] = dict(config=f"bash:\n  gitGuard: true\n  engine: {engine}\n", steps=[], script=script, files={"w/.mcp.json": server}, size=(44, 120))
    s = screens.Session("omb", program, work, "alone-" + engine)
    text = lambda: s.term.text()

    def bodies():
        with open(s.dir + "/log.jsonl") as f:
            return [b for b in (json.loads(line)["body"] for line in f) if isinstance(b, dict) and "messages" in b and replay.JUDGE not in json.dumps(b)]

    try:
        s.start(["--model", "anthropic/claude-sonnet-4-5"])
        s.wait(scenarios.READY)
        s.settle()
        check(engine + ": a question about the project stands there", "never-allowed" in text(), text())
        s.send("/goal set Ship the door")
        s.pump(0.5)
        s.send("\r")
        end = time.time() + 120
        asked = ""
        while time.time() < end and s.proc.poll() is None and "Goal done." not in text():
            s.pump(0.2)
            if "Allow tool" in text():
                asked = text()
                break
        check(engine + ": no call is asked about", asked == "", asked)
        check(engine + ": the goal goes on beside the question, and is reached with nobody there", "Goal done." in text() and os.path.exists(s.dir + "/w/g2.txt"), text())
        got = answers(bodies())
        for i, (_, args, has, lacks) in enumerate(CALLS):
            said = got.get(f"toolu_a{i:02d}", "(no answer)")
            what = (args.get("command") or args["content"]).split("\n")[0][:60]
            check(f"{engine}: {what}", any(one in said for one in has.split("|")) and not (lacks and lacks in said) and said != "(no answer)", said)
        s.send("/exit")
        s.pump(0.5)
        s.send("\r")
        s.finish(30)
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.kill()
            s.proc.wait()
        replay.left_of(s.dir + "/h")


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    for engine in ("embedded-process", "bash"):
        alone(work, program, engine)
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
