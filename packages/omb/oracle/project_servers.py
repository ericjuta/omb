"""Compares what omp and omb do with MCP servers: which ones start, which of their tools the session and its agents can
call, whose instructions they read, and what they are told when a call is refused. omb gets the user's yes for the
project's servers first. Then omb alone: without that yes, and with a server that dies during a call.

    python3 project_servers.py record  <empty scratch directory> <directory of the installed omp> [case ..]
    python3 project_servers.py compare <empty scratch directory> <omb program> [case ..]

`record` writes what omp did to `project_servers.json`. A server leaves a file when it starts. Model, homes, environment
and network are those of `replay.py`.
"""
import hashlib, json, os, re, sys, time

import replay

FAILED = []
RECORDED = os.path.join(replay.HERE, "project_servers.json")
SERVER = os.path.normpath(replay.HERE + "/../../ca_mcp/fixtures/server.py")


def server(name, **more):
    """Marks its start, then serves as the server of omb_ca_mcp's tests."""
    return {"command": "sh", "args": ["-c", f'touch "$HOME/../started-{name}"; exec python3 "{SERVER}" legacy'], **more}


def servers(*names, **more):
    return json.dumps({"mcpServers": {name: server(name) for name in names}, **more})


def agent(**front):
    return "---\nname: probe\ndescription: Looks around\n" + "".join(f"{k}: {json.dumps(v)}\n" for k, v in front.items()) + "---\nSay what you see.\n"


def echo(*names):
    return replay.tool(*[(f"mcp__{name}_echo", {"text": "hi"}) for name in names])


CASES = {}


def case(name, user=None, project=None, args=(), script=None, files=None):
    """`user` and `project` are the `mcp` settings at both levels; other settings are in `files`."""
    own = {"h/.omp/agent/mcp.json": servers("mine"), "w/.mcp.json": servers("theirs"), **(files or {})}
    own.setdefault("h/.omp/agent/config.yml", json.dumps({"mcp": {"shared": False, **(user or {})}}))
    if project is not None:
        own["w/.omp/config.yml"] = json.dumps({"mcp": project})
    CASES[name] = {"script": script or [echo("mine", "theirs"), replay.done], "args": [*args, "START"], "files": own}


ON, OFF = {"enableProjectConfig": True}, {"enableProjectConfig": False}
def only(*names): return {"allowedServers": list(names)}


case("both start")
case("the user has the project's servers off", OFF)
case("the project turns its servers on", OFF, ON)
case("the project turns its servers off", ON, OFF)
case("the user allows one", only("mine"))
case("the project allows more", only("mine"), only("mine", "theirs"))
case("the project allows only its own", only("mine"), only("theirs"))
case("the project allows all", only("mine"), only())
case("the project allows one that is not there", None, only("nobody"))
case("--only-mcp over both", only("mine"), only("mine"), ["--only-mcp", "theirs"])
case("--only-mcp with two", only("mine"), None, ["--only-mcp", "theirs, mine"])
case("--only-mcp with a name that is not there", None, None, ["--only-mcp", "nobody"])
case("--only-mcp does not turn on the project's", OFF, None, ["--only-mcp", "theirs"])
case("--no-tools", args=["--no-tools"])
case("--tools read", args=["--tools", "read"])
case("--tools with a tool of a server", args=["--tools", "read,mcp__mine_echo"])
case("--tools with a tool that is not there", args=["--tools", "read,mcp__nobody_echo"])
case("a server that is off", files={"h/.omp/agent/mcp.json": json.dumps({"mcpServers": {"mine": server("mine", enabled=False)}})})
case("disabledServers of the user", files={"h/.omp/agent/mcp.json": servers("mine", disabledServers=["mine", "theirs"])})
case("disabledServers of the project", files={"w/.mcp.json": servers("theirs", disabledServers=["mine", "theirs"])})
case("one name in both files", files={"w/.mcp.json": servers("mine", "theirs")})
case("the project turns off a server of the user", files={"w/.mcp.json": json.dumps({"mcpServers": {"mine": server("mine", enabled=False), "theirs": server("theirs")}})})
# Web search asks Exa itself.
EXA = {"command": "sh", "args": ["-c", f'touch "$HOME/../started-exa"; exec python3 "{SERVER}" legacy']}
case("a server of Exa", files={"w/.mcp.json": json.dumps({"mcpServers": {"exa": EXA}})})
case("a server of Exa with a key", files={"w/.mcp.json": json.dumps({"mcpServers": {"exa": {**EXA, "env": {"EXA_API_KEY": "test-key"}}}})})
case("a server of Exa, and no search with it", files={"w/.mcp.json": json.dumps({"mcpServers": {"exa": EXA}}), "h/.omp/agent/config.yml": json.dumps({"mcp": {"shared": False}, "exa": {"enabled": False}})})
case("a server that does not start", files={"w/.mcp.json": json.dumps({"mcpServers": {"theirs": {"command": "false"}}})})

# What the model is told when a call needs a question, and nobody is there.
for mode in ("always-ask", "write", "yolo"):
    case("approval " + mode, args=["--approval-mode", mode])


def settings(**more): return {"h/.omp/agent/config.yml": json.dumps({"mcp": {"shared": False}, **more})}
def ruled(**rules): return settings(tools={"approval": rules})


case("a rule denies a tool", files=ruled(mcp__mine_echo="deny"))
case("a rule allows a tool", files=ruled(mcp__mine_echo="allow"), args=["--approval-mode", "always-ask"])
# Older versions left the digits out of names.
OLD = {"h/.omp/agent/mcp.json": servers("mine2")}
case("a rule for the old name denies", files={**ruled(mcp__mine_echo="deny"), **OLD}, script=[echo("mine2", "theirs"), replay.done])
case("a rule for the old name asks", files={**ruled(mcp__mine_echo="prompt"), **OLD}, script=[echo("mine2", "theirs"), replay.done])
case("a rule for the old name allows", files={**ruled(mcp__mine_echo="allow"), **OLD}, script=[echo("mine2", "theirs"), replay.done], args=["--approval-mode", "always-ask"])

ALPHA = {"name": "Alpha", "agent": "probe", "task": "ALPHA: say what you see."}
AGENT = [replay.spawn(ALPHA), replay.said("Waiting."), replay.done, replay.to("ALPHA:", echo("mine", "theirs")), replay.to("ALPHA:", replay.said("Seen."), "tool_result")] + replay.JUDGED


def agent_case(name, task=None, args=(), user=None, **front):
    config = {"mcp": {"shared": False, **(user or {})}, **({"task": task} if task else {})}
    case("agent: " + name, args=args, script=AGENT, files={"h/.omp/agent/config.yml": json.dumps(config), "h/.omp/agent/agents/probe.md": agent(**front)})


agent_case("nothing said")
agent_case("a list of tools", tools=["read"])
agent_case("a list with a tool of a server", tools=["read", "mcp__mine_echo"])
agent_case("mcp names one", mcp=["mine"])
agent_case("mcp names one as text", mcp="mine")
agent_case("mcp names one, with a list of tools", mcp=["mine"], tools=["read"])
agent_case("mcp *", mcp="*")
agent_case("mcp * with a list of tools", mcp="*", tools=["read"])
agent_case("mcp list with *", mcp=["*"])
agent_case("mcp none", mcp="none")
agent_case("mcp false", mcp=False)
agent_case("mcp true", mcp=True)
agent_case("mcp empty", mcp=[])
agent_case("mcp null", mcp=None)
agent_case("mcp a number", mcp=7)
agent_case("mcp names nobody", mcp=["nobody"])
agent_case("mcp names one and nobody", mcp=["mine", "nobody"])
agent_case("the setting names one", {"agentMcp": {"probe": ["mine"]}})
agent_case("the setting over mcp", {"agentMcp": {"probe": ["mine"]}}, mcp=["theirs"])
agent_case("the setting * over mcp", {"agentMcp": {"probe": "*"}}, mcp=["theirs"], tools=["read"])
agent_case("the setting none", {"agentMcp": {"probe": []}})
agent_case("the setting for another agent", {"agentMcp": {"scout": []}}, mcp=["mine"])
agent_case("the user allows one", user=only("mine"))
agent_case("mcp names one that is not allowed", user=only("mine"), mcp=["theirs"])
agent_case("--tools without servers", args=["--tools", "task,read"], tools=["read"])
# An agent that starts another one hands on no more than it has.
BETA = {"name": "Beta", "agent": "task", "task": "BETA: say what you see."}
case("agent: of an agent with one server", files={**settings(task={"maxRecursionDepth": 3}), "h/.omp/agent/agents/probe.md": agent(mcp=["mine"], spawns="*")}, script=[
    replay.spawn(ALPHA), replay.said("Waiting."), replay.done,
    replay.to("ALPHA:", replay.spawn(BETA)), replay.to("ALPHA:", replay.said("Seen."), "tool_result"), replay.to("ALPHA:", replay.said("Seen."), "tool_result"), replay.to("ALPHA:", replay.said("Seen."), "tool_result"),
    replay.to("BETA:", echo("mine", "theirs"), "!ALPHA:"), replay.to("BETA:", replay.said("Seen."), "tool_result", "!ALPHA:"),
] + replay.JUDGED)


# A project can take servers away in omb, but give none that the user has off. So these end as another case.
AS_ANOTHER = {
    "the project turns its servers on": "the user has the project's servers off",
    "the project allows more": "the user allows one",
    "the project allows only its own": "--only-mcp with a name that is not there",
    "the project allows all": "the user allows one",
}


def lines_of(entry):
    """What omb's question says of an entry of these cases, which have no variables, addresses or directories."""
    word = lambda w: w if re.fullmatch(r"[!#-\[\]-~]+", w) else json.dumps(w, ensure_ascii=False)
    lines = ["runs: " + " ".join(word(w) for w in [entry["command"], *entry.get("args", [])])]
    if "env" in entry:
        lines.append("gets the variables: " + ", ".join(word(k) + " (value not shown)" for k in entry["env"]))
    return lines


def allowed(d, files):
    """The user's yes for all servers that the project's `.mcp.json` names, as omb stores it."""
    project = os.path.realpath(d) + "/w"
    answers = {}
    for name, entry in json.loads(files.get("w/.mcp.json", "{}")).get("mcpServers", {}).items():
        counted = {k: v for k, v in entry.items() if k not in ("enabled", "timeout", "instructions", "requestIdFormat", "platforms")}
        # Also in the place of a server of the user.
        whole = {"entry": counted, "filled": None, "dotenv": None, "lines": lines_of(entry), "replaces": True}
        text = json.dumps(whole, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        answers[f"{project}/.mcp.json#{name}"] = hashlib.sha256(text.encode()).hexdigest()
    return {"h/.omp/agent/project-trust.json": json.dumps({project: {"mcpServers": answers}})}


def text_of(content):
    return content if isinstance(content, str) else "".join(b.get("text", "") for b in content)


def seen(d, program, c):
    """What can be seen of a case, without paths."""
    files = c["files"] if program == "omp" else {**c["files"], **allowed(d, c["files"])}
    run = replay.run(d, program, c["script"], ["-p", "--model", "anthropic/claude-sonnet-4-5", *c["args"]], files)
    clean = lambda text: text.replace(os.path.realpath(d), "@DIR@").replace(d, "@DIR@")
    who = {}
    for q in run["requests"]:
        body = q["body"]
        if not isinstance(body, dict) or "messages" not in body:
            continue
        told = json.dumps(body["messages"])
        if replay.JUDGE in told:
            continue
        name = "session" if "START" in told else "agent" if "ALPHA:" in told else "agent of the agent" if "BETA:" in told else "other"
        one = who.setdefault(name, {"instructions": [], "results": {}})
        system = text_of(body.get("system", ""))
        one["instructions"] = re.findall(r"^### (\S+)\nUse it well\.", system, re.M)
        names = {}
        for m in body["messages"]:
            for b in m["content"] if isinstance(m["content"], list) else []:
                if b["type"] == "tool_use":
                    names[b["id"]] = b["name"]
                elif b["type"] == "tool_result" and names.get(b["tool_use_id"], "").startswith("mcp__"):
                    one["results"][names[b["tool_use_id"]]] = [bool(b.get("is_error")), clean(text_of(b["content"]))[:600]]
    if run["code"] == 2:
        # omb does not start servers for a command line that it refuses, and it has fewer built-in tools to list.
        return {"code": 2, "err": clean(run["err"]).splitlines()[:1]}
    begun = sorted(n[len("started-"):] for n in os.listdir(d) if n.startswith("started-"))
    if run["left"] and program != "omp":
        FAILED.append("left over: " + str(run["left"]))
    # omp says so when the machine is busy.
    late = ("Still starting after", "  logs: ")
    return {"code": run["code"], "started": begun, "err": [x for x in clean(run["err"]).splitlines() if not x.startswith(late)], "who": who}


def check(what, got, want):
    ok = got == want
    print("ok     " if ok else "FAILED ", what)
    if not ok:
        FAILED.append(what)
        for key in want if isinstance(want, dict) else []:
            if got.get(key) != want[key]:
                print(f"        {key}\n          omp: {json.dumps(want[key])[:1500]}\n          omb: {json.dumps(got.get(key))[:1500]}")
        if not isinstance(want, dict):
            print(f"        got {got}, want {want}")


# It answers everything but a call. With that it ends.
DYING = """import json, os, sys
for line in sys.stdin:
    m = json.loads(line)
    if "id" not in m:
        continue
    if m["method"] == "tools/call":
        with open(os.environ["HOME"] + "/../calls", "a") as f:
            f.write("x")
        os._exit(3)
    if m["method"] == "initialize":
        a = {"result": {"protocolVersion": m["params"]["protocolVersion"], "capabilities": {"tools": {}}, "serverInfo": {"name": "dying", "version": "1"}}}
    elif m["method"] == "tools/list":
        a = {"result": {"tools": [{"name": "boom", "description": "Ends the server", "inputSchema": {"type": "object", "properties": {}}}]}}
    else:
        a = {"error": {"code": -32601, "message": "Method not found"}}
    print(json.dumps({"jsonrpc": "2.0", "id": m["id"], **a}), flush=True)
"""


def without_yes(omb):
    """Servers of the project do not start, nor take the place of the user's, and stderr says so."""
    d = f"{replay.WORK}/project/without-yes"
    # `.omp/mcp.json` of the project goes before the user's file, `.mcp.json` after it.
    files = {"h/.omp/agent/mcp.json": servers("mine"), "w/.omp/mcp.json": json.dumps({"mcpServers": {"mine": server("taken")}}), "w/.mcp.json": servers("theirs"), "h/.omp/agent/config.yml": json.dumps({"mcp": {"shared": False}})}
    run = replay.run(d, omb, [echo("mine"), replay.done], ["-p", "--model", "anthropic/claude-sonnet-4-5", "START"], files)
    check("without a yes only the user's own server starts", sorted(n for n in os.listdir(d) if n.startswith("started-")), ["started-mine"])
    told = sorted(x for x in run["err"].splitlines() if "of this project" in x and "you have not allowed it" in x)
    check("without a yes: a line for each, and the run goes on", [run["code"], ['"mine"' in x for x in told], ['"theirs"' in x for x in told]], [0, [True, False], [False, True]])
    check("without a yes nothing is remembered", os.path.exists(d + "/h/.omp/agent/project-trust.json"), False)


def dying(omb):
    """A call during which the server dies ends with an error, and omb ends without waiting for the server."""
    d = f"{replay.WORK}/project/dying"
    files = {"srv/dying.py": DYING, "h/.omp/agent/mcp.json": json.dumps({"mcpServers": {"dying": {"command": "python3", "args": [d + "/srv/dying.py"]}}})}
    begin = time.time()
    run = replay.run(d, omb, [replay.tool(("mcp__dying_boom", {})), replay.done], ["-p", "--model", "anthropic/claude-sonnet-4-5", "Go"], files)
    took = time.time() - begin
    results = [m["message"] for text in run["sessions"] for m in map(json.loads, text.splitlines()) if m.get("message", {}).get("role") == "toolResult"]
    with open(d + "/calls") as f:
        calls = len(f.read())
    print(f"        {took:.1f} s, {calls} calls reached a server, result: {json.dumps(results)[:400]}")
    check("the call ends with an error, once", [run["code"], *[r.get("isError") for r in results]], [0, True])
    check("omb goes on and says the answer", run["out"].strip(), "Done.")
    check("within 30 seconds", took < 30, True)
    # The daemon had the server, as `mcp.shared` is on here, and ends 3 seconds after its last session.
    check("no program is left but the daemon", [c for c in run["left"] if "__omp_worker_daemon" not in c], [])


def main():
    if len(sys.argv) < 4 or sys.argv[1] not in ("record", "compare"):
        raise SystemExit(__doc__)
    replay.enclose()
    verb, picked = sys.argv[1], sys.argv[4:]
    replay.WORK, program = [os.path.abspath(x) for x in sys.argv[2:4]]
    os.makedirs(replay.WORK, exist_ok=True)
    if verb == "record":
        replay.OMP, program = program, "omp"
    names = [n for n in CASES if not picked or n in picked]
    found = {name: seen(f"{replay.WORK}/project/{list(CASES).index(name)}", program, CASES[name]) for name in names}
    recorded = {}
    if verb == "compare" or picked:
        with open(RECORDED) as f:
            recorded = json.load(f)
    if verb == "record":
        with open(RECORDED, "w") as f:
            json.dump({**recorded, **found}, f, indent="\t", sort_keys=True)
            f.write("\n")
        return
    for name in names:
        check(name, found[name], recorded[AS_ANOTHER.get(name, name)])
    if not picked:
        without_yes(program)
        dying(program)
    print(len(FAILED), "failed", *[x for x in FAILED if x.startswith("left over")])
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
