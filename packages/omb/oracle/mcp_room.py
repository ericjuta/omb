"""Adds MCP servers with `/mcp add` while as many agents work as fit, on the screen of a built omb with a scripted model. omb has a fixed
number of threads: the server for which none are left waits, the screen says why, and Escape ends the wait before anything was written or
connected. The same order waits again, goes on once agents are done, and none of them is stopped for it. A message still wakes an agent that
gave its threads to the server. All of that once more with an extension and a memory, which take threads too. A signal ends omb while an
order waits. Without any server omb ends as before.

    python3 mcp_room.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, signal, sys, time

import replay
from server_redirects import Listener

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")
AGENTS, MOST_SERVERS = 12, 12
WHO = [f"Crowd{chr(ord('A') + i)}" for i in range(AGENTS)]
LOOKER = "---\nname: looker\ndescription: Looks at one thing.\ntools: read, bash\n---\n\nLook, and say what you saw.\n"
MODEL = ["--model", "anthropic/claude-sonnet-4-5", "--yolo"]
PLAIN = ("", {})
FULL = ("memory:\n  backend: local\n", {"h/.omp/agent/extensions/e.ts": "export default pi => {\npi.on('session_start', () => {});\n};\n"})
WAITS = "no threads left for another MCP server"
failed = []


def check(name, ok, seen=""):
    print("ok  " if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("    ", str(seen)[-4000:].replace("\n", "\n     "), flush=True)


def script():
    quiet = ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]
    top = lambda word, step: {**step, "when": [word, "FIRST", *quiet]}
    out = [top("SECOND", replay.tool(("write", {"path": f"agent://{WHO[0]}", "content": "AGAIN: look once more."}))), top("SECOND", replay.said("Second is sent."))]
    out += [top("FIRST", replay.spawn(*[{"name": who, "agent": "looker", "task": f"{who}: look."} for who in WHO])), *[top("FIRST", replay.said("Noted.")) for _ in range(3 * AGENTS)]]
    for who in WHO:
        of = lambda step, *more: {**step, "when": [who + ":", "!FIRST", *quiet, *more]}
        out += [of(replay.said(f"{who} looked again."), "AGAIN"), of(replay.said(f"{who} saw it."), "tool_result"),
                of(replay.tool(("bash", {"command": f"touch begun.{who}; until [ -e go ]; do sleep 0.1; done"})))]
    return [*out, *replay.JUDGED, *replay.JUDGED, *[{**replay.said("low"), "when": [replay.JUDGE]} for _ in range(3 * AGENTS)], replay.said("Beside.")]


class Screen:
    def __init__(self, work, program, name, steps, more=PLAIN):
        import scenarios, screens
        scenarios.SCENARIOS[name] = dict(config="mcp:\n  shared: false\n" + more[0], steps=[], script=steps, files={"w/a.txt": "one\n", "h/.omp/agent/agents/looker.md": LOOKER, **more[1]}, size=(40, 140))
        self.s = screens.Session("omb", program, work, name)
        self.s.start(MODEL)
        self.s.wait(scenarios.READY)
        self.s.settle()

    def text(self): return " ".join(self.s.term.text().split())

    def until(self, what, seconds=60):
        end = time.time() + seconds
        while time.time() < end and self.s.proc.poll() is None and not what():
            self.s.pump(0.1)
        return bool(what())

    def type(self, words):
        self.s.send(words)
        self.s.pump(0.5)
        self.s.send("\r")

    def begun(self): return [n for n in os.listdir(self.s.dir + "/w") if n.startswith("begun.")]

    def named(self):
        """The servers in the user's file."""
        try:
            with open(self.s.dir + "/h/.omp/agent/mcp.json") as f:
                return sorted(json.load(f).get("mcpServers", {}))
        except FileNotFoundError:
            return []

    def requests(self):
        with open(self.s.dir + "/log.jsonl") as f:
            return [json.dumps(json.loads(line)["body"]) for line in f]

    def close(self):
        self.s.server.terminate()
        self.s.server.wait()
        if self.s.proc.poll() is None:
            self.s.proc.kill()
            self.s.proc.wait()
        replay.left_of(self.s.dir + "/h")


def ended(name, screen, status):
    screen.s.finish(30)
    check(f"{name}: omb ends with status {status} and leaves nothing behind", screen.s.proc.returncode == status and "processes left: none" in "\n".join(screen.s.out), (screen.s.proc.returncode, "\n".join(screen.s.out[:12])))


def fill(screen, there):
    """Lets the agents fill omb, and adds servers until one has to wait. Its name, and those that were added."""
    screen.type("FIRST, please")
    screen.until(lambda: len(screen.begun()) >= 2)
    # The rest begins within moments, and then nobody else can.
    seen = -1
    while seen != len(screen.begun()):
        seen = len(screen.begun())
        screen.s.pump(4)
    added = []
    for i in range(MOST_SERVERS):
        name = f"srv{i}"
        screen.type(f"/mcp add {name} --scope user --url {there.origin}/{name}")
        screen.until(lambda: WAITS in screen.text() or f'Added server "{name}"' in screen.text(), 30)
        if WAITS in screen.text():
            return name, added, seen
        added.append(name)
        screen.s.settle()
    return None, added, seen


def waits_and_goes_on(work, program, scene, more):
    print(f"--- {scene}")
    there = Listener(only="nothing")
    screen = Screen(work, program, scene, script(), more)
    try:
        name, added, begun = fill(screen, there)
        print(f"     {begun} agents work, {len(added)} servers fit beside them")
        check("a server for which no threads are left waits, and the screen says why", name is not None and "cancel" in screen.text(), screen.text())
        if name is None:
            return
        asked = lambda: [r["path"] for r in there.seen if r["path"] == f"/{name}"]
        check("the servers before it were added", screen.named() == added and all(any(r["path"] == f"/{a}" for r in there.seen) for a in added), (screen.named(), added))
        screen.s.pump(3)
        check("as long as it waits nothing is written and nobody is asked", screen.named() == added and not asked(), (screen.named(), asked()))
        check("nobody is stopped for it", len(screen.begun()) == begun and "nterrupted" not in screen.text(), screen.text())
        screen.s.settle()
        screen.s.send("\x1b")
        check("Escape ends the wait, and the screen says that nothing has happened", screen.until(lambda: "you ended the wait" in screen.text(), 10) and WAITS not in screen.text(), screen.text())
        check("nothing was added, asked or stopped", screen.named() == added and not asked() and len(screen.begun()) == begun, (screen.named(), asked()))
        screen.s.settle()
        screen.type(f"/mcp add {name} --scope user --url {there.origin}/{name}")
        check("the same order waits again", screen.until(lambda: WAITS in screen.text(), 20), screen.text())
        open(screen.s.dir + "/w/go", "w").close()
        check("it goes on when agents are done", screen.until(lambda: f'Added server "{name}"' in screen.text(), 60) and name in screen.named() and bool(asked()), screen.text())
        done = lambda: [who for who in WHO if any("FIRST" in b and f"{who} saw it." in b for b in screen.requests())]
        check(f"all {AGENTS} agents end well, also those that waited behind the server", screen.until(lambda: len(done()) == AGENTS, 120), done())
        screen.s.settle()
        screen.type("SECOND, please")
        check("a message wakes an agent that has ended", screen.until(lambda: any("FIRST" in b and f"{WHO[0]} looked again." in b for b in screen.requests()), 60), screen.text())
        screen.s.settle()
        screen.type("/exit")
        ended(f"{scene}, with servers", screen, 0)
    finally:
        screen.close()
        there.close()


def signal_while_it_waits(work, program):
    there = Listener(only="nothing")
    screen = Screen(work, program, "signal", script())
    try:
        name, added, _ = fill(screen, there)
        check("a server waits again", name is not None, screen.text())
        os.kill(screen.s.proc.pid, signal.SIGTERM)
        ended("a signal while it waits", screen, 143)
        check("and the server was not added", screen.named() == added, screen.named())
    finally:
        screen.close()
        there.close()


def without_servers(work, program):
    for name, end, status in (("exit", None, 0), ("term", signal.SIGTERM, 143)):
        screen = Screen(work, program, name, [replay.done])
        try:
            if end:
                os.kill(screen.s.proc.pid, end)
            else:
                screen.type("/exit")
            ended(f"without a server, {name}", screen, status)
        finally:
            screen.close()


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    if (os.cpu_count() or 1) > 16:
        raise SystemExit("This host gives omb more threads than twelve agents can fill.")
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    without_servers(work, program)
    waits_and_goes_on(work, program, "room", PLAIN)
    waits_and_goes_on(work, program, "room_with_all", FULL)
    signal_while_it_waits(work, program)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
