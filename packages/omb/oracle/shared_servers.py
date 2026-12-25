"""Checks MCP servers that several sessions share, with a built omb: two of them at the same time, omb's own daemon, and
what is left when a session or the daemon goes.

    python3 shared_servers.py <empty scratch directory> <omb program>

It starts itself again with `scripts/offline`. Each check has a home of its own, and only processes with that home are
ended at the end. Other scripts turn `mcp.shared` off, because omp's daemon would outlive its runs.
"""
import json, os, signal, subprocess, sys

import replay, services
from services import check, env_of, processes, until

SERVER = os.path.normpath(replay.HERE + "/../../ca_mcp/fixtures/server.py")
SECRET = "marked-token-value"


def variables(pid):
    with open(f"/proc/{pid}/environ", "rb") as f:
        return dict(v.split("=", 1) for v in f.read().decode().split("\0") if "=" in v)


def files(era="legacy", *options, config=None):
    demo = {"command": "python3", "args": [SERVER, era, "-", *options], "env": {"DEMO_TOKEN": SECRET}}
    return {"h/.omp/agent/mcp.json": json.dumps({"mcpServers": {"demo": demo}}), **({"h/.omp/agent/config.yml": config} if config else {})}


class Session:
    """A print session that calls the server, waits for the file `go-<name>`, and calls it again."""

    def __init__(self, d, name, variables=()):
        self.go, self.log = f"{d}/go-{name}", f"{d}/log-{name}.jsonl"
        echo = replay.tool(("mcp__demo_echo", {"text": "from " + name}))
        wait = replay.tool(("bash", {"command": f"touch {d}/at-{name}; while [ ! -e {self.go} ]; do sleep 0.1; done"}))
        with open(f"{d}/script-{name}.json", "w") as f:
            json.dump([echo, wait, echo, replay.done], f)
        open(self.log, "w").close()
        self.model = subprocess.Popen(["bun", "--no-install", replay.HERE + "/server.ts", f"{d}/script-{name}.json", self.log], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        port = self.model.stdout.readline().strip()
        env = {**env_of(d), "ANTHROPIC_BASE_URL": "http://127.0.0.1:" + port, "ANTHROPIC_API_KEY": "test-key", "NO_PROXY": "127.0.0.1", "HTTPS_PROXY": "http://127.0.0.1:9", "HTTP_PROXY": "http://127.0.0.1:9", **dict(variables)}
        self.omb = subprocess.Popen([services.OMB, "-p", *replay.M, "--yolo", "Go"], cwd=d + "/w", env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        self.waits = lambda: os.path.exists(f"{d}/at-{name}") or self.omb.poll() is not None

    def said(self):
        """What its calls of the server gave."""
        with open(self.log) as f:
            requests = [json.loads(line) for line in f]
        out = []
        for m in requests[-1]["body"]["messages"] if requests else []:
            for b in m["content"] if isinstance(m["content"], list) else []:
                if b.get("type") == "tool_result":
                    out.append("".join(x.get("text", "") for x in b["content"]) if isinstance(b["content"], list) else b["content"])
        return out[::2]

    def leave(self):
        open(self.go, "w").close()
        try:
            _, err = self.omb.communicate(timeout=90)
        except subprocess.TimeoutExpired:
            self.omb.kill()
            _, err = self.omb.communicate()
            err += "\nit did not end"
        self.model.terminate()
        self.model.wait()
        return self.omb.returncode, err


def servers(d):
    return [p for p, c in processes(d) if SERVER in c]


def daemons(d):
    return [p for p, c in processes(d) if "__omp_worker_daemon" in c]


def parent(pid):
    with open(f"/proc/{pid}/stat") as f:
        return int(f.read().rsplit(")", 1)[1].split()[1])


def both_calls(s, name):
    return len(s.said()) == 2 and all("from " + name in t for t in s.said())


def one_for_all(d, era):
    replay.fresh(d, files(era))
    a = Session(d, "a")
    check(era + ": the first session gets there", until(a.waits, 60))
    b = Session(d, "b")
    check(era + ": so does the second one", until(b.waits, 60))
    one = servers(d)
    check(era + ": one process for both, and the daemon has it", len(one) == 1 and [parent(one[0])] == daemons(d), processes(d))
    # The environment of the session that started it, and not that of the daemon, which has no key.
    given, own = [variables(p[0]) if p else {} for p in (one, daemons(d))]
    check(era + ": the server gets the session's environment", given.get("ANTHROPIC_API_KEY") == "test-key" and given.get("DEMO_TOKEN") == SECRET and "ANTHROPIC_API_KEY" not in own and "DEMO_TOKEN" not in own, (given, own))
    listed = services.ps(d, "--json")
    check(era + ": omb ps shows no key", listed[0] == 0 and SECRET not in listed[1] + listed[2], listed)
    first = a.leave()
    check(era + ": the first one ends well", first[0] == 0 and both_calls(a, "a"), (first, a.said()))
    check(era + ": its server stays for the other", servers(d) == one, processes(d))
    second = b.leave()
    check(era + ": the second one ends well", second[0] == 0 and both_calls(b, "b"), (second, b.said()))
    check(era + ": the server ends with the last session", until(lambda: not servers(d), 5), processes(d))
    check(era + ": and then the daemon", until(lambda: not processes(d), 15), processes(d))
    kept, seen = [], 0
    for root, _, names in os.walk(d + "/h"):
        for name in names:
            path = os.path.join(root, name)
            if name == "mcp.json" or not os.path.isfile(path):
                continue
            seen += 1
            with open(path, "rb") as f:
                if SECRET.encode() in f.read():
                    kept.append(path)
    check(era + ": no file holds the key", seen > 0 and not kept, (seen, kept))
    check(era + ": no note of a program is left", not any("running" in names for root, _, names in os.walk(d + "/h") if root.endswith("omb-daemon/mcp")))


def modern(d):
    one_for_all(d, "modern")


def legacy(d):
    one_for_all(d, "legacy")


def other_keys(d):
    replay.fresh(d, files())
    a, b = Session(d, "a", {"GITHUB_TOKEN": "test-1"}), None
    until(a.waits, 60)
    b = Session(d, "b", {"GITHUB_TOKEN": "test-2"})
    check("other keys: both get there", until(b.waits, 60))
    check("other keys: two processes, both of one daemon", len(servers(d)) == 2 and len(daemons(d)) == 1 and {parent(p) for p in servers(d)} == set(daemons(d)), processes(d))
    ends = a.leave(), b.leave()
    check("other keys: both end well", both_calls(a, "a") and both_calls(b, "b"), (ends, a.said(), b.said()))


def daemon_killed(d):
    # A server that goes on when it is told to end.
    replay.fresh(d, files("legacy", "nodie"))
    a = Session(d, "a")
    until(a.waits, 60)
    old, server = daemons(d), servers(d)
    if not check_one("killed", old, server, d):
        return a.leave()
    os.kill(old[0], signal.SIGKILL)
    check("killed: its server ends", until(lambda: server[0] not in servers(d), 20), processes(d))
    end = a.leave()
    check("killed: the session goes on", end[0] == 0 and both_calls(a, "a"), (end, a.said()))
    check("killed: nothing is left", until(lambda: not processes(d), 20), processes(d))


def daemon_told_to_end(d):
    replay.fresh(d, files("legacy", "nodie"))
    a = Session(d, "a")
    until(a.waits, 60)
    old, server = daemons(d), servers(d)
    if not check_one("told to end", old, server, d):
        return a.leave()
    os.kill(old[0], signal.SIGTERM)
    check("told to end: its server ends", until(lambda: server[0] not in servers(d), 20), processes(d))
    end = a.leave()
    check("told to end: the session goes on", end[0] == 0 and both_calls(a, "a"), (end, a.said()))


def session_killed(d):
    replay.fresh(d, files())
    a = Session(d, "a")
    until(a.waits, 60)
    if check_one("session killed", daemons(d), servers(d), d):
        a.omb.kill()
        check("session killed: its server ends", until(lambda: not servers(d), 10), processes(d))
        check("session killed: and then the daemon", until(lambda: not daemons(d), 15), processes(d))
    a.leave()


def check_one(what, daemon, server, d):
    fine = len(daemon) == 1 and len(server) == 1
    check(what + ": one daemon and one server", fine, processes(d))
    return fine


def turned_off(d):
    replay.fresh(d, files(config="mcp:\n  shared: false\n"))
    a = Session(d, "a")
    until(a.waits, 60)
    check("turned off: the session has the server, and there is no daemon", not daemons(d) and [parent(p) for p in servers(d)] == [a.omb.pid], processes(d))
    end = a.leave()
    check("turned off: it ends well", end[0] == 0 and both_calls(a, "a") and until(lambda: not processes(d), 5), (end, a.said(), processes(d)))


def no_daemon_possible(d):
    replay.fresh(d, files())
    # The daemon refuses a directory that others may enter, so none can start.
    os.makedirs(d + "/open", mode=0o755)
    a = Session(d, "a", {"OMB_DAEMON_DIR": d + "/open"})
    until(a.waits, 60)
    check("no daemon: the session has the server", not daemons(d) and [parent(p) for p in servers(d)] == [a.omb.pid], processes(d))
    end = a.leave()
    check("no daemon: it says nothing about it and ends well", end[0] == 0 and "daemon" not in end[1] and both_calls(a, "a"), (end, a.said()))


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, services.OMB = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    for story in (modern, legacy, other_keys, daemon_killed, daemon_told_to_end, session_killed, turned_off, no_daemon_possible):
        d = f"{replay.WORK}/shared/{story.__name__}"
        try:
            story(d)
        finally:
            replay.left_of(d + "/h")
    raise SystemExit(1 if services.failed else 0)


if __name__ == "__main__":
    main()
