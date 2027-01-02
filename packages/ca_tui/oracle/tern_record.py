"""A Tern in memory on a pseudo-terminal: it answers the greeting of omp or omb, keeps the document that the program
describes, acknowledges frames, sends events, and writes down every message both ways.

    python3 tern_record.py omp <work directory> <directory of the installed omp> [scenario ..]
    python3 tern_record.py omb <work directory> <omb program> [scenario ..]

The log has the lines of Tern's own recordings: {"t", "dir": "out"|"in", "verb", "params", "body"}. It starts itself
again under scripts/offline, as screens.py does, and needs no Tern.
"""
import json, os, re, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, HERE + "/../../omb/oracle")
import screens
from screens import Session, isolate
from scenarios import SCENARIOS, ASK, M, burst, tool, turn, done
from replay import JUDGE, JUDGED, A, said, slow, spawn, to
from term import Term

KINDS = "col row card section rule spacer text md code diff ansi math image media web attachment kv table tree json badge kbd icon spinner shimmer elapsed progress rate list item tabs editor input button buttons menu doc status seg overlay toast rows picker prefs tool checklist agent chart meter effort shell el".split()
FEATURES = ["blobs", "settle", "adopt", "dock", "aside", "scroll", "styles", "flow", "font", "pace", "tray", "annotate", "window", "jobs"]
PARAM = re.compile(r"([A-Za-z0-9_-]+)=([^;]*);")


class Tern(Term):
    """`mode`: `answer` as Tern does, `silent` never answers the greeting, `mute` stops acknowledging after `mute_after` frames."""

    def __init__(self, rows, cols, reply, mode="answer", mute_after=0):
        super().__init__(rows, cols, reply)
        self.manner, self.mute_after = mode, mute_after
        self.log, self.docs, self.errors, self.parts, self.began = [], {}, [], {}, time.time()
        self.frames = self.biggest = 0
        # Called with each new document. When it gives True, the frame is not acknowledged before `release`.
        self.holds, self.held = None, []

    def sequence(self, m):
        body = m.group(6)
        if body is not None and body.startswith("tsp;"): self.message(body[4:]); return
        super().sequence(m)

    def note(self, way, verb, params, body): self.log.append({"t": round((time.time() - self.began) * 1000), "dir": way, "verb": verb, **({"params": params} if params else {}), "body": body})

    def say(self, verb, value):
        self.note("in", verb, None, value)
        self.reply("\x1b_tsp;%s;%s\x1b\\" % (verb, json.dumps(value, ensure_ascii=False)))

    def event(self, **e): self.say("e", e)

    def message(self, text):
        verb, _, rest = text.partition(";")
        params = {}
        while (p := PARAM.match(rest)): params[p[1]] = p[2]; rest = rest[p.end():]
        self.biggest = max(self.biggest, len(rest.encode()))
        if "c" in params:
            whole = self.parts.setdefault(params["c"], [params, ""]); whole[1] += rest
            if params.get("m") == "1": return
            params, rest = self.parts.pop(params["c"])
        params = {k: v for k, v in params.items() if k not in "cm"}
        value = rest if verb == "b" else json.loads(rest)
        self.note("out", verb, params, value if verb != "b" else f"{len(rest)} characters")
        if verb == "q" and value["q"] == "hello" and self.manner != "silent":
            self.say("r", {"r": "hello", "v": 1, "term": "tern", "ver": "0", "kinds": KINDS, "features": FEATURES, "apc": 65536, "credits": 2, "cols": self.cols, "cell": {"w": 8, "h": 17}, "dark": True, "hour12": False})
        elif verb == "q" and value["q"] == "blobs": self.say("r", {"r": "blobs", "have": []})
        elif verb == "o": self.docs[value["id"]] = {value["id"]: {"k": "col", "p": {}, "c": [], "up": None}}
        elif verb == "x": self.docs.pop(value["id"], None)
        elif verb == "f":
            self.frames += 1
            doc = self.docs.get(value["sf"])
            for op in value["ops"]:
                try: self.apply(doc, op)
                except Exception as e: self.errors.append(f"{json.dumps(op)[:160]}: {type(e).__name__} {e}")
            ack = dict(ev="ack", sf=value["sf"], s=value["s"])
            if self.holds and self.holds(doc): self.held.append(ack)
            elif self.manner != "mute" or self.frames <= self.mute_after: self.event(**ack)

    def release(self):
        held, self.holds, self.held = self.held, None, []
        for ack in held: self.event(**ack)

    def mount(self, doc, node, up):
        if node["id"] in doc: raise KeyError("a second " + node["id"])
        doc[node["id"]] = {"k": node["k"], "p": dict(node.get("p", {})), "c": [], "up": up}
        for kid in node.get("c", []): self.mount(doc, kid, node["id"]); doc[node["id"]]["c"].append(kid["id"])

    def drop(self, doc, name):
        for kid in doc[name]["c"]: self.drop(doc, kid)
        del doc[name]

    def apply(self, doc, op):
        name, *a = op
        if name == "add":
            at = len(doc[a[1]]["c"]) if a[2] is None else doc[a[1]]["c"].index(a[2])
            self.mount(doc, a[3], a[1]); doc[a[1]]["c"].insert(at, a[0])
        elif name == "set":
            for k, v in a[1].items():
                if v is None: doc[a[0]]["p"].pop(k, None)
                else: doc[a[0]]["p"][k] = v
        elif name == "text": doc[a[0]]["p"]["text"] = (doc[a[0]]["p"].get("text", "") if a[1] == "append" else "") + a[2]
        elif name == "splice":
            units = doc[a[0]]["p"].get("text", "").encode("utf-16-le")
            doc[a[0]]["p"]["text"] = (units[:a[1] * 2] + a[3].encode("utf-16-le") + units[(a[1] + a[2]) * 2:]).decode("utf-16-le")
        elif name == "move":
            doc[doc[a[0]]["up"]]["c"].remove(a[0]); doc[a[0]]["up"] = a[1]
            kids = doc[a[1]]["c"]; kids.insert(len(kids) if a[2] is None else kids.index(a[2]), a[0])
        elif name == "del": doc[doc[a[0]]["up"]]["c"].remove(a[0]); self.drop(doc, a[0])
        elif name in ("settle", "reveal", "scroll"): doc[a[0]]
        elif name == "focus": doc[next(iter(doc))]["p"]["focus"] = a[0]

    def tree(self, doc, name=None, depth=0, out=None):
        out = [] if out is None else out
        name = name or next(iter(doc))
        n = doc[name]
        out.append("  " * depth + f"{n['k']} {name} " + json.dumps({k: (v if len(json.dumps(v)) < 200 else json.dumps(v)[:200] + "…") for k, v in n["p"].items()}, ensure_ascii=False))
        for kid in n["c"]: self.tree(doc, kid, depth + 1, out)
        return out

    def find(self, test):
        for sf, doc in self.docs.items():
            for name, n in doc.items():
                if test(name, n): return sf, name
        return None


class TernSession(Session):
    mode, mute_after = "answer", 0

    def start(self, args):
        made, mode, after = screens.Term, self.mode, self.mute_after
        screens.Term = lambda r, c, say: Tern(r, c, say, mode, after)
        try: super().start(args)
        finally: screens.Term = made

    def until(self, what, test, seconds=60):
        end = time.time() + seconds
        while time.time() < end:
            self.pump(0.05)
            found = self.term.find(test)
            if found: return found
            if self.proc.poll() is not None: break
        self.note(f"!! never saw {what}")
        return None

    def dump(self, title):
        self.note(f"── {title} " + "─" * 30)
        for sf, doc in self.term.docs.items(): self.out += [self.clean(line) for line in self.term.tree(doc)]


def role(name): return lambda _, n: n["p"].get("role") == name


def field(_, n): return n["k"] == "editor" and n["p"].get("sendable")


def yes(name, n):
    """The button that approves a call once: omp gives it an act of its own, omb has the number of the question in its name."""
    return n["k"] == "button" and (n["p"].get("actions", {}).get("click") == "approve" or re.search(r"/question-\d+/choices/0$", name))


def press(s, button):
    if button: s.term.event(ev="action", sf=button[0], id=button[1], act="approve" if s.program == "omp" else "press")


def exists(s, name): return os.path.exists(f"{s.dir}/w/{name}")


def ran(s, name, seconds=30):
    """Whether the call leaves its file. A busy machine takes a while to start a shell."""
    end = time.time() + seconds
    while time.time() < end and not exists(s, name): s.pump(0.1)
    return exists(s, name)


def approve(s):
    """A question: what crosses the wire, and which events answer it."""
    s.start(s.spec["args"])
    t = s.term
    s.until("the field", field)
    s.dump("ready")
    s.send("Make it"); s.pump(0.5); s.send("\r")
    asked = s.until("the question", role("omp.approval"))
    if asked:
        sf, _ = asked
        button = t.find(yes)
        s.note(f"── the button {button}")
        # At once: too early for a person.
        press(s, button)
        s.pump(0.2); s.note(f"── a click at once ran the call: {exists(s, 'made.txt')}")
        s.dump("asked")
        editor = t.find(lambda _, n: n["k"] == "editor")
        s.note(f"── the field may take a prompt of Tern's meanwhile: {t.docs[editor[0]][editor[1]]['p'].get('sendable') if editor else None}")
        s.pump(0.8)
        press(s, button)
        s.note(f"── a click later ran it: {ran(s, 'made.txt')}")
    s.pump(1.5); s.dump("done")


def two(s):
    """Two questions in a row: has the button of the second the name of the first?"""
    s.start(s.spec["args"])
    t = s.term
    s.until("the field", field)
    s.send("Make it"); s.pump(0.5); s.send("\r")
    names = []
    for i in range(2):
        found = s.until("a question", yes)
        if not found: break
        names.append(found[1]); s.pump(0.8)
        press(s, found)
        s.pump(0.05 if i == 0 else 1)
        if i == 0: ran(s, "one.txt"); s.pump(0.3)
    s.note(f"── the buttons: {names}, the same: {len(names) == 2 and names[0] == names[1]}")


def images(s):
    """What of an answer goes to Tern as it is."""
    s.start(s.spec["args"])
    s.until("the field", field)
    s.send("Hi"); s.pump(0.5); s.send("\r")
    s.until("the answer", lambda _, n: n["k"] == "md" and "END" in str(n["p"].get("text")))
    s.pump(1); s.dump("an answer with a picture, a page and a command")


def silent(s):
    """No answer to the greeting."""
    s.start(s.spec["args"])
    s.wait("Sonnet", 40); s.note(f"── surfaces left: {list(s.term.docs)}"); s.snap("rows instead")


def mute(s):
    """Tern stops answering in the middle."""
    s.start(s.spec["args"])
    s.until("the field", field)
    n = s.term.frames; s.send("abcdefghij"); s.pump(1.5); a = s.term.frames; s.send("klm"); s.pump(7); b = s.term.frames
    editor = s.term.find(lambda _, n: n["k"] == "editor")
    s.note(f"── frames before {n}, 1.5 s after ten keys {a}, 7 s after three more {b}; the field has {s.term.docs[editor[0]][editor[1]]['p'].get('text')!r}")


def token(s):
    """Does a command of the model see the token with which a program signs what the terminal starts later?"""
    s.start(s.spec["args"])
    s.until("the field", field)
    s.pump(1); s.send("Make it"); s.pump(0.5); s.send("\r"); ran(s, "seen.txt"); s.pump(0.5)
    s.note(f"── the token's length as a command sees it: {open(s.dir + '/w/seen.txt').read().strip() if exists(s, 'seen.txt') else 'no file'}")
    s.note(f"── greeting sent: {any(x['verb'] == 'q' for x in s.term.log)}, reports of OSC 7577: {s.raw.count(b']7577;')}, of the session file: {s.raw.count(b'omp_session_file')}, OSC 7: {s.raw.count(bytes([27]) + b']7;')}")


def sends(s):
    """What Tern submits is a message: it runs nothing and takes no file along."""
    s.start(s.spec["args"])
    for text in ("!touch ran.txt", "/new", "see @secret.txt"):
        found = s.until("the field", field)
        if not found: return
        s.term.event(ev="send", sf=found[0], id=found[1], text=text); s.pump(3)
    asked = "".join(open(s.dir + "/log.jsonl").read().splitlines())
    s.note(f"── the shell ran: {exists(s, 'ran.txt')}, the file went along: {'the words of the file' in asked}, all three arrived: {all(x in asked for x in ('!touch ran.txt', '/new', 'see @secret.txt'))}")
    s.dump("after three messages of Tern's")


def unseen(s):
    """A question that no window shows, and one that Tern does not say it has drawn."""
    s.start(s.spec["args"])
    t = s.term
    s.until("the field", field); s.send("Make it"); s.pump(0.5); s.send("\r")
    s.until("the question", yes); s.pump(1)
    t.event(ev="visible", visible=False); s.pump(0.3)
    press(s, t.find(yes)); s.send("\x1b[13;5u"); s.pump(1)
    s.note(f"── hidden: a click and Ctrl+Enter ran the call: {exists(s, 'made.txt')}")
    t.event(ev="visible", visible=True); press(s, t.find(yes)); s.pump(0.2)
    s.note(f"── at once when it is seen again: {exists(s, 'made.txt')}")
    s.pump(1); press(s, t.find(yes))
    s.note(f"── later: {ran(s, 'made.txt')}")


def card(status=None): return lambda _, n: n["p"].get("role") == "omp.tray.card" and n["p"].get("ref") == "Alpha" and (status is None or n["p"].get("status") == status)


def tray(s, act):
    """What Tern sends for a card: the event has the tray's name, and the agent as its value."""
    found = s.term.find(role("omp.tray"))
    if not found: s.note(f"!! no tray for {act}"); return
    s.term.event(ev="action", sf=found[0], id=found[1], act=act, value="Alpha")


def has_text(name, words): return lambda _, n: n["p"].get("role") == name and words in re.sub(r"\x1b\[[0-9;:]*m", "", json.dumps(n["p"], ensure_ascii=False).replace("\\u001b", "\x1b"))


def check(s, what, ok): s.note(("── ok: " if ok else "!! ") + what)


def login_opener(s):
    # Never open a real browser in a recording.
    os.makedirs(s.dir + "/bin")
    with open(s.dir + "/bin/xdg-open", "w") as f: f.write("#!/bin/sh\n")
    os.chmod(s.dir + "/bin/xdg-open", 0o755)
    s.spec["env"]["PATH"] = s.dir + "/bin:" + os.environ["PATH"]


def login_code(s):
    if not s.until("the composer", field): return False
    s.send("/login openai-codex\r")
    if not s.until("the native login", role("omp.overlay.login")): return False
    if not s.until("the login confirmation", lambda name, n: name.endswith("/question")): return False
    s.pump(0.6)
    s.send("y\r")
    return bool(s.until("the authorization code prompt", has_text("omp.login.lead", "Paste the authorization code")))


def native_login(s):
    login_opener(s)
    s.start(s.spec["args"])
    if not login_code(s): return
    credential = "fixture-login-secret-7391"
    s.pump(0.6)
    s.send(credential)
    s.until("only a character count", lambda name, n: name.endswith("/answer") and f"{len(credential)} characters, not shown" in str(n["p"]))
    s.send("\x1b")
    s.until("the composer after cancelling login", field)
    with open(s.dir + "/log.jsonl") as f: requests = f.read()
    check(s, "credential never reaches Tern or model requests", credential not in json.dumps(s.term.log) and credential not in requests)
    s.dump("login cancelled")


def native_console(s):
    s.start(s.spec["args"])
    if not s.until("the composer", field): return
    s.send("Open console\r")
    screen = s.until("native ANSI console", lambda name, n: name.endswith("/console/screen") and n["k"] == "ansi" and "COLOR-ROW" in str(n["p"]))
    if not screen: return
    props = s.term.docs[screen[0]][screen[1]]["p"]
    text = props.get("text", "")
    check(s, "console retains SGR colors but not other escape sequences", bool(re.search(r"\x1b\[[0-9;:]+m", text)) and "\x1b" not in re.sub(r"\x1b\[[0-9;:]*m", "", text) and "fixture-console-title" not in text)
    s.until("native standalone console status", lambda name, n: n["k"] == "col" and n["p"].get("role") == "omp.status.top")
    s.dump("native console and status")
    s.send("\x1b")
    s.until("the composer after closing the console", field)
    # For a moment after a console no key counts, so that none meant for the program does something here.
    s.pump(2)


def native_hotkeys(s):
    s.start(s.spec["args"])
    if not s.until("the composer", field): return
    s.send("/hotkeys\r")
    if not s.until("the sheet of the keys", role("omp.overlay.report")): return
    s.until("shortcut description", lambda _, n: "Toggle tool output expansion" in str(n["p"]))
    s.pump(0.6)
    s.send("\x1b")
    s.until("the composer after closing the sheet", field)
    s.pump(0.6)
    s.send("/help\r")
    s.until("help command group", lambda _, n: n["k"] == "text" and "Commands" in str(n["p"]))
    s.dump("native hotkeys and help")


def native_rule(s):
    s.start(s.spec["args"])
    if not s.until("the composer", field): return
    s.send("Exercise the rule\r")
    s.until("native rule card", lambda _, n: n["k"] == "card" and n["p"].get("role") == "omp.rules")
    s.until("injected rule text", lambda _, n: n["k"] == "text" and "Recorder rule reminder" in str(n["p"]))
    s.dump("native rule notice")


def vim_edit(s):
    s.start(s.spec["args"])
    plain = s.name == "vim_plain"
    def mode_and_text(mode, text):
        if plain: return s.wait(mode + r"\b" if not text else re.escape(text))
        return s.until(f"{mode} editor with {text!r}", lambda _, n: n["k"] == "editor" and n["p"].get("mode", "INSERT") == mode and n["p"].get("text", "") == text)
    if not mode_and_text("NORMAL", ""): return
    s.send("idraft extra")
    if not mode_and_text("INSERT", "draft extra"): return
    s.send("\x1b")
    if not mode_and_text("NORMAL", "draft extra"): return
    s.send("0dw")
    if not mode_and_text("NORMAL", "extra"): return
    s.send("iVim ")
    if not mode_and_text("INSERT", "Vim extra"): return
    s.send("\x1b")
    if not mode_and_text("NORMAL", "Vim extra"): return
    if not plain: s.dump("edited Vim draft")
    s.send("\r")
    if plain: s.wait(r"Done\.")
    else:
        def reply_seen(name, node):
            if node["k"] != "md" or "Done." not in node["p"].get("text", ""): return False
            for doc in s.term.docs.values():
                if doc.get(name) is not node: continue
                while node is not None:
                    if node["p"].get("role") == "omp.assistant": return True
                    node = doc.get(node["up"])
            return False
        s.until("the reply to the Vim draft", reply_seen)
    with open(s.dir + "/log.jsonl") as f: requests = f.read()
    check(s, "the edited draft was sent, not the original", "Vim extra" in requests and "draft extra" not in requests)
    if plain: check(s, "plain terminal had no native frames", s.term.frames == 0)


def kill_login(s):
    """Kill on a card stops an agent that works, also while a login has the keyboard."""
    login_opener(s)
    s.start(s.spec["args"])
    waits = has_text("omp.login.lead", "Paste the authorization code")
    works = lambda: any("/bin/sleep 3000" in c for _, c in screens.processes("SCREENS_RUN=" + s.dir))
    s.until("the field", field)
    s.send("START it"); s.pump(0.5); s.send("\r")
    s.until("the card of the agent", card("running"))
    check(s, "the agent's command runs", ran(s, "began.txt") and works())
    s.send("/login openai-codex"); s.pump(0.5); s.send("\r")
    s.until("the login", role("omp.overlay.login")); s.pump(0.5)
    s.send("y"); s.pump(0.3); s.send("\r")
    if not s.until("the login that waits for a code", waits): return
    s.pump(1); s.dump("a login is open and an agent works")
    check(s, "the agent works until then", works() and bool(s.term.find(card("running"))))
    began = time.time(); tray(s, "tray.kill")
    while works() and time.time() < began + 20: s.pump(0.05)
    check(s, f"its command is gone after Kill, in {time.time() - began:.1f} s", not works())
    check(s, "the login is still open", bool(s.term.find(waits)))
    s.pump(1); s.dump("after Kill")
    s.send("\x1b")
    end = time.time() + 20
    while s.term.find(role("omp.overlay.login")) and time.time() < end: s.pump(0.1)
    check(s, "Escape ends the login", not s.term.find(role("omp.overlay.login")))
    s.until("the card of the stopped agent", card("stopped"), 20)
    s.dump("after the login")


def approve_tray(s):
    """Approve counts only when Tern has drawn the question without the cards, although a closer look was open."""
    s.start(s.spec["args"])
    t = s.term
    s.until("the field", field)
    s.send("START it"); s.pump(0.5); s.send("\r")
    s.until("the card of the agent", card("running"))
    s.until("the end of the turn", lambda _, n: "Waiting." in str(n["p"].get("text")))
    tray(s, "tray.peek"); s.until("the closer look", role("omp.tray.peek"))
    together = []

    def holds(doc):
        asks = any(yes(name, n) for name, n in doc.items())
        if asks and any(n["p"].get("role") == "omp.tray" for n in doc.values()): together.append(t.frames)
        return asks

    t.holds = holds
    s.send("Make it"); s.pump(0.5); s.send("\r")
    if not s.until("the question", yes): return
    open_ = lambda: bool(t.find(yes)) and not exists(s, "made.txt")
    s.dump("asked, and not acknowledged")
    press(s, t.find(yes)); s.pump(1.5); press(s, t.find(yes)); s.pump(0.5)
    check(s, "no click counts before Tern has drawn the question", open_())
    t.release()
    s.pump(0.05); press(s, t.find(yes)); s.pump(0.2)
    check(s, "no click counts right after that", open_())
    s.pump(1); press(s, t.find(yes))
    check(s, "a click later runs the call", ran(s, "made.txt"))
    check(s, f"no frame has the question and the cards: {together}", not together)
    s.until("the closer look, again", role("omp.tray.peek"), 20)
    s.dump("answered")


def only_words(s):
    """Neither the session's file nor a request to the model hears of a chart."""
    kept = [open(os.path.join(d, f), errors="replace").read() for d, _, names in os.walk(s.dir + "/h/.omp/agent/sessions") for f in names]
    sent = open(s.dir + "/log.jsonl").read()
    check(s, "the answer is in the session's file as the model wrote it", any(json.dumps(REPORT, ensure_ascii=False)[1:-1] in x for x in kept))
    check(s, "no picture is in the session's file or in a request", not any("<svg" in x or "iVBOR" in x for x in [*kept, sent]))


def chart(s):
    """A table of an answer gets a chart under it, as a picture."""
    s.start(s.spec["args"])
    s.until("the field", field)
    s.send("Report"); s.pump(0.5); s.send("\r")
    s.until("the table", lambda _, n: n["k"] == "md" and "North" in str(n["p"].get("text")))
    began = time.time()
    found = s.until("the chart", role("omp.figure.chart"), 10)
    s.note(f"── the chart came {time.time() - began:.2f} s after the table")
    s.dump("an answer with a chart")
    check(s, "Tern got its pixels", bool(found) and any(x["verb"] == "b" for x in s.term.log))
    s.send("And now?"); s.pump(0.5); s.send("\r"); s.pump(2)
    only_words(s)


def chart_rows(s):
    """The same in rows, on a terminal that shows pictures."""
    s.start(s.spec["args"])
    s.wait("Sonnet", 40); s.pump(1)
    s.send("Report"); s.pump(0.5); s.send("\r")
    s.wait("Behind it", 40); s.pump(2.5); s.snap("an answer with a chart")
    check(s, "the terminal got a picture", b"\x1b_G" in s.raw)
    check(s, "the table is there", "North" in s.term.text() or any("North" in x for x in s.term.past()))
    s.send("And now?"); s.pump(0.5); s.send("\r"); s.pump(2)
    only_words(s)


def undo(s):
    """Tern's undo key takes back what was typed, and never a message that was sent."""
    s.start(s.spec["args"])
    found = s.until("the field", field)
    if not found: return
    hello = [x["body"] for x in s.term.log if x["verb"] == "q" and x["body"].get("q") == "hello"]
    check(s, "the greeting names undo", any("undo" in x.get("features", []) for x in hello))
    holds = lambda text: lambda _, n: n["k"] == "editor" and n["p"].get("text", "") == text
    back = lambda: s.term.event(ev="undo", sf=found[0], id=found[1])
    s.send("one two"); s.until("the text", holds("one two"))
    back(); went = s.until("the text without its last word", holds("one "), 10)
    check(s, "a word went", bool(went))
    if not went: return
    s.send("\x1e"); check(s, "it came back", bool(s.until("the text again", holds("one two"), 10)))
    s.send("\r"); s.until("the empty field", holds("")); s.pump(2)
    back(); s.send("\x1f"); s.pump(1)
    check(s, "nothing that was sent comes back", bool(s.term.find(holds(""))) and s.proc.poll() is None)


def status(s):
    """What Tern hears of the state of omb: a command of the user is work, the end of a run is told once, and nothing stays behind."""
    states = lambda: [x.decode() for x in re.findall(rb"\]7501;state=([a-z]+)", s.raw)]
    def reaches(state, seconds=30):
        end = time.time() + seconds
        while time.time() < end and states()[-1:] != [state]: s.pump(0.1)
        return states()[-1:] == [state]
    s.start(s.spec["args"])
    if not s.until("the field", field): return
    check(s, "at rest it is idle", reaches("idle"))
    s.send("!sleep 3"); s.pump(0.5); s.send("\r")
    check(s, "a command of the user is work", reaches("working"))
    check(s, "and then it is idle", reaches("idle"))
    s.send("Say it"); s.pump(0.5); s.send("\r")
    check(s, "the end of a run is told", reaches("done"))
    s.send("!sleep 3"); s.pump(0.5); s.send("\r")
    check(s, "work again", reaches("working"))
    check(s, "and the end is not told again", reaches("idle") and states().count("done") == 1)
    s.send("/exit"); s.pump(0.5); s.send("\r")
    check(s, "at the end the status goes", reaches("clear") and states().count("clear") == 1)
    s.note(f"── the states: {' '.join(states())}")


def undo_question(s):
    """The undo key while a question about a call is in front: it answers nothing, and omb goes on."""
    s.start(s.spec["args"])
    if not s.until("the field", field): return
    s.send("Make it"); s.pump(0.5); s.send("\r")
    if not s.until("the question", yes): return
    s.pump(1)
    box = s.term.find(lambda _, n: n["k"] == "editor")
    s.note(f"── the field's mode: {box and s.term.docs[box[0]][box[1]]['p'].get('mode')!r}")
    # As an event, and as the key that Tern passes on when a field has a mode.
    if box: s.term.event(ev="undo", sf=box[0], id=box[1])
    s.pump(1); s.send("\x1a"); s.pump(2)
    s.dump("after the undo key")
    check(s, "the call has not run", not exists(s, "made.txt"))
    check(s, "the question is still there", bool(s.term.find(yes)) and s.proc.poll() is None)
    press(s, s.term.find(yes))
    check(s, "a click still approves it", ran(s, "made.txt"))


REPORT = "Before it.\n\n| Shop | Sales |\n|---|---|\n" + "".join(f"| {n} | {v} |\n" for n, v in [("North", 120), ("South", 340), ("West", 90), ("East", 610), ("Port", 280), ("Hill", 450), ("Lake", 75), ("Park", 530), ("Town", 390)]) + "\nBehind it.\n"
HOSTILE = "Look ![x](https://evil.example/?q=1) and <img src=\"https://evil.example/2\">\n\n<iframe src=\"https://evil.example/3\"></iframe>\n\n```sh\necho run me\n```\n\n[a file](file:///etc/passwd) END"


def words(s):
    """Magic words in the field and in what was sent, also to the working agent, their notices in the requests, and the speed of a late answer."""
    shimmers = lambda spans: [x.get("t") or [x["from"], x["to"]] for x in spans or [] if x.get("fx") == "shimmer"]
    def sent(word): return lambda _, n: n["k"] == "md" and shimmers(n["p"].get("marks")) == [word]
    s.start(s.spec["args"])
    s.until("the field", field)
    s.send("orchestrate it, not `ultrathink`")
    check(s, "one word shimmers in the field", bool(s.until("the word in the field", lambda _, n: n["k"] == "editor" and shimmers(n["p"].get("decor")) == [[0, 11]], 10)))
    s.send("\r")
    check(s, "and in the message", bool(s.until("the message", sent("orchestrate"), 20)))
    s.pump(1.5); s.send("ä 😀 jevify it"); s.pump(0.5); s.send("\r")
    check(s, "a word to the working agent shimmers when it has arrived", bool(s.until("the second message", sent("jevify"), 30)))
    s.until("the answer", lambda _, n: n["k"] == "md" and "END" in str(n["p"].get("text")), 40); s.pump(1.5)
    # The command went on in the background, and its end has begun one more turn.
    s.pump(8)
    still = lambda word: lambda _, n: n["k"] == "md" and [x.get("t") for x in n["p"].get("marks") or [] if x.get("s") == "accent" and not x.get("fx")] == [word]
    check(s, "at rest both words keep their color and stand still", bool(s.term.find(still("orchestrate")) and s.term.find(still("jevify"))) and not s.term.find(sent("orchestrate")) and not s.term.find(sent("jevify")))
    before = len(s.raw); s.pump(4); check(s, f"and nothing is sent: {len(s.raw) - before} bytes in 4 s", len(s.raw) == before)
    found = s.term.find(lambda _, n: n["k"] == "rate")
    speed = s.term.docs[found[0]][found[1]]["p"].get("value") if found else None
    s.note(f"── tokens per second: {speed}")
    check(s, "the wait for the answer counts", speed is not None and 100 < speed < 400)
    bodies = [x for x in (json.loads(line)["body"] for line in open(s.dir + "/log.jsonl")) if isinstance(x, dict) and x.get("tools")]
    asked = [json.dumps(x["messages"], ensure_ascii=False) for x in bodies]
    first, second = "User message: orchestration request", "bulk classification"
    check(s, "the first request has one notice before its message", first in asked[0] and asked[0].index(first) < asked[0].index("orchestrate it") and second not in asked[0])
    check(s, "the second has the other before the later message", second in asked[1] and asked[1].index(second) < asked[1].index("😀 jevify it") and asked[1].count(first) == 1)
    s.dump("the end")
    check(s, "no notice is shown", first not in "\n".join(s.out))


def top(*steps): return [{**step, "when": ["START", "!" + JUDGE, "!composer-prediction", "!<conversation>"]} for step in steps]


# What only omb is asked: its cards and its login have names of their own.
ONLY_OMB = ("words", "kill_login", "approve_tray", "chart", "chart_rows", "status", "native_login", "native_console", "native_hotkeys", "native_rule", "vim_native", "vim_plain")
VIM = "  vimMode: true\n  vimStartMode: normal\n"
OWN = {
    "words": (words, dict(config="composer:\n  tokenRate: true\n", args=[*M[:-1], M[-1] + ",task,eval"], script=[tool(("bash", {"command": "sleep 5"})), burst(), done])),
    "native_login": (native_login, dict(config="", args=M, script=[done])),
    "native_console": (native_console, dict(config="tools:\n  approvalMode: yolo\n", args=M, script=[tool(("bash", {"command": "printf '\\033]0;fixture-console-title\\007\\033[31mCOLOR-ROW\\033[0m\\n'; read -r line", "pty": True})), done])),
    "native_hotkeys": (native_hotkeys, dict(config="", args=M, script=[done])),
    "native_rule": (native_rule, dict(config="", args=M, script=[said("RECORDER_RULE_TRIGGER"), done], files={"h/.omp/agent/rules/recorder.md": '---\ncondition: "RECORDER_RULE_TRIGGER"\nscope: text\n---\nRecorder rule reminder\n'})),
    "vim_native": (vim_edit, dict(config="", tui=VIM, args=M, script=[done])),
    "vim_plain": (vim_edit, dict(config="", tui=VIM, env={"TERM_PROGRAM": "", "TERN_TSP": "0"}, args=M, script=[done])),
    "approve": (approve, dict(config=ASK, args=M, script=[tool(("bash", {"command": "printf 'a\\n' > made.txt; echo made"})), done])),
    "two": (two, dict(config=ASK, args=M, script=[tool(("bash", {"command": "echo a > one.txt"}), ("bash", {"command": "echo b > two.txt"})), done])),
    "images": (images, dict(config="", args=M, script=[said(HOSTILE)])),
    "sends": (sends, dict(config="", args=M, files={"w/secret.txt": "the words of the file"}, script=[done, done, done])),
    "unseen": (unseen, dict(config=ASK, args=M, script=[tool(("bash", {"command": "printf 'a\\n' > made.txt"})), done])),
    "kill_login": (kill_login, dict(config="tools:\n  approvalMode: yolo\n", args=[*M[:-1], M[-1] + ",task"], env={"TERM_PROGRAM": "tern", "TERM_PROGRAM_VERSION": "0"},
        script=[*top(spawn(A), said("Waiting."), *[said("Noted.")] * 4), to("ALPHA", tool(("bash", {"command": "echo a > began.txt; /bin/sleep 3000"}))), *JUDGED, said("Beside.")])),
    "approve_tray": (approve_tray, dict(config="tools:\n  approvalMode: write\n  approval:\n    task: allow\n", args=[*M[:-1], M[-1] + ",task"],
        script=[*top(spawn(A), said("Waiting."), tool(("bash", {"command": "printf 'a\\n' > made.txt"})), done), to("ALPHA", slow(said("Never."), 600_000)), *JUDGED, said("Beside.")])),
    "chart": (chart, dict(config="", args=M, script=[said(REPORT), done])),
    "chart_rows": (chart_rows, dict(config="", args=M, env={"TERM_PROGRAM": "tern", "TERN_TSP": "0"}, script=[said(REPORT), done])),
    "undo": (undo, dict(config="", args=M, script=[done])),
    "status": (status, dict(config="", args=M, script=[done])),
    "undo_question": (undo_question, dict(config=ASK, args=M, script=[tool(("bash", {"command": "printf 'a\\n' > made.txt"})), done])),
    "off": (silent, dict(config="", args=M, env={"TERM_PROGRAM": "tern", "TERN_TSP": "0"}, script=[done])),
    "token": (token, dict(config="tools:\n  approvalMode: yolo\n", args=M, env={"TERM_PROGRAM": "tern", "OSC7577_TOKEN": "abcdefghijklmnopqrstuvwxyz012345"}, script=[tool(("bash", {"command": "printf %s \"$OSC7577_TOKEN\" | wc -c > seen.txt"})), done])),
    "silent": (silent, dict(config="", args=M, script=[done])),
    "mute": (mute, dict(config="", args=M, script=[done])),
}


def main():
    if len(sys.argv) < 4 or sys.argv[1] not in ("omp", "omb"): raise SystemExit(__doc__)
    isolate(sys.argv[2])
    program, work, given = sys.argv[1], os.path.abspath(sys.argv[2]), os.path.abspath(sys.argv[3])
    for name in sys.argv[4:] or [n for n in OWN if program == "omb" or n not in ONLY_OMB]:
        play, spec = OWN[name]
        # In omb Tern draws only when the user wants it.
        if program == "omb":
            native = "false" if name == "vim_plain" else "true"
            spec = {**spec, "config": spec["config"] + f"\ntui:\n  native: {native}\n" + spec.get("tui", "")}
        SCENARIOS[name] = {"env": {"TERM_PROGRAM": "tern", "TERM_PROGRAM_VERSION": "0"}, "size": (40, 120), **spec, "steps": []}  # `spec` may name an environment of its own
        s = TernSession(program, given, work, name)
        s.mode, s.mute_after = ("silent", 0) if name == "silent" else ("mute", 3) if name == "mute" else ("answer", 0)
        try:
            play(s)
            if s.proc.poll() is None: s.send("\x03"); s.pump(0.3); s.send("\x03"); s.finish(15)
        finally:
            for pid, _ in screens.processes("SCREENS_RUN=" + s.dir):
                try: os.kill(pid, 9)
                except OSError: pass
            s.server.kill(); s.server.wait()
        t = s.term
        s.note(f"── {t.frames} frames, longest part {t.biggest} bytes, verbs {sorted({x['verb'] for x in t.log if x['dir'] == 'out'})}, refused operations: {t.errors or 'none'}")
        with open(f"{work}/{program}/{name}.txt", "w") as f: f.write("\n".join(s.out) + "\n")
        with open(f"{work}/{program}/{name}.jsonl", "w") as f: f.writelines(json.dumps(x, ensure_ascii=False) + "\n" for x in t.log)
        print(f"{name}: {sum(x.startswith('!!') for x in s.out)} waits failed, {t.frames} frames, {len(t.errors)} refused", flush=True)


if __name__ == "__main__": main()
