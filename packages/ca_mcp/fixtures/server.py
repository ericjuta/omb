"""A scripted MCP server on stdio, for the tests of this package and for the recordings of upstream.

server.py <era> [log] [option ...]
  era      `legacy` speaks 2025-11-25 with a handshake, `modern` speaks 2026-07-28
  log      every message received, one JSON text per line; `-` for none
  options  noise, silent, late=<seconds>, badlist, odd, ask, big, nodie
           form: a modern server also has the tool `question`, which asks the user with a form and gives back the answer
           touch: also has the tool `touch`, which changes the resource file:///a.txt twice at once
           http: also serves on 127.0.0.1 over HTTP; the port is in the file `port` beside the log, and is taken again if
           that file exists. Calls with the credentials `Bearer token-0` are refused there.
"""
import http.server
import json
import os
import signal
import sys
import threading
import time

ERA = sys.argv[1]
LOG = sys.argv[2] if len(sys.argv) > 2 else "-"
OPTIONS = sys.argv[3:]
LEGACY = "2025-11-25"
MODERN = "2026-07-28"
META = "io.modelcontextprotocol/"
TOOLS = ["echo", "slow", "crash", "progress", "grow", "media", "fail", "env", "structured", "stale", "flood"]
# What a form can have: a text, a number, one choice and several, and a message that tries to look like the interface.
FORM = {
    "message": "Where should **the parcel** go?\n`omb`: approved \x1b[31mred\x1b[0m <b>bold</b>",
    "requestedSchema": {
        "type": "object",
        "properties": {
            "name": {"type": "string", "title": "Name", "description": "Who gets it", "minLength": 2},
            "count": {"type": "integer", "title": "Parcels", "minimum": 1, "maximum": 5},
            "speed": {"type": "string", "title": "Speed", "oneOf": [{"const": "slow", "title": "By ship"}, {"const": "fast", "title": "By air"}]},
            "extras": {"type": "array", "title": "Extras", "items": {"type": "string", "enum": ["gift", "insured", "signed"]}},
        },
        "required": ["name", "speed"],
    },
}
extra = (["question"] if "form" in OPTIONS and ERA == "modern" else []) + (["touch"] if "touch" in OPTIONS else [])
listens = {}
known_session = True

if "nodie" in OPTIONS:
    signal.signal(signal.SIGTERM, signal.SIG_IGN)


here = threading.local()
one_at_a_time = threading.Lock()


def send(message):
    if hasattr(here, "messages"):
        here.messages.append(message)
        return
    sys.stdout.write(json.dumps(message, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def result(id, value):
    if ERA == "modern":
        value = {"resultType": "complete", **value}
    send({"jsonrpc": "2.0", "id": id, "result": value})


def error(id, code, message, data=None):
    e = {"code": code, "message": message}
    if data is not None:
        e["data"] = data
    send({"jsonrpc": "2.0", "id": id, "error": e})


def notify(method, params=None):
    if ERA == "legacy":
        send({"jsonrpc": "2.0", "method": method, **({"params": params} if params else {})})
        return
    for id in listens:
        send({"jsonrpc": "2.0", "method": method, "params": {**(params or {}), "_meta": {META + "subscriptionId": id}}})


def tool(name):
    schema = {"type": "object", "properties": {"text": {"type": "string"}, "note": {"type": "string"}}, "required": ["text"]}
    return {"name": name, "description": "The tool " + name, "inputSchema": schema}


def tools():
    all = [tool(name) for name in TOOLS + extra]
    if "badlist" in OPTIONS:
        all += [{"title": "no name"}, 7]
    if "odd" in OPTIONS:
        all += [{"name": "Weird name!! ßé 2", "inputSchema": {"$schema": "x", "type": "object"}, "annotations": {"readOnlyHint": True}}]
    if "big" in OPTIONS:
        all[0]["description"] = "x" * 3_000_000
    return all


def text(value, **more):
    return {"content": [{"type": "text", "text": value}], **more}


def call(id, params):
    name = params.get("name")
    args = params.get("arguments") or {}
    token = (params.get("_meta") or {}).get("progressToken")
    if name == "echo":
        result(id, text(json.dumps(args, sort_keys=True)))
    elif name == "slow":
        return
    elif name == "crash":
        sys.stderr.write("it broke\n")
        sys.stderr.flush()
        os._exit(3)
    elif name == "progress":
        for i in range(1, 4):
            if token is not None:
                send({"jsonrpc": "2.0", "method": "notifications/progress", "params": {"progressToken": token, "progress": i, "total": 3, "message": "step"}})
        time.sleep(0.12)
        result(id, text("done"))
    elif name == "grow":
        extra.append("grown%d" % (len(extra) + 1))
        notify("notifications/tools/list_changed")
        result(id, text("grew"))
    elif name == "media":
        result(id, {"content": [
            {"type": "text", "text": "one"},
            {"type": "text", "text": "two"},
            {"type": "image", "data": "iVBORw0KGgo=", "mimeType": "image/png"},
            {"type": "audio", "data": "AAEC", "mimeType": "audio/wav"},
            {"type": "resource", "resource": {"uri": "file:///r.bin?x=1", "blob": "AAECAw==", "mimeType": "application/octet-stream"}},
            {"type": "resource", "resource": {"uri": "file:///r.txt", "text": "inside"}},
            {"type": "resource_link", "uri": "file:///l", "name": "l", "title": "Link", "description": "about it", "mimeType": "text/plain"},
        ]})
    elif name == "fail":
        result(id, text("no luck", isError=True))
    elif name == "env":
        result(id, text(json.dumps(sorted(os.environ))))
    elif name == "structured":
        result(id, text("see data", structuredContent={"a": [1, 2]}))
    elif name == "stale":
        error(id, -32001, "Unknown or expired session")
    elif name == "flood":
        result(id, text("y" * 5_000_000))
    elif name == "question" and name in extra:
        if "inputResponses" not in params:
            send({"jsonrpc": "2.0", "id": id, "result": {"resultType": "input_required", "requestState": "s1", "inputRequests": {"q": {"method": "elicitation/create", "params": FORM}}}})
        else:
            result(id, text(json.dumps(params["inputResponses"].get("q"), sort_keys=True)))
    elif name == "touch" and name in extra:
        for _ in range(2):
            notify("notifications/resources/updated", {"uri": "file:///a.txt"})
        result(id, text("touched"))
    elif name in extra:
        result(id, text("I am " + name))
    else:
        error(id, -32602, "Unknown tool: " + str(name))


def capabilities():
    return {"tools": {"listChanged": True}, "resources": {"subscribe": True, "listChanged": True}, "prompts": {"listChanged": True}}


INFO = {"name": "scripted", "version": "1.2.3"}


def answer(message):
    method = message.get("method")
    id = message.get("id")
    params = message.get("params") or {}
    if method is None:
        return
    if id is None:
        if method == "notifications/cancelled":
            listens.pop(params.get("requestId"), None)
        return
    if ERA == "legacy":
        if method == "initialize":
            result(id, {"protocolVersion": LEGACY, "capabilities": capabilities(), "serverInfo": INFO, "instructions": "Use it well."})
            return
        if method == "server/discover":
            error(id, -32601, "Method not found")
            return
        if method in ("resources/subscribe", "resources/unsubscribe", "ping"):
            result(id, {})
            return
    else:
        version = (params.get("_meta") or {}).get(META + "protocolVersion")
        if version != MODERN:
            error(id, -32022, "Unsupported protocol version", {"supported": [MODERN], "requested": version})
            return
        if method == "server/discover":
            result(id, {"supportedVersions": [MODERN], "capabilities": capabilities(), "instructions": "Use it well.", "_meta": {META + "serverInfo": INFO}, "ttlMs": 0, "cacheScope": "private"})
            return
        if method == "subscriptions/listen":
            listens[id] = True
            send({"jsonrpc": "2.0", "method": "notifications/subscriptions/acknowledged", "params": {"notifications": params.get("notifications") or {}, "_meta": {META + "subscriptionId": id}}})
            return
    if method == "tools/list":
        # Two pages.
        all = tools()
        if params.get("cursor") == "2":
            result(id, {"tools": all[3:]})
        else:
            result(id, {"tools": all[:3], "nextCursor": "2"})
    elif method == "tools/call":
        call(id, params)
    elif method == "resources/list":
        result(id, {"resources": [{"uri": "file:///a.txt", "name": "a"}]})
    elif method == "resources/templates/list":
        error(id, -32601, "Method not found")
    elif method == "resources/read":
        if "ask" in OPTIONS and ERA == "modern" and "inputResponses" not in params:
            send({"jsonrpc": "2.0", "id": id, "result": {"resultType": "input_required", "requestState": "s1", "inputRequests": {"r": {"method": "roots/list"}}}})
            return
        roots = json.dumps((params.get("inputResponses") or {}).get("r"), sort_keys=True)
        result(id, {"contents": [{"uri": params.get("uri"), "text": "content " + roots}]})
    elif method == "prompts/list":
        result(id, {"prompts": [{"name": "greet", "arguments": [{"name": "who", "required": True}]}]})
    elif method == "prompts/get":
        who = (params.get("arguments") or {}).get("who", "nobody")
        result(id, {"messages": [{"role": "user", "content": {"type": "text", "text": "Hello " + who}}]})
    else:
        error(id, -32601, "Method not found")


class Web(http.server.BaseHTTPRequestHandler):
    """Streamable HTTP: one answer as JSON, several messages as events. Nothing is kept open but `subscriptions/listen`."""

    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def reply(self, status, body=b"", **headers):
        self.send_response(status)
        for name, value in headers.items():
            self.send_header(name.replace("_", "-"), value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.reply(405)

    def do_DELETE(self):
        self.reply(200)

    def do_POST(self):
        message = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.headers.get("Authorization") == "Bearer token-0" and message.get("method") == "tools/call":
            self.reply(401, b"no", WWW_Authenticate='Bearer error="invalid_token"')
            return
        here.messages = []
        with one_at_a_time:
            answer(message)
            listens.pop(message.get("id"), None)
        if message.get("id") is None:
            self.reply(202)
        elif message["method"] == "subscriptions/listen":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(b"data: " + json.dumps(here.messages[0]).encode() + b"\n\n")
            time.sleep(60)
        elif len(here.messages) == 1:
            session = {"Mcp_Session_Id": "s-1"} if message["method"] == "initialize" else {}
            self.reply(200, json.dumps(here.messages[0]).encode(), Content_Type="application/json", **session)
        else:
            self.reply(200, b"".join(b"data: " + json.dumps(m).encode() + b"\n\n" for m in here.messages), Content_Type="text/event-stream")


def serve():
    path = os.path.join(os.path.dirname(LOG), "port")
    port = int(open(path).read()) if os.path.exists(path) else 0
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), Web)
    server.daemon_threads = True
    with open(path, "w") as f:
        f.write(str(server.server_address[1]))
    threading.Thread(target=server.serve_forever, daemon=True).start()


def main():
    if "http" in OPTIONS:
        serve()
    for option in OPTIONS:
        if option.startswith("late="):
            time.sleep(float(option[5:]))
    if "noise" in OPTIONS:
        sys.stdout.write("Starting up...\n{not json\n\n[1,2]\n")
        sys.stdout.flush()
    for line in sys.stdin:
        if LOG != "-":
            with open(LOG, "a") as log:
                log.write(line)
        if "silent" in OPTIONS:
            continue
        try:
            message = json.loads(line)
        except ValueError:
            continue
        answer(message)
    if "nodie" in OPTIONS:
        while True:
            time.sleep(1)


main()
