"""Runs omb with the models of providers that have an agent of their own, against made-up servers.

    python3 providers.py <empty scratch directory> <omb program> [scenario ..]

Servers, homes and the closed network are those of `logins.py`. The program agy is a small script here. Each scenario has
the model call the tool `read` on this machine and answer with what it has read.
"""
import gzip
from logins import *

SECRET = "the file says 4711"


def frame(data, flags=0):
    return bytes([flags]) + len(data).to_bytes(4, "big") + data


def number(n):
    out = b""
    while n > 127:
        out, n = out + bytes([n & 127 | 128]), n >> 7
    return out + bytes([n])


def field(at, value):
    """A field of a protobuf message: a number, or bytes."""
    return number(at << 3) + number(value) if isinstance(value, int) else number(at << 3 | 2) + number(len(value)) + value


def with_file(name):
    h = Home(name)
    with open(h.dir + "/w/a.txt", "w") as f:
        f.write(SECRET + "\n")
    return h


def key(h, provider, text):
    h.sql("INSERT INTO auth_credentials (provider, credential_type, data) VALUES (?, 'api_key', ?)", provider, json.dumps({"key": text, "source": "login"}))


def ask(h, model, **env):
    return h.run("-p", "--auto-approve", "--model", model, "read a.txt", **env)


def judge(name, got, bodies):
    check(name + ": the model reads a file here and answers", got[0] == 0 and got[1].endswith("done") and any(SECRET in b for b in bodies), (got, [b[-600:] for b in bodies]))


def devin():
    h = with_file("devin")
    key(h, "devin", "devin-made-up")
    bodies = []

    def also(host, method, path, headers, body):
        if host != "server.codeium.com":
            return None
        if path.endswith("/GetUserJwt"):
            return 200, "application/proto", field(1, b"jwt")
        if not path.endswith("/GetChatMessage"):
            return None
        # A frame of the Connect protocol, packed when its first byte is 1.
        raw = h.world.raw
        bodies.append((gzip.decompress(raw[5:]) if raw[0] & 1 else raw[5:]).decode("utf8", "replace"))
        # GetChatMessageResponse: 1 the id, 3 text, 5 why it stops, 6 a call (1 id, 2 name, 3 arguments).
        if len(bodies) == 1:
            call = field(1, b"c1") + field(2, b"read") + field(3, b'{"path":"a.txt"}')
            return 200, "application/connect+proto", frame(field(6, call)) + frame(field(5, 10)) + frame(b"{}", 2)
        return 200, "application/connect+proto", frame(field(1, b"m") + field(3, b"done")) + frame(field(5, 2)) + frame(b"{}", 2)
    h.world.also = also
    judge("devin", ask(h, "devin/swe-1-6"), bodies)


def gitlab_duo():
    h = with_file("gitlab-duo")
    key(h, "gitlab-duo", "gitlab-made-up")
    bodies, access = [], []

    def also(host, method, path, headers, body):
        if host == "gitlab.com" and path.endswith("/third_party_agents/direct_access"):
            access.append(headers.get("authorization"))
            return 200, "application/json", json.dumps({"token": "gateway-made-up", "headers": {"X-Gitlab-Made-Up": "1"}})
        if host != "cloud.gitlab.com" or "/proxy/anthropic/" not in path:
            return None
        bodies.append(body)
        access.append(headers.get("authorization"))
        if len(bodies) == 1:
            block, delta, stop = {"type": "tool_use", "id": "toolu_1", "name": "read", "input": {}}, {"type": "input_json_delta", "partial_json": '{"path":"a.txt"}'}, "tool_use"
        else:
            block, delta, stop = {"type": "text", "text": ""}, {"type": "text_delta", "text": "done"}, "end_turn"
        events = [
            {"type": "message_start", "message": {"id": "msg_1", "type": "message", "role": "assistant", "model": "m", "content": [], "usage": {"input_tokens": 5, "output_tokens": 1}}},
            {"type": "content_block_start", "index": 0, "content_block": block}, {"type": "content_block_delta", "index": 0, "delta": delta}, {"type": "content_block_stop", "index": 0},
            {"type": "message_delta", "delta": {"stop_reason": stop}, "usage": {"output_tokens": 3}}, {"type": "message_stop"},
        ]
        return 200, "text/event-stream", "".join("event: %s\ndata: %s\n\n" % (e["type"], json.dumps(e)) for e in events)
    h.world.also = also
    judge("gitlab-duo", ask(h, "gitlab-duo/duo-chat-opus-4-6"), bodies)
    check("gitlab-duo: GitLab's token goes to GitLab, the gateway gets its own", access and access[0] == "Bearer gitlab-made-up" and set(access[1:]) == {"Bearer gateway-made-up"}, access)


def read_frame(c):
    def take(n):
        data = b""
        while len(data) < n:
            more = c.recv(n - len(data))
            if not more:
                raise ValueError("closed")
            data += more
        return data
    head = take(2)
    size = head[1] & 127
    if size > 125:
        size = int.from_bytes(take(2 if size == 126 else 8), "big")
    mask = take(4)
    return head[0] & 15, bytes(b ^ mask[i % 4] for i, b in enumerate(take(size)))


def gitlab_agent():
    h = with_file("gitlab-agent")
    key(h, "gitlab-duo-agent", "gitlab-made-up")
    heard, stopped = [], []
    log = lambda *entries: json.dumps({"channel_values": {"ui_chat_log": [{"message_type": "agent", "content": e} for e in entries]}})

    def also(host, method, path, headers, body):
        if host != "gitlab.com":
            return None
        if method == "PATCH":
            stopped.append(body)
            return 200, "application/json", "{}"
        if path.endswith("/duo_workflows/direct_access"):
            return 200, "application/json", json.dumps({"duo_workflow_service": {"token": "flow-made-up", "base_url": "http://127.0.0.1:%d" % h.ports[0]}})
        if path.endswith("/duo_workflows/workflows"):
            return 200, "application/json", json.dumps({"id": "workflow-1"})
        if "/groups/1" in path and "projects" not in path:
            return 200, "application/json", json.dumps({"id": 1, "kind": "group"})
        return 200, "application/json", json.dumps({"data": None}) if path.endswith("graphql") else "[]"

    def say(c, value):
        out = json.dumps(value).encode()
        c.sendall(bytes([0x81]) + (bytes([len(out)]) if len(out) < 126 else bytes([126]) + len(out).to_bytes(2, "big")) + out)

    def serve(c, path):
        while True:
            kind, data = read_frame(c)
            if kind == 8:
                return
            if kind != 1:
                continue
            heard.append(data.decode())
            if "startRequest" in heard[-1]:
                say(c, {"requestID": "r1", "runMCPTool": {"name": "read", "args": json.dumps({"path": "a.txt"})}})
            elif "actionResponse" in heard[-1]:
                say(c, {"newCheckpoint": {"status": "INPUT_REQUIRED", "checkpoint": log("done")}})
    h.world.also, h.world.serve_socket = also, serve
    env = {"GITLAB_DUO_NAMESPACE_ID": "gid://gitlab/Group/1"}
    judge("gitlab-duo-agent", ask(h, "gitlab-duo-agent/claude_sonnet_4_6_vertex", **env), heard)

    # The workflow waits for the tool when omb is stopped.
    heard.clear()
    stopped.clear()
    p = h.start("-p", "--auto-approve", "--model", "gitlab-duo-agent/claude_sonnet_4_6_vertex", "wait", **env)
    until = time.time() + 120
    h.world.serve_socket = lambda c, path: (read_frame(c), say(c, {"requestID": "r1", "runMCPTool": {"name": "bash", "args": json.dumps({"command": "touch started; sleep 600"})}}), read_frame(c))
    while not os.path.exists(h.dir + "/w/started") and time.time() < until and p.poll() is None:
        time.sleep(0.05)
    p.send_signal(signal.SIGTERM)
    out = p.communicate(timeout=180)
    check("gitlab-duo-agent: a workflow that waits is ended with the session", stopped == ['{"status_event":"stop"}'], (stopped, out))


AGY = r"""#!/usr/bin/env python3
import json, os, signal, socket, sys
def note(what):
    with open(os.environ["HOME"] + "/agy-notes", "a") as f:
        f.write(json.dumps(what) + "\n")
note({"pid": os.getpid()})
mcp = socket.create_connection(("127.0.0.1", int(sys.argv[sys.argv.index("--ide-mcp-port") + 1])))
lines = mcp.makefile("r")
def ask(id, method, params):
    mcp.sendall((json.dumps({"jsonrpc": "2.0", "id": id, "method": method, "params": params}) + "\n").encode())
    return json.loads(lines.readline())
def say(message):
    sys.stdout.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
    sys.stdout.flush()
session = "0b7c2a52-6f0e-4a39-8a3c-0d3f5d1f9e11"
def update(value):
    say({"method": "session/update", "params": {"sessionId": session, "update": value}})
ask(1, "initialize", {"protocolVersion": "2025-06-18"})
ask(2, "tools/list", {})
for line in sys.stdin:
    message = json.loads(line)
    if message.get("method") == "session/new":
        say({"id": message["id"], "result": {"sessionId": session}})
    elif message.get("method") == "session/prompt":
        update({"sessionUpdate": "tool_call", "toolCallId": "t", "title": "mcp_ide-tools_read"})
        note(ask("call-1", "tools/call", {"name": "read", "arguments": {"path": "a.txt"}, "_meta": {"antigravity.google/conversation_id": session}}))
        update({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "done"}})
        say({"id": message["id"], "result": {"stopReason": "end_turn", "usage": {"inputTokens": 10, "outputTokens": 5}}})
    elif "id" in message and "method" in message:
        say({"id": message["id"], "result": {}})
"""


def agy():
    h = with_file("agy")
    h.add_login("antigravity-cli", {"access": "agy-made-up", "refresh": "agy-refresh", "expires": int(time.time() * 1000) + 3600_000, "email": "a@example.com", "accountId": "acc-agy"}, "account:acc-agy")
    with open(h.dir + "/agy", "w") as f:
        f.write(AGY)
    os.chmod(h.dir + "/agy", 0o755)
    model = os.environ.get("AGY_MODEL", "antigravity-cli/gemini-4-carbon")
    got = ask(h, model, PI_AGY_PATH=h.dir + "/agy")
    notes = open(h.dir + "/agy-notes").read().splitlines() if os.path.exists(h.dir + "/agy-notes") else []
    judge("antigravity-cli", got, notes)
    pids = [json.loads(n)["pid"] for n in notes if '"pid"' in n]
    check("antigravity-cli: agy ends with omb", pids and not any(os.path.exists("/proc/%d" % p) for p in pids), pids)


if __name__ == "__main__":
    run_scenarios([devin, gitlab_duo, gitlab_agent, agy])
