"""Works a day with a built omb and a scripted model: in the interactive mode and with `-p`, in one project and one home,
with few settings of its own. Everything that the model asks for must reach it as a result, everything that asks the
user must wait for an answer, and nothing may stay behind. Then the installed omp goes on with both sessions and must send
the same conversation as omb.

    python3 everyday.py <empty scratch directory> <omb program> <directory of the installed omp> [--with <part> ..]

The project has an `AGENTS.md`, a skill and an MCP server. On the screen: `read`, `edit`, `bash`, two cells of `eval`, a tool
of the server, `ask`, `todo`, an agent, the skill, `/compact`, `/tree`, and the session again with `-c`.

Parts that not every omb has yet:
    trust      omb asks before it starts the project's server, and `-p` leaves it out until then
    extension  the user has an extension with a tool and a command

Model, homes and network are those of `replay.py` and `screens.py`. It needs `python3` on PATH.
"""
import fcntl, json, os, re, shutil, signal, struct, sys, termios, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
PARTS = ("trust", "extension")
SERVER = os.path.normpath(replay.HERE + "/../../ca_mcp/fixtures/server.py")
FILES = {
    "w/AGENTS.md": "# Project\n\nThe door is blue.\n",
    "w/a.txt": "one\ntwo\nthree\n",
    "w/.omp/skills/deploy/SKILL.md": "---\nname: deploy\ndescription: Use it to deploy\n---\nRun make with care.\n",
    # Each start of the server adds a line.
    "w/.mcp.json": json.dumps({"mcpServers": {"helper": {"command": "sh", "args": ["-c", f'echo began >> "$HOME/../began.txt"; exec python3 "{SERVER}" legacy']}}}),
}
EXTENSION = """export default function (pi) {
	pi.registerTool({ name: "add_up", label: "Add up", description: "Adds two numbers", parameters: pi.zod.object({ a: pi.zod.number(), b: pi.zod.number() }),
		execute: async (_id, p) => ({ content: [{ type: "text", text: `the sum is ${p.a + p.b}` }] }) });
	pi.registerCommand("greet", { description: "Greets", handler: async (args, ctx) => ctx.ui.notify(`Greetings to ${args}`, "info") });
}
"""
# A whole day has more to say than this script, so /compact keeps less of the end than usual.
CONFIG = "tools:\n  approvalMode: write\ncompaction:\n  keepRecentTokens: 100\n"
SUMMARY = "The summary speaks of a blue door."
M = ["--model", "anthropic/claude-sonnet-4-5"]
F_OFD_SETLK = 37
failed, calls = [], []


def check(name, ok, seen=""):
    print("ok" if ok else "FAILED", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-3000:].replace("\n", "\n    "), flush=True)


def call(name, args):
    """An answer with one call. Its number tells its result from all others of the session."""
    calls.append(name)
    return replay.msg([("text", ["Working."]), ("tool", f"toolu_{len(calls):03d}", name, args)], "tool_use")


def agent(word, name):
    """The model starts an agent, rests, and speaks again when the agent has ended."""
    task = f"{name}: say what you see."
    step = call("task", {"context": "# Goal\nLook around.", "tasks": [{"name": name.capitalize(), "task": task}]})
    look = {**replay.slow(replay.said(f"{name} saw a door."), 2000), "when": [task, "!" + word, "!" + replay.JUDGE]}
    return [step, replay.said("Resting.")], [look]


def script(parts):
    """The answers to each prompt, by a word that only this prompt has. The rest is asked for beside the conversation."""
    import scenarios
    out, beside = [], []

    def prompt(word, *steps):
        for step in [*steps, replay.said(f"That was {word}.")]:
            out.append({**step, "when": [word, "!composer-prediction", "!<conversation>"]})

    edit = lambda old, new: {"input": f"@@:open a.txt\n@@:find\n{old}\n@@:rep\n{new}\n"}
    cell = lambda code, **more: call("eval", {"language": "py", "code": code, **more})
    prompt("READING", call("read", {"path": "a.txt"}))
    prompt("EDITING", call("edit", edit("two", "TWO")))
    prompt("RUNNING", call("bash", {"command": "echo ran > ran.txt; cat ran.txt"}))
    prompt("COUNTING", cell("kept = 41\nprint('kept it')", title="Keep a number"))
    prompt("COUNTED", cell("print(kept + 1)"))
    prompt("SERVING", call("mcp__helper_echo", {"text": "hi there"}))
    prompt("CHOOSING", call("ask", {"html": scenarios.FORM}))
    prompt("PLANNING", call("todo", {"op": "init", "list": [{"phase": "Work", "items": ["Paint the door", "Oil the lock"]}]}), call("todo", {"op": "done", "task": ["Paint the door", "Oil the lock"]}))
    steps, more = agent("SENDING", "ALPHA")
    prompt("SENDING", *steps)
    beside += more
    prompt("DEPLOYING")
    if "extension" in parts:
        prompt("ADDING", call("add_up", {"a": 2, "b": 5}))
    for word in ("SHRUNKEN", "FORWARD", "ASTRAY", "BACKWARD", "RESUMED"):
        prompt(word)
    prompt("PRINT-READING", call("read", {"path": "a.txt"}), call("edit", edit("three", "THREE")), call("bash", {"command": "tail -n1 a.txt"}))
    prompt("PRINT-COUNTING", cell("kept = 1"), cell("print('still', kept)"), call("mcp__helper_echo", {"text": "printed"}), call("todo", {"op": "init", "list": [{"phase": "Print", "items": ["Say it"]}]}), call("todo", {"op": "done", "task": "Say it"}))
    steps, more = agent("PRINT-SENDING", "BRAVO")
    prompt("PRINT-SENDING", *steps)
    beside += more
    prompt("UNASKED", call("mcp__helper_echo", {"text": "too early"}))
    prompt("PRINT-RESUMED")
    # Both programs go on with both sessions.
    for _ in range(4):
        prompt("LASTLY")
    return [*out, *beside, *replay.JUDGED, *replay.JUDGED, replay.said(SUMMARY)]


class Day:
    def __init__(self, work, omb, parts):
        import scenarios, screens
        files = {**FILES, **({"h/.omp/agent/extensions/everyday.ts": EXTENSION} if "extension" in parts else {})}
        scenarios.SCENARIOS["day"] = dict(config=CONFIG, files=files, script=script(parts), size=(45, 110), steps=[])
        self.s = screens.Session("omb", omb, work, "day")
        self.dir, self.home, self.parts, self.processes = self.s.dir, self.s.dir + "/h", parts, screens.processes

    # --- The screen ---

    def text(self): return self.s.term.text()

    def type(self, text):
        self.s.send(text)
        self.s.pump(0.5)
        self.s.send("\r")

    def until(self, what, seconds=60):
        end = time.time() + seconds
        while time.time() < end and self.s.proc.poll() is None:
            self.s.pump(0.1)
            if what():
                return True
        return bool(what())

    def say(self, prompt, word, asks=0, answer=None):
        """Sends a prompt, allows the calls that ask, and waits for the last answer to it. `answer`: does what the prompt waits for."""
        self.type(prompt)
        over = lambda: f"That was {word}." in self.text() and "Working…" not in self.text()
        asked = 0
        if answer:
            answer()
        while self.until(lambda: over() or "Allow tool" in self.text() or "Approve" in self.text(), 90) and not over():
            asked += 1
            self.s.settle()
            if asked > asks:
                self.s.send("\x1b")
                self.s.settle()
                break
            # The first choice is this call only, and nothing is chosen before.
            self.s.send("\x1b[B")
            self.s.pump(0.7)
            self.s.send("\r")
            self.until(lambda: "Approve" not in self.text(), 10)
        check(f"{word}: answered, {asks} question{'' if asks == 1 else 's'}", over() and asked == asks, f"{asked} questions\n{self.text()}")

    def start(self, args):
        self.s.start(args)

    def leave(self, seconds=30):
        """Waits for the end and closes the terminal. Nothing is killed: what goes on is for `clean_end`."""
        s, end = self.s, time.time() + seconds
        while s.proc.poll() is None and time.time() < end:
            s.pump(0.05)
        s.pump(0.3)
        code = s.proc.poll()
        if code is None:
            s.proc.kill()
            s.proc.wait()
        after = termios.tcgetattr(s.slave)
        same = after[:4] == s.before[:4] and after[6] == s.before[6]
        left = s.term.left_over()
        os.close(s.slave)
        os.close(s.master)
        return code, same and not left, re.sub(r"\x1b\[[0-9;?]*[a-zA-Z]", "", s.raw.decode(errors="replace"))

    def ends(self, name, seconds=30):
        code, terminal, out = self.leave(seconds)
        check(f"{name}: ends with status 0 and leaves the terminal as it was", code == 0 and terminal, (code, terminal, out))
        return out

    # --- What the model was sent ---

    def requests(self):
        with open(self.dir + "/log.jsonl") as f:
            bodies = [json.loads(line)["body"] for line in f]
        return [b for b in bodies if isinstance(b, dict) and "messages" in b]

    def asked_with(self, word):
        """The first request of the conversation after this prompt."""
        for b in self.requests():
            text = json.dumps(b["messages"])
            if word in text and "<conversation>" not in text and replay.JUDGE not in text:
                return b
        return {"messages": []}

    def results(self):
        """The text of each result, by the number of its call."""
        out = {}
        for b in self.requests():
            for m in b["messages"]:
                for x in m["content"] if isinstance(m["content"], list) else []:
                    if x.get("type") == "tool_result":
                        out[x["tool_use_id"]] = (bool(x.get("is_error")), text_of(x["content"]))
        return out

    def began(self):
        path = self.dir + "/began.txt"
        return len(open(path).readlines()) if os.path.exists(path) else 0

    def file(self, name):
        path = f"{self.dir}/w/{name}"
        return open(path).read() if os.path.exists(path) else None


def text_of(content):
    return content if isinstance(content, str) else "".join(x.get("text", "") for x in content or [])


def number(name, nth=1):
    """The number of the nth call of this tool in the script."""
    return f"toolu_{[i for i, n in enumerate(calls) if n == name][nth - 1] + 1:03d}"


def said(day, what, name, nth, *want):
    failed_call, text = day.results().get(number(name, nth), (True, "no result"))
    check(what, not failed_call and all(w in text for w in want), text)


def before_the_yes(day):
    day.start(["-p", "--yolo", *M, "UNASKED"])
    out = day.ends("-p before the yes")
    check("without a yes `-p` starts no server of the project, and says so", day.began() == 0 and "helper" in out and "not allowed" in out, (day.began(), out))


def on_screen(day):
    import scenarios
    s = day.s
    day.start(M)
    s.wait(scenarios.READY)
    if "trust" in day.parts:
        check("omb asks before it starts the project's server", day.until(lambda: "wants to start" in day.text(), 20) and day.began() == 0, day.text())
        s.settle(1)
        s.send("\x1b[B")
        s.pump(0.5)
        s.send("\r")
        # More than once: a `legacy` server is started again to find out what it speaks, in omp too.
        check("the server starts after the yes", day.until(lambda: day.began() > 0, 20), day.text())
    s.settle(1.5)
    day.say("READING, please", "READING")
    said(day, "read", "read", 1, "two")
    first = day.asked_with("READING")
    system = text_of(first.get("system", ""))
    check("the model knows AGENTS.md and the skill", "The door is blue." in system and "deploy" in system, system)
    day.say("EDITING, please", "EDITING")
    check("edit", day.file("a.txt") == "one\nTWO\nthree\n", day.file("a.txt"))
    day.say("RUNNING, please", "RUNNING", 1)
    said(day, "bash", "bash", 1, "ran")
    day.say("COUNTING, please", "COUNTING", 1)
    said(day, "eval", "eval", 1, "kept it")
    day.say("COUNTED, please", "COUNTED", 1)
    said(day, "the next cell has the state of the one before", "eval", 2, "42")
    # Tools of servers count as writing, in omp too, and the mode `write` does not ask about that.
    day.say("SERVING, please", "SERVING")
    said(day, "the tool of the project's server", "mcp__helper_echo", 1, "hi there")

    def fill():
        check("the form is on the screen", day.until(lambda: "Session store" in day.text(), 30), day.text())
        s.settle(1)
        for keys in ("\t", "\x1b[B", " ", "\x1b[13;5u"):
            s.send(keys)
            s.pump(0.6)

    day.say("CHOOSING, please", "CHOOSING", 0, fill)
    said(day, "ask", "ask", 1, "redis")
    day.say("PLANNING, please", "PLANNING")
    said(day, "todo", "todo", 1, "Paint the door")
    day.say("SENDING, please", "SENDING", 1)
    check("the agent's report wakes the model", "ALPHA saw a door." in json.dumps(day.requests()[-1]["messages"]), day.requests()[-1]["messages"][-2:])
    day.say("/skill:deploy DEPLOYING", "DEPLOYING")
    check("the skill reaches the model when the user calls it", "Run make with care." in json.dumps(day.asked_with("DEPLOYING")["messages"]))
    if "extension" in day.parts:
        day.say("ADDING, please", "ADDING", 1)
        said(day, "the tool of the extension", "add_up", 1, "the sum is 7")
        # Nothing else may wake the session: all requests are answered, and no turn follows.
        greeted = True
        for name, rest in (("everyone", 6), ("nobody", 3)):
            s.settle(1)
            s.pump(rest)
            before = len(day.requests())
            day.type(f"/greet {name}")
            greeted = greeted and day.until(lambda: f"Greetings to {name}" in day.text(), 3)
            check(f"the command of the extension runs while the agent rests, for {name}", greeted and len(day.requests()) == before, day.text())
            if not greeted:
                break
        if not greeted:
            # The command still stands in the prompt.
            s.send("\x03")
            s.pump(0.5)

    day.type("/compact")
    s.pump(1)
    s.settle(1.5, 60)
    day.say("SHRUNKEN, please", "SHRUNKEN")
    sent = json.dumps(day.asked_with("SHRUNKEN")["messages"])
    check("/compact: the summary stands for the beginning", SUMMARY in sent and number("read") not in sent and "READING, please" not in sent, sent)

    day.say("FORWARD, please", "FORWARD")
    day.say("ASTRAY, please", "ASTRAY")
    day.type("/tree")
    s.pump(1.5)
    # From the last answer over its prompt to the answer before.
    for keys in ("\x1b[A", "\x1b[A"):
        s.send(keys)
        s.pump(0.5)
    s.send("\r")
    s.pump(1.5)
    s.send("\r")
    s.settle(1.5)
    day.say("BACKWARD, please", "BACKWARD")
    sent = json.dumps(day.asked_with("BACKWARD")["messages"])
    check("/tree: the conversation goes on from the place that was chosen", "That was FORWARD." in sent and "ASTRAY" not in sent, sent)
    day.type("/exit")
    day.ends("the interactive session")


def again(day):
    import scenarios
    s = day.s
    day.start([*M, "-c"])
    s.wait(scenarios.READY)
    check("-c brings the conversation back", day.until(lambda: "That was BACKWARD." in day.text(), 30), day.text())
    if "trust" in day.parts:
        s.settle(2)
        check("a server that is allowed is not asked about again", "wants to start" not in day.text(), day.text())
    s.settle(1)
    day.say("RESUMED, please", "RESUMED")
    sent = json.dumps(day.asked_with("RESUMED")["messages"])
    check("-c: the model gets the conversation from the file", SUMMARY in sent and "That was BACKWARD." in sent and "ASTRAY" not in sent, sent)
    day.type("/exit")
    day.ends("the session that went on")


def printed(day):
    day.start(["-p", "--yolo", *M, "PRINT-READING, please", "PRINT-COUNTING, please", "PRINT-SENDING, please"])
    out = day.ends("-p", 120)
    check("-p prints the last answer", "That was PRINT-SENDING." in out, out)
    check("-p: edit", day.file("a.txt") == "one\nTWO\nTHREE\n", day.file("a.txt"))
    said(day, "-p: read", "read", 2, "TWO")
    said(day, "-p: bash", "bash", 2, "THREE")
    said(day, "-p: the next cell has the state of the one before", "eval", 4, "still 1")
    said(day, "-p: the tool of the project's server", "mcp__helper_echo", 2, "printed")
    said(day, "-p: todo", "todo", 3, "Say it")
    check("-p waits for the agent", "BRAVO saw a door." in json.dumps(day.asked_with("BRAVO saw a door.")["messages"]))
    day.start(["-p", "--yolo", *M, "-c", "PRINT-RESUMED, please"])
    day.ends("-p -c")
    sent = json.dumps(day.asked_with("PRINT-RESUMED")["messages"])
    check("-p -c goes on with the last session", "That was PRINT-SENDING." in sent and "That was RESUMED." not in sent, sent)


def is_locked(path):
    """Whether somebody holds a lock on it, of either kind."""
    with open(path, "rb") as f:
        try:
            fcntl.fcntl(f, F_OFD_SETLK, struct.pack("hhqqi4x", fcntl.F_RDLCK, 0, 0, 0, 0))
            fcntl.flock(f, fcntl.LOCK_SH | fcntl.LOCK_NB)
        except OSError:
            return True
    return False


def clean_end(day):
    """omb's daemon may hold a shared server for a while after the last session."""
    mark, began = "HOME=" + day.home, time.time()
    while (left := day.processes(mark)) and time.time() - began < 120:
        time.sleep(0.5)
    check("no process goes on", not left, left)
    print(f"   the last one ended after {time.time() - began:.0f} s", flush=True)
    # One folder for all sessions of the user stays, as in omp, and must be empty.
    temporary = [os.path.relpath(os.path.join(root, n), day.dir + "/tmp") for root, dirs, names in os.walk(day.dir + "/tmp") for n in dirs + names]
    check("no temporary file is left", all(re.fullmatch(r"omp-shell-snapshots-\d+", n) for n in temporary), temporary)
    held, half = [], []
    for root, dirs, names in os.walk(day.dir):
        half += [os.path.join(root, n) for n in dirs if n.endswith(".lock")]
        for n in names:
            path = os.path.join(root, n)
            if not os.path.isfile(path):
                continue
            if is_locked(path):
                held.append(path)
            # A database that was closed has no log, a file that was saved no copy, and a move that was finished no mark.
            if n.endswith((".recovery", "-journal", ".tmp")) or n.endswith("-wal") and os.path.getsize(path) > 0:
                half.append(path)
    check("no lock is held", not held, held)
    check("no lock, log or copy of an unfinished write is left", not half, half)


def conversation(body):
    """What was said and done, without what each program adds for the model."""
    out = []
    for m in body["messages"]:
        for x in [{"type": "text", "text": m["content"]}] if isinstance(m["content"], str) else m["content"]:
            if x["type"] == "text":
                out += [f"{m['role']}: {line}" for line in x["text"].split("\n") if re.search(r"[A-Z]{6,}|summary speaks|saw a door", line)]
            elif x["type"] == "tool_use":
                out.append(f"call {x['id']} {x['name']} {json.dumps(x['input'], sort_keys=True)}")
            elif x["type"] == "tool_result":
                out.append(f"result {x['tool_use_id']} {bool(x.get('is_error'))} {text_of(x['content'])}")
    return out


def read_by_omp(day, installed):
    """Both programs go on with each session, from the same files."""
    import screens
    kept, own = day.dir + "/h.kept", day.s.command
    os.rename(day.home, kept)
    # omp's daemon would outlive the run.
    os.rename(day.dir + "/w/.mcp.json", day.dir + "/mcp.json")
    files = [os.path.relpath(p, kept) for p in sorted_sessions(kept)]
    check("each session is one file", len(files) == 2 + ("trust" in day.parts), files)
    omp = ["bun", "--no-install", installed + "/node_modules/@oh-my-pi/pi-coding-agent/src/cli.ts"]
    for file in files[-2:]:
        sent = {}
        for name, command in (("omb", own), ("omp", omp)):
            shutil.copytree(kept, day.home, symlinks=True)
            shutil.rmtree(day.home + "/.omp/agent/extensions", ignore_errors=True)
            day.s.command, before = command, len(day.requests())
            day.start(["-p", *M, "--resume", os.path.join(day.home, file), "LASTLY, please"])
            code, _, out = day.leave(120)
            asked = [b for b in day.requests()[before:] if "LASTLY" in json.dumps(b["messages"])]
            check(f"{name} goes on with {os.path.basename(file)[:19]}", code == 0 and "That was LASTLY." in out and asked, (code, out))
            sent[name] = conversation(asked[0]) if asked else []
            replay.left_of(day.home)
            shutil.rmtree(day.home)
        import difflib
        check("both send the same conversation", len(sent["omb"]) > 3 and sent["omb"] == sent["omp"], "\n".join(difflib.unified_diff(sent["omp"], sent["omb"], "omp", "omb", lineterm="", n=1)))
    os.rename(kept, day.home)
    os.rename(day.dir + "/mcp.json", day.dir + "/w/.mcp.json")


def sorted_sessions(home):
    """The files of the sessions at the top, the oldest first."""
    found = []
    for root, _, names in os.walk(home + "/.omp/agent/sessions"):
        found += [os.path.join(root, n) for n in names if n.endswith(".jsonl") and "That was" in open(os.path.join(root, n)).read()]
    return sorted(found, key=os.path.basename)


def main():
    args = sys.argv[1:]
    parts = []
    while "--with" in args:
        at = args.index("--with")
        parts += args[at + 1:at + 2]
        del args[at:at + 2]
    if len(args) != 3 or any(p not in PARTS for p in parts):
        raise SystemExit(__doc__)
    replay.enclose()
    work, omb, installed = (os.path.realpath(a) for a in args)
    if os.path.isdir(work) and os.listdir(work):
        raise SystemExit("the scratch directory must be empty")
    day = Day(work, omb, parts)
    try:
        if "trust" in parts:
            before_the_yes(day)
        on_screen(day)
        again(day)
        printed(day)
        clean_end(day)
        read_by_omp(day, installed)
    finally:
        day.s.server.terminate()
        day.s.server.wait()
        replay.left_of(day.home)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
