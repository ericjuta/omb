"""Uses language servers from start to end with a scripted model: which ones start with `-p` and which do not, what `write`
and the tool `lsp` say, that a session and its agent share a server, the question on the screen, and that nothing is left
of a server when omb ends or is killed. The server is `fixtures/server.py` of omb_ca_lsp. omb only: omp asks nobody.

    python3 lsp.py <empty scratch directory> <omb program>

It needs `python3` and `bun` on PATH. Model, homes and the closed network are those of `replay.py`.
"""
import json, os, signal, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
SERVER = os.path.normpath(replay.HERE + "/../../ca_lsp/fixtures/server.py")
OWN = {"lsp": {"projectServers": "own"}}
SYMBOLS = ("lsp", {"action": "symbols", "file": "one.toy"})
WRITE = ("write", {"path": "two.toy", "content": "BAD\n"})
NOT_ALLOWED = "The user has not allowed this language server in this project: toy"
ARGS = [*replay.M, "--tools", "read,write,lsp,task,wait"]
FAILED = []


def check(what, ok, seen=""):
    print("ok  " if ok else "FAIL", what, flush=True)
    if not ok:
        FAILED.append(what)
        print("        ", repr(seen)[:1500], flush=True)


def definition(d, *words):
    return json.dumps({"servers": {"toy": {"command": "python3", "args": [SERVER, d + "/toy.log", *words], "fileTypes": [".toy"], "rootMarkers": ["toy.json"]}}})


def project(d, *words, settings=None, by="h/.omp/agent/lsp.json", **more):
    return {by: definition(d, *words), "h/.omp/agent/config.yml": json.dumps(settings or {}), "w/toy.json": "{}", "w/one.toy": "def foo\n", **more}


def log(d):
    """What the servers of this directory wrote."""
    try:
        with open(d + "/toy.log") as f:
            return [json.loads(line) for line in f]
    except FileNotFoundError:
        return []


def starts(d):
    return sum("pid" in m for m in log(d))


def results(requests, who="START"):
    """The text of every tool result of the conversation that begins with `who`."""
    mine = [r for r in requests if isinstance(r["body"], dict) and who in json.dumps(r["body"].get("messages", [])[:1])]
    long = max(mine, key=lambda r: len(r["body"]["messages"]), default={"body": {"messages": []}})
    out = []
    for m in long["body"]["messages"]:
        for b in m["content"] if isinstance(m["content"], list) else []:
            if b.get("type") == "tool_result":
                out.append(b["content"] if isinstance(b["content"], str) else "".join(p.get("text", "") for p in b["content"]))
    return out


def printed(work, omb, name, make, script=None, args=()):
    d = f"{work}/{name}"
    run = replay.run(d, omb, script or [replay.tool(SYMBOLS), replay.tool(WRITE), replay.done], ["-p", *ARGS, *args, "START"], make(d))
    check(name + ": the session ends well, and no program is left", run["code"] == 0 and run["left"] == [], (run["code"], run["err"], run["left"]))
    return d, run, results(run["requests"])


def not_unasked(work, omb):
    def refused(name, make):
        d, run, got = printed(work, omb, name, make)
        check(name + ": no server starts", starts(d) == 0, log(d))
        check(name + ": one line on stderr", sum(NOT_ALLOWED in line for line in run["err"].splitlines()) == 1, run["err"])
        check(name + ": the model hears it from the tool, and a write goes on without it", len(got) == 2 and NOT_ALLOWED in got[0] and "bad word" not in got[1], got)
        check(name + ": nothing is remembered", not os.path.exists(d + "/h/.omp/agent/project-trust.json"))

    refused("the user's own server", lambda d: project(d))
    refused("a server of the project, for a user who starts his own unasked", lambda d: project(d, settings=OWN, by="w/lsp.json"))
    refused("a project that says it for the user", lambda d: project(d, **{"w/.omp/config.yml": json.dumps(OWN)}))


def unasked(work, omb):
    d, run, got = printed(work, omb, "own servers unasked", lambda d: project(d, settings=OWN))
    check("the tool has the answer of the server", len(got) == 2 and "foo @ line 1" in got[0], got)
    check("a write comes back with what the server found", len(got) == 2 and "# two.toy\n  1:1 [error] [toy] bad word (7)" in got[1], got)
    env = next((m["env"] for m in log(d) if "env" in m), {"OMB_NONE": ""})
    check("the server gets no keys and none of omb's variables", "PATH" in env and not [k for k in env if k.endswith("_API_KEY") or k.startswith(("OMB_", "OMP_", "PI_"))], sorted(env))
    check("nothing on stderr about it", "language server" not in run["err"], run["err"])

    alpha = {"name": "Alpha", "task": "ALPHA: say what you see."}
    script = [replay.tool(SYMBOLS), replay.spawn(alpha), replay.said("Waiting."), replay.done, replay.to("ALPHA:", replay.tool(SYMBOLS)), replay.to("ALPHA:", replay.said("Seen."), "tool_result")] + replay.JUDGED
    d, run, got = printed(work, omb, "an agent", lambda d: project(d, settings={**OWN, "task": {"enableLsp": True}}), script)
    agents = results(run["requests"], "ALPHA:")
    check("an agent uses the server of its session", len(agents) == 1 and "foo @ line 1" in agents[0] and starts(d) == 1, (agents, log(d)))

    # Without a screen a call that must be asked about is refused, and the tool says so.
    lsp = lambda **args: replay.tool(("lsp", args))
    rename = {"action": "rename", "file": "one.toy", "line": 1, "symbol": "foo", "new_name": "bar"}
    script = [lsp(action="hover", file="one.toy", line=1, symbol="foo"), lsp(**rename), lsp(action="diagnostics", file="*"), replay.done]
    d, run, got = printed(work, omb, "approval mode write", lambda d: project(d, "pull", settings=OWN), script, ["--approval-mode", "write"])
    check("reading and renaming need no yes, the project's checkers do", len(got) == 3 and "**foo**" in got[0] and "Applied rename" in got[1] and "requires approval" in got[2], got)
    d, run, got = printed(work, omb, "edit is forbidden", lambda d: project(d, "pull", settings={**OWN, "tools": {"approval": {"edit": "deny"}}}), [lsp(**rename), replay.done])
    with open(d + "/w/one.toy") as f:
        check("a server renames nothing when edit is forbidden", len(got) == 1 and "is blocked" in got[0] and f.read() == "def foo\n", got)

    d, run, got = printed(work, omb, "a server that does not want to end", lambda d: project(d, "rude", "child", settings=OWN))
    check("it was there", starts(d) == 1, log(d))

    d, run, got = printed(work, omb, "--no-lsp", lambda d: project(d, settings=OWN), args=["--no-lsp"])
    offered = [t["name"] for t in run["requests"][0]["body"].get("tools", [])]
    check("without language servers the tool is not offered, and none starts", "lsp" not in offered and "write" in offered and starts(d) == 0, (offered, log(d)))


def session(work, omb, name, steps, settings=None, *words):
    import scenarios, screens
    files = project(f"{work}/omb/{name}", *words, settings=settings)
    files.pop("h/.omp/agent/config.yml")
    quiet = ["!composer-prediction", "!<conversation>"]
    scenarios.SCENARIOS[name] = dict(config="".join(f"{k}: {json.dumps(v)}\n" for k, v in (settings or {}).items()), steps=[], files=files, script=[{**step, "when": [*when, *quiet]} for when, step in steps] + [replay.done] * 4)
    return screens.Session("omb", omb, work, name)


def say(s, text):
    s.send(text)
    s.pump(0.4)
    s.send("\r")


def leave(s):
    """Ends the model and omb, and gives the programs that omb leaves."""
    s.server.terminate()
    s.server.wait()
    if s.proc.poll() is None:
        s.proc.terminate()
        try:
            s.proc.wait(15)
        except Exception:
            s.proc.kill()
    return replay.left_of(s.dir + "/h")


def on_screen(work, omb):
    import scenarios
    s = session(work, omb, "question", [(["Begin", "!Again"], replay.tool(SYMBOLS)), (["Again"], replay.tool(SYMBOLS))])
    try:
        s.start(ARGS)
        check("omb asks", s.wait("wants to start a language server"), s.term.text())
        s.settle()
        shown = s.term.text()
        check("the question says what runs, and that it runs code of the project", "server.py" in shown and "run code of the project" in " ".join(shown.split()), shown)
        check("the question says how to leave a server out", '"disabled": true' in " ".join(shown.split()), shown)
        check("nothing starts before the answer", starts(s.dir) == 0)
        s.send("\x1b[B")
        s.pump(0.5)
        s.send("\r")
        s.wait("wants to start", gone=True)
        say(s, "Begin")
        check("the tool works after the yes", s.wait(r"Done\.") and starts(s.dir) == 1, (s.term.text(), log(s.dir)))
        for _ in range(2):
            s.send("\x03")
            s.pump(0.2)
        s.finish()
        check("omb ends, and the server with it", any("ended: exit 0" in line for line in s.out) and any("processes left: none" in line for line in s.out), s.out[:8])
        s.start(ARGS)
        s.wait(scenarios.READY)
        s.pump(3)
        check("the next start does not ask", "wants to start" not in s.term.text(), s.term.text())
    finally:
        left = leave(s)
    check("a signal that ends omb leaves nothing", left == [], left)


def killed(work, omb):
    import scenarios
    s = session(work, omb, "killed", [(["Begin"], replay.tool(("lsp", {"action": "hover", "file": "one.toy", "line": 1, "symbol": "foo", "timeout": 60})))], OWN, "stuck", "rude", "child")
    try:
        s.start(ARGS)
        s.wait(scenarios.READY)
        s.settle()
        say(s, "Begin")
        for _ in range(100):
            s.pump(0.1)
            if any(m.get("method") == "textDocument/hover" for m in log(s.dir)):
                break
        check("a call waits for the server", any(m.get("method") == "textDocument/hover" for m in log(s.dir)), log(s.dir))
        os.kill(s.proc.pid, signal.SIGKILL)
        s.proc.wait()
        time.sleep(2)
        ours = [m[key] for m in log(s.dir) for key in ("pid", "child") if key in m]
        alive = [pid for pid in ours if os.path.exists(f"/proc/{pid}") and ") Z " not in open(f"/proc/{pid}/stat").read()]
        check("nothing is left of the server when omb is killed", len(ours) == 2 and alive == [], (ours, alive))
    finally:
        leave(s)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, omb = [os.path.abspath(x) for x in sys.argv[1:]]
    replay.WORK = work
    os.makedirs(work, exist_ok=True)
    for play in (not_unasked, unasked, on_screen, killed):
        play(work, omb)
    print(len(FAILED), "failed")
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
