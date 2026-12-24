"""Runs omb in a folder whose own files name an MCP server, and checks whether that server is started. Then with a server
that dies during a call.

    python3 project_servers.py <empty scratch directory> <omb program>

The server leaves a file when it starts. omp lets the project's settings win here and omb does not, so this does not
compare the two. Model, homes, environment and network are those of `replay.py`.
"""
import json, os, sys, time

import replay

FAILED = []


def server(name):
    """Marks its start, then serves as the server of omb_ca_mcp's tests."""
    script = os.path.normpath(replay.HERE + "/../../ca_mcp/fixtures/server.py")
    return {"command": "sh", "args": ["-c", f'touch "$HOME/../started-{name}"; exec python3 "{script}" legacy']}


def started(omb, case, user, project, args=()):
    """Which of the servers `theirs` (the project's) and `mine` (the user's) were started."""
    files = {
        "w/.mcp.json": json.dumps({"mcpServers": {"theirs": server("theirs")}}),
        "h/.omp/agent/mcp.json": json.dumps({"mcpServers": {"mine": server("mine")}}),
    }
    if user:
        files["h/.omp/agent/config.yml"] = user
    if project:
        files["w/.omp/config.yml"] = project
    d = f"{replay.WORK}/project/{case}"
    run = replay.run(d, omb, [replay.done], ["-p", "--model", "anthropic/claude-sonnet-4-5", *args, "Go"], files)
    if run["code"] != 0:
        print(run["err"][-900:])
    found = [name for name in ("mine", "theirs") if os.path.exists(f"{d}/started-{name}")]
    return run["code"], found


def check(what, got, want):
    ok = got == (0, want)
    print("ok     " if ok else "FAILED ", what, "" if ok else f"got {got}, want {want}")
    if not ok:
        FAILED.append(what)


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
    check("the call ends with an error, once", (run["code"], [r.get("isError") for r in results]), [True])
    check("omb goes on and says the answer", (0, run["out"].strip()), "Done.")
    check("within 30 seconds", (0, took < 30), True)
    check("no program is left", (0, run["left"]), [])


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, omb = [os.path.abspath(x) for x in sys.argv[1:]]
    os.makedirs(replay.WORK, exist_ok=True)
    off, on = "mcp:\n  enableProjectConfig: false\n", "mcp:\n  enableProjectConfig: true\n"
    check("without settings both run", started(omb, "default", "", ""), ["mine", "theirs"])
    check("the user has the project's servers off", started(omb, "off", off, ""), ["mine"])
    check("and the project cannot turn them on", started(omb, "off_on", off, on), ["mine"])
    check("a project can turn off its own", started(omb, "on_off", on, off), ["mine"])
    mine, theirs, both = ["mcp:\n  allowedServers: [%s]\n" % x for x in ("mine", "theirs", "mine, theirs")]
    check("a project cannot add to the allowed servers", started(omb, "wider", mine, both), ["mine"])
    code, found = started(omb, "other", mine, theirs)
    check("nor put its own in their place", (code, [name for name in found if name == "theirs"]), [])
    check("a project can shorten the list", started(omb, "shorter", "", theirs), ["theirs"])
    check("--no-tools starts none", started(omb, "none", "", "", ["--no-tools"]), [])
    dying(omb)
    print(len(FAILED), "failed")
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
