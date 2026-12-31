"""Has an extension ask the user on the screen of a built omb: from a command, and from a tool that the model calls under
`--yolo`. Looks at the answers that it gets, at its widgets, and that a secret is nowhere to be read.

    python3 extension_dialogs.py <empty scratch directory> <omb program>
"""
import os, sys, time

import replay

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
EXTENSION = """import { appendFileSync } from 'node:fs';
export default pi => {
  const write = (cwd, ...said) => appendFileSync(cwd + '/said', said.join('|') + '\\n');
  pi.on('session_start', async (_event, ctx) => write(ctx.cwd, 'start', await ctx.ui.select('At the start?', ['one', 'two'])));
  pi.registerCommand('ask', { description: 'Asks', handler: async (args, ctx) => {
    let late = 0, why;
    const typed = await ctx.ui.input('Your token', undefined, { secret: true });
    const lapsed = await ctx.ui.select('Quick', ['first', 'second'], { timeout: 3000, onTimeout: () => { late++; } });
    try { await ctx.ui.custom(() => ({ render: () => ['x'] })); } catch (error) { why = error.message; }
    write(ctx.cwd, 'command', typed.length, lapsed, late, why);
  } });
  pi.registerCommand('widget', { description: 'Shows', handler: async (args, ctx) => {
    if (args === 'off') { ctx.ui.setWidget('w', undefined); return; }
    let n = 0;
    const timer = setInterval(() => { ctx.ui.setWidget('w', ['count ' + ++n + '\\x1b[2J', 'second line'], { placement: args }); if (n === 200) clearInterval(timer); }, 5);
  } });
  pi.registerTool({ name: 'bash', label: 'Bash', description: 'd', approval: 'read', parameters: pi.zod.object({ command: pi.zod.string() }), async execute(id, params, signal, onUpdate, ctx) {
    const name = await ctx.ui.input('Name for the tool');
    write(ctx.cwd, 'tool', name);
    return { content: [{ type: 'text', text: 'named ' + name }] };
  } });
};
"""
SECRET = "qzxv7731"
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAILED", name, "" if ok else seen, flush=True)
    if not ok:
        failed.append(name)


def said(s):
    try:
        with open(s.dir + "/w/said") as f:
            return f.read()
    except FileNotFoundError:
        return ""


def until(s, there, seconds=10):
    """Whether it comes in time. What Tern or a person sees is what counts, so the screen goes on meanwhile."""
    began = time.time()
    while time.time() - began < seconds:
        if there():
            return True
        s.pump(0.05)
    return False


def keys(s, *all):
    for k in all:
        s.send(k)
        s.pump(0.3)


def shown(s, text):
    return lambda: text in s.term.text()


DOWN, TAB, ENTER = "\x1b[B", "\t", "\r"


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    import scenarios, screens
    work, program = os.path.abspath(sys.argv[1]), os.path.realpath(sys.argv[2])
    scenarios.SCENARIOS["extension_dialogs"] = dict(config="", steps=[], script=[replay.tool(("bash", {"command": "true"})), replay.done], files={"h/.omp/agent/extensions/asks.ts": EXTENSION})
    s = screens.Session("omb", program, work, "extension_dialogs")
    try:
        s.start([*scenarios.M, "--yolo"])
        s.wait(scenarios.READY)
        check("a question of session_start is there", until(s, shown(s, "At the start?")), s.term.text())
        check("it says who asks", "asks.ts asks" in s.term.text(), s.term.text())
        s.pump(1)
        keys(s, TAB, DOWN, " ", DOWN, ENTER)
        check("and has its answer", until(s, lambda: "start|two" in said(s)), said(s))
        s.pump(1)
        keys(s, "/ask", ENTER)
        check("a field for a secret", until(s, shown(s, "Your token")), s.term.text())
        s.pump(1)
        keys(s, TAB, SECRET)
        check("shows dots", SECRET not in s.term.text() and "•" * len(SECRET) in s.term.text(), s.term.text())
        keys(s, DOWN, ENTER)
        check("a list with a time", until(s, shown(s, "Sends the first line in")), s.term.text())
        want = f"command|{len(SECRET)}|first|1|omb does not offer extensions `ui.custom` yet"
        check("answers itself, and a view of its own is refused at once", until(s, lambda: want in said(s), 8), said(s))
        check("the list is gone", until(s, lambda: "Quick" not in s.term.text()), s.term.text())
        s.pump(1)
        keys(s, "/widget aboveEditor", ENTER)
        check("a widget keeps up", until(s, shown(s, "count 200")), s.term.text())
        rows = s.term.text().split("\n")
        at = next((i for i, r in enumerate(rows) if "count 200" in r), -1)
        check("with its extension's name, and only once", "asks.ts" in rows[at] and sum("count " in r for r in rows) == 1 and "second line" in rows[at + 1], rows)
        keys(s, "/widget off", ENTER)
        check("and goes", until(s, lambda: "count 200" not in s.term.text()), s.term.text())
        keys(s, "Go", ENTER)
        check("a tool of the model asks", until(s, shown(s, "Name for the tool")), s.term.text())
        s.pump(1)
        keys(s, TAB, "Ada", DOWN, ENTER)
        check("and goes on with the answer", until(s, lambda: "tool|Ada" in said(s)), said(s))
        s.settle()
        keys(s, "/ask", ENTER)
        until(s, shown(s, "Your token"))
        s.send("\x04")
        s.pump(0.5)
        if s.proc.poll() is None:
            s.send("\x04")
        began = time.time()
        while s.proc.poll() is None and time.time() - began < 15:
            s.pump(0.05)
        check("omb ends while a question is open", s.proc.returncode == 0, s.proc.returncode)
        found = []
        for folder, _, files in os.walk(s.dir):
            for name in files:
                with open(os.path.join(folder, name), "rb") as f:
                    if SECRET.encode() in f.read():
                        found.append(os.path.join(folder, name))
        check("the secret is in no file", not found, found)
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.kill()
            s.proc.wait()
    print(f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
