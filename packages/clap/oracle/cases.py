#!/usr/bin/env python3
"""Argument lists for the utilities in commands.jsonl: `cases.py SEED COUNT [TOOL...] < commands.jsonl`.

Seed 0 adds help at every width, and odd program names; a negative seed the same with fewer widths.

Each line of output is `[tool, width, [argument...]]`, with bytes as Latin-1 characters.
"""

import json
import random
import sys

WIDTHS = [0, 1, 20, 40, 60, 80, 100, 120, 200]
WORDS = ["", "-", "--", "a", "file.txt", "-1", "-12.5e3", "1", "0", "7", "+3", "-0", "10K", "99999999999999999999",
         "4294967296", "256", "--=x", "--no-such-option", "-\u00c3\u00a9", "caf\u00c3\u00a9", "\u00ff", "-\u00ff", "--\u00ff", "a b",
         "--help", "-h", "--version", "-V", "help", "true", "false", "auto", "--color", "--color=", "a,b", ";", "+",
         "\x1b[31mred", "--\x1b[31mred", "-a\x01", "tab\there", "x=y", "/", "."]


class Fields(dict):
    """An object of commands.jsonl, which leaves out empty fields."""

    def __missing__(self, key):
        return [] if key in ("args", "subcommands", "aliases", "short_aliases") else None


def latin(text):
    return text.encode().decode("latin-1")


def names(cmd):
    """Every spelling of every option, with the argument."""
    out = []
    for a in cmd["args"]:
        for n in [a["long"]] + [x[0] for x in a["aliases"]]:
            if n:
                out.append(("--" + n, a))
        for n in [a["short"]] + [x[0] for x in a["short_aliases"]]:
            if n:
                out.append(("-" + n, a))
    return out


def value(rng, a):
    if a["possible"] and rng.random() < 0.7:
        v = rng.choice(rng.choice(a["possible"])["names"])
        r = rng.random()
        if r < 0.15 and len(v) > 1:
            return latin(v[:rng.randrange(1, len(v))])
        if r < 0.25:
            return latin(v[1:] + v[:1])
        if r < 0.3:
            return latin(v.upper())
        return latin(v)
    return rng.choice(WORDS)


def typo(rng, s):
    i = rng.randrange(2, len(s) + 1) if len(s) > 2 else len(s)
    r = rng.random()
    if r < 0.4:
        return s[:i] + s[i + 1:]
    if r < 0.7:
        return s[:i] + rng.choice("aeiox-") + s[i:]
    return s[:max(3, i)]


def words(rng, cmd):
    all_names = names(cmd)
    out = []
    for _ in range(rng.choice([0, 1, 1, 2, 2, 3, 4, 6])):
        r = rng.random()
        if all_names and r < 0.62:
            name, a = rng.choice(all_names)
            name = latin(name)
            takes = (a["action"] or "Set") in ("Set", "Append") and a["num_vals"] != [0, 0]
            long = name.startswith("--")
            if long and rng.random() < 0.18:
                name = typo(rng, name)
            if takes and rng.random() < 0.85 or rng.random() < 0.05:
                v = value(rng, a)
                k = rng.random()
                if k < 0.45:
                    out += [name, v]
                elif long or k < 0.7:
                    out.append(name + "=" + v)
                else:
                    out.append(name + v)
            else:
                out.append(name)
                if not long and rng.random() < 0.4:
                    more = [n[1:] for n, _ in all_names if not n.startswith("--")]
                    out[-1] += "".join(latin(rng.choice(more)) for _ in range(rng.randrange(1, 4)))
        elif cmd["subcommands"] and r < 0.85:
            sub = rng.choice(cmd["subcommands"])
            if rng.random() < 0.2:
                out.append("help")
            out.append(latin(sub["name"]))
            return out + words(rng, sub)
        elif r < 0.68:
            out.append("--")
        else:
            out.append(rng.choice(WORDS))
    return out


def all_help(cmd, prefix):
    yield prefix + ["--help"]
    yield prefix + ["-h"]
    for sub in cmd["subcommands"]:
        yield from all_help(sub, prefix + [sub["name"]])


def main():
    seed, count = int(sys.argv[1]), int(sys.argv[2])
    only = sys.argv[3:]
    for line in sys.stdin:
        spec = json.loads(line, object_hook=lambda d: Fields(d))
        tool, cmd = spec["tool"], spec["cmd"]
        if only and tool not in only:
            continue
        rng = random.Random(f"{seed} {tool}")
        for argv in all_help(cmd, [tool]):
            for width in WIDTHS if seed == 0 else rng.sample(WIDTHS, 2) if seed < 0 else [rng.randrange(1, 180)]:
                print(json.dumps([tool, width, argv]))
        if seed <= 0:
            for argv in [[], [tool], [""], ["/usr/bin/" + tool, "--nope"], [".."], ["\u00ff", "--nope"], ["a/b/.", "--nope"]]:
                print(json.dumps([tool, 80, argv]))
        for _ in range(count):
            print(json.dumps([tool, 80, [tool] + words(rng, cmd)]))


main()
