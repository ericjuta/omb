"""Uses `eval` from start to end with a scripted model: a session that prints runs cells of every kind, one without
`--yolo` is refused, and in the interactive mode a cell is allowed on the screen, stopped with Escape, and its state is
still there for the next one. With omb alone: an agent has a Python of its own, a pool of two agents takes three items, two sessions run side by side, only `agent()` may name a model where the user says so, a cell asks a
model, starts an agent, names the model of one, waits for a pool and commits, an agent works in a copy of the repository, a long cell goes to the background and asks from there, and nothing of a Python is left when omb is killed.
It takes about three minutes.

    python3 eval_cells.py <empty scratch directory> <omb program>
    python3 eval_cells.py <empty scratch directory> --omp <directory of the installed omp>

With `--omp` it plays the same against omp, which shows that the checks are right. It needs `python3` and `bun` on PATH.
"""
import json, os, signal, subprocess, sys, threading, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
# The runner looks for open figures in `matplotlib.pyplot`. This has what it asks for, so that no library is needed.
PYPLOT = f"""import base64
class Figure:
    def savefig(self, to, **_): to.write(base64.b64decode("{PNG}"))
_open = {{}}
def plot(*_): _open[1] = Figure()
def get_fignums(): return list(_open)
def figure(n): return _open[n]
def close(f): _open.clear()
"""
FILES = {"w/notes.txt": "a note\n", "w/more.py": "loaded = 7\n", "w/matplotlib/__init__.py": "", "w/matplotlib/pyplot.py": PYPLOT}
IMAGE = "<image>"
# The arguments of a cell, or `WAIT` for a call of `wait`, and texts that its result has. One that begins with `!` must not be in it.
WAIT = {}
CELLS = [
    ({"code": "x = 41\nprint('set')"}, ["set"]),
    ({"code": "x + 1"}, ["42"]),
    ({"code": "raise ValueError('bad')"}, ["ValueError: bad"]),
    ({"code": "print(read('notes.txt'))"}, ["a note"]),
    ({"code": "write('made.txt', 'made')\nprint(open('made.txt').read())"}, ["made"]),
    ({"code": "print(sh('echo from sh'))"}, ["from sh"]),
    ({"code": "print(await tool.read({'path': 'notes.txt'}))"}, ["a note"]),
    ({"code": "%load more.py"}, ["!Error"]),
    ({"code": "print(loaded + x)"}, ["48"]),
    ({"code": "import matplotlib.pyplot as plt\nplt.plot([1, 2])"}, [IMAGE]),
    # Its time is up after its call has ended: `wait` has the result.
    ({"code": "import time\ntime.sleep(60)", "timeout": 1}, ["backgrounded as"]),
    (WAIT, ["timed out"]),
    ({"code": "print(x)"}, ["41"]),
    ({"language": "js", "code": "const x = 'of JavaScript'; print('set')"}, ["set"]),
    ({"language": "js", "code": "print(x, (await tool.read({ path: 'notes.txt' })).text.trim(), (await sh`echo ${'from sh'}`).trim())"}, ["of JavaScript", "a note", "from sh"]),
    ({"language": "js", "code": "null.nothing"}, ["TypeError"]),
    ({"language": "js", "code": "while (true) {}", "timeout": 1}, ["backgrounded as"]),
    (WAIT, ["timed out"]),
    ({"language": "js", "code": "Bun.spawn(['sleep', '3000'], { detached: true }); print(typeof x)"}, ["undefined"]),
    ({"code": "import subprocess\n_ = subprocess.Popen(['sleep', '3000'], start_new_session=True)\nprint('x' in globals())", "reset": True}, ["False"]),
]
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAILED", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", repr(seen)[:1500], flush=True)


def cell(args):
    return replay.tool(("eval", {"language": "py", **args}))


def results(requests):
    """The text of every tool result of the conversation, with a word for a picture."""
    long = max(requests, key=lambda r: len(r["body"].get("messages", [])), default={"body": {"messages": []}})
    out = []
    for m in long["body"]["messages"]:
        for b in m["content"] if isinstance(m["content"], list) else []:
            if b.get("type") == "tool_result":
                parts = b["content"] if isinstance(b["content"], list) else [{"type": "text", "text": b["content"]}]
                out.append("".join(p["text"] if p["type"] == "text" else IMAGE for p in parts))
    return out


def printed(work, program):
    script = [cell(args) if args else replay.tool(("wait", {})) for args, _ in CELLS] + [replay.done]
    r = replay.run(work + "/printed", program, script, ["-p", *replay.M, "--tools", "read,write,bash,eval,wait", "--yolo", "Go"], FILES)
    check("the session ends well", r["code"] == 0, (r["code"], r["err"]))
    got = results(r["requests"])
    check("every cell has a result", len(got) == len(CELLS), got)
    for (args, want), text in zip(CELLS, got):
        check(args["code"].split("\n")[-1] if args else "wait", all((w[1:] not in text) if w.startswith("!") else (w in text) for w in want), text)
    if program != "omp":
        # omp does not end what has left the group of the kernel.
        check("nothing goes on after the session", r["left"] == [], r["left"])
        r = replay.run(work + "/refused", program, [cell({"code": "open('ran', 'w')"}), replay.done], ["-p", *replay.M, "--tools", "eval", "Go"], {**FILES, "h/.omp/agent/config.yml": "tools:\n  approvalMode: always-ask\n"})
        check("nobody allows a cell without a screen", "requires approval" in "".join(results(r["requests"])) and not os.path.exists(work + "/refused/w/ran"), results(r["requests"]))


def texts_of(requests, who):
    """Results of the conversation that begins with `who`."""
    return results([r for r in requests if who in json.dumps(r["body"].get("messages", [])[:1])])


def with_agent(work, program):
    """The session and its agent each set `x`, while the other has its own."""
    alpha = {"name": "Alpha", "task": "ALPHA: say what you see."}
    script = [cell({"code": "x = 'of the session'"}), replay.tool(("task", {"context": "Look around.", "tasks": [alpha]})), replay.tool(("wait", {})), cell({"code": "print(x)"}), replay.done,
        replay.to("ALPHA:", cell({"code": "print('x' in globals())\nx = 'of the agent'"})), replay.to("ALPHA:", cell({"code": "print(x)"}), "tool_result"), replay.to("ALPHA:", replay.said("Seen."), "tool_result")] + replay.JUDGED
    r = replay.run(work + "/agent", program, script, ["-p", *replay.M, "--tools", "eval,task,wait", "--yolo", "START"], FILES)
    own, agents = texts_of(r["requests"], "START"), texts_of(r["requests"], "ALPHA:")
    check("a session with an agent ends well", r["code"] == 0, (r["code"], r["err"]))
    check("an agent has a Python of its own", len(agents) == 2 and "False" in agents[0] and "of the agent" in agents[1], agents)
    check("the state of the session is untouched", bool(own) and "of the session" in own[-1], own)
    check("no Python of the two is left", r["left"] == [], r["left"])

def fills_a_pool(work, program):
    """Two agents for three items: the third is a second turn of the agent that took the first."""
    script = [cell({"code": "p = workpool(name='Jobs', context='Look around.')\nprint(p.push('ALPHA: one', 'BETA: two', 'GAMMA: three'))"}), replay.tool(("wait", {})), cell({"code": "print(p.status()['items'], p.status()['closed'])"}), replay.done]
    for who, hidden in (("ALPHA:", ["!GAMMA:"]), ("BETA:", []), ("GAMMA:", [])):
        script.append(replay.to(who, replay.tool(("yield", {"key": 1, "data": f"saw {who.lower()[:-1]}"})), *hidden))
    r = replay.run(work + "/pool", program, script + replay.JUDGED, ["-p", *replay.M, "--tools", "eval,task,wait", "--yolo", "START"], {**FILES, "h/.omp/agent/config.yml": "task:\n  maxConcurrency: 2\n"})
    own = texts_of(r["requests"], "START")
    check("a session with a pool ends well", r["code"] == 0 and len(own) == 3 and "['Jobs#1', 'Jobs#2', 'Jobs#3']" in own[0], (r["code"], own, r["err"]))
    check("the results of all items come as one", len(own) == 3 and "Pool `Jobs` completed (3 item(s), 3 batch(es))." in own[1] and all(f"saw {w}" in own[1] for w in ("alpha", "beta", "gamma")), own)
    check("the pool is closed after its last item", len(own) == 3 and "'completed': 3" in own[2] and "True" in own[2], own)
    # The agent of the third item remembers the first.
    last = [json.dumps(q["body"].get("messages", [])) for q in r["requests"]]
    check("an agent takes one batch after the other", any("GAMMA:" in m and "saw alpha" in m and "START" not in m for m in last), last[-3:])
def side_by_side(work, program):
    """Each session writes its number and waits for that of the other, so that both cells run at the same time."""
    done = {}

    def play(n):
        meet = f"import os, time\nopen('{work}/meet{n}', 'w').close()\nfor _ in range(600):\n    if os.path.exists('{work}/meet{3 - n}'): break\n    time.sleep(0.1)\nmine = {n}\nprint('met', os.path.exists('{work}/meet{3 - n}'))"
        done[n] = replay.run(f"{work}/side{n}", program, [cell({"code": meet, "timeout": 90}), cell({"code": "print('mine is', mine)"}), replay.done], ["-p", *replay.M, "--tools", "eval", "--yolo", "Go"], FILES)

    threads = [threading.Thread(target=play, args=(n,)) for n in (1, 2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    for n in (1, 2):
        got = results(done[n]["requests"])
        check(f"session {n} of two has its own state", done[n]["code"] == 0 and len(got) == 2 and "met True" in got[0] and f"mine is {n}" in got[1], (got, done[n]["err"]))


def names_models(work, program):
    """Who may give an agent a model: `task.perCallModel` tells `agent()` in a cell from the tool `task`, whoever calls it, and a
    project cannot allow what the user forbids."""
    other = "anthropic/claude-haiku-4-5"
    code = f"""try:
    print('agent said', agent('ALPHA: say what you see.', label='Alpha', model='{other}').wait())
except Exception as e:
    print('agent refused:', e)
print('task said', await tool.task(context='Look around.', tasks=[dict(name='Beta', task='BETA: say what you see.', model='{other}')]))"""
    gamma = {"name": "Gamma", "task": "GAMMA: say what you see.", "model": other}
    for name, mine, theirs in (("eval", "eval", None), ("off", "off", None), ("off, and the project says on", "off", "on")):
        script = [cell({"code": code}), replay.tool(("task", {"context": "Look around.", "tasks": [gamma]})), replay.done, *[replay.to(who, replay.said("Seen.")) for who in ("ALPHA:", "BETA:", "GAMMA:")]] + replay.JUDGED
        files = {**FILES, "h/.omp/agent/config.yml": f"task:\n  perCallModel: '{mine}'\nmodelRoles:\n  smol: {other}\n"}
        if theirs:
            files["w/.omp/config.yml"] = f"task:\n  perCallModel: '{theirs}'\n"
        r = replay.run(f"{work}/named_{mine}_{theirs}", program, script, ["-p", *replay.M, "--tools", "eval,task,wait", "--yolo", "START"], files)
        own = texts_of(r["requests"], "START")
        asked = {who: [q["body"].get("model") for q in r["requests"] if "START" not in json.dumps(q["body"]) and replay.JUDGE not in json.dumps(q["body"]) and who in json.dumps(q["body"].get("messages", []))] for who in ("ALPHA:", "BETA:", "GAMMA:")}
        check(f"perCallModel {name}: the session ends well", r["code"] == 0 and len(own) == 2, (r["code"], own, r["err"]))
        if mine == "eval":
            check(f"perCallModel {name}: agent() in a cell runs with the model it names", bool(own) and "agent said" in own[0] and bool(asked["ALPHA:"]) and all("haiku" in m for m in asked["ALPHA:"]), (own, asked))
        else:
            check(f"perCallModel {name}: agent() in a cell is refused", bool(own) and "agent refused:" in own[0] and f"task.perCallModel: {mine}" in own[0].split("task said")[0] and not asked["ALPHA:"], (own, asked))
        check(f"perCallModel {name}: the tool task in a cell is refused", bool(own) and "task said" in own[0] and f"task calls (task.perCallModel: {mine}" in own[0].split("task said")[1] and not asked["BETA:"], (own, asked))
        check(f"perCallModel {name}: a task of the model is refused", len(own) > 1 and f"task.perCallModel: {mine}" in own[1] and not asked["GAMMA:"], (own, asked))


def asks_models(work, program):
    """The answers to `completion()` come from the scripted model too, by the prompt they are for."""
    alpha = "ALPHA: say what you see."
    script = [cell({"code": "a, b = completion('ONE?'), completion('TWO?', system='Be short.')\nprint(wait([a, b]))"}), cell({"code": f"print(agent('{alpha}', label='Alpha').wait())"}), replay.done,
        {**replay.said("first"), "when": ["ONE?", "!START"]}, {**replay.said("second"), "when": ["TWO?", "!START"]}, replay.to("ALPHA:", replay.said("Seen."))] + replay.JUDGED
    r = replay.run(work + "/models", program, script, ["-p", *replay.M, "--tools", "eval,task,wait", "--yolo", "START"], FILES)
    got = texts_of(r["requests"], "START")
    check("a cell gets the answers of a model, and says what it asked", len(got) >= 1 and "['first', 'second']" in got[0] and "2 model requests, $" in got[0], (got, r["err"]))
    check("a cell gets the answer of an agent", len(got) >= 2 and "Seen." in got[1], got)
    spent = [json.loads(line) for text in r["sessions"] for line in text.splitlines() if '"model_usage"' in line]
    check("the file has what the cell spent", len([e for e in spent if e.get("purpose") == "completion"]) == 2, spent)


def follows_the_documents(work, program):
    """What `help://eval/agents` promises: `agent(model=)` with "Eval only", which `tool.task()` does not get, and a cell that waits for a pool."""
    model = "anthropic/claude-haiku-4-5"
    script = [replay.tool(("read", {"path": "help://eval/agents"})),
        cell({"code": f"print(agent('ALPHA: say what you see.', model='{model}').wait())"}),
        cell({"code": f"try: print(await tool.task({{'context': 'Look around.', 'tasks': [{{'name': 'Beta', 'task': 'BETA: no.', 'model': '{model}'}}]}}))\nexcept Exception as e: print(e)"}),
        cell({"code": "p = workpool(name='issue#42')\nids = p.push('GAMMA: one')\ntry: wait(ids)\nexcept RuntimeError as e: print(e)\nprint(wait(p.name)[0])"}), replay.done,
        replay.to("ALPHA:", replay.said("Seen.")), replay.to("GAMMA:", replay.tool(("yield", {"key": 1, "data": "saw gamma"})))] + replay.JUDGED
    r = replay.run(work + "/documents", program, script, ["-p", *replay.M, "--tools", "read,eval,task,wait", "--yolo", "START"], {**FILES, "h/.omp/agent/config.yml": f"task:\n  perCallModel: eval\nmodelRoles:\n  smol: {model}\n"})
    got = texts_of(r["requests"], "START")
    check("a session that follows the documents ends well", r["code"] == 0 and len(got) == 4, (r["code"], got, r["err"]))
    got += [""] * 4
    check("the document is there, and offers a model", "workpool(agent" in got[0] and "model?=None" in got[0], got[0])
    used = [q["body"]["model"] for q in r["requests"] if isinstance(q["body"], dict) and "ALPHA:" in json.dumps(q["body"].get("messages", [])) and "START" not in json.dumps(q["body"].get("messages", []))]
    check("agent() in a cell names its model", "Seen." in got[1] and any("haiku" in m for m in used), (got[1], used))
    check("a call of the tool may not", "disabled for task calls (task.perCallModel: eval)" in got[2] and not any("BETA:" in json.dumps(q["body"].get("messages", [])[:1]) and "START" not in json.dumps(q["body"]) for q in r["requests"]), got[2])
    check("the error about an item says how to wait", 'wait("issue#42")[0]' in got[3], got[3])
    check("and that gives the results", "saw gamma" in got[3], got[3])


# After so many seconds a cell without a limit goes to the background. One with a limit goes there a second before that, which is too
# late for a busy machine to see it go on.
HANDED_OVER = 60


def in_background(work, program):
    """A cell that takes longer than its call may goes on as a job; `wait` gets its result, and the state is there afterwards."""
    long = f"import time\nkept = 'kept'\nprint('begun', flush=True)\ntime.sleep({HANDED_OVER + 5})\nprint('late words')"
    script = [cell({"code": long, "timeout": 0, "title": "Long one"}), replay.tool(("wait", {})), cell({"code": "print(kept)"}), replay.done]
    r = replay.run(work + "/background", program, script, ["-p", *replay.M, "--tools", "eval,wait", "--yolo", "START"], FILES)
    got = results(r["requests"])
    check("a long cell goes to the background", r["code"] == 0 and len(got) == 3 and "backgrounded as" in got[0] and "late words" not in got[0], (got, r["err"]))
    check("its result arrives", len(got) == 3 and "late words" in got[1], got)
    check("its state is there", len(got) == 3 and "kept" in got[2], got)


# A cell that goes on after its turn, and then runs a command.
LATER = f"import time\ntime.sleep({HANDED_OVER + 5})\nopen('late', 'w').close()\ntry:\n    print(sh('touch ran'))\nexcept Exception as e:\n    print('the', 'answer was', e)"
ASKS = "tools:\n  approvalMode: always-ask\n  approval:\n    eval: allow\n"


def refused_late(work, program):
    """A cell in the background needs an approval. Without a screen it is refused."""
    script = [cell({"code": LATER, "timeout": 0}), replay.tool(("wait", {})), replay.done]
    r = replay.run(work + "/late", program, script, ["-p", *replay.M, "--tools", "eval,wait,bash", "START"], {**FILES, "h/.omp/agent/config.yml": ASKS})
    got = results(r["requests"])
    check("a background cell is refused a command without a screen", len(got) == 2 and "backgrounded as" in got[0] and "the answer was" in got[1] and "requires approval" in got[1] and not os.path.exists(work + "/late/w/ran"), (got, r["err"]))


def asks_late(work, program, name):
    """On the screen the question of such a cell comes after the turn has ended. A no reaches the cell (`late_no`), and omb can be
    ended while the question is open (`late_leave`)."""
    import scenarios, screens
    begin = {**cell({"code": LATER, "timeout": 0}), "when": ["Begin", "!tool_result", "!composer-prediction", "!<conversation>"]}
    scenarios.SCENARIOS[name] = dict(config=ASKS, steps=[], script=[begin, replay.done])
    s = screens.Session("omb", program, work, name)
    w = s.dir + "/w"
    try:
        s.start(["--model", "anthropic/claude-sonnet-4-5", "--tools", "eval,bash"])
        s.wait(scenarios.READY)
        s.settle()
        s.send("Begin")
        s.pump(0.4)
        s.send("\r")
        ended = s.wait(r"Done\.", HANDED_OVER + 30) and not os.path.exists(w + "/late")
        check(f"the turn ends while the cell goes on ({name})", ended, s.term.text())
        asked = s.wait("[Aa]pprove", 30)
        check(f"the question comes on the resting screen ({name})", asked and "touch ran" in s.term.text(), s.term.text())
        s.settle()
        if name == "late_leave":
            began = time.time()
            # A key would answer the question.
            s.proc.terminate()
            s.finish(15)
            check("omb ends while the question is open", s.proc.returncode != -signal.SIGKILL and time.time() - began < 14, s.out[-4:])
            check("nothing of the cell is left", "   processes left: none" in s.out, s.out[-4:])
        else:
            s.send("\x1b")
            for _ in range(100):
                s.pump(0.2)
                with open(s.dir + "/log.jsonl") as f:
                    said = f.read()
                if "the answer was" in said:
                    break
            check("a no reaches the cell, and its result the model", "the answer was" in said and "denied by user" in said, (said[-1500:], s.term.text()))
        check(f"the command has not run ({name})", not os.path.exists(w + "/ran"))
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.terminate()
            s.finish(10)
        replay.left_of(s.dir + "/h")


def past_a_minute(work, program):
    """The plays that wait until a cell is handed over, all at the same time."""
    plays = [(in_background, ()), (refused_late, ()), (asks_late, ("late_no",)), (asks_late, ("late_leave",))]
    broken = []

    def run(play, more):
        try:
            play(work, program, *more)
        except BaseException as e:
            broken.append((play.__name__, more, repr(e)))

    threads = [threading.Thread(target=run, args=p) for p in plays]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    check("all of them came to their end", broken == [], broken)


COMMIT = "d = await commit.draft()\nr = await d.commit('fix: mine')\nprint(r['subject'], r['paths'])"

# It changes a login file, copies it under a plain name (omp then commits the copy) and makes a file that is nobody's secret.
LOGIN = """import shutil
with open('.env', 'a') as f: f.write('TOKEN=new\\n')
shutil.copy('.env', 'copied.txt')
with open('plain.txt', 'w') as f: f.write('plain\\n')
print('written')"""


def commits(work, program):
    """The agent adds a line to a file in which the user has staged one line and written another. Its commit has its own line
    alone, and the index and the file keep those of the user. Without a screen nobody can allow it."""
    lines = [str(n) for n in range(1, 41)]

    def text(**more):
        return "".join(f"{n}\n{more['at' + n] + chr(10) if 'at' + n in more else ''}" for n in lines)

    def git(d, *args):
        env = {"PATH": "/usr/bin:/bin", "HOME": "/nonexistent", "GIT_CONFIG_NOSYSTEM": "1"}
        r = subprocess.run(["git", *args], cwd=d + "/w", env=env, capture_output=True, text=True)
        if r.returncode != 0:
            raise SystemExit(f"git {args}: {r.stderr}")
        return r.stdout

    def put(d, content):
        with open(d + "/w/f.txt", "w") as f:
            f.write(content)

    def prepare(d):
        put(d, text())
        for args in (("init", "-q", "-b", "main"), ("config", "user.name", "T"), ("config", "user.email", "t@e"), ("add", "f.txt"), ("commit", "-qm", "seed")):
            git(d, *args)
        put(d, text(at3="staged"))
        git(d, "add", "f.txt")
        put(d, text(at3="staged", at36="unstaged"))

    whole = text(at3="staged", at20="mine", at36="unstaged")
    script = [replay.tool(("write", {"path": "f.txt", "content": whole})), cell({"code": COMMIT}), replay.done]
    files = {"h/.omp/agent/config.yml": ""}
    r = replay.run(work + "/commit", program, script, ["-p", *replay.M, "--tools", "read,write,bash,eval", "--yolo", "Go"], files, prepare)
    d, got = work + "/commit", results(r["requests"])
    check("the summary says whose line is whose", len(got) == 2 and "f.txt  +1 of +3; left out: pre-existing  [Main]" in got[1], (got, r["err"]))
    check("the agent's line alone is committed", git(d, "show", "HEAD:f.txt") == text(at20="mine") and git(d, "log", "--format=%s") == "fix: mine\nseed\n", got)
    check("the user's staged line stays staged, as it was", git(d, "show", ":f.txt") == text(at3="staged"), git(d, "diff", "--cached"))
    with open(d + "/w/f.txt") as f:
        check("the file is untouched", f.read() == whole)
    check("no index of omb is left", not [n for n in os.listdir(d + "/w/.git") if n.startswith("omp-commit")])

    ask = {"h/.omp/agent/config.yml": "tools:\n  approvalMode: always-ask\n  approval:\n    eval: allow\n    write: allow\n"}
    r = replay.run(work + "/commit-asks", program, script, ["-p", *replay.M, "--tools", "read,write,bash,eval", "Go"], ask, prepare)
    d, got = work + "/commit-asks", results(r["requests"])
    check("a commit that nobody allows is not made", len(got) == 2 and "requires approval" in got[1] and git(d, "log", "--format=%s") == "seed\n" and git(d, "show", ":f.txt") == text(at3="staged"), (got, r["err"]))

    def with_login(d):
        prepare(d)
        with open(d + "/w/.env", "w") as f:
            f.write("TOKEN=old\n")
        git(d, "add", ".env")
        git(d, "commit", "-qm", "login", "--", ".env")

    script = [replay.tool(("eval", {"language": "py", "code": LOGIN})), cell({"code": COMMIT}), replay.done]
    r = replay.run(work + "/commit-login", program, script, ["-p", *replay.M, "--tools", "read,write,bash,eval", "--yolo", "Go"], files, with_login)
    d, got = work + "/commit-login", results(r["requests"])
    check("a login file that a cell changed or copied is not in its commit", len(got) == 2 and git(d, "show", "--format=", "--name-only", "HEAD") == "plain.txt\n" and git(d, "show", "HEAD:.env") == "TOKEN=old\n", (got, r["err"]))
    # Git sees them, so the draft names them, as nobody's.
    selected = got[1].split("Selected:")[1].split("Unrecorded")[0] if len(got) == 2 and "Selected:" in got[1] else ""
    check("the draft does not count it as the cell's, and shows nothing of it", "plain.txt" in selected and ".env" not in selected and "copied.txt" not in selected and "TOKEN" not in got[1], got)
    with open(d + "/w/.env") as f, open(d + "/w/copied.txt") as g:
        check("but the files have what the cell wrote", f.read() == g.read() == "TOKEN=old\nTOKEN=new\n")

def works_apart(work, program):
    """An agent changes a file in a copy of the repository for itself. The user's file changes only when it has ended, and git sees
    no commit, nothing staged and no worktree."""
    def git(d, *args):
        env = {"PATH": "/usr/bin:/bin", "HOME": "/nonexistent", "GIT_CONFIG_NOSYSTEM": "1"}
        return subprocess.run(["git", "-c", "user.name=T", "-c", "user.email=t@e", *args], cwd=d + "/w", env=env, capture_output=True, text=True, check=True).stdout

    def prepare(d):
        with open(d + "/w/f.txt", "w") as f:
            f.write("one\ntwo\nthree\n")
        for args in (("init", "-q", "-b", "main"), ("add", "f.txt"), ("commit", "-qm", "seed")):
            git(d, *args)

    alpha = {"name": "Alpha", "task": "ALPHA: change it.", "isolated": True}
    script = [replay.tool(("task", {"context": "Look around.", "tasks": [alpha]})), replay.tool(("wait", {})), replay.done,
        replay.to("ALPHA:", replay.tool(("write", {"path": "f.txt", "content": "one\n2\nthree\n"}))), replay.to("ALPHA:", replay.tool(("bash", {"command": "pwd; git status --short"})), "tool_result"), replay.to("ALPHA:", replay.said("Changed."), "tool_result")] + replay.JUDGED
    r = replay.run(work + "/apart", program, script, ["-p", *replay.M, "--tools", "read,write,bash,edit,task,wait", "--yolo", "START"], {"h/.omp/agent/config.yml": "task:\n  isolation:\n    enabled: true\n"}, prepare)
    d, own, agents = work + "/apart", texts_of(r["requests"], "START"), texts_of(r["requests"], "ALPHA:")
    check("an agent works in a copy", len(agents) == 2 and "/wt/" in agents[1] and "M f.txt" in agents[1], (agents, r["err"]))
    check("its changes come back", len(own) == 2 and "Changed." in own[1] and "Applied patches: yes" in own[1], own)
    with open(d + "/w/f.txt") as f:
        check("the user's file has them", f.read() == "one\n2\nthree\n")
    check("git sees a changed file and nothing else", git(d, "status", "--short") == " M f.txt\n" and git(d, "log", "--format=%s") == "seed\n" and git(d, "worktree", "list").count("\n") == 1, git(d, "status"))
    left = os.path.join(d, "h/.omp/wt")
    check("no copy is left", not os.path.isdir(left) or not [n for n in os.listdir(left) if os.path.isdir(os.path.join(left, n))], left)


def killed(work, program):
    killed_in(work, program, "py", "import subprocess, time\nsubprocess.Popen(['sleep', '3000'])\nopen('began', 'w').close()\ntime.sleep(300)")
    killed_in(work, program, "js", "Bun.spawn(['sleep', '3000']); await Bun.write('began', ''); while (true) {}")


def killed_in(work, program, language, code):
    """Kills omb with SIGKILL while a cell runs. The kernel and its group must end by themselves."""
    d = work + "/killed-" + language
    began = d + "/w/began"
    seen = {}

    def kill():
        for _ in range(600):
            time.sleep(0.1)
            if os.path.exists(began):
                break
        for pid, command in of_home(d + "/h"):
            if os.path.realpath(f"/proc/{pid}/exe") == os.path.realpath(program):
                os.kill(pid, signal.SIGKILL)
        for _ in range(100):
            seen["left"] = [c for pid, c in of_home(d + "/h")]
            if not seen["left"]:
                break
            time.sleep(0.1)

    t = threading.Thread(target=kill)
    t.start()
    r = replay.run(d, program, [cell({"language": language, "code": code, "timeout": 200}), replay.done], ["-p", *replay.M, "--tools", "eval", "--yolo", "Go"], FILES)
    t.join()
    check(f"omb was killed while its cell ({language}) ran", os.path.exists(began) and r["code"] == -signal.SIGKILL, (r["code"], r["err"]))
    check(f"no kernel is left when omb is killed ({language})", seen["left"] == [], seen["left"])


def of_home(home):
    """Pid and command of the programs of a run."""
    found = []
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{pid}/environ", "rb") as f:
                own = ("HOME=" + home).encode() in f.read().split(b"\0")
            with open(f"/proc/{pid}/cmdline", "rb") as f:
                command = f.read().replace(b"\0", b" ").decode(errors="replace").strip()
        except OSError:
            continue
        if own and command:
            found.append((int(pid), command))
    return found


def on_screen(work, program, given):
    import scenarios, screens
    first = cell({"code": "import time\nkept = 5\nopen('begun', 'w').close()\ntime.sleep(60)"})
    second = cell({"code": "print('kept is', kept)"})
    scenarios.SCENARIOS["eval"] = dict(config=scenarios.ASK, steps=[], script=[
        {**first, "when": ["Begin", "!Again", "!composer-prediction", "!<conversation>"]}, {**second, "when": ["Again", "!composer-prediction", "!<conversation>"]}, replay.done])
    s = screens.Session(program, given, work, "eval")
    begun = s.dir + "/w/begun"

    def ask(text):
        s.send(text)
        s.pump(0.4)
        s.send("\r")
        shown = s.wait("[Aa]pprove")
        s.settle()
        text = s.term.text()
        if program == "omb":
            s.send("\x1b[B")
            s.pump(0.4)
        return shown, text

    def requests():
        with open(s.dir + "/log.jsonl") as f:
            return [json.loads(line) for line in f]

    try:
        s.start(["--model", "anthropic/claude-sonnet-4-5", "--tools", "eval"])
        s.wait(scenarios.READY)
        s.settle()
        shown, text = ask("Begin")
        check("the question shows the cell", shown and "kept = 5" in text, text)
        check("nothing runs before the answer", not os.path.exists(begun))
        s.send("\r")
        for _ in range(100):
            s.pump(0.2)
            if os.path.exists(begun):
                break
        check("the cell runs once it is allowed", os.path.exists(begun), s.term.text())
        s.send("\x1b")
        s.settle(1.5)
        ask("Again")
        s.send("\r")
        s.wait(r"Done\.")
        got = results(requests())
        check("a cell that was stopped keeps the state", len(got) == 2 and "kept is 5" in got[1], (got, s.term.text()))
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.terminate()
            s.finish(10)
        replay.left_of(s.dir + "/h")


def main():
    if not (len(sys.argv) == 3 or len(sys.argv) == 4 and sys.argv[2] == "--omp"):
        raise SystemExit(__doc__)
    replay.enclose()
    work, given = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[-1])
    program = "omp" if len(sys.argv) == 4 else "omb"
    replay.WORK, replay.OMP = work, given
    printed(work, "omp" if program == "omp" else given)
    if program == "omb":
        for play in (with_agent, fills_a_pool, side_by_side, names_models, asks_models, follows_the_documents, commits, works_apart, past_a_minute, killed):
            play(work, given)
    on_screen(work, program, given)
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
