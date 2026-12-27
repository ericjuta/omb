"""Counts the threads that an agent really holds, and compares them with what the task budget says (`TaskBudget` in
`packages/ca_contract_api/task_budget.blood`). A task that waits holds a thread of the pool. When agents hold more than is counted,
more of them start than there is room for; when they hold less, fewer start than could.

    python3 agent_threads.py <empty scratch directory> <omb program>

It plays the same session without agents and with some, and reads the stacks of all threads while every agent waits for its model, and
again while each runs a command. The program must have its symbols. Prints who holds how many, a line that begins with `ok` or `FAIL`
for each check, and ends with status 1 when one failed.
"""
import bisect, collections, json, os, re, struct, subprocess, sys, threading, time

import replay

AGENTS = 4
WHO = [f"Crowd{chr(ord('A') + i)}" for i in range(AGENTS)]
LOOKER = "---\nname: looker\ndescription: Looks at one thing.\ntools: read, bash\n---\n\nLook, and say what you saw.\n"
# A look can fall on tasks that end by themselves, so the smallest of several counts.
LOOKS = 3
failed = []


def check(name, ok, seen=""):
    print("ok  " if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("    ", str(seen)[-3000:], flush=True)


def constant(name):
    with open(f"{replay.HERE}/../../ca_contract_api/task_budget.blood") as f:
        return int(re.search(rf"^pub const {name}: u64 = (\d+)$", f.read(), re.M)[1])


class Symbols:
    """The functions of the program, by their addresses."""

    def __init__(self, program):
        lines = (line.split(None, 2) for line in subprocess.run(["nm", program], capture_output=True, text=True).stdout.splitlines())
        found = sorted((int(f[0], 16), f[2]) for f in lines if len(f) == 3 and f[1] in "tT")
        self.starts, self.names = [a for a, _ in found], [n for _, n in found]
        if not any("omb_" in n for n in self.names):
            raise SystemExit("refused: the program has no symbols, so nobody can tell whose thread it is")

    def name(self, offset):
        """`ca_session.pass_jobs_on` for an address inside of omb's own code."""
        full = self.names[max(bisect.bisect_right(self.starts, offset) - 1, 0)]
        # What is written in C has no `$`. It is called by a function of omb that is on the stack too.
        if "omb_" not in full or "$" not in full:
            return None
        return re.sub(r"_[0-9a-f]{12,}$", "", full.split("$")[1]).split("omb_")[-1]


def stacks(pid, program, symbols):
    """For each thread that is inside of omb's code its two outermost functions. Idle threads of the pool have none."""
    with open(f"/proc/{pid}/maps") as f:
        maps = [line.split() for line in f]
    ranges = [(*[int(x, 16) for x in m[0].split("-")], int(m[2], 16), m[1], m[5] if len(m) > 5 else "") for m in maps]
    code = [(a, b) for a, b, _, mode, path in ranges if path == program and "x" in mode]
    base = min(a - at for a, _, at, _, path in ranges if path == program)
    out = collections.Counter()
    with open(f"/proc/{pid}/mem", "rb", 0) as memory:
        for thread in os.listdir(f"/proc/{pid}/task"):
            try:
                with open(f"/proc/{pid}/task/{thread}/syscall") as f:
                    state = f.read().split()
                if len(state) < 3:
                    continue
                top = int(state[-2], 16)
                end = next((b for a, b, _, mode, _ in ranges if a <= top < b and "w" in mode), top)
                memory.seek(top)
                data = memory.read(min(end - top, 1 << 20))
            except OSError:
                continue
            names = []
            for (value,) in struct.iter_unpack("<Q", data[: len(data) // 8 * 8]):
                if any(a <= value < b for a, b in code):
                    name = symbols.name(value - base)
                    if name and (not names or names[-1] != name):
                        names.append(name)
            if names:
                out[" < ".join(names[::-1][:2])] += 1
    return out


def process_of(home, program):
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            with open(f"/proc/{pid}/environ", "rb") as f:
                if os.path.realpath(f"/proc/{pid}/exe") == program and ("HOME=" + home).encode() in f.read().split(b"\0"):
                    return int(pid)
        except OSError:
            pass
    return None


def lines_of(path):
    try:
        with open(path) as f:
            return f.read().splitlines()
    except OSError:
        return []


def play(who, program, symbols):
    """What holds threads while the agents `who` wait for their model, and while each runs a command. The session at the top runs one all the time."""
    d, seen = f"{replay.WORK}/agents{len(who)}", {}
    top = "START all"
    asked = lambda: {w for w in who for line in lines_of(d + "/log.jsonl") if f"{w}: look." in line and top not in line and replay.JUDGE not in line}
    begun = lambda: lines_of(d + "/w/begun")
    over = threading.Event()

    def watch():
        phases = [("model", lambda: len(asked()) == len(who) and "top" in begun()), ("command", lambda: len(begun()) == len(who) + 1)]
        for phase, is_there in phases:
            while not is_there():
                if over.wait(0.05):
                    return
            looks = []
            for _ in range(LOOKS):
                time.sleep(0.7)
                pid = process_of(d + "/h", program)
                if pid:
                    looks.append(stacks(pid, program, symbols))
            if looks:
                seen[phase] = min(looks, key=lambda c: c.total())

    script = [replay.spawn(*[{"name": w, "agent": "looker", "task": f"{w}: look."} for w in who])] if who else []
    script += [replay.tool(("bash", {"command": "echo top >> begun; sleep 20"})), replay.said("Waiting."), replay.done]
    for w in who:
        script += [replay.to(w + ":", replay.said(f"{w} saw it."), "tool_result"), replay.to(w + ":", replay.slow(replay.tool(("bash", {"command": f"echo {w} >> begun; sleep 6"})), 6000))]
    script += [{**replay.said("low"), "when": [replay.JUDGE]} for _ in range(3 * len(who))]
    watcher = threading.Thread(target=watch)
    os.makedirs(d, exist_ok=True)
    for old in ("log.jsonl", "w/begun"):
        if os.path.exists(f"{d}/{old}"):
            os.remove(f"{d}/{old}")
    watcher.start()
    try:
        r = replay.run(d, program, script, ["--tools", "read,bash,task,wait", *replay.M, "--yolo", "-p", top], {"h/.omp/agent/agents/looker.md": LOOKER}, limit=120)
    finally:
        over.set()
        watcher.join()
    check(f"{len(who)} agents: the session ends well, and every phase was seen", r["code"] == 0 and not r["left"] and len(seen) == 2, (r["code"], r["left"], sorted(seen), r["err"]))
    return seen


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, program = os.path.abspath(sys.argv[1]), os.path.realpath(sys.argv[2])
    os.makedirs(replay.WORK, exist_ok=True)
    symbols = Symbols(program)
    alone, crowd = play([], program, symbols), play(WHO, program, symbols)
    # With the one that follows its run. A command takes a slot for the call, and two for itself and the reader of its output.
    counted = constant("SESSION_TASKS") + 1
    for phase, most in (("model", counted), ("command", counted + 3)):
        if phase not in alone or phase not in crowd:
            continue
        before, after = alone[phase], crowd[phase]
        held = (after.total() - before.total()) / AGENTS
        print(f"{phase}: {before.total()} threads without agents, {after.total()} with {AGENTS}: {held:g} for each")
        for name in sorted(set(before) | set(after), key=lambda n: (before[n] - after[n], n)):
            if after[name] > before[name]:
                print(f"    {after[name] - before[name]:3d}  {name}")
        check(f"{phase}: an agent holds no more than the {most} that are counted", held <= most, held)
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
