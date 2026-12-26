"""The built program and its tool `find`, with a model and a judge that are played on 127.0.0.1: when the tool is there, what the
judge gets and what it never gets, which judge reads whole passages, and what the model hears when no judge answers.

    python3 find_judged.py <empty scratch directory> <omb program>

It takes about half a minute.
"""
import http.server, json, os, sys, threading, time

import replay

KEY, OTHER_KEY = "made-up-judge-key", "made-up-second-key"
SECRET = "nobody-may-see-this"
FILES = {
    "w/src/retry.ts": "export function retryBudget(attempts: number) {\n  return attempts * 2;\n}\n",
    "w/src/other.ts": "export const unrelated = 1;\n",
    "w/.env": f"RETRY={SECRET}\n",
    "w/private.pem": f"retry {SECRET}\n",
    "outside/plan.md": f"retry budget {SECRET}\n",
    "h/.ssh/config": f"retry {SECRET}\n",
}
QUERY = {"query": "how is the retry budget computed?", "grep_keywords": ["attempts"]}
failed = []


def check(what, good, seen=""):
    print(("ok   " if good else "FAIL ") + what)
    if not good:
        failed.append(what)
        print("     " + str(seen)[:1500].replace("\n", "\n     "))


class Judge(http.server.BaseHTTPRequestHandler):
    """Says yes to whatever names the retry budget. `mode`: `answers`, `refuses`, or `sleeps`."""

    protocol_version = "HTTP/1.1"
    mode, asked = "answers", []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        Judge.asked.append({"path": self.path, "key": self.headers.get("authorization"), "body": body})
        if Judge.mode == "sleeps":
            time.sleep(4)
        status, said = 200, {"answers": {k: {"type": "noul", "noul": self.answer(body["state"], k)} for k in body["questions"]}, "model": body["model"], "usage": {"input_tokens": 100, "output_tokens": 3}}
        if Judge.mode == "refuses":
            status, said = 401, {"error": {"message": "no such account"}}
        text = json.dumps(said).encode()
        try:
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(text)))
            self.end_headers()
            self.wfile.write(text)
        except OSError:
            # omb no longer waits for it.
            self.close_connection = True

    @staticmethod
    def answer(state, key):
        if "tree" in state:
            return 0.9 if f"{key} retry.ts" in state["tree"] else 0.1
        passage = state["passages"][key]
        return 0.9 if "retryBudget" in (passage[1] if isinstance(passage, list) else passage) else 0.05

    def log_message(self, *_):
        pass


def play(name, *calls, mode="answers", settings="", project="", judges=True, files=None):
    """Runs omb with a model that makes `calls`, and returns the run and what the model got for each call."""
    Judge.mode, Judge.asked = mode, []
    port = SERVER.server_address[1]
    given = {**FILES, **(files or {}), "h/.omp/agent/config.yml": "modelRoles:\n  judge: typesafe/jev-latest\n" + settings if judges else settings}
    if judges:
        given["h/.omp/agent/models.yml"] = f"providers:\n  typesafe:\n    baseUrl: http://127.0.0.1:{port}/first\n    apiKey: {KEY}\n  openrouter:\n    baseUrl: http://127.0.0.1:{port}/second\n    apiKey: {OTHER_KEY}\n"
    if project:
        given["w/.omp/config.yml"] = project
    r = replay.run(f"{replay.WORK}/{name}", PROGRAM, [replay.tool(c) for c in calls] + [replay.done], ["-p", *replay.M, "--tools", "read,grep,glob,find", "Look"], given, lambda d: os.symlink("../outside/plan.md", d + "/w/plan.md"))
    results = []
    for m in (r["requests"][-1]["body"]["messages"] if r["requests"] else []):
        for b in m["content"] if isinstance(m["content"], list) else []:
            if b.get("type") == "tool_result":
                c = b["content"]
                results.append(c if isinstance(c, str) else "\n".join(x.get("text", "") for x in c))
    check(f"{name}: omb ends well", r["code"] == 0 and r["out"].strip() == "Done.", (r["code"], r["out"], r["err"]))
    return r, results


def tools_of(r): return {t["name"]: t.get("description", "") for t in r["requests"][0]["body"]["tools"]} if r["requests"] else {}
def waves(prefix=""): return ["tree" if "tree" in a["body"]["state"] else "files" if "files" in a["body"]["state"] else "file" for a in Judge.asked if a["path"].startswith(prefix)]


def main():
    r, said = play("found", ("find", QUERY))
    tools = tools_of(r)
    check("with a judge the tool is there, and grep and glob name it", "find" in tools and "`find`" in tools["grep"] and "`find`" in tools["glob"], tools.keys())
    check("the model gets the file and its lines", said and said[0].startswith('1 hit(s) for "how is the retry budget computed?" (τ 0.20), strongest first\n\nsrc/retry.ts  0.90  3 lines judged\n  src/retry.ts:1-3  0.90  export function'), said)
    check("the judge was asked in three rounds, with its key", waves() == ["tree", "files", "file"] and {a["key"] for a in Judge.asked} == {"Bearer " + KEY}, Judge.asked)
    check("it saw no credentials and nothing from outside", bool(Judge.asked) and SECRET not in json.dumps(Judge.asked) and SECRET not in json.dumps(said), Judge.asked)
    spent = [json.loads(line) for text in r["sessions"] for line in text.splitlines() if '"model_usage"' in line]
    check("each request is noted in the session's file", len(spent) == 3 and all("find" in json.dumps(s) for s in spent), spent)
    check("the key is written nowhere", KEY not in json.dumps([r["out"], r["err"], r["sessions"], r["requests"]]))

    r, said = play("nobody", ("grep", {"pattern": "retryBudget"}), judges=False)
    tools = tools_of(r)
    check("without a judge the tool is not there, and nobody names it", "find" not in tools and "`find`" not in tools.get("grep", "`find`"), tools.keys())

    r, said = play("private", ("find", {**QUERY, "path": "~/.ssh"}), ("find", {**QUERY, "path": ".env"}))
    check("a place for logins is refused in words, and nothing is sent", len(said) == 2 and all("may hold credentials; find does not send it to a judge" in s for s in said) and Judge.asked == [], (said, Judge.asked))

    r, said = play("refused", ("find", QUERY), ("find", QUERY), mode="refuses")
    # After the one that is configured come the other judges of the role, as in omp.
    models = [a["path"] + " " + a["body"]["model"] for a in Judge.asked]
    check("each judge that refuses the account is asked once, and the first is the user's", models[0].endswith("systemone jev-latest") and len(set(models)) == len(models) and set(waves()) == {"tree"}, models)
    check("the model hears so both times", len(said) == 2 and all("find is disabled for this session: judge typesafe/jev-latest rejected the account (401)" in s for s in said), said)

    r, said = play("slow", ("find", QUERY), mode="sleeps", settings="find:\n  timeoutMs: 2000\n")
    check("a judge that is too slow: time is up, and the words are shown", said and said[0].startswith("find timed out after 2.0s at ") and "unranked literal keyword matches" in said[0], said)

    lead = "find:\n  verifyModel: openrouter/baseten/bison-1\n"
    r, said = play("leads", ("find", QUERY), settings=lead)
    check("the user's find.verifyModel reads the whole passages, with its own key", waves("/first") == ["tree", "files"] and waves("/second") == ["file"] and {a["key"] for a in Judge.asked if a["path"].startswith("/second")} == {"Bearer " + OTHER_KEY}, Judge.asked)
    r, said = play("project", ("find", QUERY), project=lead)
    check("a project's is passed over", waves("/first") == ["tree", "files", "file"] and waves("/second") == [], Judge.asked)
    print(f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, PROGRAM = os.path.abspath(sys.argv[1]), os.path.realpath(sys.argv[2])
    SERVER = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Judge)
    threading.Thread(target=SERVER.serve_forever, daemon=True).start()
    main()
