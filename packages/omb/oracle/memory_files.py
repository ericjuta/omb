"""What omp and omb write down of earlier sessions (`memory.backend: local`), and what the next session gets of it.

    python3 memory_files.py <empty scratch directory> <directory of the installed omp> <omb program>

The model is played on 127.0.0.1. It gives the same notes to both programs. The earlier session is one of omp in both cases.
"""
import glob, json, os, re, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
import scenarios, screens
from memory import check, failed
from memory_writes import Answers, Model, ends, plain, start

CONFIG = "memory:\n  backend: local\nmemories:\n  minRolloutIdleHours: 0\n"
SAID = "We always deploy the billing service with the blue script."
KEY = "ghp_" + "a1B2" * 9
SUMMARY = "Deploy the billing service with the blue script."
FOUND = {"rollout_summary": "Talked about deploying.", "rollout_slug": "deploy-billing", "raw_memory": "- billing: blue script"}
WRITTEN = {"memory_md": "# Billing\nThe blue script.", "memory_summary": SUMMARY, "skills": [{"name": "deploy-billing", "content": "---\nname: deploy-billing\n---\nRun blue.sh", "scripts": [], "templates": [], "examples": []}]}
FIRST, SECOND = "Memory-stage-one", "memory-stage-two"


class Notes(Answers):
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        with self.server.lock:
            self.server.requests.append(body)
        said = json.dumps(FOUND) if FIRST in system(body) else json.dumps(WRITTEN) if SECOND in system(body) else "Done."
        try:
            self.send_response(200)
            self.send_header("content-type", "text/event-stream")
            self.end_headers()
            for e in replay.msg([("text", [said])])["events"]:
                self.wfile.write(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n".encode())
        except OSError:
            pass


def system(body):
    return "\n".join(b["text"] for b in body.get("system") or [])


def about(model, stage):
    return [b for b in list(model.requests) if stage in system(b)]


def new_model():
    model = Model()
    model.RequestHandlerClass = Notes
    return model


def timeless(text):
    """Without times, and without what omp has measured in the earlier session, which is another one for each program."""
    text = re.sub(r'(\\*"(?:duration|ttft)\\*":)[\d.]+', r"\1<ms>", text)
    text = re.sub(r'(\\*"responseId\\*":\\*")\w+', r"\1<id>", text)
    return re.sub(r"\b1[78]\d{8}\b", "<s>", text)


def files(d):
    out = {}
    for root in glob.glob(d + "/h/.omp/agent/memories/*"):
        for path in glob.glob(root + "/**/*", recursive=True, include_hidden=True):
            if os.path.isfile(path):
                with open(path) as f:
                    out[replay.norm(os.path.relpath(path, root), d)] = timeless(replay.norm(f.read(), d))
    return out


class Screen:
    """A program on a terminal, in a project with one earlier session of omp."""

    def __init__(self, program, given, name, said):
        self.model = new_model()
        scenarios.SCENARIOS[name] = dict(config=CONFIG, steps=[], script=[], size=(40, 140), env={"ANTHROPIC_BASE_URL": f"http://127.0.0.1:{self.model.server_port}", "HTTP_PROXY": "http://127.0.0.1:9"})
        self.s = screens.Session(program, given, replay.WORK, name)
        self.d = self.s.dir
        end = ends(start(self.d, "omp", self.model, said))
        check(f"{name}: {program}: the earlier session ends well", end[:2] == (0, "Done."), end)
        self.model.requests.clear()
        self.s.start(replay.M)
        self.s.wait(scenarios.READY)

    def until(self, what, seconds=30):
        end = time.time() + seconds
        while time.time() < end and self.s.proc.poll() is None and not what():
            self.s.pump(0.1)
        return bool(what())

    def type(self, text):
        self.s.settle()
        self.s.send(text)
        self.s.pump(0.5)
        self.s.send("\r")

    def text(self):
        return "\n".join(self.s.term.past()) + "\n" + self.s.term.text()

    def close(self):
        if self.s.proc.poll() is None:
            self.type("/exit")
            self.s.finish(30)
        self.s.server.terminate()
        self.s.server.wait()
        if self.s.proc.poll() is None:
            self.s.proc.kill()
            self.s.proc.wait()


def next_prompt(d, program):
    """The system prompt of a new session, and what it asked about the memory."""
    model = new_model()
    end = ends(start(d, program, model, "Hello"))
    own = [b for b in model.requests if FIRST not in system(b) and SECOND not in system(b)]
    return end, system(own[0]) if own else "", about(model, FIRST) + about(model, SECOND)


def block(text):
    """The part about the memory: from its heading to the next one."""
    at = text.find("# Memory Guidance")
    return text[at:text.index(SUMMARY) + len(SUMMARY)] if at >= 0 and SUMMARY in text else None


def alike(omb):
    seen = []
    for program, given in (("omp", replay.OMP), ("omb", omb)):
        p = Screen(program, given, "files", SAID)
        try:
            wrote = p.until(lambda: "memory_summary.md" in files(p.d) and any("deploy-billing" in n and n.startswith("skills/") for n in files(p.d)))
            check(f"{program} looks through the earlier session and writes the files", wrote, (files(p.d), len(p.model.requests)))
        finally:
            p.close()
        seen.append((*[json.loads(timeless(json.dumps([plain(p.d, b) for b in about(p.model, stage)]))) for stage in (FIRST, SECOND)], files(p.d), p.d))
    for i, what in enumerate(("question about the session", "question about the project", "files")):
        check(f"the same {what}", seen[0][i] == seen[1][i] and seen[0][i], json.dumps([seen[0][i], seen[1][i]], indent=1))
    for writer, reader in ((seen[0][3], omb), (seen[1][3], "omp")):
        blocks = [block(replay.norm(next_prompt(writer, r)[1], writer)) for r in ("omp", omb)]
        check(f"{reader} reads what the other has written, as the other does", blocks[0] == blocks[1] and blocks[0], json.dumps(blocks, indent=1))
    end, _, asked = next_prompt(seen[1][3], omb)
    check("omb -p asks nothing about earlier sessions", end[0] == 0 and not asked, (end, asked))


def on_the_screen(omb):
    p = Screen("omb", omb, "cleared", f"{SAID} The key is {KEY}.")
    try:
        check("a key in the earlier session is not sent", p.until(lambda: about(p.model, SECOND)) and SAID in json.dumps(about(p.model, FIRST)) and KEY not in json.dumps(p.model.requests), about(p.model, FIRST))
        p.until(lambda: "memory_summary.md" in files(p.d))
        p.type("Say hello")
        own = lambda word: [system(b) for b in list(p.model.requests) if word in json.dumps(b["messages"]) and b.get("tools")]
        check("the first prompt has the summary", p.until(lambda: own("Say hello")) and SUMMARY in own("Say hello")[0], own("Say hello")[:1])
        p.type("/memory view")
        check("/memory view shows it", p.until(lambda: "blue script" in p.text()), p.text())
        p.type("/memory clear")
        check("/memory clear removes the files", p.until(lambda: "It is gone from the system prompt" in p.text()) and not files(p.d), (p.text(), files(p.d)))
        p.type("Say goodbye")
        check("the next prompt no longer has it", p.until(lambda: own("Say goodbye")) and SUMMARY not in own("Say goodbye")[0], own("Say goodbye")[:1])
    finally:
        p.close()
    model = new_model()
    end = ends(start(p.d, omb, model, "And again", ["-c"]))
    check("nor has it when the session goes on", end[0] == 0 and model.requests and not any(SUMMARY in system(b) for b in model.requests), end)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, replay.OMP, OMB = [os.path.abspath(x) for x in sys.argv[1:]]
    os.makedirs(replay.WORK, exist_ok=True)
    alike(OMB)
    on_the_screen(OMB)
    print(f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)
