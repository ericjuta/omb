"""What omp and omb write down of a project (`memory.backend: sharpshooter`), and that they may do it at the same time.

    python3 memory_writes.py <empty scratch directory> <directory of the installed omp> <omb program> [rounds, 4 if not given]

The model is played on 127.0.0.1. It finds one decision in each prompt that begins with "Rule", and when it is asked to rewrite the
files, it keeps what is there and adds each decision of the queue, so that every decision must be found exactly once in the end.
"""
import collections, glob, http.server, json, os, re, signal, subprocess, sys, threading, time

import replay
from memory import ON, bank, check, failed

CONFIG = ON + "modelRoles:\n  smol: anthropic/claude-haiku-4-5\nsharpshooter:\n  intervalMinutes: %s\n"
PROMPT = "Rule {0}: keep the bar cyan, never magenta."


class Model(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, answer_ms=0, memory_ms=0):
        super().__init__(("127.0.0.1", 0), Answers)
        self.answer_ms, self.memory_ms, self.requests, self.lock = answer_ms, memory_ms, [], threading.Lock()
        self.has_answered = threading.Event()
        threading.Thread(target=self.serve_forever, daemon=True).start()

    def asked(self, tool):
        return [r for r in self.requests if [t["name"] for t in r.get("tools") or []] == [tool]]


class Answers(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        with self.server.lock:
            self.server.requests.append(body)
        tools = [t["name"] for t in body.get("tools") or []]
        asked = "".join(b.get("text", "") for m in body["messages"] for b in (m["content"] if isinstance(m["content"], list) else [{"text": m["content"]}]))
        if tools == ["record_deltas"]:
            time.sleep(self.server.memory_ms / 1000)
            found = re.search(r"<user-prompt>\n(Rule \w+)", asked)
            deltas = [{"kind": "constraint", "statement": found[1], "source": "explicit_user", "evidence": found[1], "friction": {"corrective": False, "regression": False, "subtle": True}}] if found else []
            blocks = [("tool", "toolu_01", "record_deltas", {"deltas": deltas})]
        elif tools == ["replace_memory_files"]:
            time.sleep(self.server.memory_ms / 1000)
            kept = re.search(r"<architecture.md>\n(.*?)</architecture.md>", asked, re.S)[1].split("\n")
            content = "\n".join([l for l in kept if l.strip()] + re.findall(r'^- kind=\w+; statement="(.*?)"', asked, re.M))
            blocks = [("tool", "toolu_01", "replace_memory_files", {"files": [{"name": "architecture.md", "content": content + "\n"}]})]
        else:
            time.sleep(self.server.answer_ms / 1000)
            blocks = [("text", ["Done", "."])]
        events = replay.msg(blocks, "tool_use" if blocks[0][0] == "tool" else "end_turn")["events"]
        try:
            self.send_response(200)
            self.send_header("content-type", "text/event-stream")
            self.end_headers()
            for e in events:
                self.wfile.write(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n".encode())
        except OSError:
            pass
        if blocks[0][0] == "text":
            self.server.has_answered.set()


def start(d, program, model, prompt, args=(), **more):
    home = d + "/h"
    env = {
        "PATH": os.environ["PATH"], "HOME": home, "XDG_CONFIG_HOME": home + "/c", "XDG_DATA_HOME": home + "/d", "XDG_STATE_HOME": home + "/s", "XDG_CACHE_HOME": home + "/x", "TMPDIR": d + "/tmp",
        "ANTHROPIC_BASE_URL": f"http://127.0.0.1:{model.server_port}", "ANTHROPIC_API_KEY": "test-key", "HTTPS_PROXY": "http://127.0.0.1:9", "HTTP_PROXY": "http://127.0.0.1:9", "NO_PROXY": "127.0.0.1",
        "AWS_EC2_METADATA_DISABLED": "true", "TERM": "dumb", **more,
    }
    command = ["bun", "--no-install", replay.OMP + "/node_modules/@oh-my-pi/pi-coding-agent/src/cli.ts"] if program == "omp" else [program]
    return subprocess.Popen([*command, "-p", *replay.M, *args, prompt], cwd=d + "/w", env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


def ends(p, limit=90):
    try:
        out, err = p.communicate(timeout=limit)
        return p.returncode, out.strip(), err.strip()
    except subprocess.TimeoutExpired:
        p.kill()
        return -1, "", "did not end"


def files(d):
    out = {}
    for path in glob.glob(bank(d) + "/**/*", recursive=True, include_hidden=True):
        if os.path.isfile(path):
            with open(path) as f:
                out[os.path.relpath(path, bank(d))] = f.read()
    return out


def queued(d):
    return [json.loads(text) for name, text in sorted(files(d).items()) if name.startswith("queue/")]


def journal(d):
    """What the session files say about the requests of the memory."""
    out = []
    for path in glob.glob(d + "/h/**/sessions/**/*.jsonl", recursive=True, include_hidden=True):
        with open(path) as f:
            notes = [o for o in map(json.loads, f) if o["type"] == "model_usage" and "sharpshooter" in o["purpose"]]
            # omp hangs it on the entry before the prompt, omb on the prompt.
            out += [replay.norm(json.dumps({k: v for k, v in replay.scrub(o, ("cost", "timestamp")).items() if k != "activeLeafId"}, sort_keys=True), d) for o in notes]
    return sorted(out)


def one(name, program, config, before={}, **times):
    d = f"{replay.WORK}/{name}/{'omp' if program == 'omp' else 'omb'}"
    replay.fresh(d, {"h/.omp/agent/config.yml": config, "w/AGENTS.md": "Use tabs.\n"})
    for path, text in before.items():
        os.makedirs(os.path.dirname(f"{bank(d)}/{path}"), exist_ok=True)
        with open(f"{bank(d)}/{path}", "w") as f:
            f.write(text)
    model = Model(**times)
    return d, model, ends(start(d, program, model, PROMPT.format("one")))


def plain(d, body):
    """The request without what stands in every request of the program and is compared elsewhere."""
    return json.loads(replay.norm(json.dumps({k: v for k, v in body.items() if k != "metadata"}), d))


def alike(omb):
    """The same prompt, and a queue that is due."""
    seen = []
    for program in ("omp", omb):
        d, model, end = one("prompt", program, CONFIG % 600, {"state.json": '{"v":1,"lastConsolidatedAt":%d}' % (time.time() * 1000)}, answer_ms=1500)
        seen.append((end, [plain(d, b) for b in model.asked("record_deltas")], [{**q, "ts": 0, "sessionId": ""} for q in queued(d)], journal(d)))
    for i, what in enumerate(("end", "request for the decisions", "queue", "note in the session file")):
        check(f"prompt: the same {what}", seen[0][i] == seen[1][i] and (i != 2 or len(seen[0][2]) == 1), json.dumps([seen[0][i], seen[1][i]], indent=1))
    seen = []
    old = {"v": 1, "kind": "constraint", "statement": "Rule old", "source": "explicit_user", "evidence": "Rule old", "friction": {"corrective": False, "regression": False, "subtle": True}, "sessionId": "s", "ts": 5}
    for program in ("omp", omb):
        d, model, end = one("queue", program, CONFIG % 5, {"queue/s/0000000005-aaaa.json": json.dumps(old), "architecture.md": "Rule first\n"}, answer_ms=1500)
        state = json.loads(files(d).get("state.json", "{}"))
        seen.append((end, [plain(d, b) for b in model.asked("replace_memory_files")], files(d).get("architecture.md"), {**state, "lastConsolidatedAt": 0, "lastResult": {**state.get("lastResult", {}), "at": 0}}, [n for n in files(d) if n.startswith("queue/s/")], journal(d)))
    for i, what in enumerate(("end", "request for the files", "file", "state", "rest of the queue", "notes in the session file")):
        check(f"queue: the same {what}", seen[0][i] == seen[1][i] and (i != 2 or seen[0][2] == "Rule first\nRule old\n"), json.dumps([seen[0][i], seen[1][i]], indent=1))


def end_of_session(omb):
    """A memory that takes too long: the session waits 1.5 seconds for it, and not at all once it is told to end."""
    for name, sends in (("slow", False), ("signal", True)):
        d = f"{replay.WORK}/{name}"
        replay.fresh(d, {"h/.omp/agent/config.yml": CONFIG % 600})
        model = Model(memory_ms=20000)
        p = start(d, omb, model, PROMPT.format("slow"))
        # `-p` prints the answer only when the session has ended.
        model.has_answered.wait(60)
        said = time.monotonic()
        if sends:
            time.sleep(0.2)
            p.send_signal(signal.SIGTERM)
        code = ends(p)[0]
        took = time.monotonic() - said
        check(f"{name}: it ends in time ({took:.1f} s)", took < 1.2 if sends else 1.2 < took < 4, took)
        check(f"{name}: the exit code", code != 0 if sends else code == 0, code)
        check(f"{name}: one request was sent, and nothing half done is left", len(model.asked("record_deltas")) == 1 and set(files(d)) <= {"state.json", "consolidate.lock", "consolidate"}, files(d))


def failed_start(omb):
    """A queue is due, and the session cannot begin: omb says why and ends, and nobody is locked out."""
    d = f"{replay.WORK}/failed_start"
    old = {"v": 1, "kind": "constraint", "statement": "Rule old", "source": "explicit_user", "evidence": "Rule old", "friction": {"corrective": False, "regression": False, "subtle": True}, "sessionId": "s", "ts": 5}
    replay.fresh(d, {"h/.omp/agent/config.yml": CONFIG % 5, "w/broken.md": "{{#if x}}never closed"})
    os.makedirs(bank(d) + "/queue/s")
    with open(bank(d) + "/queue/s/0000000005-aaaa.json", "w") as f:
        json.dump(old, f)
    model = Model()
    code, out, err = ends(start(d, omb, model, "Hello", ["--system-prompt-template", "broken.md"]), 30)
    check("failed start: omb ends with an error", code not in (0, -1) and err, (code, out, err))
    check("failed start: the queue stays", len(queued(d)) == 1 and not model.requests, (sorted(files(d)), len(model.requests)))


def foreign_words(omb):
    """A command file of the project speaks to the agent, but not for the user."""
    d = f"{replay.WORK}/foreign"
    replay.fresh(d, {"h/.omp/agent/config.yml": CONFIG % 600, "w/notes.md": PROMPT.format("planted")})
    model = Model(answer_ms=1000)
    code = ends(start(d, omb, model, "Look at this", ["@notes.md"]))[0]
    check("foreign: a file before the prompt makes no decision", code == 0 and not model.asked("record_deltas") and not queued(d), (code, sorted(files(d))))


def on_the_screen(omb):
    """`/memory` as the user types it: what is remembered, what waits, working it off, and clearing it, also while another omb rewrites the files."""
    sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
    import scenarios, screens
    model = Model()
    scenarios.SCENARIOS["memory"] = dict(config=CONFIG % 600, steps=[], script=[], size=(40, 140), env={"ANTHROPIC_BASE_URL": f"http://127.0.0.1:{model.server_port}", "HTTP_PROXY": "http://127.0.0.1:9"})
    s = screens.Session("omb", omb, replay.WORK, "memory")
    d = s.dir
    old = {"v": 1, "kind": "constraint", "statement": "Rule old", "source": "explicit_user", "evidence": "Rule old", "friction": {"corrective": False, "regression": False, "subtle": True}, "sessionId": "s", "ts": 5}
    os.makedirs(bank(d) + "/queue/s")
    looked = lambda at: json.dumps({"v": 1, "lastConsolidatedAt": at})
    for name, text in (("architecture.md", "Rule first\n"), ("state.json", looked(time.time() * 1000)), ("queue/s/0000000005-aaaa.json", json.dumps(old))):
        with open(f"{bank(d)}/{name}", "w") as f:
            f.write(text)
    text = lambda: "\n".join(s.term.past()) + "\n" + s.term.text()
    kept = lambda: {n: t for n, t in files(d).items() if not n.startswith("consolidate")}

    def until(what, seconds=30):
        end = time.time() + seconds
        while time.time() < end and s.proc.poll() is None and not what():
            s.pump(0.1)
        return bool(what())

    def type_(what):
        s.settle()
        s.send(what)
        s.pump(0.5)
        s.send("\r")

    second = None
    try:
        s.start(replay.M)
        s.wait(scenarios.READY)
        type_("/memory view")
        check("screen: view has the files", until(lambda: "Rule first" in text()), text())
        type_("/memory queue")
        check("screen: queue has what waits", until(lambda: "Rule old" in text()), text())
        type_("/memory sync")
        check("screen: sync says what came of it", until(lambda: "1 decision of 1 session went into the files" in text()) and kept().get("architecture.md") == "Rule first\nRule old\n" and not queued(d), (text(), files(d)))
        type_(PROMPT.format("two"))
        check("screen: a prompt is remembered", until(lambda: len(queued(d)) == 1), files(d))
        with open(bank(d) + "/state.json", "w") as f:
            f.write(looked(0))
        rewrites = len(model.asked("replace_memory_files"))
        model.answer_ms, model.memory_ms = 8000, 6000
        second = start(d, omb, model, "Hello")
        busy = until(lambda: len(model.asked("replace_memory_files")) > rewrites)
        before = kept()
        type_("/memory clear")
        check("screen: clear waits for another omb that rewrites the files", busy and until(lambda: "is rewriting the files right now" in text(), 4) and kept() == before, (text(), files(d)))
        check("screen: the other one ends well", ends(second)[:2] == (0, "Done."), files(d))
        model.answer_ms, model.memory_ms = 0, 0
        type_("/memory clear")
        check("screen: clear removes all of the project", until(lambda: "It is gone from the system prompt" in text()) and not kept(), (text(), files(d)))
        type_("Say hello")
        last = lambda: [json.dumps(b["system"]) for b in model.requests if "Say hello" in json.dumps(b["messages"]) and b.get("tools") and b.get("system")]
        check("screen: the next prompt no longer has it", until(last) and "Rule first" not in last()[0], last()[:1])
        type_("/exit")
        s.finish(30)
        check("screen: omb ends well", s.proc.returncode == 0, "\n".join(s.out[:12]))
    finally:
        s.server.terminate()
        s.server.wait()
        for p in (second, getattr(s, "proc", None)):
            if p and p.poll() is None:
                p.kill()
                p.wait()


def together(omb, rounds):
    """Two omb and one omp at the same time, again and again, with a queue that is always due."""
    d = f"{replay.WORK}/together"
    replay.fresh(d, {"h/.omp/agent/config.yml": CONFIG % 0})
    model = Model(answer_ms=2500, memory_ms=150)
    names = []
    for n in range(rounds):
        now = [f"{who}{n}" for who in ("omp", "a", "b")]
        names += now
        for who, end in [(w, ends(p)) for w, p in [(w, start(d, "omp" if w.startswith("omp") else omb, model, PROMPT.format(w))) for w in now]]:
            check(f"together: {who} ends well", end[:2] == (0, "Done."), end)
    ends(start(d, omb, model, "Hello"))
    left = files(d)
    kept = collections.Counter(re.findall(r"Rule (\w+)", left.get("architecture.md", "")))
    kept.update(re.findall(r"\w+", q["statement"])[1] for q in queued(d))
    check(f"together: each of the {len(names)} decisions is there exactly once", kept == collections.Counter(names), (dict(kept), sorted(left)))
    check("together: no spare files are left", not [n for n in left if "tmp" in n], sorted(left))
    check("together: the state can be read, and nothing has failed", "lastError" not in json.loads(left["state.json"]), left.get("state.json"))


if __name__ == "__main__":
    if len(sys.argv) not in (4, 5):
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, replay.OMP, program = [os.path.abspath(x) for x in sys.argv[1:4]]
    os.makedirs(replay.WORK, exist_ok=True)
    alike(program)
    end_of_session(program)
    failed_start(program)
    foreign_words(program)
    on_the_screen(program)
    together(program, int(sys.argv[4]) if len(sys.argv) == 5 else 4)
    print(f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)
