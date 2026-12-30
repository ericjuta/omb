"""Compares what the model sees of omb and of omp, without `--tools`:

1. the first request, in an empty directory, in a git project with AGENTS.md, a rule and a skill, and there under the settings
   that change it;
2. what the descriptions of read, grep, glob and write promise: each call is made in both programs.

    python3 model_view.py <work directory> <directory of the installed omp> <omb program>

The work directory must be a scratch directory. Homes, environment and network are those of `replay.py`.
omp starts with `bun --no-install`: without it, Bun would fetch another version when a package is missing.
"""
import base64, http.server, io, json, os, sqlite3, subprocess, sys, tarfile, threading, zipfile
import difflib
import replay
from replay import M, done, norm, tool

PROJECT = {
    "w/AGENTS.md": "# Project\nUse tabs.\n", "w/src/a.py": "print(1)\n", "w/README.md": "# Demo\n", "h/.omp/agent/AGENTS.md": "# Mine\nBe kind.\n",
    "w/.omp/rules/style.md": "---\ndescription: Style\nalwaysApply: true\n---\nWrite short lines.\n",
    "w/.omp/skills/demo/SKILL.md": "---\nname: demo\ndescription: A demo skill\n---\nDo it.\n",
}


SETTINGS = {
    "workspace tree": "includeWorkspaceTree: true\n", "no model": "includeModelInPrompt: false\n", "inline tools": "inlineToolDescriptors: \"on\"\n",
    "tools as text": "tools:\n  format: glm\n  textToolCalls: true\n", "tools as text turned off": "tools:\n  format: glm\n  textToolCalls: false\n",
}


def commit(d):
    who = {f"GIT_{role}_{key}": value for role in ("AUTHOR", "COMMITTER") for key, value in (("NAME", "t"), ("EMAIL", "t@example.com"), ("DATE", "2026-01-01T00:00:00Z"))}
    for args in (["init", "-qb", "main"], ["add", "-A"], ["commit", "-qm", "first"]):
        subprocess.run(["git"] + args, cwd=d + "/w", env={"PATH": os.environ["PATH"], "HOME": d + "/h", "GIT_CONFIG_NOSYSTEM": "1", **who}, check=True)


# --- The first request ---

def size(x):
    return len(json.dumps(x, ensure_ascii=False))


def differ(name, a, b):
    if a == b:
        print(f"   {name}: same")
        return
    print(f"   {name}: differs")
    for line in difflib.unified_diff(a.split("\n"), b.split("\n"), "omp", "omb", lineterm="", n=0):
        if not line.startswith(("---", "+++", "@@")):
            print("     ", line[:300])


def first_request(omb, name, files, prepare=None, args=()):
    found = []
    for program, given in (("omp", "omp"), ("omb", omb)):
        r = replay.run(f"{replay.WORK}/{program}/{name}", given, [done], ["-p", "--mode", "json", *args] + M + ["Say hello"], files, prepare)
        if not r["requests"]:
            print("#", name, program, "sent no request:", r["err"][:400])
            return
        found.append((r["requests"][0]["body"], r["dir"]))
    (a, da), (b, db) = found
    a.setdefault("tools", [])
    b.setdefault("tools", [])
    print("#", name, "bytes", size(a), size(b), "tools", len(a["tools"]), len(b["tools"]))
    for key in dict.fromkeys(list(a) + list(b)):
        if key not in ("system", "tools"):
            differ(key, norm(json.dumps(a.get(key), indent=1, ensure_ascii=False), da), norm(json.dumps(b.get(key), indent=1, ensure_ascii=False), db))
    # The blocks are compared as one text: a missing block would shift the others.
    differ("system", *[norm("\n".join(block["text"] for block in x["system"]), d) for x, d in found])
    print("   cache marks, from the last block:", *[[i for i, block in enumerate(reversed(x["system"])) if "cache_control" in block] for x, _ in found])
    ta, tb = [{t["name"]: t for t in x["tools"]} for x in (a, b)]
    print("   only in omp:", *[t for t in ta if t not in tb], "| only in omb:", *[t for t in tb if t not in ta])
    for t in ta:
        if t in tb:
            differ("tool " + t, *[x[t].get("description", "") + "\n" + json.dumps(x[t].get("input_schema"), indent=1) for x in (ta, tb)])


# --- What the descriptions promise ---

PIXEL = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
READS = [
    "help://read/urls", "help://read/sources", "local://x.md", "a.py", "a.py:2-3:raw", "a.py:-1", "b", "d.sqlite", "d.sqlite:t", "z.zip", "z.zip:in.txt", "t.tar", "i.png", "n.ipynb", "j.json:.a",
    "@PAGE@", "agent://peers", "git://status", "skill://demo", "omp://", "ssh://", "/bin/true",
]
CALLS = [("read", {"path": path}) for path in READS] + [
    ("grep", {"pattern": "def", "path": "a.py;n.ipynb"}), ("grep", {"pattern": "in", "path": "z.zip"}), ("glob", {"path": "**/*.py;!b/**"}), ("glob", {"path": "local://*.md"}),
    ("write", {"path": "local://y.md", "content": "y\n"}), ("write", {"path": "z.zip:new.txt", "content": "n\n"}),
]


def sources(d):
    """Files that are not text."""
    w = d + "/w/"
    db = sqlite3.connect(w + "d.sqlite")
    db.execute("create table t(a,b)")
    db.execute("insert into t values(1,'x')")
    db.commit()
    db.close()
    with zipfile.ZipFile(w + "z.zip", "w") as z:
        z.writestr(zipfile.ZipInfo("in.txt"), "inside\n")
    with tarfile.open(w + "t.tar", "w") as t:
        info = tarfile.TarInfo("q.txt")
        info.size = 3
        t.addfile(info, io.BytesIO(b"hey"))


class Page(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = b"<html><body><h1>Title</h1><p>Text</p></body></html>"
        self.send_response(200)
        self.send_header("content-type", "text/html")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


def results(request):
    out = []
    for m in request["body"]["messages"]:
        if isinstance(m["content"], list):
            for x in m["content"]:
                if x["type"] == "tool_result":
                    text = x["content"] if isinstance(x["content"], str) else " ".join(y.get("text", f"<{y['type']}>") for y in x["content"])
                    out.append((x.get("is_error", False), text))
    return out


def promises(omb):
    web = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Page)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    calls = [(name, {k: v.replace("@PAGE@", f"http://127.0.0.1:{web.server_port}/page") for k, v in args.items()}) for name, args in CALLS]
    notebook = {"cells": [{"cell_type": "code", "metadata": {}, "source": ["def n(): pass"], "outputs": [], "execution_count": None}], "metadata": {}, "nbformat": 4, "nbformat_minor": 5}
    files = {"w/a.py": "import os\ndef f(x):\n    return x+1\n\ndef g():\n    return f(2)\n", "w/b/c.py": "def h(): pass\n", "w/i.png": PIXEL, "w/j.json": '{"a":[1,2]}\n', "w/n.ipynb": json.dumps(notebook)}
    both = []
    for program, given in (("omp", "omp"), ("omb", omb)):
        r = replay.run(f"{replay.WORK}/{program}/promises", given, [tool(*calls), done], ["-p", "--mode", "json"] + M + ["Go"], files, sources)
        got = results(r["requests"][1]) if len(r["requests"]) > 1 else []
        if len(got) != len(calls):
            print("# promises:", program, "answered", len(got), "of", len(calls), "calls:", r["err"][:400])
            return
        both.append([(bad, norm(text, r["dir"])) for bad, text in got])
    print("# promises:", sum(x == y for x, y in zip(*both)), "of", len(calls), "calls give the same")
    for (name, args), x, y in zip(CALLS, *both):
        if x != y:
            print("   ", name, args["path"])
            for program, (bad, text) in (("omp", x), ("omb", y)):
                print("      ", program, "error" if bad else "ok", repr(text[:240]))


def main():
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, replay.OMP, omb = [os.path.abspath(x) for x in sys.argv[1:]]
    os.makedirs(replay.WORK, exist_ok=True)
    first_request(omb, "bare", {})
    first_request(omb, "project", PROJECT, commit)
    # Settings that change it. The same tools in both, because their descriptions go into the prompt too. Personalities are for sessions
    # with a screen, which have none of this; `ca_builder/oracle/prompt_settings.py` compares those.
    for name, settings in SETTINGS.items():
        first_request(omb, name, {**PROJECT, "h/.omp/agent/config.yml": settings}, commit, ["--tools", "read,write,edit,grep,glob,bash"])
    promises(omb)


if __name__ == "__main__":
    main()
