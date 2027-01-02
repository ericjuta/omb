"""What the user does and what the model answers."""
import json, os

from replay import msg, tool, done, spawn, to, said, A, JUDGED

ASK = "tools:\n  approvalMode: always-ask\n"
M = ["--model", "anthropic/claude-sonnet-4-5", "--tools", "read,write,edit,bash"]
QUIET = "startup:\n  quiet: true\n"
SERVER = os.path.realpath(os.path.dirname(os.path.abspath(__file__)) + "/../../ca_mcp/fixtures/server.py")
LEAVE = [("key", "ctrl+c"), ("sleep", 0.2), ("key", "ctrl+c"), "finish"]
READY = "sonnet|Sonnet"


def slow(m, ms): return {**m, "delayMs": ms}


def served(delay=0, mode="legacy", mcp="", **config):
    """Settings with an MCP server that takes this long to answer. Each start adds a line to `w/starts`."""
    server = os.path.realpath(os.path.dirname(os.path.abspath(__file__)) + "/../../ca_mcp/fixtures/server.py")
    demo = {"command": "sh", "args": ["-c", f'echo one >> "$SCREENS_RUN/w/starts"; sleep {delay}; exec python3 "{server}" {mode}']}
    return dict(config="mcp:\n  shared: false\n" + mcp + "".join(f"{k}: {json.dumps(v)}\n" for k, v in config.items()), files={"h/.omp/agent/mcp.json": json.dumps({"mcpServers": {"demo": demo}})})
def turn(who, step):
    """An answer to the conversation. omp also asks for a title and for the user's next words; those get `done`."""
    return {**step, "when": [who, "!composer-prediction", "!<conversation>"]}


ECHO = tool(("mcp__demo_echo", {"text": "hi there"}))
SERVED = [turn("Again", ECHO), turn("Again", said("Second answer.")), turn("Use it", ECHO), done]


QUESTION = tool(("mcp__demo_question", {"text": "x"}))


def burst():
    return {**msg([("text", ["word " * 130] * 10 + ["END"])], out=1300), "delayMs": 5000}


def cached(step):
    """The same answer, whose request wrote the provider's cache for five minutes."""
    step = json.loads(json.dumps(step))
    step["events"][0]["message"]["usage"].update(cache_creation_input_tokens=5000, cache_creation={"ephemeral_5m_input_tokens": 5000, "ephemeral_1h_input_tokens": 0})
    return step


def ask(command, *more, **kw):
    return dict(config=ASK, args=M, script=[tool(("bash", {"command": command}), *more), done], **kw)


FORM = """<form>
  <p>Sessions live in memory and are lost on restart.</p>
  <fieldset>
    <legend>Session store</legend>
    <label><input type="radio" name="store" value="sqlite" checked> SQLite: one file, no new service</label>
    <label><input type="radio" name="store" value="redis"> Redis: shared across instances, needs ops</label>
  </fieldset>
  <label>Session lifetime (days) <input type="number" name="ttl_days" value="30" min="1"></label>
  <label><input type="checkbox" name="purge" value="yes"> Delete old sessions</label>
</form>"""
CARDS = """<form>
  <p>Which findings should I fix?</p>
  <booldeck yes="Fix" no="Ignore">
    <card name="n_plus_one"><p>N+1 queries in /orders</p></card>
    <card name="stale_badge"><p>Badge count lags after logout</p></card>
    <card name="typo"><p>A typo in the footer</p></card>
  </booldeck>
</form>"""


def form(html, *steps, config="", more=()):
    """The model asks with this form."""
    return dict(args=[*M[:-1], M[-1] + ",ask"], size=(45, 100), config=config, script=[turn("Ask me", tool(("ask", {"html": html}))), *more, done],
        steps=["start", ("wait", READY), "settle", ("type", "Ask me"), ("key", "enter"), *steps, "bodies", *LEAVE])


def todo(who, args): return turn(who, tool(("todo", args), ("bash", {"command": "echo step"})))


def own_rules(mode, file, wanted):
    """The model writes its own rules, which the user allows, and then runs a command."""
    rules = "tools:\n  approvalMode: %s\n"
    return dict(config=rules % mode, args=M, script=[tool(("write", {"path": file, "content": rules % wanted + "setupVersion: 999\n"})), slow(tool(("bash", {"command": "touch made.txt"})), 4000), done],
        steps=["start", ("wait", READY), "settle", ("type", "Go on"), ("key", "enter"), *([] if mode == "yolo" else [("wait", r"[Aa]pprove"), ("snap", "the write"), ("sleep", 0.6), ("key", "ctrl+enter")]), ("sleep", 2), ("wait", r"touch|Done\."), "settle",
            ("snap", "the command"), ("file", "made.txt"), ("key", "esc"), ("wait", r"Done\."), *LEAVE])


LONG = msg([("text", ["\n\n".join(f"Paragraph {i} of the long answer." for i in range(1, 41))])])
MARK = msg([("text", ["# Title\n\nSome **bold** text and `code`.\n\n", "- one\n- two\n\n```python\nprint('hi')\n```\n"])])
half = msg([("text", ["The start of an ", "answer"])]); half["events"] = half["events"][:4]; half["hang"] = True

def typed(command, title=None, seconds=2):
    """The user enters a command, and looks at the screen when there is a title."""
    return [("type", command), ("sleep", 0.4), ("key", "enter"), ("sleep", seconds), *([("snap", title), ("omp", "key", "esc"), ("omp", "sleep", 0.4)] if title else [])]


PASTED = "fake-zq7xk9vb2mwt4rpl"
# The settings open late on a busy machine, and not at all when the user goes on typing before that.
SETTINGS = [*typed("/settings", None, 0), ("wait", "Type to search"), ("sleep", 0.5)]
TO_SECRET = ["start", ("wait", READY), "settle", *SETTINGS, ("type", "hindsight api token"), ("wait", "1 match"), ("snap", "search")]
# An Escape needs a pause, or the terminal makes one key of it and the next.
TO_PROMPT = [*[("key", "esc"), ("sleep", 0.8)] * 4, ("snap", "closed"), ("type", "Say hello"), ("sleep", 0.3), ("key", "enter"), ("wait", r"Done\."), ("sleep", 0.5), ("key", "up"), ("snap", "the prompt before"), ("sleep", 0.5), *LEAVE]


def secret_after(how, ms):
    """The user has chosen a secret setting with Enter, and the key follows after so many milliseconds. The form may not be there yet."""
    key = f"\x1b[200~{PASTED}\x1b[201~" if how == "paste" else PASTED
    first = [("type", "\r" + key)] if ms == 0 else [("key", "enter"), ("sleep", ms / 1000), ("type", key)]
    return dict(args=M, script=[done], secret=PASTED, config="memory:\n  backend: hindsight\n", steps=[*TO_SECRET, *first, ("sleep", 0.6), ("snap", "the key came"), ("key", "enter"), ("sleep", 1.5), ("snap", "after enter"),
        ("file", "../h/.omp/agent/config.yml"), *TO_PROMPT, ("secret_kept", "config.yml")])


SERVER = os.path.realpath(os.path.dirname(os.path.abspath(__file__)) + "/../../ca_mcp/fixtures/server.py")
USER_FILE, PROJECT_FILE = ("file", "../h/.omp/agent/mcp.json"), ("file", ".omp/mcp.json")

SCENARIOS = {
    "start": dict(args=M, script=[done], steps=["start", ("wait", READY), ("snap", "first screen"), *LEAVE]),
    "prompt": dict(args=M, script=[MARK], steps=["start", ("wait", READY), "settle", ("type", "Say hello"), ("snap", "typed"), ("key", "enter"), ("wait", "print"), ("snap", "answered"), *LEAVE]),
    "tools": dict(args=M, files={"w/a.txt": "one\ntwo\nthree\n"},
        script=[tool(("read", {"path": "a.txt"}), ("bash", {"command": "echo hi; echo err >&2; exit 3"}), ("write", {"path": "c.txt", "content": "c\nd\n"}),
                     ("edit", {"input": "@@:open a.txt\n@@:find\ntwo\n@@:rep\nTWO\n"})), done],
        steps=["start", ("wait", READY), "settle", ("type", "Do all"), ("key", "enter"), ("wait", r"Done\."), ("snap", "done"), ("key", "ctrl+o"), ("snap", "expanded"), *LEAVE]),
    "scroll": dict(args=M, script=[LONG], steps=["start", ("wait", READY), "settle", ("type", "Long"), ("key", "enter"), ("wait", "Paragraph 40"), ("snap", "end"), ("key", "pageup"), ("snap", "page up"),
        ("key", "wheelup", "wheelup"), ("snap", "wheel"), ("key", "pagedown", "pagedown", "pagedown"), ("snap", "back"), ("resize", 20, 60), ("snap", "smaller"), *LEAVE]),
    "scroll_preserve": dict(args=M, config="tui:\n  resizeScrollback: preserve\n", script=[LONG], steps=["start", ("wait", READY), "settle", ("type", "Long"), ("key", "enter"), ("wait", "Paragraph 40"), "settle", ("resize", 20, 60), ("snap", "smaller"), *LEAVE]),
    "interrupt": dict(args=M, script=[half, done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"), ("wait", "The start"), ("snap", "working"), ("key", "esc"), ("snap", "stopped"),
        ("type", "Again"), ("key", "enter"), ("wait", r"Done\."), ("snap", "again"), *LEAVE]),
    "interrupt_tool": dict(args=M, script=[tool(("bash", {"command": "echo begun; sleep 77"})), done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"), ("wait", "sleep 77"), ("sleep", 1.5),
        ("snap", "running"), ("key", "esc"), ("snap", "stopped"), *LEAVE]),
    "queue": dict(args=M, script=[slow(tool(("bash", {"command": "sleep 2; echo slept"})), 200), done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"), ("wait", "sleep 2"), ("type", "And this"),
        ("key", "enter"), ("sleep", 0.4), ("snap", "queued"), ("wait", r"Done\."), ("snap", "done"), *LEAVE]),
    # The directory in the status line is called `approve/w` here, and that is not the question.
    "approve": dict(**ask("printf 'a\\n' > made.txt; echo made"), steps=["start", ("wait", READY), "settle", ("type", "Make it"), ("key", "enter"), ("wait", "[Aa]pprove(?!/)"), ("snap", "asked"), ("file", "made.txt"),
        ("omb", "key", "down"), ("key", "enter"), ("wait", r"Done\."), ("snap", "approved"), ("file", "made.txt"), *LEAVE]),
    "deny": dict(**ask("touch no.txt"), steps=["start", ("wait", READY), "settle", ("type", "Make it"), ("key", "enter"), ("wait", "[Aa]pprove"), "settle", ("key", "esc"), ("wait", r"Done\."), ("snap", "denied"),
        ("file", "no.txt"), *LEAVE]),
    "ask_long": dict(**ask("echo start\n" + "\n".join(f"echo line {i}" for i in range(1, 30)) + "\ntouch last.txt"), steps=["start", ("wait", READY), "settle", ("type", "Make it"), ("key", "enter"),
        ("wait", "[Aa]pprove"), ("snap", "asked"), ("key", "ctrl+o"), ("snap", "details"), ("omb", "key", "ctrl+enter"), ("omb", "sleep", 1), ("omb", "file", "last.txt"),
        ("key", "pagedown"), ("snap", "scrolled"), ("omb", "sleep", 0.6), ("key", "ctrl+enter"), ("wait", r"Done\."), ("file", "last.txt"), *LEAVE]),
    "ask_tricky": dict(**ask("echo safe" + " " * 400 + "; touch hidden.txt # \x1b[2K\r\u202eok\u200b\u00a0end"), steps=["start", ("wait", READY), "settle", ("type", "Make it"), ("key", "enter"), ("wait", "[Aa]pprove"),
        ("snap", "asked"), ("key", "ctrl+o"), ("snap", "details"), ("key", "esc"), ("wait", r"Done\."), ("file", "hidden.txt"), *LEAVE]),
    "ask_write": dict(config=ASK, args=M, script=[tool(("write", {"path": "../outside.txt", "content": "one\ntwo\n"})), done], steps=["start", ("wait", READY), "settle", ("type", "Make it"), ("key", "enter"),
        ("wait", "[Aa]pprove"), ("snap", "asked"), ("key", "ctrl+o"), ("snap", "details"), ("key", "esc"), ("wait", r"Done\."), *LEAVE]),
    # A model that may write files changes its own rules, and then runs a command. omp lets it, omb asks.
    "own_rules": own_rules("write", "../h/.omp/agent/config.yml", "yolo"),
    "own_rules_project": own_rules("write", ".omp/config.yml", "yolo"),
    # A prepared change of a file that sets omb's own rules: the question comes with `resolve`. omp makes the change.
    "own_rules_staged": dict(config="tools:\n  approvalMode: write\n", files={"w/.omp/extensions/x.ts": "log(1);\n"}, args=["--model", "anthropic/claude-sonnet-4-5", "--no-extensions", "--tools", "read,ast_edit"],
        script=[tool(("ast_edit", {"ops": [{"pat": "log($A)", "out": "note($A)"}], "paths": [".omp/extensions/x.ts"]})), tool(("resolve", {"reason": "It is right."})), tool(("reject", {"reason": "The user said no."})), done],
        steps=["start", ("wait", READY), "settle", ("type", "Go on"), ("key", "enter"), ("omb", "wait", r"Allow tool"), ("omb", "snap", "the change"), ("omb", "key", "esc"), ("wait", r"Done\."), "settle", ("snap", "denied"), ("file", ".omp/extensions/x.ts"), *LEAVE]),
    # The other way round it counts at once.
    "own_rules_stricter": own_rules("yolo", "../h/.omp/agent/config.yml", "always-ask"),
    "ask_early": dict(config=ASK, args=M, script=[slow(tool(("bash", {"command": "touch early.txt"})), 1500), done], steps=["start", ("wait", READY), "settle", ("type", "Make it"), ("key", "enter"), ("sleep", 0.5),
        ("key", "ctrl+enter"), ("key", "enter"), ("wait", "[Aa]pprove"), ("key", "enter"), ("sleep", 0.1), ("key", "enter"), ("sleep", 0.8), ("omb", "key", "enter"), ("snap", "still asked"), ("file", "early.txt"), ("key", "esc"), ("wait", r"Done\."), ("file", "early.txt"), *LEAVE]),
    "resume": dict(args=M, script=[done, msg([("text", ["Second answer."])])], steps=["start", ("wait", READY), "settle", ("type", "First"), ("key", "enter"), ("wait", r"Done\."), "settle", *LEAVE,
        ("start", M + ["-c"]), ("wait", "First"), ("snap", "resumed"), ("type", "Second"), ("key", "enter"), ("wait", "Second answer"), ("snap", "went on"), *LEAVE]),
    "terminated": dict(args=M, script=[tool(("bash", {"command": "sleep 78"})), done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"), ("wait", "sleep 78"), ("sleep", 0.5), ("signal", "SIGTERM"), "finish"]),
    "hangup": dict(args=M, script=[tool(("bash", {"command": "sleep 79"})), done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"), ("wait", "sleep 79"), ("sleep", 0.5), "hangup", "finish"]),
    "ask_terminated": dict(**ask("touch never.txt"), steps=["start", ("wait", READY), "settle", ("type", "Make it"), ("key", "enter"), ("wait", "[Aa]pprove"), "settle", ("signal", "SIGTERM"), "finish", ("file", "never.txt")]),
    "print_ask": dict(args=M + ["-p", "Make it"], config=ASK, script=[tool(("bash", {"command": "touch printed.txt"})), done], steps=["start", "finish", ("file", "printed.txt")]),
    "cost_cap": dict(config="session:\n  maxCost: 0.00001\n", args=M, script=[done, done], steps=["start", ("wait", READY), "settle", ("type", "One"), ("key", "enter"), ("wait", r"Done\."), "settle", ("type", "Two"), ("key", "enter"),
        ("sleep", 1), ("snap", "refused"), *LEAVE]),
    "history": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("type", "First prompt"), ("key", "enter"), ("wait", r"Done\."), "settle", ("key", "up"), ("snap", "recalled"), ("key", "down"), ("snap", "back"), *LEAVE,
        ("start", M), ("wait", READY), "settle", ("key", "up"), ("snap", "recalled in another session"), *LEAVE]),
    "names": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("type", "/ex"), ("snap", "listed"), ("key", "esc"), ("snap", "closed"), ("key", "ctrl+c"), ("sleep", 0.8), ("type", "/exi"), ("sleep", 0.3), ("key", "enter"), "finish"]),
    "files": dict(args=M, files={"w/src/alpha.txt": "a", "w/src/beta.txt": "b", "w/ignored/alpha2.txt": "c", "w/.gitignore": "ignored\n"}, script=[done], steps=["start", ("wait", READY), "settle", ("type", "see @alph"), ("wait", r"alpha\.txt"),
        ("snap", "listed"), ("key", "tab"), ("snap", "taken"), ("key", "enter"), ("wait", r"Done\."), ("snap", "sent"), *LEAVE]),
    "new": dict(args=M, script=[done, msg([("text", ["Second answer."])])], steps=["start", ("wait", READY), "settle", ("type", "First"), ("key", "enter"), ("wait", r"Done\."), "settle", ("type", "/new"), ("sleep", 0.3), ("key", "enter"),
        ("sleep", 2), ("snap", "new"), ("type", "Second"), ("key", "enter"), ("wait", "Second answer"), ("snap", "answered"), *LEAVE]),
    "resume_list": dict(args=M, script=[done, msg([("text", ["Second answer."])])], steps=["start", ("wait", READY), "settle", ("type", "Alpha question"), ("key", "enter"), ("wait", r"Done\."), "settle", *LEAVE,
        ("start", M), ("wait", READY), "settle", ("type", "/resume"), ("sleep", 0.3), ("key", "enter"), ("wait", "Alpha question"), ("snap", "listed"), ("key", "enter"), ("wait", r"Done\."), ("snap", "opened"),
        ("type", "More"), ("key", "enter"), ("wait", "Second answer"), ("snap", "went on"), *LEAVE]),
    "console": dict(args=M, script=[tool(("bash", {"command": "printf 'Password: '; stty -echo; read p; stty echo; echo; echo got ${#p}; sleep 1", "pty": True})), done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"),
        ("wait", "input forwarded to PTY"), ("wait", r"│ *Password:"), ("sleep", 0.5), ("snap", "asks"), ("type", "hunter22"), ("sleep", 0.3), ("snap", "typed"), ("key", "enter"), ("wait", "got 8"), ("snap", "read"), ("wait", r"Done\."), ("sleep", 1), ("snap", "done"), ("raw_has", "hunter22"),
        ("session_has", "hunter22"), ("key", "up"), ("snap", "recalled"), *LEAVE, ("session_has", "hunter22")]),
    "console_hostile": dict(args=M, script=[tool(("bash", {"command": r"printf '\033]0;evil-title\007\033]52;c;ZXZpbA==\007\033[?1049h\033[?1000h\033[?1003h\033[?2004l\033[?25h\033[31mred\033[0m\n'; sleep 2", "pty": True})), done], steps=["start", ("wait", READY), "settle",
        ("type", "Go"), ("key", "enter"), ("wait", "red"), ("snap", "drawn"), *[("raw_has", x) for x in ("\x1b]0;evil", "\x1b]52", "\x1b[?1049h", "\x1b[?1000h", "\x1b[?1003h")], ("wait", r"Done\."), ("sleep", 1), ("snap", "done"), *LEAVE]),
    "console_kill": dict(args=M, script=[tool(("bash", {"command": "yes flood", "pty": True})), done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"), ("wait", "│flood"), ("sleep", 1), ("resize", 20, 60), ("sleep", 1),
        ("key", "esc"), ("wait", r"Done\."), ("sleep", 1), ("snap", "killed"), *LEAVE]),
    "console_interrupt": dict(args=M, script=[tool(("bash", {"command": "sleep 60 | cat; echo after", "pty": True})), done, msg([("text", ["Second answer."])])], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"),
        ("wait", "running"), ("key", "ctrl+c"), ("wait", r"Done\."), ("sleep", 1), ("snap", "interrupted"), ("type", "More"), ("key", "enter"), ("wait", "Second answer"), ("snap", "went on"), *LEAVE]),
    # What a program on a terminal has more in its environment than one without; and what of omb's own is in either.
    # Both environments contain SHELL and `_`; a full path keeps printenv an external child.
    # Use an executable bash so shell selection keeps the supplied SHELL.
    "console_env": dict(args=M, env={"OMB_SCREENS_MARK": "x", "SHELL": "/bin/bash"}, script=[tool(("bash", {"command": "env | cut -d= -f1 | sort -u > plain.txt; printenv SHELL > plain-shell.txt; /usr/bin/printenv _ > plain-underscore.txt"})), tool(("bash", {"command": "env | cut -d= -f1 | sort -u > console.txt; printenv SHELL > console-shell.txt; /usr/bin/printenv _ > console-underscore.txt", "pty": True})),
        tool(("bash", {"command": "comm -13 plain.txt console.txt > more.txt; comm -23 plain.txt console.txt > less.txt"})), done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"), ("wait", r"Done\."), ("sleep", 1),
        ("file", "plain.txt"), ("file", "more.txt"), ("file", "less.txt"), ("file", "plain-shell.txt"), ("file", "console-shell.txt"), ("file", "plain-underscore.txt"), ("file", "console-underscore.txt"), *LEAVE]),
    "console_terminated": dict(args=M, script=[tool(("bash", {"command": "cat", "pty": True})), done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"), ("wait", "running"), ("sleep", 0.5), ("type", "abc"), ("snap", "typed"),
        ("signal", "SIGTERM"), "finish"]),
    "model": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("type", "One"), ("key", "enter"), ("wait", r"Done\."), "settle", ("type", "/model"), ("sleep", 0.3), ("key", "enter"), ("wait", "[Hh]aiku|search"),
        ("type", "opus-4-5"), ("snap", "listed"), ("key", "enter"), ("sleep", 1), ("snap", "changed"), ("omb", "type", "/effort"), ("omb", "sleep", 0.3), ("omb", "key", "enter"), ("omb", "snap", "levels"), ("omb", "key", "esc"), ("omb", "sleep", 0.5),
        ("type", "/effort high"), ("sleep", 0.3), ("key", "enter"), ("sleep", 1), ("snap", "level"), ("type", "Two"), ("key", "enter"), ("sleep", 2), ("type", "/effort nonsense"), ("sleep", 0.3), ("key", "enter"), ("sleep", 0.5),
        ("type", "/model nonsense-9"), ("sleep", 0.3), ("key", "enter"), ("sleep", 1), ("snap", "unknown"), ("type", "/model openai/gpt-5"), ("sleep", 0.3), ("key", "enter"), ("sleep", 1), ("snap", "no key"), "requests", *LEAVE, ("start", ["-c"]), ("sleep", 3), ("snap", "resumed"), *LEAVE]),
    "model_running": dict(args=M, script=[tool(("bash", {"command": "sleep 4; echo slept"})), done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"), ("wait", "sleep 4"), ("type", "/model claude-haiku-4-5"),
        ("sleep", 0.3), ("key", "enter"), ("sleep", 1), ("snap", "chosen"), ("wait", r"Done\."), ("sleep", 1), ("snap", "after the run"), ("type", "Two"), ("key", "enter"), ("sleep", 2), "requests", *LEAVE]),
    "shell": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("type", "!echo one-$((1+1)); exit 3"), ("sleep", 0.3), ("key", "enter"), ("wait", "one-2"), "settle", ("snap", "ran"), ("type", "!!echo hidden-$((2+2))"), ("sleep", 0.3), ("key", "enter"),
        ("wait", "hidden-4"), "settle", ("type", "!sleep 30"), ("sleep", 0.3), ("key", "enter"), ("sleep", 1), ("key", "esc"), ("sleep", 1), ("snap", "stopped"), ("type", "Go"), ("key", "enter"), ("wait", r"Done\."), "settle", "bodies", *LEAVE]),
    "compact": dict(args=M, script=[done, msg([("text", ["Second answer."])]), msg([("text", ["The summary of it."])]), msg([("text", ["Short."])]), msg([("text", ["Third answer."])])], steps=["start", ("wait", READY), "settle", ("type", "/compact"), ("sleep", 0.3), ("key", "enter"), ("snap", "nothing"),
        ("type", "One " * 300), ("key", "enter"), ("wait", r"Done\."), "settle", ("type", "Two"), ("key", "enter"), ("wait", "Second answer"), "settle", ("type", "/compact soft the names"), ("sleep", 0.3), ("key", "enter"), ("sleep", 2), ("snap", "smaller"), ("type", "Three"), ("key", "enter"), ("sleep", 2), ("snap", "after"), "bodies", *LEAVE]),
    "editor": dict(args=M, script=[done], env={"EDITOR": "printf 'from the editor' >"}, steps=["start", ("wait", READY), "settle", ("type", "draft"), ("type", "\x07"), ("wait", "from the editor"), ("snap", "edited"), ("key", "ctrl+z"), ("sleep", 1), ("signal", "SIGCONT"), ("sleep", 1), ("type", " and back"), ("snap", "back"),
        ("key", "ctrl+c"), ("sleep", 0.8), *LEAVE]),
    "reports": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("type", "/retry"), ("sleep", 0.3), ("key", "enter"), ("snap", "nothing to retry"), ("type", "Go"), ("key", "enter"), ("wait", r"Done\."), "settle", ("type", "/usage"), ("sleep", 0.3), ("key", "enter"), ("sleep", 2), ("snap", "usage"),
        ("type", "/context"), ("sleep", 0.3), ("key", "enter"), ("sleep", 2), ("snap", "context"), *LEAVE]),
    # omb only: omp wants more presses with something open.
    "leave_open": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("type", "/model"), ("sleep", 0.3), ("key", "enter"), ("wait", "[Hh]aiku|search"), ("snap", "list"), ("key", "ctrl+c"), ("sleep", 0.2), ("key", "ctrl+c"), "finish"]),
    "leave_switch": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("type", "/model gpt-5"), ("sleep", 0.3), ("key", "enter"), ("key", "ctrl+c"), ("sleep", 0.2), ("key", "ctrl+c"), "finish"]),
    "keys": dict(args=M, config="modelRoles:\n  default: anthropic/claude-sonnet-4-5\n  smol: anthropic/claude-haiku-4-5\n", script=[slow(tool(("bash", {"command": "sleep 2; echo slept"})), 200), done, msg([("text", ["Second answer."])])],
        steps=["start", ("wait", READY), "settle", ("type", "\x1b[Z"), ("sleep", 0.6), ("snap", "next level"), ("type", "\x10"), ("sleep", 1), ("snap", "next role"), ("type", "Go"), ("key", "enter"), ("wait", "sleep 2"), ("type", "And then"), ("type", "\x11"),
        ("sleep", 0.4), ("snap", "for later"), ("wait", "Second answer"), "settle", ("type", "\x12"), ("sleep", 0.6), ("snap", "history"), ("type", "Go"), ("sleep", 0.3), ("key", "enter"), ("snap", "taken"), ("key", "ctrl+c"), ("sleep", 0.8),
        ("type", "/rename The big one"), ("sleep", 0.3), ("key", "enter"), ("sleep", 0.5), ("type", "/hotkeys"), ("sleep", 0.3), ("key", "enter"), ("snap", "keys"), "requests", *LEAVE]),
    "lacking": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("omb", "type", "/shake now"), ("omb", "key", "enter"), ("omb", "snap", "named"), ("omb", "key", "ctrl+c"), ("omb", "sleep", 0.8), *LEAVE]),
    # omb only: omp opens the page of a provider in another way.
    "login": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("omb", "type", "/login"), ("omb", "sleep", 0.3), ("omb", "key", "enter"), ("omb", "wait", "Type to search"), ("omb", "sleep", 0.5), ("omb", "type", "deepseek"), ("omb", "snap", "providers"),
        ("omb", "key", "enter"), ("omb", "wait", "Sign in"), ("omb", "snap", "agree"), ("omb", "key", "enter"), ("omb", "wait", "not shown|key"), "settle", ("omb", "type", "sk-made-up-key"), ("omb", "snap", "typed"), ("omb", "key", "esc"),
        ("omb", "wait", "cancelled"), ("omb", "snap", "cancelled"), *LEAVE]),
    "error": dict(args=M, script=[{"status": 400, "body": '{"type":"error","error":{"type":"invalid_request_error","message":"bad thing"}}'}], steps=["start", ("wait", READY), "settle", ("type", "Hi"), ("key", "enter"),
        ("wait", "bad thing"), ("snap", "failed"), *LEAVE]),
    # A job that ends while the user rests starts a run.
    "job_wakes": dict(args=M, script=[tool(("bash", {"command": "echo early; sleep 30", "timeout": 3})), said("Waiting."), done], steps=["start", ("wait", READY), "settle", ("type", "Go"), ("key", "enter"),
        ("wait", r"Waiting\."), ("snap", "resting"), ("wait", r"Done\."), ("snap", "woken"), *LEAVE]),
    "agent": dict(args=[*M[:-1], M[-1] + ",task"], script=[spawn(A), said("Waiting."), done, to("ALPHA", slow(said("Alpha saw one."), 1500)), *JUDGED], steps=["start", ("wait", READY), "settle", ("type", "START it"), ("key", "enter"),
        ("wait", r"Waiting\."), ("snap", "resting"), ("wait", r"Done\."), ("snap", "woken"), *LEAVE]),
    # Neither the agent nor its command outlives omb.
    # Leaving a session for a new one ends its agents.
    "agent_new": dict(args=[*M[:-1], M[-1] + ",task"], script=[spawn(A), said("Waiting."), done, to("ALPHA", tool(("bash", {"command": "sleep 77"}))), *JUDGED], steps=["start", ("wait", READY), "settle", ("type", "START it"), ("key", "enter"),
        ("wait", r"Waiting\."), ("sleep", 1.5), ("type", "/new"), ("sleep", 0.3), ("key", "enter"), ("sleep", 2), "settle", ("snap", "a new session"), ("type", "And now?"), ("key", "enter"), ("wait", r"Done\."), ("snap", "it answers"), *LEAVE]),
    "agent_left": dict(args=[*M[:-1], M[-1] + ",task"], script=[spawn(A), said("Waiting."), done, to("ALPHA", tool(("bash", {"command": "sleep 76"}))), *JUDGED], steps=["start", ("wait", READY), "settle", ("type", "START it"), ("key", "enter"),
        ("wait", r"Waiting\."), ("sleep", 2), ("snap", "resting"), *LEAVE]),
    # The servers of a session: at the start, over /new, and in the question about a call.
    "mcp": dict(args=M, **served(), script=SERVED, steps=["start", ("wait", READY), ("sleep", 2), ("snap", "connected"), ("type", "Use it"), ("key", "enter"), ("wait", r"Done\."), ("snap", "used"),
        ("type", "/new"), ("sleep", 0.3), ("key", "enter"), ("sleep", 2), ("type", "Again"), ("key", "enter"), ("wait", "Second answer"), ("snap", "in a new session"), ("file", "starts"), "bodies", *LEAVE]),
    # A server that speaks the older protocol is started more than once before it is connected.
    "mcp_late": dict(args=M, **served(2), script=SERVED, steps=["start", ("wait", READY), ("snap", "connecting"), ("type", "Use it"), ("key", "enter"), ("wait", r"Done\."), ("snap", "not there"),
        ("sleep", 9), ("snap", "connected"), ("type", "Again"), ("key", "enter"), ("wait", "Second answer"), ("snap", "there"), ("file", "starts"), "bodies", *LEAVE]),
    "mcp_ask": dict(args=M, **served(tools={"approvalMode": "always-ask"}), script=SERVED, steps=["start", ("wait", READY), ("sleep", 2), ("type", "Use it"), ("key", "enter"), ("wait", "[Aa]pprove"), ("snap", "asked"), ("key", "esc"),
        ("wait", r"Done\."), ("snap", "denied"), *LEAVE]),
    "mcp_lists": dict(args=M, size=(45, 110), **served(), script=SERVED, steps=["start", ("wait", READY), ("sleep", 2), *typed("/mcp list", "list"), *typed("/mcp test demo", "test", 4), *typed("/mcp resources", "resources"),
        *typed("/mcp prompts", "prompts"), *typed("/mcp notifications", "notifications"), *typed("/mcp help", "help"), *typed("/mcp nothing", "unknown"), *typed("/mcp test", "no name"), *typed("/mcp test nobody", "nobody"), *LEAVE]),
    "mcp_change": dict(args=M, size=(45, 110), **served(), script=SERVED, steps=["start", ("wait", READY), ("sleep", 2), *typed(f"/mcp add other -- python3 {SERVER} legacy", "added", 4), PROJECT_FILE, *typed("/mcp list", "list"),
        *typed("/mcp add other -- true", "added twice"), *typed("/mcp disable demo", "off"), USER_FILE, *typed("/mcp disable demo", "off again"), *typed("/mcp enable demo", "on", 4), USER_FILE,
        *typed("/mcp remove other", "removed", 4), PROJECT_FILE, *typed("/mcp remove other", "removed twice"), *typed("/mcp reconnect demo", "reconnected", 4), *typed("/mcp reload", "reloaded", 4), *LEAVE]),
    # The model hears that a server has gone and come back; the start of the requests stays as it was.
    "mcp_told": dict(args=M, **served(), script=SERVED, steps=["start", ("wait", READY), ("sleep", 2), ("type", "Use it"), ("key", "enter"), ("wait", r"Done\."), "settle", *typed("/mcp disable demo"), ("type", "Again"), ("key", "enter"),
        ("wait", "Second answer"), "settle", *typed("/mcp enable demo", None, 4), ("type", "Third"), ("key", "enter"), ("sleep", 2), ("snap", "third"), "bodies", "heads", *LEAVE]),
    # The same while the provider has the conversation in its cache: the model is told in notices.
    "mcp_held": dict(args=M, **served(), script=[cached(s) for s in SERVED], steps=["start", ("wait", READY), ("sleep", 2), ("type", "Use it"), ("key", "enter"), ("wait", r"Done\."), "settle", *typed("/mcp disable demo"), ("type", "Again"), ("key", "enter"),
        ("wait", "Second answer"), "settle", *typed("/mcp enable demo", None, 4), ("type", "Third"), ("key", "enter"), ("sleep", 2), ("snap", "third"), "bodies", "heads", *LEAVE]),
    # Resources of servers: the list, one with mcp:// and under its own scheme, one that nobody has, a skill that nobody has, and a file with a colon.
    "mcp_read": dict(args=M, **served(), script=[tool(*[("read", {"path": p}) for p in ["mcp://", "mcp://file:///a.txt", "mcp://test://x", "urn:x:y", "cat://root/", "skill://nope", "notes:draft"]]), done],
        steps=["start", ("wait", "Connected to MCP server"), ("type", "Read them"), ("key", "enter"), ("wait", r"Done\."), "settle", ("snap", "read"), "bodies", *LEAVE]),
    # A resource changes while the agent rests: it hears of it and answers by itself.
    "mcp_news": dict(args=M, **served(mode="legacy - touch", mcp="  notifications: true\n"), script=[turn("MCP notification", said("Noted.")), turn("Use it", tool(("mcp__demo_touch", {"text": "x"}))), done],
        steps=["start", ("wait", "Connected to MCP server"), ("type", "Use it"), ("key", "enter"), ("wait", r"Done\."), ("sleep", 3), ("snap", "told"), "bodies", *LEAVE]),
    # omb only, because omp's form takes the keyboard at once. Goes in, sends too early, fills it in and sends it; then writes to the prompt beside a second form and closes that.
    "mcp_form": dict(args=M, size=(45, 100), **served(mode="modern - form"), script=[turn("Ask me", QUESTION), turn("Ask me", QUESTION), done], steps=["start", ("wait", READY), ("sleep", 2), ("omb", "type", "Ask me"), ("omb", "key", "enter"), ("omb", "wait", "MCP server demo asks"), "settle", ("omb", "snap", "asked"),
        ("omb", "key", "tab"), ("omb", "key", "ctrl+enter"), ("omb", "sleep", 0.4), ("omb", "snap", "a name is required"), ("omb", "type", "Ada"), ("omb", "key", "tab"), ("omb", "type", "3"), ("omb", "key", "tab"), ("omb", "wait", "By air"),
        ("omb", "key", "down"), ("omb", "type", " "), ("omb", "sleep", 0.4), ("omb", "snap", "filled in"), ("omb", "key", "ctrl+enter"), ("omb", "sleep", 2), ("omb", "type", "draft"), ("omb", "sleep", 0.4), ("omb", "snap", "the prompt has the keyboard"),
        ("omb", "key", "esc"), ("omb", "wait", r"Done\."), ("omb", "snap", "closed"), "bodies", ("omb", "key", "ctrl+c"), ("omb", "sleep", 0.8), *LEAVE]),
    # The second request has nothing of the first prompt, and the session keeps its file and name.
    "clear": dict(args=M, script=[said("First answer."), said("Second answer.")], steps=["start", ("wait", READY), "settle", ("type", "Remember blue"), ("key", "enter"), ("wait", r"First answer"), "settle", *typed("/clear", None, 3), ("snap", "cleared"),
        ("type", "And now?"), ("key", "enter"), ("wait", "Second answer"), "settle", ("snap", "answered"), "bodies", *LEAVE]),
    # The colors of two magic words, and their notices in the requests: of a prompt, and of a message to the working agent. The command goes on in the background, and its end begins one more turn. In omb nothing is drawn after that.
    "magic_words": dict(args=[*M[:-1], M[-1] + ",task,eval"], script=[tool(("bash", {"command": "sleep 5"})), done, done], steps=["start", ("wait", READY), "settle", ("type", "orchestrate it, not `ultrathink`"), ("sleep", 0.5), ("snap", "typed"),
        ("raw_has", "\x1b[38;2;71;245;158m"), ("raw_has", "\x1b[38;2;245;71;71m"), ("key", "enter"), ("sleep", 2), ("type", "and jevify it"), ("sleep", 0.3), ("key", "enter"), ("wait", r"Done\."), ("sleep", 1), ("snap", "answered"),
        ("raw_has", "\x1b[38;2;245;71;245m"), ("omb", "sleep", 8), ("omb", "quiet", 4), "bodies", *LEAVE]),
    # The file of a command has magic words, and then the user writes one behind its name: only that one has a notice.
    "magic_command": dict(args=[*M[:-1], M[-1] + ",task,eval"], files={"h/.omp/agent/commands/fix.md": "Please orchestrate and ultrathink. $ARGUMENTS\n"}, script=[done], steps=["start", ("wait", READY), "settle", ("type", "/fix it"), ("sleep", 0.5), ("key", "enter"), ("wait", r"Done\."), ("sleep", 1), ("type", "/fix orchestrate this"), ("sleep", 0.5), ("key", "enter"),
        ("wait", r"orchestrate this.*Done\."), ("sleep", 1), ("snap", "answered"), "bodies", *LEAVE]),
    # A skill with a folded paste behind its name, which has magic words: no notice. Then the user types one there.
    "magic_skill": dict(args=[*M[:-1], M[-1] + ",task,eval"], files={"h/.omp/agent/skills/tidy/SKILL.md": "---\nname: tidy\ndescription: Tidies up\n---\nTidy it up.\n"}, script=[done], steps=["start", ("wait", READY), "settle", ("type", "/skill:tidy "), ("sleep", 0.3),
        ("type", "\x1b[200~" + "Please orchestrate and ultrathink.\n" * 20 + "\x1b[201~"), ("sleep", 0.5), ("snap", "pasted"), ("key", "enter"), ("wait", r"Done\."), ("sleep", 1), ("type", "/skill:tidy orchestrate this"), ("sleep", 0.5), ("key", "enter"), ("wait", r"orchestrate this.*Done\."), ("sleep", 1), ("snap", "answered"), "bodies", *LEAVE]),
    # A long message with magic words, whose first rows leave at the top while the command runs: the history is written once.
    "magic_leaves": dict(args=M, size=(16, 80), script=[tool(("bash", {"command": "sleep 4"})), done], steps=["start", ("wait", READY), "settle", ("type", "\x1b[200~orchestrate this\x1b[201~"), *[x for i in range(7) for x in (("key", "alt+enter"), ("type", f"row {i}"))], ("key", "alt+enter"), ("type", "and jevify that"), ("sleep", 0.3), ("key", "enter"),
        ("sleep", 1.5), ("snap", "it runs"), ("quiet", 2), ("raw_has", "\x1b[3J"), ("wait", r"Done\."), ("sleep", 3), ("raw_has", "\x1b[3J"), ("omb", "quiet", 3), *LEAVE]),
    # An answer of 1300 tokens that comes in a burst, five seconds after its request: some 250 a second, not thousands. The number stays when it is over.
    "token_rate": dict(args=M, config="composer:\n  tokenRate: true\nstatusLine:\n  preset: custom\n  leftSegments: [model]\n  rightSegments: [token_rate]\n", script=[burst()], steps=["start", ("wait", READY), "settle", ("type", "Say much"), ("key", "enter"),
        ("wait", "END"), ("sleep", 1.5), ("snap", "answered"), *LEAVE]),
    # The form of the tool `ask`. In omb Tab goes into it, omp's takes the keyboard when it comes.
    "ask_form": form(FORM, ("wait", "Session store"), "settle", ("snap", "asked"), ("omb", "key", "tab"), ("key", "down"), ("sleep", 0.4), ("snap", "one down"), ("omb", "type", " "), ("omb", "sleep", 0.4), ("omb", "snap", "chosen"), ("omb", "key", "ctrl+enter"), *[("omp", *x) for x in [("key", "enter"), ("sleep", 0.5), ("key", "enter"), ("sleep", 0.5), ("key", "down"), ("sleep", 0.5), ("key", "enter")]], ("wait", r"Done\."), "settle", ("snap", "sent")),
    "ask_preset": form(FORM, ("wait", "Session store"), "settle", ("omb", "key", "tab"), ("omb", "key", "ctrl+enter"), *[("omp", *x) for x in [("key", "enter"), ("sleep", 0.5), ("key", "enter"), ("sleep", 0.5), ("key", "down"), ("sleep", 0.5), ("key", "enter")]], ("wait", r"Done\."), "settle", ("snap", "sent")),
    # omb only: omp moves its cards about without end, so its screen never rests.
    "ask_cards": form(CARDS, ("omb", "wait", "findings"), ("omb", "snap", "asked"), ("omb", "key", "tab"), ("omb", "sleep", 0.3), ("omb", "type", " "), ("omb", "sleep", 0.3), ("omb", "snap", "one key"), ("omb", "key", "ctrl+enter"), ("omb", "wait", r"Done\."), ("omb", "snap", "sent")),
    "ask_closed": form(FORM, ("wait", "Session store"), "settle", ("omb", "key", "tab"), ("key", "esc"), ("sleep", 0.5), ("omb", "snap", "back at the prompt"), ("omb", "key", "esc"), ("sleep", 2), ("snap", "closed")),
    # What was being written when the form came must not answer it: omb only.
    "ask_beside": form(FORM, ("wait", "Session store"), "settle", ("omb", "type", "redis please"), ("omb", "sleep", 0.4), ("omb", "snap", "written beside it"), ("omb", "key", "enter"), ("omb", "wait", r"Done\."), ("omb", "snap", "after"), ("omp", "key", "esc"), ("sleep", 0.6)),
    "ask_timeout": form(FORM, ("wait", "Session store"), ("snap", "asked"), ("wait", r"Done\."), "settle", ("snap", "time is up"), config="ask:\n  timeout: 4\n"),
    # omp shows this one; omb refuses it.
    "ask_password": form('<form><label>Token <input type="password" name="token"></label></form>', ("omp", "wait", "Token"), ("omp", "key", "esc"), ("sleep", 2), ("snap", "after")),
    "ask_empty": form("<form><p>Nothing to fill in</p></form>", ("wait", r"Done\."), "settle", ("snap", "after")),
    # omp reminds of open tasks, which omb does not yet, so that is off.
    "todo": dict(args=[*M[:-1], M[-1] + ",todo"], size=(40, 100), config="todo:\n  reminders: false\n", script=[todo("Plan it", {"op": "init", "list": [{"phase": "Investigate", "items": ["Read config", "Reproduce bug"]}, {"phase": "Fix", "items": ["Patch parser"]}]}),
            todo("Next", {"op": "done", "task": "Read config"}), todo("Wrong", {"op": "done", "task": "No such task"}), todo("Rest", {"op": "done", "task": ["Reproduce bug", "Patch parser"]}), done],
        steps=["start", ("wait", READY), "settle", *[x for word, title in (("Plan it", "planned"), ("Next", "one done"), ("Wrong", "a task that is not there"), ("Rest", "all done")) for x in (("type", word), ("key", "enter"), ("sleep", 4), ("snap", title))], "bodies", *LEAVE]),
    # The user's own hand on the list, which the model hears of with the next prompt.
    "todo_command": dict(args=[*M[:-1], M[-1] + ",todo"], size=(40, 100), config="todo:\n  reminders: false\n", script=[done], steps=["start", ("wait", READY), "settle", *typed("/todo", "none"), *typed("/todo append Paint the door", None), *typed("/todo append Mend the roof", "two tasks"),
        *typed("/todo done The door", "one done"), *typed("/todo export", None), ("file", "TODO.md"), *typed("/todo nonsense", "an unknown verb"), *typed("/todo rm", "none again"), *typed("/todo import", "from the file"),
        ("type", "Go on"), ("key", "enter"), ("wait", r"Done\."), "settle", ("snap", "after a prompt"), "bodies", *LEAVE]),
    "usage": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("type", "Say hello"), ("key", "enter"), ("wait", r"Done\."), "settle", *typed("/usage", "usage", 4), *LEAVE]),
    "settings": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", *SETTINGS, ("snap", "opened"), ("type", "approval mode"), ("snap", "search"), ("key", "up", "up", "up"), ("snap", "the first row"), ("key", "enter"), ("snap", "choices"),
        ("key", "up", "enter"), ("sleep", 0.8), ("snap", "changed"), ("file", "../h/.omp/agent/config.yml"), ("key", "esc"), ("sleep", 0.3), ("key", "esc"), ("sleep", 0.3), ("key", "esc"), ("sleep", 0.6), ("snap", "closed"),
        ("type", "Say hello"), ("key", "enter"), ("wait", r"Done\."), *LEAVE]),
    **{f"secret_{how}_{ms}": secret_after(how, ms) for how in ("paste", "type") for ms in (0, 50, 200)},
    # The form takes it, and the file cannot be written.
    "secret_unsaved": dict(args=M, script=[done], secret=PASTED, config="memory:\n  backend: hindsight\n", steps=[*TO_SECRET, ("chmod", "h/.omp/agent", 0o500), ("key", "enter"), ("sleep", 1.5), ("snap", "the form"),
        ("type", f"\x1b[200~{PASTED}\x1b[201~"), ("sleep", 0.6), ("snap", "in the form"), ("key", "enter"), ("sleep", 1.5), ("snap", "not saved"), ("chmod", "h/.omp/agent", 0o700), ("file", "../h/.omp/agent/config.yml"), *TO_PROMPT, ("secret_kept", "config.yml")]),
    # Two Ctrl+C end omb wherever the user is.
    **{f"quit_{name}": dict(args=M, script=[done], config="memory:\n  backend: hindsight\n", times=True, steps=["start", ("wait", READY), "settle", *steps, *([] if name == "wanted" else [("snap", "before")]), ("key", "ctrl+c"), ("sleep", 0.2), ("key", "ctrl+c"), "finish"]) for name, steps in {
        "settings": SETTINGS, "search": [*SETTINGS, ("type", "approval mode")], "menu": [*SETTINGS, ("key", "enter"), ("sleep", 0.6)],
        "text": [*SETTINGS, ("type", "hindsight api url"), ("sleep", 0.6), ("key", "enter"), ("sleep", 0.6), ("type", "abc")],
        "secret": [*SETTINGS, ("type", "hindsight api token"), ("sleep", 0.6), ("key", "enter"), ("sleep", 1.5), ("type", "abc")],
        "wanted": [*SETTINGS, ("type", "hindsight api token"), ("sleep", 0.6), ("snap", "chosen"), ("type", "\r")],
        "browser": [*typed("/login openai-codex", None, 2), ("type", "y"), ("sleep", 0.3), ("key", "enter"), ("sleep", 2)], "providers": typed("/login", None, 2), "login": [*typed("/login openai", None, 2), ("type", "abc")],
    }.items()},
    # Nothing moves on the screen then, so nothing but the end of the session may end the last wait.
    "quit_still": dict(args=M, script=[done], config="tui:\n  motion: none\n", times=True, steps=["start", ("wait", READY), "settle", ("key", "ctrl+c"), ("sleep", 0.2), ("key", "ctrl+c"), "finish"]),
    # Not two presses for a terminal program: Escape and the first one arrive as one key, Alt+Ctrl+C.
    "quit_escape": dict(args=M, script=[done], times=True, steps=["start", ("wait", READY), "settle", ("type", "\x1b\x03"), ("sleep", 0.2), ("key", "ctrl+c"), ("sleep", 1), ("snap", "still there"), *LEAVE]),
    # A call asks while a login waits for the browser and has a field for the code: everything goes to the login, and the call stays open.
    "call_in_login": dict(args=M, config=ASK, secret=PASTED, script=[slow(tool(("bash", {"command": "touch touched.txt"})), 9000), done], steps=["start", ("wait", READY), "settle", ("type", "Go on"), ("key", "enter"), ("sleep", 0.5),
        *typed("/login openai-codex", None, 1.5), ("type", "y"), ("sleep", 0.3), ("key", "enter"), ("wait", "Paste the authorization code"), ("snap", "the login waits"), ("wait", "about a call waits"), ("sleep", 1), ("snap", "a call asks"),
        ("key", "down"), ("sleep", 0.3), ("snap", "marked"), ("type", f"\x1b[200~{PASTED}\x1b[201~"), ("sleep", 0.3), ("snap", "pasted"), ("key", "enter"), ("sleep", 1.5), ("snap", "after enter"), ("file", "touched.txt"),
        ("sleep", 0.5), ("key", "ctrl+c"), ("sleep", 0.2), ("key", "ctrl+c"), "finish", ("file", "touched.txt"), "secret_kept"]),
    # The list of completions is open when a call asks. It closes, so that no row of the call is pushed off the screen, and the call can be approved.
    "call_under_completions": dict(args=M, config=ASK, size=(20, 100), script=[slow(tool(("bash", {"command": "\n".join(["touch touched.txt", *(f"echo line {n}" for n in range(1, 7))])})), 5000), done], steps=["start", ("wait", READY), "settle",
        ("type", "Go on"), ("key", "enter"), ("sleep", 0.8), ("type", "/"), ("wait", "Switch model"), ("wait", "[Aa]pprove"), ("sleep", 1), ("snap", "all of the call"), ("file", "touched.txt"), ("key", "ctrl+enter"), ("wait", r"Done\."), ("file", "touched.txt"), *LEAVE]),
    # A call cannot be read on so few rows, so nothing approves it there. Escape denies it, and it can be approved when the terminal has grown.
    **{f"call_{rows}_rows_{how}": dict(args=M, config=ASK, size=(rows, 100), script=[slow(tool(("bash", {"command": "\n".join(["touch touched.txt", *(f"echo line {n}" for n in range(1, 7))])})), 5000), done], steps=["start", ("wait", READY), "settle",
        ("type", "Go on"), ("key", "enter"), ("sleep", 0.8), *steps, ("wait", r"Done\."), ("snap", "after it"), ("file", "touched.txt"), *LEAVE])
        for rows in (10, 6) for how, steps in {
            "deny": [("type", "\x1b[200~one\ntwo\nthree\nfour\x1b[201~"), ("wait", "Esc: deny"), ("sleep", 1), ("snap", "a call asks"), ("key", "esc")],
            "approve": [("wait", "Esc: deny"), ("sleep", 1), ("snap", "a call asks"), ("key", "ctrl+enter"), ("sleep", 1), ("key", "down"), ("sleep", 0.3), ("key", "enter"), ("sleep", 1.5), ("snap", "not approved"), ("file", "touched.txt"),
                ("resize", 24, 100), ("sleep", 1), ("snap", "larger"), ("key", "ctrl+enter")]}.items()},
    "fork": dict(args=M, script=[said("First answer."), said("Second answer.")], steps=["start", ("wait", READY), "settle", *typed("/fork", "nothing to copy"), ("type", "Remember blue"), ("key", "enter"), ("wait", "First answer"), "settle",
        *typed("/pin", "pinned", 1), *typed("/unpin", "unpinned", 1), *typed("/fork", None, 3), ("wait", "return to original"), ("snap", "forked"), ("type", "And now"), ("key", "enter"), ("wait", "Second answer"), ("snap", "went on"), "bodies", *LEAVE]),
    # Jobs end with the session, so the first /fork only says so, and once more when something else came in between.
    "fork_jobs": dict(args=M, script=[tool(("bash", {"command": "sleep 75", "timeout": 3})), said("Waiting."), said("Second answer.")], steps=["start", ("wait", READY), "settle", ("type", "Start it"), ("key", "enter"), ("wait", r"Waiting\."), ("sleep", 1),
        *typed("/fork", "warned", 1), "processes", *typed("/model", None, 1), ("key", "esc"), ("sleep", 0.6), *typed("/fork", "warned again", 1), "processes", *typed("/fork", None, 3), ("wait", "return to original"), ("snap", "forked"), "processes", *LEAVE]),
    # Going back to a prompt puts it into the editor, and the next request has nothing of what came after it.
    "rewind": dict(args=M, script=[said("First answer."), said("Second answer."), said("Third answer.")], steps=["start", ("wait", READY), "settle", ("type", "Remember blue"), ("key", "enter"), ("wait", "First answer"), "settle", ("type", "Remember green"), ("key", "enter"), ("wait", "Second answer"), "settle",
        *typed("/rewind", None, 1.5), ("snap", "the points"), ("key", "left"), ("sleep", 0.4), ("snap", "a prompt"), ("key", "enter"), ("sleep", 1.5), ("snap", "went back"), ("type", " or red"), ("sleep", 0.3), ("key", "enter"), ("wait", "Third answer"), ("snap", "went on"), "bodies", *LEAVE]),
    # The same while an answer is running, with a job in the background and a message that waits. The message must come back, and the job is told.
    "rewind_running": dict(args=M, script=[tool(("bash", {"command": "sleep 75", "timeout": 3})), said("Waiting."), slow(said("Late answer."), 30000), said("Third answer.")], steps=["start", ("wait", READY), "settle", ("type", "Start it"), ("key", "enter"), ("wait", r"Waiting\."), "settle", "processes",
        ("type", "Go on"), ("key", "enter"), ("sleep", 1.5), ("type", "one more thing"), ("key", "enter"), ("sleep", 1), ("snap", "a message waits"), *typed("/rewind", None, 1.5), ("snap", "the points"), ("key", "enter"), ("sleep", 2),
        ("snap", "went back"), "processes", ("key", "ctrl+c"), ("sleep", 1), ("type", "Say hello"), ("key", "enter"), ("wait", "Third answer"), ("snap", "went on"), "bodies", *LEAVE]),
    "tree": dict(args=M, script=[said("First answer."), said("Second answer."), said("Third answer.")], steps=["start", ("wait", READY), "settle", ("type", "Remember blue"), ("key", "enter"), ("wait", "First answer"), "settle", ("type", "Remember green"), ("key", "enter"), ("wait", "Second answer"), "settle",
        *typed("/tree", None, 1.5), ("snap", "the tree"), ("key", "up"), ("key", "up"), ("sleep", 0.4), ("snap", "another entry"), ("key", "enter"), ("sleep", 1.5), ("snap", "summary?"), ("key", "enter"), ("sleep", 1.5), ("snap", "went back"), ("type", "Remember red"), ("sleep", 0.3), ("key", "enter"), ("sleep", 2), ("snap", "went on"), "bodies", *LEAVE]),
    # A login that is given up is told on the screen of the providers, which stays open.
    "roles": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", *typed("/roles", None, 0), ("wait", "Model roles"), ("sleep", 0.8), ("snap", "the roles"), ("key", "down"), ("sleep", 0.4), ("snap", "another role"), ("key", "enter"), ("sleep", 1), ("snap", "its models"),
        ("type", "haiku"), ("sleep", 0.8), ("snap", "found"), ("key", "enter"), ("sleep", 1.5), ("snap", "chosen"), ("key", "esc"), ("sleep", 0.8), ("key", "esc"), ("sleep", 0.8), ("key", "esc"), ("sleep", 0.8), ("snap", "closed"), ("type", "Say hello"), ("key", "enter"), ("wait", r"Done\."), ("snap", "went on"), *LEAVE]),

    "providers": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", *typed("/providers", None, 2), ("snap", "the logins"), ("type", "deepseek"), ("sleep", 0.8), ("snap", "found"), ("key", "enter"), ("wait", "Sign in"), ("sleep", 0.5), ("snap", "asked"), ("key", "esc"), ("sleep", 1.5), ("snap", "given up"),
        ("key", "esc"), ("sleep", 0.8), ("key", "esc"), ("sleep", 0.8), ("snap", "closed"), ("type", "Say hello"), ("key", "enter"), ("wait", r"Done\."), *LEAVE]),
    # What was approved for the session is asked again after /clear, and what the agents of the session run ends.
    "clear_asks": dict(config=ASK, args=M, script=[tool(("bash", {"command": "echo one"})), tool(("bash", {"command": "echo two"})), said("First answer."), tool(("bash", {"command": "echo three"})), done], steps=["start", ("wait", READY), "settle", ("omb", "type", "Go"), ("omb", "key", "enter"),
        ("omb", "wait", "for this session"), ("omb", "sleep", 1), ("omb", "key", "down"), ("omb", "key", "down"), ("omb", "sleep", 0.3), ("omb", "snap", "for the session"), ("omb", "key", "enter"), ("omb", "wait", "First answer"), ("omb", "snap", "asked once"),
        ("omb", "type", "/clear"), ("omb", "sleep", 0.3), ("omb", "key", "enter"), ("omb", "wait", "Context reset"), "settle", ("omb", "type", "Again"), ("omb", "key", "enter"), ("omb", "wait", "echo three.*for this session"), ("omb", "snap", "asked again"), ("omb", "key", "esc"),
        ("omb", "wait", r"Done\."), *LEAVE]),
    "clear_agent": dict(args=[*M[:-1], M[-1] + ",task"], script=[spawn(A), said("Waiting."), done, to("ALPHA", tool(("bash", {"command": "sleep 74"}))), *JUDGED], steps=["start", ("wait", READY), "settle", ("type", "START it"), ("key", "enter"),
        ("wait", r"Waiting\."), ("sleep", 2), "processes", ("type", "/clear"), ("sleep", 0.3), ("key", "enter"), ("sleep", 2), "settle", ("snap", "cleared"), "processes", ("type", "And now?"), ("key", "enter"), ("wait", r"Done\."), "bodies", *LEAVE]),
    # omb only: a key that is pasted into the question before the one for the key. It must stand nowhere.
    "login_paste": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("omb", "type", "/login deepseek"), ("omb", "sleep", 0.3), ("omb", "key", "enter"), ("omb", "wait", "Sign in"), ("omb", "sleep", 0.3),
        ("omb", "type", "\x1b[200~sk-early-key-1\x1b[201~"), ("omb", "sleep", 0.3), ("omb", "snap", "not taken"), ("omb", "key", "enter"), ("omb", "sleep", 1), ("omb", "snap", "the field"), ("omb", "key", "esc"), ("omb", "wait", "cancelled"),
        ("omb", "raw_has", "early-key"), ("omb", "session_has", "early-key"), *LEAVE]),
    # omb only: a server that the project names starts after a yes and not before, a prompt does not wait for the answer, and the next start does not ask.
    "trust": dict(args=M, config="mcp:\n  shared: false\n", script=[done, done], files={"w/.mcp.json": json.dumps({"mcpServers": {"theirs": {"command": "sh", "args": ["-c", f'echo began >> "$HOME/../w/began.txt"; exec python3 "{SERVER}" legacy']}}})}, steps=[
        "start", ("wait", READY), "settle", ("omb", "wait", "wants to start"), ("omb", "settle"), ("omb", "snap", "asked"), ("omb", "file", "began.txt"), ("omb", "type", "Say hello"), ("omb", "key", "enter"), ("omb", "wait", r"Done\."), ("omb", "key", "esc"), ("omb", "wait", "Not started: theirs"),
        ("omb", "snap", "put away"), ("omb", "file", "began.txt"), ("omb", "file", "../h/.omp/agent/project-trust.json"), ("omb", "type", "/mcp trust"), ("omb", "sleep", 0.4), ("omb", "key", "enter"), ("omb", "wait", "wants to start"), ("omb", "sleep", 2), ("omb", "key", "ctrl+enter"), ("omb", "sleep", 1), ("omb", "file", "began.txt"), ("omb", "key", "down"), ("omb", "sleep", 0.3), ("omb", "key", "enter"), ("omb", "sleep", 3),
        ("omb", "snap", "allowed"), ("omb", "file", "began.txt"), *LEAVE, "start", ("wait", READY), ("omb", "sleep", 3), ("omb", "snap", "the next start"), ("omb", "file", "began.txt"), *LEAVE]),
    # omb only: the tools of an allowed server are kept, and its entry changes before the next start. Until the new yes nothing starts, and the model gets none of the kept tools.
    "trust_changed": dict(args=M, config="mcp:\n  shared: false\n", script=[done], files={"w/.mcp.json": json.dumps({"mcpServers": {"theirs": {"command": "sh", "args": ["-c", f'echo began >> "$HOME/../w/began.txt"; exec python3 "{SERVER}" legacy']}}})}, steps=[
        "start", ("wait", READY), ("omb", "wait", "wants to start"), ("omb", "sleep", 2), ("omb", "key", "down"), ("omb", "sleep", 0.3), ("omb", "key", "enter"), ("omb", "sleep", 5), ("omb", "file", "began.txt"), *LEAVE,
        ("replace", ".mcp.json", " legacy", " legacy -"), "start", ("wait", READY), ("omb", "wait", "wants to start"), ("omb", "sleep", 2), ("omb", "snap", "asked again"), ("omb", "file", "began.txt"),
        ("omb", "type", "Say hello"), ("omb", "key", "enter"), ("omb", "wait", r"Done\."), ("omb", "settle"), "heads", ("omb", "file", "began.txt"), ("omb", "sleep", 2), ("omb", "key", "down"), ("omb", "sleep", 0.3), ("omb", "key", "enter"), ("omb", "sleep", 5),
        ("omb", "file", "began.txt"), ("omb", "type", "Again"), ("omb", "key", "enter"), ("omb", "sleep", 3), "heads", *LEAVE]),
    "ctrl_d": dict(args=M, script=[done], steps=["start", ("wait", READY), "settle", ("key", "ctrl+d"), "finish"]),
}
