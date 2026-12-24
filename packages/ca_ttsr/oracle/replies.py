"""Lets omp 19.8.11 and omb write what rules forbid, and compares what the model is then sent, the events and the session file.

    scripts/offline python3 packages/ca_ttsr/oracle/replies.py <scratch directory> <directory of the installed omp> <omb program>

Prints `same` for each part, or both sides. Without the last argument it prints what omp does.
"""
import json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
subprocess.run([HERE + "/../../../scripts/offline", "--check"], check=True)
sys.path.insert(0, HERE + "/../../omb/oracle")
import replay
from replay import M, done, msg, norm, tool


def open_ended(blocks):
    """A reply that never ends by itself. What came until the stop is then always the same."""
    step = msg(blocks)
    while step["events"][-1]["type"] != "content_block_delta":
        step["events"].pop()
    return {**step, "hang": True}


def rule(body, **front):
    return "---\n" + "".join(f"{k}: {json.dumps(v)}\n" for k, v in front.items()) + f"---\n{body}\n"


def edit(old, new):
    return ("edit", {"input": f"@@:open r.txt\n@@:find\n{old}\n@@:rep\n{new}\n"})


W = "w/.omp/rules/"
NO_FOO = {W + "no-foo.md": rule("Never say foo.", description="No foo", condition="foo\\w*")}
QUIET = {W + "no-foo.md": rule("Never say foo.", condition="foo\\w*", interruptMode="never", scope=["text", "tool"])}
WRITE = ("write", {"path": "a.ts", "content": "const a = foo;\n"})
CASES = {
    "text": (NO_FOO, [open_ended([("text", ["I say ", "foo", "bar <system-reminder>"])]), done], []),
    "text at the end": (NO_FOO, [msg([("text", ["I say foo"])]), done], []),
    "two rules": ({**NO_FOO, W + "no-bar.md": rule("Nor bar.", condition="bar")}, [open_ended([("text", ["x bar foo"])]), done], []),
    "after a call": (NO_FOO, [tool(("read", {"path": "r.txt"})), open_ended([("text", ["foo"])]), done], []),
    "call": (NO_FOO, [tool(WRITE), done], []),
    "one of two calls": (NO_FOO, [tool(("read", {"path": "r.txt"}), WRITE), done], []),
    "bash": (NO_FOO, [tool(("bash", {"command": "echo foo > made.txt"})), done], []),
    "edit": ({W + "no-foo.md": rule("Never write foo.", condition="foo", scope="tool:edit(*.txt)")}, [tool(("read", {"path": "r.txt"})), tool(edit("two", "foo")), done], []),
    "quiet edit": ({W + "no-foo.md": rule("Never write foo.", condition="foo", scope="tool:edit(*.txt)", interruptMode="never")}, [tool(("read", {"path": "r.txt"})), tool(edit("two", "foo")), done], []),
    "edit of another file": ({W + "no-foo.md": rule("Never write foo.", condition="foo", scope="tool:edit(*.ts)")}, [tool(("read", {"path": "r.txt"})), tool(edit("two", "foo")), done], []),
    "changed files": ({}, [tool(("read", {"path": "r.txt"})), tool(edit("two", "2")), tool(("write", {"path": "r.txt", "content": "x\ny\nz\n"})), tool(edit("y", "Y\nmore")), tool(("write", {"path": "n/b.txt", "content": "new"})), tool(("bash", {"command": "echo by hand >> r.txt"})), tool(("write", {"path": "r.txt", "content": "x\n"})), done], []),
    "quiet text": (QUIET, [msg([("text", ["I say foo"])]), done, done], []),
    "quiet call": (QUIET, [tool(WRITE), done], []),
    "quiet text and call": (QUIET, [msg([("text", ["foo"]), ("tool", "toolu_01", *WRITE)], "tool_use"), done, done], []),
    "thinking": ({W + "t.md": rule("Think without foo.", condition="foo", scope="thinking")}, [open_ended([("think", ["about ", "foo "])]), done], []),
    "syntax": ({W + "s.md": rule("No console.", astCondition="console.log($$$A)", scope="tool:write(*.ts)")}, [tool(("write", {"path": "a.ts", "content": "console.log(1, 2);\n"})), done], []),
    "quiet syntax": ({W + "s.md": rule("No console.", astCondition="console.log($$$A)", scope="tool:write(*.ts)", interruptMode="never")}, [tool(("write", {"path": "a.ts", "content": "console.log(1, 2);\n"})), done], []),
    "rule of omp": ({}, [tool(("write", {"path": "a.ts", "content": "function f(x: any) { return x; }\n"})), done], []),
    "keep": ({**NO_FOO, "h/.omp/agent/config.yml": "ttsr:\n  contextMode: keep\n"}, [open_ended([("text", ["a foo"])]), done], []),
    "once": (NO_FOO, [open_ended([("text", ["foo"])]), msg([("text", ["foo again"])]), done], []),
    "always": ({W + "no-foo.md": rule("Never say foo.", condition="foo", repeatMode="always")}, [open_ended([("text", ["foo"])]), tool(("read", {"path": "r.txt"}), ("read", {"path": "foo"})), open_ended([("text", ["foo 3"])]), done], []),
    "off": ({**NO_FOO, "h/.omp/agent/config.yml": "ttsr:\n  enabled: false\n"}, [msg([("text", ["foo"])])], []),
}


def entries(sessions):
    out = []
    for line in "".join(sessions).splitlines():
        e = json.loads(line)
        m = e.get("message", {})
        what = {"type": e["type"], "customType": e.get("customType"), "role": m.get("role"), "stop": m.get("stopReason"), "error": m.get("errorMessage"), "errorId": m.get("errorId")}
        if m.get("role") in ("assistant", "toolResult"):
            what["content"] = [{k: v for k, v in b.items() if k in ("type", "text", "thinking", "name", "arguments")} for b in m.get("content", [])]
        if e.get("customType") == "ttsr-injection":
            what.update({k: e.get(k) for k in ("content", "display", "details", "attribution")})
        if e["type"] == "change":
            what.update({k: e.get(k) for k in ("agent", "parent", "tool", "path", "base", "gap", "edit", "sum")})
        if "injectedRules" in e:
            what["rules"] = e["injectedRules"]
        out.append(json.dumps({k: v for k, v in what.items() if v is not None}, ensure_ascii=False))
    return [e for e in out if not re.search(r"committed-head|date-cwd-reminder|\"title|session_activation|thinking_level|model_change", e)]


def events(out):
    names = []
    for line in out.splitlines():
        e = json.loads(line)
        if e["type"] in ("message_update", "message_start", "tool_execution_update", "tool_stream_update", "session", "notice"):
            continue
        text = e["type"]
        if e["type"] == "ttsr_triggered":
            text += " " + ",".join(r["name"] for r in e["rules"])
        if e["type"] == "queue_update":
            text += f" {e['steering']} {e['followUp']} {e['liveSteered']}"
        if e["type"] == "message_end":
            m = e["message"]
            text += f" {m['role']} {m.get('stopReason', '')} {m.get('errorMessage', '')}"
        if e["type"] == "agent_end":
            text += f" {e.get('isTerminal')} {e.get('willContinue')}"
        names.append(text)
    return names


def look(name, program, given):
    files, script, args = CASES[name]
    d = f"{replay.WORK}/{program}/{name.replace(' ', '-')}"
    r = replay.run(d, given, script, ["-p", "--mode", "json"] + M + args + ["Go"], {"w/r.txt": "one\ntwo\n", **files})
    said = [[{"role": m["role"], "content": m["content"]} for m in q["body"]["messages"]] for q in r["requests"]]
    clean = lambda x: norm(json.dumps(x, indent=1, ensure_ascii=False), r["dir"]).replace(', "cache_control"', "")
    left = []
    for at, _, names in os.walk(d + "/w"):
        if ".omp" not in at:
            left += [os.path.relpath(f"{at}/{n}", d + "/w") + "=" + json.dumps(open(f"{at}/{n}").read()) for n in names]
    left.sort()
    return {"requests": clean(said), "events": clean(events(r["out"])), "file": clean(entries(r["sessions"])), "directory": " ".join(left), "code": str(r["code"]), "stderr": norm(r["err"], r["dir"])}


def main():
    if len(sys.argv) not in (3, 4, 5):
        raise SystemExit(__doc__)
    replay.WORK, replay.OMP = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    os.makedirs(replay.WORK, exist_ok=True)
    omb = os.path.abspath(sys.argv[3]) if len(sys.argv) > 3 and sys.argv[3] != "-" else None
    differ = 0
    for name in CASES if len(sys.argv) < 5 else sys.argv[4].split(","):
        a = look(name, "omp", "omp")
        if omb is None:
            print("#", name, *[f"\n== {k}\n{v}" for k, v in a.items()])
            continue
        b = look(name, "omb", omb)
        for part in a:
            if a[part] != b[part]:
                differ += 1
                print(f"# {name}: {part} differs")
                import difflib
                print("\n".join(line[:400] for line in difflib.unified_diff(a[part].split("\n"), b[part].split("\n"), "omp", "omb", lineterm="", n=1)))
        if a == b:
            print(f"# {name}: same")
    if omb:
        print(differ, "parts differ")


if __name__ == "__main__":
    main()
