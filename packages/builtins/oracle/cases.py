#!/usr/bin/env python3
"""Write the cases, or the fixtures with upstream's answers.

    cases.py cases > cases.jsonl
    (start the oracle with cases.jsonl, its answers in answers.jsonl)
    cases.py join cases.jsonl answers.jsonl FIXTURES

Each line of a fixture is a case with its answer in `want`. Cases whose answer depends on the machine
(`uname`, `whoami`, `nproc` without variables) are left to the tests.
"""

import itertools
import json
import pathlib
import random
import sys

random.seed(1)


def dates():
    days = ["2024-02-29", "2023-02-29", "1970-01-01", "1969-12-31", "0001-01-01", "9999-12-31", "10000-01-01", "20240131", "2024/3/7",
            "3/7/2024", "3/7", "7 Mar 2024", "Mar 7 2024", "March 7, 2024", "7-Mar-2024", "7 mar", "mar 2024", "2024-13-01", "2024-00-10",
            "24-01-02", "68-1-1", "69-1-1", "today", "tomorrow", "yesterday", "now", "friday", "next friday", "last fri", "this week", "monday",
            "2 monday", "-1 tuesday", "sept 1", "Sep. 1", "2024-060", "2024W101", "@0", "@-1", "@1.5", "@-1.5", "@1e3", "@", "@99999999999999"]
    times = ["", "10:30", "10:30:15", "10:30:15.25", "10:30:60", "24:00", "00:00", "9am", "9 pm", "12am", "12 pm", "13pm", "10:30 am", "1030", "noon",
             "midnight", "T10:30", "T10:30:15Z", "10:30+02:00", "10:30 -0530", "10:30 +5", "10:30 UTC+3", "10:30:15.123456789"]
    zones = ["", "UTC", "GMT", "Z", "EST", "EDT", "PST", "PDT", "CET", "CEST", "MEZ", "MESZ", "IST", "JST", "KST", "AEDT", "BST", "WET", "EET", "MSK", "NZ",
             "utc", "est", "XYZ", "ACDT", "EST5EDT", "ROK", "CUBA", "A", "M", "J", "UT"]
    spans = ["1 day", "2 days ago", "-3 weeks", "+1 month", "1 month ago", "13 months", "1 year", "-1 year ago", "next month", "last year", "10 minutes ago",
             "90 seconds", "1 fortnight", "a day", "one day", "3 days 2 hours", "1 day ago 2 hours", "1.5 hours", "0 day", "99999999999 days", "1 sec", "ago",
             "yesterday 1 week ago", "third monday", "12 hours ago EST"]
    odd = ["", " ", "\t", "()", "(a comment) 10:30", "2024-01-01 (x) 10:30", "10:30 (EST)", "é", "10:30 é", "1 2 3 4", "--", "-", "+", ":", "::", "1:", "99:99",
           "2024-01-01T", "TZ=\"America/New_York\" 10:30", "TZ=\"Asia/Tokyo\" 2024-01-01 00:00 EST", "TZ=\"nowhere\" 10:30", "TZ=\"", "TZ=\"\"", "10:30 EST EST",
           " 10:30 EST ", "EST", "UTC", "EST 10:30", "2024-01-01 10:30 EST tomorrow", "monday EST", "Jan", "J", "2024-06-15 12:00 America/New_York",
           "Thu, 01 Jan 2024 10:00:00 +0000", "Mon Jan  1 10:00:00 UTC 2024", "2024-01-01 10:00:00.5 +01:00", "2024-03-10 02:30", "2024-11-03 01:30",
           "2024-03-31 02:30 CET", "0", "00", "000", "0000", "12", "2024", "202401", "12345", "123456", "1234567", "123456789012345678901234567890"]
    texts = [f"{d} {t}".strip() for d, t in itertools.product(days, times)]
    texts += [f"{d} {t} {z}".strip() for d, t, z in random.sample(list(itertools.product(days, times, zones)), 700)]
    texts += [f"{t} {z}".strip() for t, z in itertools.product(times, zones)]
    texts += [f"{d} {s}" for d, s in itertools.product(days, spans)] + [f"{s} {t}".strip() for s, t in itertools.product(spans, times)]
    texts += odd + spans
    for i, one in enumerate(dict.fromkeys(texts)):
        zone, now = [("UTC", 1_704_067_200), ("America/New_York", 1_720_000_000), ("Asia/Kolkata", 951_782_400)][i % 3]
        yield {"date": one, "now": now, "tz": zone}


def blob(n):
    return "".join(chr(random.randrange(256)) for _ in range(n))


def utilities():
    def case(*argv, stdin="", env=None, files=None):
        return {"argv": list(argv), "stdin": stdin, "env": env or {}, "files": files or {}}

    paths = ["", "/", "//", "///", "a", "a/", "a//", "/a", "//a", "a/b", "a//b", "a/b//", ".", "..", "./", "../", "a/.", "a/..", "a/./b", "/.", "/..", "/./",
             "//.", ".//.", "a.rs", ".rs", "d/a.rs", " ", "a b", "\xff\xfe", "\xc3\xa9/\xc3", "a\n/b\n", "-", "--"]
    for p in paths:
        yield case("basename", "--", p)
        yield case("dirname", "--", p)
        for suffix in (".rs", "a", "", "/", "\xff"):
            yield case("basename", "--", p, suffix)
    for args in ([], ["-a"], ["-z", "a/b"], ["-a", "a/b", "c/d.x"], ["-s", ".x", "a.x", "b/.x"], ["-s"], ["--suf=.x", "q.x"], ["a", "b", "c", "d"], ["-x"], ["--help"],
                 ["--version"], ["--zero", "--mult", "a", "b"], ["a", "-z"], ["-as", ".c", "x.c"]):
        yield case("basename", *args)
        yield case("dirname", *args)

    texts = ["", "\n", "a", "a\n", "a\n\n\n\nb\n\n", "\ta\tb\n", "a\r\n\r\nb\r", "\r\r\n\r", "a\rb\n", "\x00\x01\x1f\x7f\x80\x9f\xa0\xfe\xff\n", "\xc3\xa9\n",
             "\n" * 12, blob(300), blob(3000)]
    flags = ["-n", "-b", "-s", "-E", "-T", "-v", "-A", "-e", "-t", "-u", "-nb", "-ns", "-bs", "-nE", "-sE", "-bA", "-ET", "-nsA", "-vT", "-sT"]
    for t in texts:
        yield case("cat", stdin=t)
        for f in flags:
            yield case("cat", f, stdin=t)
            yield case("cat", f, "one", "-", "one", stdin=t, files={"one": random.choice(texts)})
    for args in (["none", "one"], ["one", "none"], ["."], ["-Q"], ["--help"], ["--version"], ["--number", "one"], ["--show-", "one"], ["none/x"], ["one/x"],
                 ["a b", "it's"], ["\xff"], ["-", "-"]):
        yield case("cat", *args, stdin="in", files={"one": "1\n2"})

    lines = ["a\n", "b\n", "c", "\n", "a\r\n", "\xff\n", "aa\n"]
    for _ in range(60):
        one, two = ("".join(random.choices(lines, k=random.randrange(7))) for _ in range(2))
        op = random.choice(["and", "not", "or", "xor", "AND", "Xor"])
        yield case("combine", "one", op, "two", files={"one": one, "two": two})
        yield case("combine", "-", op, "two", stdin=one, files={"two": two})
        yield case("combine", "one", op, "-", stdin=two, files={"one": one})
    for args in ([], ["one"], ["one", "and"], ["one", "and", "one", "x"], ["-", "or", "-"], ["one", "", "one"], ["one", "nor", "one"], ["no", "and", "one"],
                 ["one", "and", "no"], ["--help"], ["--version"], ["one", "and", "."]):
        yield case("combine", *args, files={"one": "1\n"})

    for args in (["ENOENT"], ["enoent", "2"], ["-2"], ["-l"], ["-s", "file"], ["-s", "NO", "such"], ["-s"], ["0"], ["-0"], ["+2"], ["11"], ["95"], ["EWOULDBLOCK"], ["9999"],
                 ["-9999"], ["2147483648"], ["-2147483648"], ["", "x"], [], ["--help"], ["--list"], ["--sea", "pipe"], ["-ls", "x"], ["--", "-l"], ["EPERM", "-l"], ["1.5"], ["2 "]):
        yield case("errno", *args)

    for t in ["", "ok\n", "\xc3\xa9\n", "\xc3", "\xc3(", "a\nb\xff", "\xe2\x82", "\xe2\x82\xac\n\x80", "\xed\xa0\x80", "\xf4\x90\x80\x80", "\xc0\xaf", "\xf0\x9f\x8e\x89\xf0\x9f\x8e",
              "\n\n\n\xc3\xa9\xc3\xa9\xe0\x9f", "a" * 65535 + "\xc3\xa9", "a" * 65535 + "\xc3z", "a" * 65534 + "\xf0\x9f\x8e", "\xf5", "\xc3\xa9\x80"] + [blob(8) for _ in range(40)]:
        yield case("isutf8", stdin=t)
        yield case("isutf8", "one", "-", stdin="ok", files={"one": t})
        for f in ("-q", "-l", "-i", "-li", "-qi"):
            yield case("isutf8", f, "one", "good", files={"one": t, "good": "x"})
    for args in (["none"], ["none", "one"], ["."], ["-x"], ["--help"], ["--list", "one"], ["-q", "none"]):
        yield case("isutf8", *args, files={"one": "\xff"})

    env = {"A": "1", "B": "x y", "EMPTY": "", "ab": "\u00e9"}
    for args in ([], ["A"], ["NO"], ["A", "NO", "B"], ["EMPTY"], ["-0"], ["-0", "A", "B"], ["A=1"], ["=", "B"], [""], ["--null", "ab"], ["-x"], ["--help"], ["--version"]):
        yield case("printenv", *args, env=env)

    for threads, limit in itertools.product(["3", "0", "", "4,2", ",2", " 5 ", "x", "+6", "-1", "18446744073709551616"], [None, "2", "0", "x", " 2", "+2"]):
        given = {"OMP_NUM_THREADS": threads} | ({"OMP_THREAD_LIMIT": limit} if limit is not None else {})
        if threads in ("3", "4,2", " 5 ", "+6"):
            yield case("nproc", env=given)
            yield case("nproc", "--ignore=2", env=given)
    for n in ("0", "1", "99", "", "x", "-1", "+1", " 2 ", "1 1", "18446744073709551616", "\u00e9"):
        yield case("nproc", f"--ignore={n}", env={"OMP_NUM_THREADS": "7"})
    yield case("nproc", "x")
    yield case("nproc", "--help")

    for args in (["0"], ["0", "0s", "0m"], ["-1"], ["x"], ["0", "x", "y"], [], ["0x"], ["nan"], [""], ["--help"], ["--version"], ["-h"], ["0.001"], [" 0 "], ["1e-3"], [".001"],
                 ["0,5"], ["-"], ["\u00e9"]):
        yield case("sleep", *args)

    for args, given in ((["out"], "x\ny"), (["out"], ""), (["-a", "out"], "more"), (["old"], "new"), (["-a", "old"], "new"), ([], "pass\xff"), (["-a"], "pass"), (["no/out"], "x"),
                        (["."], "x"), (["a", "b"], "x"), (["--help"], ""), (["--version"], ""), (["-x"], ""), (["--append", "old"], "z"), ([""], "x")):
        yield case("sponge", *args, stdin=given, files={"old": "previous"})

    for args in ([], ["out"], ["out", "two"], ["-a", "old"], ["old"], ["-"], ["-", "out"], ["no/out"], ["no/out", "out"], ["."], ["--output-error", "out"], ["--output-error=warn", "no/a", "b"],
                 ["--output-error=exit", "no/a", "b"], ["--output-error=exit-nopipe", "no/a", "b"], ["--output-error=x"], ["-p", "out"], ["-i", "out"], ["--help"], ["-h"], ["--version"],
                 ["-x"], ["--app", "old"], ["out", "out"]):
        yield case("tee", *args, stdin="some\ntext\xff", files={"old": "previous"})

    for args, given in ((["-s", "fixed"], "a\nb"), (["-i", "%Y"], "a\n"), (["-r"], "plain\n2x\n"), (["-r"], "Jan 99 00:00:00 x\n"), (["-i", "-s"], ""), (["-r", "-s"], ""), (["--help"], ""),
                        (["--version"], ""), (["a", "b"], ""), (["-s", "%H:%M:%S"], "x\xff\n"), (["%%|%.|%"], "x\n"), (["-m", "-s", "%%.S"], "x\n"), (["-x"], ""), (["-s", ""], "x\n")):
        yield case("ts", *args, stdin=given)

    for args in (["-x"], ["--help"], ["--version"], ["-p"], ["-i"], ["-s"], ["-o"], ["-ips"], ["--kernel-"], ["--sysname"], ["-m"], ["x"]):
        yield case("uname", *args)
    for args in (["--help"], ["--version"], ["x"], ["-x"], ["--hel"]):
        yield case("whoami", *args)
    for args in (["--help"], ["--version"], ["name"], ["-x"], ["a", "b"]):
        yield case("hostname", *args)
    for args in (["--help"], ["--version"], ["--help"]):
        yield case("yes", *args)
    for args in ([], ["no-such-tool"], ["-a"], ["-s"], ["-x"], ["--help"], ["--all", "nope"], [""], ["./one"], ["nope", "./one"]):
        yield case("which", *args, env={"PATH": "/nowhere::."}, files={"one": ""})
    for args, given in (([], "x"), (["-n"], ""), (["-x"], ""), (["--help"], ""), (["true"], ""), (["-n", "true"], "data\xff"), (["true"], "x"), (["-n", "true"], "")):
        yield case("ifne", *args, stdin=given)


def main():
    if sys.argv[1] == "cases":
        for case in itertools.chain(dates(), utilities()):
            print(json.dumps(case))
        return
    cases, answers, folder = map(pathlib.Path, sys.argv[2:5])
    rows = {"dates": [], "utilities": []}
    # Not `splitlines`, which also splits at characters within an answer.
    given, got = (p.read_text().rstrip("\n").split("\n") for p in (cases, answers))
    assert len(given) == len(got), (len(given), len(got))
    for case, answer in zip(given, got):
        case = json.loads(case)
        kind = "dates" if "date" in case else "utilities"
        rows[kind].append(json.dumps(case | {"want": json.loads(answer)}, separators=(",", ":")))
    folder.mkdir(exist_ok=True)
    for kind, all_rows in rows.items():
        (folder / f"{kind}.jsonl").write_text("\n".join(all_rows) + "\n")


main()
