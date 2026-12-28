"""A web search at the cost limit.

search_cap.py <directory for the runs> <omb>

With a key it is not sent once the limit is reached, and without a key it is. No engine can be reached from here, so a search that is sent
fails with an error of the network.
"""
import json
import os
import sys

import replay

CAP = ["--max-cost", "0.0001"]
CASES = (("limit", CAP, "web/brave", True), ("no_limit", [], "web/brave", False), ("limit_without_a_key", CAP, "web/mojeek", False))


def said_by_the_tool(run):
    entries = [json.loads(line) for text in run["sessions"] for line in text.splitlines()]
    return [e["message"]["content"][0]["text"] for e in entries if e.get("type") == "message" and e["message"]["role"] == "toolResult"]


def main():
    replay.enclose()
    replay.WORK, program = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
    os.makedirs(replay.WORK, exist_ok=True)
    failed = 0
    for name, cap, engine, refused in CASES:
        files = {"w/.env": "BRAVE_API_KEY=test-key\n", "h/.omp/agent/config.yml": f"modelRoles:\n  web: {engine}\nretry:\n  fallbackChains:\n    web: []\n"}
        script = [replay.tool(("web_search", {"query": "x"})), replay.done]
        run = replay.run(f"{replay.WORK}/{name}", program, script, ["-p", "--mode", "json", *replay.M, "--tools", "web_search", *cap, "Search"], files)
        said = said_by_the_tool(run)
        good = len(said) == 1 and ("Cost cap reached" in said[0]) == refused
        failed += not good
        print("ok  " if good else "FAIL", name, [text[:150] for text in said], "" if good else run["err"][-300:])
    print(failed, "failed")
    sys.exit(failed > 0)


if __name__ == "__main__":
    main()
