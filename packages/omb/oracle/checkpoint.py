"""One session, two programs: what `checkpoint`, `context_notes`, `new_context` and `manage_skill` have left in the file and the
directory of the one, the other goes on with (`-c`). Each run is a process of its own.

    python3 checkpoint.py <empty scratch directory> <omb program> [<directory of an installed omp>]

Without omp, only omb goes on after omb.
Model, homes and network are those of `replay.py`.
"""
import json, os, subprocess, sys

import replay
from replay import done, msg, tool

FILES = {
    "h/.omp/agent/config.yml": "checkpoint:\n  enabled: true\ncompaction:\n  methodOrder: [soft]\n  asyncEnabled: false\n  thresholdTokens: 100000\n  keepRecentTokens: 10\n  experimentalContextManagement: true\nautolearn:\n  enabled: true\n",
    "w/a.txt": "one\n",
}
ARGS = ["--tools", "read,grep,checkpoint"]
FIRST = [
    tool(("context_notes", {"text": "The door is blue."})),
    tool(("manage_skill", {"action": "create", "name": "doors", "description": "Use it for doors", "body": "# Knock"})),
    tool(("new_context", {})),
    tool(("checkpoint", {"goal": "look around"})),
    # The run is over before the way back: the second program has to know the checkpoint.
    {"status": 400, "body": json.dumps({"type": "error", "error": {"type": "invalid_request_error", "message": "bad thing"}})},
]
SECOND = [
    tool(("context_notes", {})), tool(("read", {"path": "a.txt"})), tool(("rewind", {"report": "It has one line."})),
    tool(("read", {"path": "skill://doors"})), tool(("read", {"path": "history://current/full"})), tool(("rewind", {"report": "Again."})), done,
]
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[-2500:].replace("\n", "\n    "), flush=True)


def step(d, program, script, args):
    """One process in the home `d`, which stays as it is."""
    keep, replay.fresh = replay.fresh, (lambda *_: None)
    try:
        r = replay.run(d, program, script, ["-p", *replay.M, *ARGS, *args], None)
    finally:
        replay.fresh = keep
    return r


def results(request):
    """The texts of all tool results in a request, in order."""
    out = []
    for m in request["body"]["messages"]:
        for b in m["content"] if isinstance(m["content"], list) else []:
            if b.get("type") == "tool_result":
                c = b["content"]
                out.append(c if isinstance(c, str) else "".join(x.get("text", "") for x in c))
    return out


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, omb = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    pairs = [(omb, omb)]
    if len(sys.argv) > 3:
        replay.OMP = os.path.abspath(sys.argv[3])
        pairs += [(omb, "omp"), ("omp", omb)]
    for first, second in pairs:
        name = f"{'omp' if first == 'omp' else 'omb'}, then {'omp' if second == 'omp' else 'omb'}"
        d = replay.WORK + "/" + name.replace(", then ", "-")
        replay.fresh(d, FILES)
        a = step(d, first, FIRST, ["Look at the door"])
        b = step(d, second, SECOND, ["-c", "Go on"])
        sent = b["requests"]
        check(f"{name}: both ran", len(a["requests"]) == 5 and len(sent) == 7 and len(b["sessions"]) == 1, (len(a["requests"]), len(sent), a["err"], b["err"]))
        if len(sent) != 7:
            continue
        start = json.dumps(sent[0]["body"]["messages"])
        check(f"{name}: the new window came along", "context-window-rollover" in start and "The door is blue." in start and "Look at the door" in start, start)
        check(f"{name}: the notebook is read", results(sent[1])[-1] == "The door is blue.", results(sent[1]))
        after = json.dumps(sent[3]["body"]["messages"], ensure_ascii=False)
        check(f"{name}: the way back to the checkpoint of the other", "Checkpoint called and rewound." in after and "It has one line." in after and results(sent[3])[-1].startswith("Checkpoint: look around"), after)
        # omp leaves behind what the user has said on the way.
        check(f"{name}: the words of the user {'go' if second == 'omp' else 'stay'}", ("Go on" in after) == (second != "omp"), after)
        check(f"{name}: the skill is there", "# Knock" in results(sent[4])[-1], results(sent[4])[-1])
        history = results(sent[5])[-1]
        check(f"{name}: the whole branch can be read", "> Context window boundary: compaction" in history and '"customType": "experimental_context_notes"' in history, history)
        check(f"{name}: the checkpoint is over", results(sent[6])[-1].startswith("Checkpoint already completed"), results(sent[6])[-1])
        entries = [json.loads(line) for line in b["sessions"][0].splitlines()]
        kinds = [e.get("customType", e["type"]) for e in entries]
        check(f"{name}: the way that was left stays in the file", kinds.count("branch_summary") == 1 and kinds.count("rewind-report") == 1 and kinds.count("checkpoint-active-reminder") == 1, kinds)
        if second != "omp" and replay.OMP:
            again = json.dumps(step(d, "omp", [done], ["-c", "Once more"])["requests"][0]["body"]["messages"], ensure_ascii=False)
            check(f"{name}, then omp: the report and the words of the user", all(t in again for t in ("Checkpoint called and rewound.", "Go on", "Once more")), again)
    print("all good" if not failed else f"{len(failed)} failed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
