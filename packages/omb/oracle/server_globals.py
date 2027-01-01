"""Plays MCP servers as globals of `eval` with a scripted model, a real server program and real kernels: what the model has in its list, what
a method gives a cell, what is refused, and what a session hears when a server is turned off and on. With omb alone, since omp has the
tools of servers as commands in `bash`. It takes about a minute.

    python3 server_globals.py <empty scratch directory> <omb program>

It needs `python3` and `bun` on PATH.
"""
import json, os, sys

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
SERVER = os.path.normpath(replay.HERE + "/../../ca_mcp/fixtures/server.py")
HINT = "Write one routing hint"
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAILED", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", repr(seen)[:1500], flush=True)


def files(mcp=None, names=("mine",), **more):
    servers = {name: {"command": "python3", "args": [SERVER, "legacy"]} for name in names}
    config = {"mcp": {"shared": False, **(mcp or {})}, **more}
    return {"h/.omp/agent/mcp.json": json.dumps({"mcpServers": servers}), "h/.omp/agent/config.yml": json.dumps(config)}


def py(code):
    return replay.tool(("eval", {"language": "py", "code": code}))


def js(code):
    return replay.tool(("eval", {"language": "js", "code": code}))


def tools_of(request):
    return {t["name"]: t.get("description", "") for t in request["body"].get("tools") or []}


def results(requests, who="START"):
    own = [r for r in requests if who in json.dumps(r["body"].get("messages", [])[:1])]
    out = []
    for m in max(own, key=lambda r: len(r["body"]["messages"]), default={"body": {"messages": []}})["body"]["messages"]:
        for b in m["content"] if isinstance(m["content"], list) else []:
            if b.get("type") == "tool_result":
                parts = b["content"] if isinstance(b["content"], list) else [{"type": "text", "text": b["content"]}]
                out.append("".join(p.get("text", "<image>") for p in parts))
    return out


def play(work, program, name, script, given, *args):
    r = replay.run(f"{work}/{name}", program, script + [replay.done], ["-p", *replay.M, *args, "START"], given)
    check(f"{name}: the session ends well, with nothing left", r["code"] == 0 and r["left"] == [], (r["code"], r["err"], r["left"]))
    check(f"{name}: nobody is asked for a hint", not any(HINT in json.dumps(q["body"]) for q in r["requests"]))
    return r["requests"]


def printed(work, program):
    on = {"evalNamespaces": True}
    script = [
        py("kept = mine.echo\nprint(await mine.echo(text='hi'))\nprint(await mine.structured(text=''))\ntry: await mine.fail(text='')\nexcept Exception as e: print('failed:', e)"),
        js("const m = await mine.media({ text: '' }); print(m.text, m.images.length, m.audio.length, m.resources.length, (await tool.read({ path: m.resources[0].path })) !== undefined, await mine.echo({ text: 'js' }))"),
        replay.tool(("read", {"path": "help://eval"})),
        replay.tool(("read", {"path": "help://eval/mine"})),
        replay.tool(("read", {"path": "mcp://"})),
        replay.tool(("read", {"path": "mcp://mine"})),
    ]
    requests = play(work, program, "on", script, files(on), "--tools", "read,eval", "--yolo")
    tools, got = tools_of(requests[0]), results(requests)
    check("on: the list has no tool of the server", sorted(tools) == ["eval", "read"], sorted(tools))
    check("on: the description names the server", "- `mine`: MCP server, 11 functions → help://eval/mine\n" in tools["eval"] and "mcp__" not in tools["eval"], tools["eval"][-900:])
    check("on: Python calls the server", len(got) == 6 and '{"text": "hi"}' in got[0] and "'structured': {'a': [1, 2]}" in got[0] and "failed: Error: no luck" in got[0], got)
    check("on: JavaScript gets files for pictures and sound", len(got) == 6 and "one" in got[1] and "1 1 3 true" in got[1] and '{"text": "js"}' in got[1], got)
    check("on: the documents are there", len(got) == 6 and "help://eval/mine" in got[2] and "## mine.echo (`mcp__mine_echo`)" in got[3] and "- `file:///a.txt`" in got[3], got[2:])
    place = "mine: 11 tools, called as functions of the global `mine` in `eval`; read help://eval/mine first"
    check("on: whoever looks for the server by its name is led to the global", len(got) == 6 and all(place in t for t in got[4:]) and "file:///a.txt (mine)" in got[4] and 'No MCP server has resource "mine"' in got[5], got[4:])

    requests = play(work, program, "usual", [py("print('mine' in globals())"), replay.tool(("read", {"path": "mcp://mine"}))], files(), "--tools", "read,eval", "--yolo")
    usual = tools_of(requests[0])
    check("usual: a small server is as before", "mcp__mine_echo" in usual and "help://eval/mine" not in usual["eval"] and "False" in results(requests)[0], sorted(usual))
    check("usual: whoever looks for the server hears of its tools", "mine: 11 tools, such as `mcp__mine_" in results(requests)[1] and "global" not in results(requests)[1], results(requests))

    requests = play(work, program, "large", [py("print(await mine.echo(text='hi'))")], files({"namespaceThreshold": 5}), "--tools", "read,eval", "--yolo")
    large = tools_of(requests[0])
    check("large: a server above the threshold is a global and keeps its tools", sorted(large) == sorted(usual) and "help://eval/mine" in large["eval"] and '{"text": "hi"}' in results(requests)[0], (sorted(large), results(requests)))

    requests = play(work, program, "no-eval", [replay.tool(("mcp__mine_echo", {"text": "hi"}))], files(on), "--tools", "read", "--yolo")
    check("no-eval: nothing is taken away", "mcp__mine_echo" in tools_of(requests[0]) and '{"text": "hi"}' in results(requests)[0], sorted(tools_of(requests[0])))

    tried = "for call in (mine.echo, mine.structured):\n    try: print(await call(text='x'))\n    except Exception as e: print('no:', e)"
    rules = {"tools": {"approvalMode": "always-ask", "approval": {"eval": "allow", "mcp__mine_echo": "deny"}}}
    requests = play(work, program, "refused", [py(tried)], files(on, **rules), "--tools", "read,eval")
    got = results(requests)
    check("refused: a rule and a missing yes hold for methods", got and got[0].count("no:") == 2 and "requires approval" in got[0] and "see data" not in got[0], got)

    script = [py("try: await mine.crash(text='')\nexcept Exception as e: print('gone:', str(e)[:200])"), py("print(1 + 1)")]
    requests = play(work, program, "dies", script, files(on), "--tools", "read,eval", "--yolo")
    got = results(requests)
    check("dies: the cell hears of it, and the next one runs", len(got) == 2 and "gone:" in got[0] and got[1].strip().startswith("2"), got)


def with_agent(work, program):
    """An agent with one of two servers has the global of that one alone."""
    look = {"name": "Alpha", "agent": "probe", "task": "ALPHA: look."}
    script = [replay.tool(("task", {"context": "Look around.", "tasks": [look]})), replay.tool(("wait", {})),
        replay.to("ALPHA:", py("print('mine' in globals(), 'other' in globals())\ntry: print(_bridge_call('__mcp__', {'tool': 'mcp__other_echo', 'label': 'other.echo', 'args': {}}))\nexcept Exception as e: print(e)")), replay.to("ALPHA:", replay.said("Seen."), "tool_result")] + replay.JUDGED
    given = {**files({"evalNamespaces": True}, ("mine", "other")), "h/.omp/agent/agents/probe.md": '---\nname: probe\ndescription: Looks around\nmcp: ["mine"]\n---\nSay what you see.\n'}
    requests = play(work, program, "agent", script, given, "--tools", "read,eval,task,wait", "--yolo")
    agents = [r for r in requests if "ALPHA:" in json.dumps(r["body"].get("messages", [])[:1]) and "START" not in json.dumps(r["body"]["messages"][:1])]
    tools, got = tools_of(agents[0]) if agents else {"eval": ""}, results(agents, "ALPHA:")
    check("agent: it knows its own server only", "help://eval/mine" in tools.get("eval", "") and "help://eval/other" not in tools.get("eval", ""), sorted(tools))
    check("agent: it cannot call the other", bool(got) and "True False" in got[0] and "not available in this session" in got[0], got)


def cached(step):
    """The same answer from a provider that has the conversation in its cache."""
    step = json.loads(json.dumps(step))
    step["events"][0]["message"]["usage"]["cache_read_input_tokens"] = 500
    return step


def on_screen(work, program):
    import scenarios, screens
    mine = ["!composer-prediction", "!<conversation>", "!" + HINT]
    given = files()
    del given["h/.omp/agent/config.yml"]
    config = "mcp:\n  shared: false\n  evalNamespaces: true\nmodelRoles:\n  smol: anthropic/claude-haiku-4-5\ntools:\n  approvalMode: yolo"
    scenarios.SCENARIOS["server_globals"] = dict(config=config, files=given, steps=[], script=[{**replay.said("Use for echoes."), "when": [HINT]}, *[{**cached(replay.said(f"Heard {w}.")), "when": [w, *mine]} for w in ("THREE", "TWO", "ONE", "FOUR")], replay.done])
    s = screens.Session("omb", program, work, "server_globals")
    args = ["--model", "anthropic/claude-sonnet-4-5", "--tools", "read,eval"]

    def requests():
        with open(s.dir + "/log.jsonl") as f:
            return [json.loads(line) for line in f]

    def say(text, answer=None):
        s.send(text)
        s.pump(0.5)
        s.send("\r")
        if answer:
            s.wait(answer)
        s.settle(1.0)

    def asked(word):
        return [r for r in requests() if r["body"].get("tools") and word in json.dumps(r["body"]["messages"][-1])]

    try:
        s.start(args)
        s.wait(scenarios.READY)
        s.pump(2)
        say("ONE", r"Heard ONE\.")
        for _ in range(50):
            hints = [r for r in requests() if HINT in json.dumps(r["body"])]
            if hints:
                break
            s.pump(0.2)
        check("screen: one hint is asked for, from the small model", len(hints) == 1 and "haiku" in hints[0]["body"]["model"], [h["body"].get("model") for h in hints])
        s.pump(1)
        say("/mcp disable mine")
        say("TWO", r"Heard TWO\.")
        say("/mcp enable mine")
        s.pump(3)
        say("THREE", r"Heard THREE\.")
        one, two, three = [(asked(w) or [{"body": {"tools": [], "messages": []}}])[0]["body"] for w in ("ONE", "TWO", "THREE")]
        check("screen: the description names the server", "help://eval/mine" in json.dumps(one["tools"], ensure_ascii=False), [t["name"] for t in one["tools"]])
        check("screen: the start of the requests stays", bool(one["tools"]) and one["tools"] == two["tools"] == three["tools"] and one.get("system") == two.get("system"))
        check("screen: the model hears that the global has gone", "No longer available; calls fail:\\n- `mine`" in json.dumps(two["messages"]), json.dumps(two["messages"])[-900:])
        check("screen: and that it is back", "Now available in JS/Python `eval`" in json.dumps(three["messages"][-3:]), json.dumps(three["messages"], ensure_ascii=False)[-900:])
        s.proc.terminate()
        s.finish(10)
        # Another session of the same user has the hint.
        s.start(args)
        s.wait(scenarios.READY)
        s.pump(2)
        say("FOUR", r"Heard FOUR\.")
        four = (asked("FOUR") or [{"body": {"tools": []}}])[-1]["body"]
        check("screen: the next session has the hint", "- `mine`: Use for echoes. → help://eval/mine" in json.dumps(four["tools"], ensure_ascii=False), json.dumps(four["tools"], ensure_ascii=False)[-900:])
        check("screen: and asks for none", len([r for r in requests() if HINT in json.dumps(r["body"])]) == 1)
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.terminate()
            s.finish(10)
        replay.left_of(s.dir + "/h")
        if failed:
            print("\n".join(s.out[-60:]))


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    replay.WORK = work
    printed(work, program)
    with_agent(work, program)
    on_screen(work, program)
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
