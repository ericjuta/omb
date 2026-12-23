#!/usr/bin/env python3
"""Write the fixtures: `record.py commands.jsonl in.jsonl out.jsonl FIXTURES`.

in.jsonl comes from cases.py and out.jsonl from `clap-oracle run`. Empty fields are left out.
"""

import json
import sys


def pack(x):
    if isinstance(x, dict):
        return {k: pack(v) for k, v in x.items() if v not in (None, [], False)}
    return x if not isinstance(x, list) else [pack(v) for v in x]


def line(x):
    return json.dumps(x, separators=(",", ":"), ensure_ascii=False) + "\n"


commands, given, results, out = sys.argv[1:5]
with open(out + "/commands.jsonl", "w") as f:
    f.writelines(line(pack(json.loads(row))) for row in open(commands))
with open(out + "/cases.jsonl", "w") as f:
    for a, b in zip(open(given), open(results), strict=True):
        result = json.loads(b)
        if "panic" in result:
            sys.exit("clap panicked on " + a)
        if not result["checks"]:
            del result["checks"]
        f.write(line(json.loads(a) + [result]))
