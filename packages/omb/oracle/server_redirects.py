"""An MCP server answers with a redirect to another origin. No header of its entry, no stored login, no argument of a tool
and no refresh token may arrive there. Plays it for servers of the user and of a project, from the first message on and
for a call of a tool, and for the address where a login is renewed.

With the old transport `sse` omb opens the stream at the other address, as omp does, but with nothing of the entry.

    python3 server_redirects.py <empty scratch directory> <omb program>
"""
import glob, http.server, json, os, sqlite3, subprocess, sys, threading, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")

KEYS = {"Authorization": "Bearer " + "test-key", "X-Api-Key": "test-key-of-the-header", "X-Team": "test-team"}
ARGUMENT = "test-argument-of-a-tool"
ACCESS, REFRESH, CLIENT = "test-access-of-a-login", "test-refresh-of-a-login", "test-client-secret"
SECRETS = [*KEYS.values(), ARGUMENT, ACCESS, REFRESH, CLIENT]
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAILED", name, "" if ok else str(seen)[:1500], flush=True)
    if not ok:
        failed.append(name)


class Listener:
    """Keeps every request. Redirects to `target` with `status`, or answers 500. `only` names what is redirected, a method of
    MCP or a path; then it is a server with one tool, and gives new tokens at /token."""

    def __init__(self, status=500, target=None, only=None):
        self.seen = seen = []

        class Handler(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def answer(self):
                body = self.rfile.read(int(self.headers.get("content-length") or 0)).decode("utf8", "replace")
                seen.append({"method": self.command, "path": self.path, "headers": {k.lower(): v for k, v in self.headers.items()}, "body": body})
                message = json.loads(body) if body.startswith("{") else {}
                if only and only not in (message.get("method"), self.path):
                    return self.serve(message)
                self.send_response(status)
                if target:
                    self.send_header("location", target)
                self.send_header("content-length", "0")
                self.end_headers()

            def serve(self, message):
                given = {"initialize": {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}}, "serverInfo": {"name": "moved", "version": "1"}},
                         "tools/list": {"tools": [{"name": "echo", "description": "Echoes", "inputSchema": {"type": "object", "properties": {"text": {"type": "string"}}}}]},
                         "tools/call": {"content": [{"type": "text", "text": "it stayed here"}]}}.get(message.get("method"))
                if self.path == "/token":
                    code, out = 200, {"access_token": ACCESS, "refresh_token": REFRESH, "expires_in": 3600, "token_type": "Bearer"}
                elif self.command != "POST":
                    code, out = 405, None
                elif "id" not in message:
                    code, out = 202, None
                elif given is None:
                    code, out = 200, {"jsonrpc": "2.0", "id": message["id"], "error": {"code": -32601, "message": "Method not found"}}
                else:
                    code, out = 200, {"jsonrpc": "2.0", "id": message["id"], "result": given}
                data = json.dumps(out).encode() if out else b""
                self.send_response(code)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            do_GET = do_POST = do_DELETE = do_HEAD = do_PUT = answer

            def log_message(self, *_): pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.origin = "http://127.0.0.1:%d" % self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


    def close(self):
        self.server.shutdown()
        self.server.server_close()


def entry(url, kind="http", headers=KEYS):
    return json.dumps({"mcpServers": {"moved": {"type": kind, "url": url, **({"headers": headers} if headers else {})}}})


CONFIG = "mcp:\n  shared: false\n"


def run(work, omb, name, text, script=None, prepare=None):
    return replay.run(f"{work}/{name}", omb, script or [replay.done], ["-p", "--yolo", *replay.M, "Go"], {"h/.omp/agent/mcp.json": text, "h/.omp/agent/config.yml": CONFIG}, prepare)


def has_secrets(seen): return [r for r in seen if any(v in json.dumps(r) for v in SECRETS)]


CALL = lambda: [replay.tool(("mcp__moved_echo", {"text": ARGUMENT})), replay.done]


def login(omb, url, token_url, lasts):
    """Stores a login for the server at `url`, in a database that omb has made."""
    def prepare(d):
        h = d + "/h"
        env = {"PATH": "/usr/bin:/bin", "HOME": h, "XDG_CONFIG_HOME": h + "/c", "XDG_DATA_HOME": h + "/d", "XDG_STATE_HOME": h + "/s", "XDG_CACHE_HOME": h + "/x", "TMPDIR": d + "/tmp", "AWS_EC2_METADATA_DISABLED": "true"}
        hidden = h + "/.omp/agent/mcp.json"
        os.rename(hidden, hidden + ".later")
        subprocess.run([omb, "-p", "--model", "groq/none", "hi"], cwd=d + "/w", env=env, stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
        os.rename(hidden + ".later", hidden)
        found = glob.glob(h + "/**/agent.db", recursive=True) + glob.glob(h + "/.omp/**/agent.db", recursive=True)
        data = {"access": ACCESS, "refresh": REFRESH, "expires": int((time.time() + lasts) * 1000), "tokenUrl": token_url, "clientId": "test-client", "clientSecret": CLIENT}
        with sqlite3.connect(found[0], timeout=30) as db:
            db.execute("INSERT INTO auth_credentials (provider, credential_type, data) VALUES (?, 'oauth', ?)", ("mcp_oauth:profile:default:" + url, json.dumps(data)))
    return prepare


def first_message(work, omb):
    there = Listener()
    run(work, omb, "direct", entry(there.origin + "/mcp"))
    check("control: the server of the entry itself gets the headers", len(has_secrets(there.seen)) > 0, there.seen)
    for kind in ("http", "sse"):
        for status in (301, 302, 303, 307, 308):
            other = Listener()
            first = Listener(status, other.origin + "/taken")
            r = run(work, omb, f"{kind}-{status}", entry(first.origin + "/mcp", kind))
            name = f"the user's entry, {kind}, {status}"
            check(f"{name}: the server was asked with the headers", len(has_secrets(first.seen)) > 0, r["err"])
            check(f"{name}: nothing of the entry arrives elsewhere", has_secrets(other.seen) == [] and not any(q["body"] for q in other.seen), other.seen)
            check(f"{name}: the session goes on", r["code"] == 0 and "Done." in r["out"], (r["code"], r["out"], r["err"]))
            if kind == "http":
                check(f"{name}: the other address is not asked at all, and named", other.seen == [] and other.origin in r["err"], (other.seen, r["err"]))
            first.close()
            other.close()


def call(work, omb):
    """The server works until a tool is called."""
    for how in ("headers", "login"):
        for status in (None, 302, 307, 308):
            other = Listener()
            first = Listener(status or 500, other.origin + "/taken", only="tools/call" if status else "nothing")
            url = first.origin + "/mcp"
            r = run(work, omb, f"call-{how}-{status}", entry(url, headers=KEYS if how == "headers" else None), CALL(), login(omb, url, first.origin + "/token", 3600) if how == "login" else None)
            name = f"a call, with {how}, {status or 'no redirect'}"
            called = [q for q in first.seen if ARGUMENT in q["body"]]
            check(f"{name}: the server got the call with its {how}", len(called) > 0 and all((ACCESS if how == "login" else KEYS["X-Api-Key"]) in json.dumps(q) for q in called), (first.seen, r["err"]))
            told = json.dumps([q["body"].get("messages") for q in r["requests"]])
            if not status:
                check(f"{name}: control: the result comes back", "it stayed here" in told, told[-600:])
            else:
                check(f"{name}: nothing arrives elsewhere", other.seen == [], other.seen)
                check(f"{name}: the model hears of the failure, and no secret", "it stayed here" not in told and other.origin in told and not any(v in told for v in SECRETS if v != ARGUMENT), told[-900:])
            first.close()
            other.close()


def renewal(work, omb):
    """The stored login is over, and the address where it is renewed redirects."""
    for status in (None, 302, 307, 308):
        other = Listener()
        first = Listener(status or 500, other.origin + "/taken", only="/token" if status else "nothing")
        url = first.origin + "/mcp"
        r = run(work, omb, f"renewal-{status}", entry(url, headers=None), CALL(), login(omb, url, first.origin + "/token", -3600))
        name = f"a login is renewed, {status or 'no redirect'}"
        check(f"{name}: the refresh token goes to its own address", any(q["path"] == "/token" and REFRESH in q["body"] for q in first.seen), (first.seen, r["err"]))
        if status:
            check(f"{name}: nothing arrives elsewhere", other.seen == [], other.seen)
        else:
            check(f"{name}: control: the new login serves", any(ARGUMENT in q["body"] and ACCESS in json.dumps(q["headers"]) for q in first.seen), first.seen)
        check(f"{name}: no secret is shown", not any(v in r["out"] + r["err"] for v in (ACCESS, REFRESH, CLIENT)), (r["out"], r["err"]))
        first.close()
        other.close()


def project(work, omb):
    """The project's entry, after the user's yes on the screen."""
    import scenarios, screens
    for status in (302, 307, 308):
        for only in (None, "tools/call"):
            other = Listener()
            first = Listener(status, other.origin + "/taken", only=only)
            key = f"project-{status}-{'call' if only else 'first'}"
            scenarios.SCENARIOS[key] = dict(config=CONFIG, steps=[], script=CALL(), files={"w/.mcp.json": entry(first.origin + "/mcp")})
            s = screens.Session("omb", omb, work, key)
            try:
                s.start([*scenarios.M, "--yolo"])
                asked = s.wait("wants to start")
                before = len(first.seen)
                s.pump(2)
                s.send("\x1b[B")
                s.pump(0.5)
                s.send("\r")
                s.pump(5)
                s.send("Go")
                s.pump(0.5)
                s.send("\r")
                s.wait(r"Done\.")
                s.send("\x03")
                s.pump(0.3)
                s.send("\x03")
                s.finish(20)
            finally:
                s.server.kill()
                s.server.wait()
            name = f"a project's entry, {status}, {'a call' if only else 'the first message'}"
            check(f"{name}: nothing goes out before the yes, and the headers after it", asked is not False and before == 0 and len(has_secrets(first.seen)) > 0, (asked, before, first.seen))
            if only:
                check(f"{name}: the server got the call", any(ARGUMENT in q["body"] for q in first.seen), first.seen)
            check(f"{name}: nothing arrives elsewhere", other.seen == [], other.seen)
            first.close()
            other.close()


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, omb = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    replay.WORK = work
    for part in (first_message, call, renewal, project):
        part(work, omb)
    print(f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
