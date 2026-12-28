"""Starts more agents than can run at once, with a scripted model. The agents may start no others, so nothing but the tasks that
omb leaves free holds them back. An agent without a place waits in line and is not refused. All of them must end well: each request
to a model asks a desk for its key, and without a free task such a question fails after a minute. The session at the top works
beside them.

    python3 crowd.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import json, os, re, sys

import replay

# Up to 16 processors omb has 254 threads, and 9 such agents fit beside the session and what MCP and language servers hold.
AGENTS, FIT = 12, 9
WHO = [f"Crowd{chr(ord('A') + i)}" for i in range(AGENTS)]
LOOKER = "---\nname: looker\ndescription: Looks at one thing.\ntools: read, bash\n---\n\nLook, and say what you saw.\n"
failed = []


def check(name, ok, seen=""):
    print("ok  " if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("    ", str(seen)[-3000:], flush=True)


def most_at_once(lines):
    """How many commands ran at the same time, from lines `<nanoseconds> begin|end <who>`."""
    now = most = 0
    for _, what, _ in sorted((int(at), what, who) for at, what, who in (line.split() for line in lines)):
        now += 1 if what == "begin" else -1
        most = max(most, now)
    return most


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, program = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    os.makedirs(replay.WORK, exist_ok=True)
    note = lambda what, who: f"echo $(date +%s%N) {what} {who} >> times"
    script = [replay.spawn(*[{"name": who, "agent": "looker", "task": f"{who}: look."} for who in WHO]), replay.tool(("bash", {"command": "sleep 3; echo the top works too"})), replay.said("Waiting."), replay.done]
    for who in WHO:
        script += [replay.to(who + ":", replay.said(f"{who} saw it."), "tool_result"), replay.to(who + ":", replay.tool(("bash", {"command": f"{note('begin', who)}; sleep 5; {note('end', who)}"})))]
    script += [{**replay.said("low"), "when": [replay.JUDGE]} for _ in range(3 * AGENTS)]
    r = replay.run(replay.WORK + "/crowd", program, script, ["--tools", "read,bash,task,wait", *replay.M, "--yolo", "-p", "START all"], {"h/.omp/agent/agents/looker.md": LOOKER}, limit=400)
    bodies = [json.dumps(q["body"].get("messages", [])) for q in r["requests"] if isinstance(q["body"], dict)]
    top = "".join(b for b in bodies if "START all" in b)
    check("the session ends well, and nothing is left running", r["code"] == 0 and not r["left"], (r["code"], r["left"], r["err"]))
    missing = [who for who in WHO if f"{who} saw it." not in top]
    check(f"the results of all {AGENTS} agents arrive", not missing, (missing, r["err"], top[-1500:]))
    everything = r["out"] + r["err"] + "".join(bodies) + "".join(r["sessions"])
    refused = set(re.findall(r".{0,60}Too many agents run at once in this omb process", top))
    check("no agent is refused", not refused, refused)
    full = re.findall(r".{0,60}(?:too many|cannot|can.t|refused|limit).{0,80}at the same time.{0,80}", everything, re.IGNORECASE)
    # Catch throttling errors even if their wording does not start with "too many".
    for q in r["requests"]:
        if not isinstance(q["body"], dict):
            continue
        for m in q["body"].get("messages", []):
            if not isinstance(m.get("content"), list):
                continue
            for b in m["content"]:
                if b.get("type") == "tool_result" and b.get("is_error") and "at the same time" in json.dumps(b.get("content")).lower():
                    full.append(json.dumps(b.get("content")))
    check("no tool and no request finds everything taken", not full, full[:3])
    check("the session at the top works beside them", "the top works too" in top, top[-1500:])
    try:
        with open(r["dir"] + "/w/times") as f:
            lines = f.read().splitlines()
    except FileNotFoundError:
        lines = []
    most = most_at_once(lines)
    limit = FIT if (os.cpu_count() or 1) <= 16 else AGENTS
    check(f"several run at once, and the others wait in line: {most} at once", len(lines) == 2 * AGENTS and 2 <= most <= limit, lines)
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
