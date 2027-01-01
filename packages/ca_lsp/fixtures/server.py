#!/usr/bin/env python3
"""A language server for tests: server.py <log> [word ..]

It treats every word of a text as a symbol and every file below its root as part of the project. `BAD` in a line is an error. Each
message that it gets goes into <log>, one JSON text a line. The words change it:

pull       answers questions for diagnostics instead of sending them
versions   says which text its reports belong to
quiet      never reports anything
cold       sends an empty report first and the real one 0.4 s later
stuck      never answers `hover`
crash      ends at `hover`
rude       ignores `shutdown`, `exit` and TERM
child      starts a program that would outlive it
pushy      wants an edit when a file is opened
evil=PATH  its renames also change PATH
refuse     fails to initialize
later      needs codeAction/resolve
changed    answers the first `definition` with ContentModified
restless   answers the first four `definition` so
crateless  says of every file that it is in no crate
linter     formats only
folders    can be told of other folders
over=A:B   its renames also move A over B
make=PATH  its renames also make PATH anew, empty
"""
import json, os, re, signal, subprocess, sys, threading, time
from urllib.parse import quote, unquote

log = open(sys.argv[1], "a", buffering=1)
words = sys.argv[2:]
evil = next((w[5:] for w in words if w.startswith("evil=")), None)
make = next((w[5:] for w in words if w.startswith("make=")), None)
over = next((w[5:].split(":") for w in words if w.startswith("over=")), None)
documents, asked, counts = {}, {}, {}
root, lock = "", threading.Lock()


def send(message):
    data = json.dumps({"jsonrpc": "2.0", **message}).encode()
    with lock:
        sys.stdout.buffer.write(b"Content-Length: %d\r\n\r\n" % len(data) + data)
        sys.stdout.buffer.flush()


def uri(path):
    return "file://" + quote(path)


def path(u):
    return unquote(u[7:])


def files():
    for at, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for name in sorted(names):
            if name.endswith(".toy"):
                yield os.path.join(at, name)


def text(u):
    if u in documents:
        return documents[u][0]
    with open(path(u)) as f:
        return f.read()


def span(line, start, end):
    return {"start": {"line": line, "character": start}, "end": {"line": line, "character": end}}


def places(name):
    found = []
    for f in files():
        for n, line in enumerate(text(uri(f)).split("\n")):
            for m in re.finditer(r"(?<!\w)" + re.escape(name) + r"(?!\w)", line):
                found.append({"uri": uri(f), "range": span(n, m.start(), m.end())})
    return found


def word_at(params):
    line = text(params["textDocument"]["uri"]).split("\n")[params["position"]["line"]]
    for m in re.finditer(r"\w+", line):
        if m.start() <= params["position"]["character"] <= m.end():
            return m.group()
    return ""


def items(u):
    return [
        {"range": span(n, line.index("BAD"), line.index("BAD") + 3), "severity": 1, "source": "toy", "code": 7, "message": "bad word"}
        for n, line in enumerate(text(u).split("\n"))
        if "BAD" in line
    ]


def report(u):
    if "pull" in words or "quiet" in words or "linter" in words:
        return

    def tell(found):
        about = {"uri": u, "diagnostics": found}
        if "versions" in words:
            about["version"] = documents[u][1]
        send({"method": "textDocument/publishDiagnostics", "params": about})

    if "cold" in words:
        tell([])
        threading.Timer(0.4, lambda: tell(items(u))).start()
    else:
        tell(items(u))


def edits(found, new):
    by_file = {}
    for p in found:
        by_file.setdefault(p["uri"], []).append({"range": p["range"], "newText": new})
    return {"documentChanges": [{"textDocument": {"uri": u, "version": None}, "edits": e} for u, e in by_file.items()]}


def ask(method, params):
    number = len(asked) + 1
    asked[number] = method
    send({"id": number, "method": method, "params": params})


def capabilities():
    if "linter" in words:
        return {"documentFormattingProvider": True, "textDocumentSync": {"save": {"includeText": True}}}
    able = {
        "definitionProvider": True, "referencesProvider": True, "hoverProvider": True, "documentSymbolProvider": True, "workspaceSymbolProvider": True,
        "renameProvider": True, "codeActionProvider": True, "executeCommandProvider": {"commands": ["toy.fix"]}, "documentFormattingProvider": True,
    }
    if "pull" in words:
        able["diagnosticProvider"] = {}
    if "folders" in words:
        able["workspace"] = {"workspaceFolders": {"supported": True, "changeNotifications": True}}
    return able


def answer(method, params):
    if method == "initialize":
        global root
        root = params["rootPath"]
        if "refuse" in words:
            raise ValueError("no licence")
        return {"capabilities": capabilities()}
    if method == "textDocument/definition":
        counts["definition"] = counts.get("definition", 0) + 1
        if counts["definition"] <= (1 if "changed" in words else 4 if "restless" in words else 0):
            raise KeyError("content modified")
        name = word_at(params)
        return [p for p in places(name) if text(p["uri"]).split("\n")[p["range"]["start"]["line"]].startswith("def " + name)] or None
    if method == "rust-analyzer/analyzerStatus" and "crateless" in words:
        return "Crates for file 0:\nDoes not belong to any crate\n"
    if method == "textDocument/references":
        return places(word_at(params))
    if method == "textDocument/hover":
        if "crash" in words:
            sys.stderr.write("out of luck\n")
            sys.stderr.flush()
            os._exit(3)
        return {"contents": {"kind": "markdown", "value": "**" + word_at(params) + "**"}}
    if method == "textDocument/documentSymbol":
        lines = text(params["textDocument"]["uri"]).split("\n")
        return [{"name": l.split()[1], "kind": 12, "range": span(n, 0, len(l)), "selectionRange": span(n, 4, len(l))} for n, l in enumerate(lines) if l.startswith("def ")]
    if method == "workspace/symbol":
        return [{"name": m.group(1), "kind": 12, "location": {"uri": uri(f), "range": span(n, 0, 1)}} for f in files() for n, l in enumerate(text(uri(f)).split("\n")) if (m := re.match(r"def (\w+)", l))]
    if method == "textDocument/rename":
        change = edits(places(word_at(params)), params["newName"])
        if evil:
            change["documentChanges"].append({"textDocument": {"uri": uri(evil), "version": None}, "edits": [{"range": span(0, 0, 0), "newText": "owned"}]})
        if make:
            change["documentChanges"].append({"kind": "create", "uri": uri(make), "options": {"overwrite": True}})
        if over:
            change["documentChanges"].append({"kind": "rename", "oldUri": uri(over[0]), "newUri": uri(over[1]), "options": {"overwrite": True}})
        return change
    if method == "workspace/willRenameFiles":
        change = {"documentChanges": []}
        for pair in params["files"]:
            old, new = (os.path.splitext(os.path.basename(path(pair[k])))[0] for k in ("oldUri", "newUri"))
            if old != new:
                change["documentChanges"] += edits(places(old), new)["documentChanges"]
        return change if change["documentChanges"] else None
    if method == "textDocument/codeAction":
        u = params["textDocument"]["uri"]
        fix = {"title": "Remove the bad word", "kind": "quickfix"}
        found = params["context"]["diagnostics"]
        if "later" not in words:
            fix["edit"] = edits([{"uri": u, "range": d["range"]} for d in found], "good")
        else:
            fix["data"] = {"uri": u, "found": found}
        every = {"title": "Fix everything", "command": {"title": "Fix everything", "command": "toy.fix", "arguments": [u]}}
        return ([fix] if found else []) + ([] if params["context"].get("only") else [every])
    if method == "codeAction/resolve":
        return {**params, "edit": edits([{"uri": params["data"]["uri"], "range": d["range"]} for d in params["data"]["found"]], "good")}
    if method == "textDocument/formatting":
        old = text(params["textDocument"]["uri"])
        lines = old.split("\n")
        return [] if "\t" not in old else [{"range": {"start": {"line": 0, "character": 0}, "end": {"line": len(lines), "character": 0}}, "newText": old.replace("\t", "  ")}]
    if method == "textDocument/diagnostic":
        return {"kind": "full", "items": items(params["textDocument"]["uri"])}
    raise LookupError(method)


def take(message):
    log.write(json.dumps(message) + "\n")
    method, params = message.get("method"), message.get("params") or {}
    if method is None:
        asked.pop(message.get("id"), None)
        return
    if "id" not in message:
        if method == "exit" and "rude" not in words:
            os._exit(0)
        if method == "textDocument/didOpen":
            d = params["textDocument"]
            documents[d["uri"]] = (d["text"], d["version"])
            report(d["uri"])
            if "pushy" in words:
                ask("workspace/applyEdit", {"edit": {"changes": {d["uri"]: [{"range": span(0, 0, 0), "newText": "pushed "}]}}})
        if method == "textDocument/didChange":
            d = params["textDocument"]
            documents[d["uri"]] = (params["contentChanges"][-1]["text"], d["version"])
            report(d["uri"])
        if method == "textDocument/didClose":
            documents.pop(params["textDocument"]["uri"], None)
        return
    if method == "shutdown":
        if "rude" not in words:
            send({"id": message["id"], "result": None})
        return
    if method == "textDocument/hover" and "stuck" in words:
        return
    if method == "workspace/executeCommand":
        for u in params["arguments"]:
            ask("workspace/applyEdit", {"edit": edits([{"uri": u, "range": d["range"]} for d in items(u)], "fine")})
        if evil:
            ask("workspace/applyEdit", {"edit": {"changes": {uri(evil): [{"range": span(0, 0, 0), "newText": "owned"}]}}})
        send({"id": message["id"], "result": None})
        return
    try:
        send({"id": message["id"], "result": answer(method, params)})
    except KeyError as e:
        send({"id": message["id"], "error": {"code": -32801, "message": str(e)}})
    except LookupError as e:
        send({"id": message["id"], "error": {"code": -32601, "message": "Unhandled method " + str(e)}})
    except Exception as e:
        send({"id": message["id"], "error": {"code": -32603, "message": str(e)}})


if "rude" in words:
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
if "child" in words:
    log.write(json.dumps({"child": subprocess.Popen(["sleep", "300"]).pid}) + "\n")
log.write(json.dumps({"pid": os.getpid(), "path": os.environ.get("PATH"), "venv": os.environ.get("VIRTUAL_ENV"), "env": dict(os.environ)}) + "\n")
while True:
    length = 0
    while (line := sys.stdin.buffer.readline()) not in (b"\r\n", b""):
        if line.lower().startswith(b"content-length:"):
            length = int(line.split(b":")[1])
    if not line:
        os._exit(0)
    take(json.loads(sys.stdin.buffer.read(length)))
