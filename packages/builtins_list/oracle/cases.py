#!/usr/bin/env python3
"""Write the cases for `date`, `sort` and `ls`, or the fixtures with upstream's answers.

    cases.py cases TOOL > cases.jsonl
    (start the oracle of packages/builtins with cases.jsonl, its answers in answers.jsonl)
    cases.py join TOOL cases.jsonl answers.jsonl FIXTURES

`join sort` also asks GNU sort (`/usr/bin/sort`) and adds its output as `gnu` where upstream has one of two
errors that omb does not repeat; see `gnu_answer`. `join ls` asks `/usr/bin/ls` and prints where upstream
differs; see `gnu_listing`.

`packages/builtins/oracle/prepare.py` and `main.rs` say how to build and start the oracle, and what a
case looks like. No case gives `date --set` a date, which would set the clock of the machine.
"""

import itertools
import json
import pathlib
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile


def case(*argv, stdin="", env=None, files=None, setup=None):
    one = {"argv": list(argv), "stdin": stdin, "env": env or {}, "files": files or {}}
    return one | ({"setup": setup} if setup else {})


def date():
    zones = ["UTC", "America/New_York", "Asia/Kolkata", "", None, ":Europe/Paris", "EST5EDT", "nonsense"]
    moments = ["@0", "@1700000000", "@-1", "@1719999999.123456789", "2024-02-29 13:05:09", "1999-12-31 23:59:59 UTC", "2024-07-04 00:00 EDT", "0001-01-01", "9999-12-30 10:00"]
    letters = "aAbBcCdDeFgGhHIjklmMnNpPqrRsStTuUVwWxXyYzZEOfiJKLoQv"
    plain = [f"%{c}" for c in letters] + ["%:z", "%::z", "%:::z", "%%", "%", "%%%d", "a%nb", "%é", "é", "", "%Y-%m-%dT%H:%M:%S%:z", "%_%", "%5%", "%-", "%10", "%Ey", "%Od"]
    flags = ["", "-", "_", "0", "^", "#", "+", "_+", "-_", "^#", "#^", "0-", "+_", "-^"]
    widths = ["", "1", "2", "3", "5", "10", "007", "99999999999999999999"]

    def env(zone):
        return {} if zone is None else {"TZ": zone}

    for m, f in itertools.product(moments, plain):
        yield case("date", "-d", m, "+" + f, env=env(random.choice(zones)))
    for f in flags:
        for w in widths:
            for c in random.sample(letters, 14) + [":z", "::z"]:
                yield case("date", "-d", random.choice(moments), f"+[%{f}{w}{c}]", env=env(random.choice(zones)))
    for m, z in itertools.product(moments, zones):
        for args in ([], ["-R"], ["-I"], ["-Ins"], ["-Ihours"], ["--iso-8601=min"], ["--rfc-3339=ns"], ["--rfc-3339=s"], ["-u"], ["-uIs"], ["--rfc-822"], ["--debug"]):
            yield case("date", "-d", m, *args, env=env(z))
    # Texts whose result does not depend on the day the oracle runs.
    fixed = ["%T", "%M:%S"]
    for text in ["", " ", "j", "J", "(a) (b", "7", "0", "24", "0730", "2460", "12345", "m", "M9", "a5", "z", "z23", "y12", "a", "mm", "m123", "é", "7 (x)", "00:00 (x)", "10:30", "10:30 JST", "nonsense"]:
        for z in ("UTC", "Asia/Kolkata"):
            for extra in ([], ["-u"]):
                yield case("date", "-d", text, *extra, "+" + random.choice(fixed), env={"TZ": z})
    for spec in ["+1d", "-1d", "1d", "+1m", "-13m", "2m", "+1y", "24y", "99y", "1999y", "+3w", "3w", "5H", "-5H", "+90M", "30M", "+1S", "59S", "60S", "31d", "32d", "0m", "13m", "+99999999999y",
                 "+9223372036854775807S", "9999999999999999999999S", "", "d", "+d", "1x", "sun", "+1D", "1h", "+1Y", "300d", "40000y"]:
        for m in ("@1700000000", "2024-01-31 12:00", "2024-02-29"):
            yield case("date", "-u", "-d", m, "-v" + spec, "+%F %T")
            yield case("date", "-d", m, "-v", spec, "-v+1d", "+%F %T %z", env={"TZ": "America/New_York"})
    for fmt, value in [("%Y-%m-%d %H:%M:%S", "2026-01-01 00:00:00"), ("%s", "1700000000"), ("%Y-%m-%d %H:%M:%S %z", "2026-01-01 00:00:00 +0200"), ("%d/%m/%y %I:%M:%S %p", "05/06/07 08:09:10 PM"),
                       ("%Y", "x"), ("%Y-%m-%d", "2026-02-30"), ("%Y-%j %T", "2024-060 01:02:03"), ("%Q", "1"), ("%A %d %B %Y %T", "Monday 01 January 2024 10:11:12"), ("%Y-%m-%d %T", "2024-01-01 23:59:60")]:
        yield case("date", "-j", "-f", fmt, value, "+%F %T %z", env={"TZ": "Europe/Paris"})
        yield case("date", "-ujf", fmt, value, "+%s")
    lines = "@0\n2024-01-01\r\n\nbad\n@86400\n"
    for args in (["-f", "-"], ["-f", "list"], ["--file=list", "+%s"], ["-f", "none"], ["-f", "."], ["-f", "a b"], ["-f", "-", "--debug"]):
        body = lines.replace("\n\n", "\n")
        yield case("date", "-u", *args, *([] if "+%s" in args else ["+%F %T"]), stdin=body, files={"list": body})
    yield case("date", "-uf", "-", "+%s", stdin="@1\n\xff\n@2\n")
    setup = [["time", "1700000000", 1600000000, 5], ["time", "old", -5, 250000000]]
    for args in (["-r", "1700000000"], ["-r", "1700000001"], ["-r", "-5"], ["-r", "old"], ["-r", "none"], ["-r", "."], ["-r", "old", "-u"], ["--ref", "old", "+%s.%N"]):
        if args != ["-r", "."]:
            yield case("date", *args, *([] if args[-1][0] == "+" else ["+%F %T.%N"]), env={"TZ": "Asia/Kolkata"}, files={"1700000000": "", "old": ""}, setup=setup)
    for args in (["a"], ["+%s", "+%s"], ["-d", "@0", "x"], ["-d", "@0", "+%F", "y"], ["-s", "nonsense"], ["--set=no date"], ["-d", "\xff\\a"], ["-d", "x", "-d", "@5", "+%s"], ["-d", "@0", "-f", "-"],
                 ["--resolution", "-d", "@0"], ["--resolution"], ["--res", "+%s"], ["-Ix"], ["--iso-8601=x"], ["--rfc-3339"], ["--rfc-3339=h"], ["-j", "-f", "%Y", "+%F"], ["-z"], ["--help"], ["-h"], ["--version"],
                 ["--iso", "-d", "@0", "-u"], ["-d", "@0", "-I", "+%s"], ["-d", "-I"], ["--", "-I"], ["-uI", "-d", "@0"], ["--d", "@0"], ["--da", "@0", "-u"], ["-d"], ["-u", "-d", "@0", "-Iha"], ["+%"],
                 ["-R", "-I", "-d", "@0", "-u"], ["--utc", "-d", "@0"], ["--uct", "-d", "@0"], ["-d", "1 fortnight ago", "+"], ["-I", "-I", "-u", "-d", "@0"], ["-d", "TZ=\"Asia/Tokyo\" 10:00", "+%M"]):
        yield case("date", *args, env={"TZ": "UTC"})
    for locale in ({"LC_ALL": "C"}, {"LC_TIME": "C.UTF-8"}, {"LANG": "xx_YY"}, {"LC_ALL": "", "LC_TIME": "POSIX"}):
        yield case("date", "-d", "@0", env=locale | {"TZ": "UTC"})


def sort():
    words = ["b\na\nc\n", "a\nB\nb\nA\n", "", "\n", "x", "10\n9\n-1\n 5\n+7\n1e3\n0x1F\n", "1.5\n1.25\n.5\n-.5\n1,000\n00012\n\nabc\n", "a b\na  b\n a b\nab\n", "K\n10K\n9M\n1G\n2000M\n-1K\n5\n1.5k\n",
             "Mar\nJAN\n feb\nfoo\ndecember\nDec 3\n", "v1.10\nv1.9\nv1.10.1\nfile-2.txt\nfile-10.txt\n.a\n~\n", "nan\ninf\n-inf\nNaN x\n1e400\n-1e-400\n0\n-0\n", "a:3:x\nb:1:y\nc:2:\nd::z\ne\n", "\xff\na\x00b\n\xe9\nz\n",
             "a\na\nb\na\nb\n", "1 b\n1 a\n2 c\n1 b\n", "tab\there\nx y\n", "a!b\na-c\nA.a\nab\n", "\r\na\r\n", "5 10\n5 9\n40 1\n", "12345678901234567890\n12345678901234567891\n9\n"]

    def blob():
        pool = ["a", "B", "10", "9", "-3", " x", "\t", "é", "1K", "2M", "jan", "Feb", "1.5", "0.0", "-0", ":", "_", "z z", "\xff", "1e2", ".5", "007"]
        return "".join("".join(random.choices(pool, k=random.randrange(5))) + "\n" for _ in range(random.randrange(1, 40)))

    texts = words + [blob() for _ in range(40)]
    options = [[], ["-r"], ["-n"], ["-nr"], ["-h"], ["-g"], ["-M"], ["-V"], ["-f"], ["-d"], ["-i"], ["-b"], ["-u"], ["-s"], ["-df"], ["-fu"], ["-nu"], ["-ns"], ["-hr"], ["-gu"], ["-Mu"], ["-Vr"], ["-bf"], ["-fr"],
               ["-z"], ["-c"], ["-C"], ["-cu"], ["-cn"], ["-cr"], ["--sort=n"], ["--sort=version"], ["-m"], ["--parallel=1"], ["-fs"], ["-is"], ["-ds"], ["-S1b"], ["-S", "20b", "-T", "."], ["-S", "1k", "-n"]]
    keys = ["1", "2", "1,1", "2,2", "2n", "2nr", "1r", "1f", "2,2n", "1.2", "1.2,1.3", "2.1,2.0", "2b,2", "2,2b", "1,1f", "1V", "2M", "1h", "2g", "3", "1.3,1.1", "2,1", "1bn,1", "1d", "1i,2", "99", "1.99", "1,99", "1n,1", "1b,1b", "18446744073709551616", "1.18446744073709551616"]
    for text in texts:
        for o in options:
            yield case("sort", *o, stdin=text)
        for k in random.sample(keys, 10):
            yield case("sort", *random.choice(options[:16]), "-k", k, stdin=text)
            yield case("sort", "-t", random.choice(":. b-"), "-k" + k, *random.choice([[], ["-n"], ["-s"], ["-u"], ["-r"]]), stdin=text)
        yield case("sort", *random.choice(options[:16]), "-k2,2", "-k1r", stdin=text)
    for text in words:
        for o in ([], ["-n"], ["-g"], ["-h"], ["-M"], ["-r"], ["-b"], ["-k2n"], ["-k1,1", "-k2nr"], ["-t:", "-k2n,2"], ["-t.", "-n"], ["-t-", "-n"], ["-t+", "-g"], ["-bdf", "-k1"], ["-sr", "-k2"], ["-R", "-k1n"], ["-f", "-k1V"],
                  ["+1"], ["+1", "-2"], ["+1.2n", "-2.3"], ["-k1", "+0n", "-1"], ["-i", "-k1r"]):
            yield case("sort", "--debug", *o, stdin=text)
    two = {"one": "a\nc\ne", "two": "b\nc\nd\n", "empty": "", "nul": "one\x00two\x00", "nul2": "one\x00\x00", "nul3": "-\x00", "nul4": "one\x00two", "a b": "z\n"}
    for args in (["one", "two"], ["one", "none"], ["none"], ["."], ["-m", "one", "two"], ["-m", "two", "one", "one"], ["-mu", "one", "two"], ["-mr", "one", "two"], ["-m", "none", "one"], ["-m", "."], ["-c", "one", "two"], ["-c", "one"],
                 ["-c", "-"], ["-c", "none"], ["-o", "out", "one", "two"], ["-o", "one", "one", "two"], ["-m", "-o", "two", "one", "two"], ["-m", "-o", "one", "-", "one"], ["-o", "no/out", "one"], ["-o", ".", "one"], ["one", "-o", "x", "-o", "x"],
                 ["one", "-o", "x", "-o", "y"], ["--files0-from=nul"], ["--files0-from=nul2"], ["--files0-from=nul3"], ["--files0-from=nul4"], ["--files0-from=empty"], ["--files0-from=none"], ["--files0-from=nul", "one"], ["--files0-from=-"],
                 ["one", "-", "two"], ["-", "-"], ["empty"], ["empty", "one"], ["a b", "one"], ["-m", "empty", "one", "empty"], ["--batch-size=2", "-m", "one", "two", "one", "two", "one"], ["--batch-size=1"], ["--batch-size=x"],
                 ["--batch-size="], ["--batch-size=+3", "one"], ["--parallel=0"], ["--parallel=x"], ["--parallel=2x"], ["--parallel= +2", "one"], ["--parallel=99999999999999999999", "one"], ["-S", "x"], ["-S", "1Q", "one"], ["-S", "5%", "one"],
                 ["-S", "x%"], ["-S", "1B"], ["-S", "1KB"], ["-S", ""], ["-S0", "one"], ["-S", "10", "one"], ["-t", ""], ["-t", "ab"], ["-t", "\\0", "one"], ["-t", "é"], ["-t", "\xff"], ["-t=", "-k2", "one"], ["-nrt=", "-k2", "one"], ["-tt", "one"], ["-k", "0"],
                 ["-k", "1.0"], ["-k", ""], ["-k", "x"], ["-k", "1x"], ["-k", "1,0"], ["-k", "1,"], ["-k", "1,x"], ["-k", "1."], ["-k", "1.x"], ["-k", "1,2x"], ["-k", "1nM"], ["-k", "1dn"], ["-k", "1,1n,"], ["-k-1"], ["-k", "1RV", "empty"], ["-nM"],
                 ["-nd"], ["-hn"], ["-gi"], ["-nV"], ["-VR", "empty"], ["-dfigM"], ["-cC"], ["-co", "x"], ["-Co", "x"], ["--check=silent", "two"], ["--check=q", "one"], ["--check=x"], ["--check=diagnose-first", "two"], ["-cm", "one"], ["-x"], ["--help"],
                 ["--version"], ["-V", "one"], ["--sort=x"], ["--so=random", "empty"], ["+0", "one"], ["+1", "-2", "one"], ["+x"], ["+1", "-x"], ["+1.", "one"], ["--", "+1"], ["-o"], ["--random-source=none", "-R", "one"], ["--random-source=none", "one"],
                 ["-T", "none", "-S", "1b", "one"], ["-T", "none", "one"], ["--compress-program=none-such", "one"], ["--compress-program=gzip", "-S", "1b", "one", "two"], 
                 ["--compress-program=gzip", "--batch-size=2", "-m", "one", "two", "one"], ["-u", "-S1b", "one", "two", "one"], ["-s", "-S1b", "-f", "one", "two", "one"], ["-uf", "-S1b", "one", "two"], ["-z", "one", "nul"], ["-zc", "nul"]):
        stdin = two["nul"] if "--files0-from=-" in args else "stdin\nb\n"
        yield case("sort", *args, stdin=stdin, files=two, env={"PATH": "/usr/bin:/bin"})
    for version in ("200809", "199209", "x", ""):
        yield case("sort", "+1", "one", files=two, env={"_POSIX2_VERSION": version})
    for _ in range(12):
        text = "".join(blob() for _ in range(60))
        for o in random.sample(options[:24], 4):
            for memory in ("1b", "500b", "4k"):
                yield case("sort", *o, "-S", memory, *random.choice([[], ["--batch-size=2"], ["--batch-size=3"]]), stdin=text)


def ls():
    """No case shows what depends on the machine or the day: owners, inodes, new dates, blocks of files
    with content. `masked` hides the sizes of directories; see `mask`."""
    old = [["time", n, t, 123456789] for n, t in (("a", 1600000000), ("B", 1500000000), ("c.txt", 1400000000), ("big", 1300000000), ("run.sh", 1200000000), ("later", 4000000000), ("epoch", -5), (".hidden", 1000000000),
                                                         ("backup~", 1000000001), ("x.tar.gz", 1000000001), ("file10", 900000000), ("file9", 900000001), ("a b", 800000000), ("it's", 800000000), ("-dash", 1))]
    files = {"a": "", "B": "x", "c.txt": "y" * 1234, "big": "z" * 12345, "run.sh": "#!", "later": "", "epoch": "", ".hidden": "", "backup~": "", "x.tar.gz": "", "file10": "", "file9": "", "a b": "", "it's": "", "-dash": ""}
    # Every mode is given, for the sake of the umask.
    modes = [["mode", n, 0o644] for n in files] + [["mode", "run.sh", 0o755], ["mode", "B", 0o4755], ["mode", "c.txt", 0o2711], ["mode", "big", 0o1600], ["mode", "later", 0o444], ["mode", "epoch", 0o666]]
    extra = [["dir", "dir"], ["mode", "dir", 0o755], ["dir", "dir/sub"], ["mode", "dir/sub", 0o755], ["dir", "open"], ["mode", "open", 0o1777], ["dir", "wide"], ["mode", "wide", 0o777], ["link", "a", "to-file"], ["link", "dir", "to-dir"], ["link", "gone", "lost"],
             ["link", "loop", "loop"], ["fifo", "pipe"], ["mode", "pipe", 0o644], ["link", "../a", "dir/up"], ["link", "x", "dir/new\nline"], ["link", "x", "dir/\xc3\xa9"], ["link", "x", "dir/\x01\xff"], ["link", "x", "dir/q\"q'q"],
             ["link", "x", "dir/back\\slash"], ["link", "x", "dir/a:b"], ["link", "x", "dir/sub/deep"]]
    plain = files, old + modes
    rich = files, old + modes + extra
    # The blocks of a directory depend on the file system.
    empty = {n: "" for n in ("one", "two", "it's", ".hidden", "x~", "a.txt")}, [["link", "one", "link"]]
    few = {"one": "", "two": "", "three.tar": "", "it's": ""}, [["link", "one", "link"], ["dir", "d"], ["mode", "d", 0o755], ["link", "../one", "d/up"]] + [["mode", n, 0o755 if n == "two" else 0o644] for n in ("one", "two", "three.tar", "it's")] + [["time", n, 1600000000, 0] for n in ("one", "two", "three.tar", "it's")]

    def listing(world, *args, masked=False, **env):
        one = case("ls", *args, files=world[0], setup=world[1], env={"TZ": "UTC"} | env)
        return one | ({"masked": True} if masked else {})

    formats = [[], ["-C"], ["-x"], ["-m"], ["-1"], ["--format=commas"], ["--format=across"], ["-w40", "-C"], ["-w", "0", "-C"], ["-w0", "-m"], ["-w20", "-m"], ["-w1", "-C"], ["-w30", "-x"], ["--zero"], ["-Cw", "61"], ["-s"], ["-Z"], ["-Zm"], ["-F"], ["-p"], ["--file-type"]]
    names = [[], ["-a"], ["-A"], ["-B"], ["-I", "*.t*"], ["--hide=f*"], ["-Q"], ["-b"], ["-N"], ["-q"], ["-r"], ["-U", "one"], ["--group-directories-first"], ["-R"], ["-Ra"], ["-L"], ["-H"], ["-d"], ["-d", "dir", "to-dir"], ["dir"], ["dir", "to-dir", "a"]]
    for f in formats:
        for n in names:
            small = "-s" in f
            if small and (n in (["-a"], ["-Ra"], ["-R"]) or "dir" in n or "-d" in n):
                continue
            if n == ["-Ra"] and any(x in f for x in ("-C", "-x", "-Cw", "--format=across")) and "0" not in f:
                continue
            yield listing(empty if small else few if "-U" in n else rich, *f, *n)
    for style in ("literal", "locale", "shell", "shell-always", "shell-escape", "shell-escape-always", "clocale", "c", "c-maybe", "escape", "nonsense", "shell-e"):
        for more in ([], ["-C"], ["-q"], ["--show-control-chars"], ["-R"], ["-x", "-w50"]):
            yield listing(rich, "--quoting-style=" + style, *more, "dir", ".")
        yield listing(rich, "dir", QUOTING_STYLE=style)
    orders = [[], ["-t"], ["-S"], ["-v"], ["-X"], ["-U", "a"], ["--sort=width"], ["--sort=time"], ["--sort=name"], ["--sort=none", "B", "a"], ["-f", "B", "a"], ["-tr"], ["-Sr"], ["-vr"], ["-Xr"], ["-tS"], ["-St"], ["--sort=size", "-t"], ["-t", "--sort=size"], ["-aU", "B"], ["-fS"], ["-Uv"]]
    for o in orders:
        for more in ([], ["-go"], ["-gG", "--time-style=long-iso"], ["-m"]):
            yield listing(plain, *o, *more, *([] if o[-1:] in (["a"], ["B"]) else sorted(k for k in files if k[0] != "-")))
    longs = [[], ["-h"], ["--si"], ["--block-size=1K"], ["--block-size=KB"], ["--block-size=7"], ["-k"], ["--block-size=si"], ["--block-size=human-readable"], ["--full-time"], ["--time-style=full-iso"], ["--time-style=long-iso"], ["--time-style=iso"],
             ["--time-style=locale"], ["--time-style=posix-iso"], ["--time-style=+%s"], ["--time-style=+new\n%Y old"], ["--time-style=+%Q %j|%x %X"], ["--time-style=+"], ["--time=atime", "--time-style=+x"], ["--author", "--no-group"], ["-p"], ["-F"], ["-b"], ["-Q"], ["--zero"],
             ["-Z"], ["--full-time", "--time-style=iso"], ["--time-style=iso", "--full-time"], ["-C"], ["-1"], ["--format=single-column"], ["--format=long"], ["-x", "-1"]]
    for o in longs:
        author = "--author" in o
        for args in (["a"], ["c.txt", "a"], sorted(k for k in files if k[0] != "-")):
            if not author:
                yield listing(plain, "-go", *o, *args)
                yield listing(plain, "-l", "-go", *o, *args, TIME_STYLE="long-iso")
    for z in ("Asia/Kolkata", "America/New_York"):
        yield listing(plain, "-go", "a", "B", TZ=z)
        yield listing(plain, "-go", "--full-time", "a", "B", "epoch", TZ=z)
    for args in ([], ["-R"], ["-L"], ["-H", "to-dir"], ["to-dir"], ["to-dir/"], ["-F"], ["-LR", "dir"], ["lost"], ["-L", "lost"], ["-Q"], ["-d", "to-dir"], ["-dL", "to-dir"], ["pipe", "/dev/null", "/dev/zero"], ["/dev/null"], ["--group-directories-first", "-r"], ["-h"], ["--full-time", "-d", "a"], ["-A"]):
        yield listing(rich, "-go", *([] if "--full-time" in args else ["--time-style=+T"]), *args, masked=True)
    ls_colors = ["", None, "di=1:ln=target:or=31:ex=5", "no=0:fi=32:di=01;34:*.txt=31", "no=33:fi=0", "no=33", "ln=35:or=:mi=", "or=41:mi=42:ln=target", "mi=05;37;41", "ln=target", "*.gz=1:*.tar.gz=2:*c.txt=7", "su=1:sg=2:st=3:ow=4:tw=5:mh=6:ca=7", "di=0:ln=00",
                 "zz=1", "di", "di=1:", ":::", "rs=0:di=01;34:ln=01;36:mh=00:pi=40;33:so=01;35:do=01;35:bd=40;33;01:cd=40;33;01:or=40;31;01:mi=00:su=37;41:sg=30;43:ca=00:tw=30;42:ow=34;42:st=37;44:ex=01;32:*.tar=01;31:*~=00;90"]
    for value in ls_colors:
        env = {} if value is None else {"LS_COLORS": value}
        for args in (["--color"], ["--color=always", "-C", "-w40"], ["--color", "-F"], ["--color", "-m"], ["--color", "-w10", "-C"], ["--color", "-L"], ["--color", "-R"], ["--color=auto"], ["--color=never"], ["--color", "to-dir"], ["--color", "-d", "to-dir", "lost", "wide", "open", "pipe"],
                     ["--color", "--hyperlink=no", "a", "lost"], ["--color", "-Q", "dir"], ["--color=always", "-f", "a"], ["-f", "--color", "a"], ["--color", "--zero", "a", "B"], ["--zero", "--color=always", "a", "B"]):
            yield listing(rich, *args, **env)
        for args in (["to-file", "lost", "to-dir", "dir/up", "loop"], ["-w20", "to-file", "lost", "run.sh"], ["-L", "to-file", "run.sh", "big"], ["-F", "to-file", "to-dir", "run.sh", "lost"], ["-Q", "it's", "to-file"], ["dir"]):
            yield listing(rich, "-go", "--time-style=+T", "--color", *args, masked=True, **env)
    for term in ("dumb", "xterm", "xterm-256color", "", "linux", "nonsense"):
        yield listing(few, "--color", TERM=term)
        yield listing(few, "--color", TERM=term, COLORTERM="")
        yield listing(few, "--color", TERM=term, COLORTERM="yes")
    for args in (["--hyperlink"], ["--hyperlink=always", "-C"], ["--hyperlink=auto"], ["--hyperlink", "-R"], ["--hyperlink", "dir", "a b"], ["--hyperlink", "--color", "-F", "-w1000"], ["--hyperlink", "lost"]):
        yield listing(rich, *args)
    # In units of 1M the size of any directory is 1.
    for args in (["-D"], ["-lD"], ["--dired", "-R"], ["-D", "one", "two"], ["-D", "one", "d"], ["-D", "d", "."], ["-D", "--hyperlink"], ["--hyperlink", "-D"], ["-D", "--color"], ["-DQ"], ["-Db", "d"], ["-D", "--zero"], ["-D", "none"], ["-D", "-1"], ["-Ds"], ["-D", "--", "one"]):
        yield listing(few, "-go", "--time-style=+T", "--block-size=1M", *args)
        if args not in (["-Ds"], ["-D", "--", "one"]):
            yield listing(few, "-go", "--time-style=+T", "--block-size=1M", "--quoting-style=shell", *args)
    for args in (["none"], ["none", "a"], ["a/b"], ["a/"], ["-w", "x"], ["-w", "-1"], ["-w08"], ["-w010", "-C"], ["-w99999999", "-C"], ["-w", "99999x"], ["-w", ""], ["-T", "x"], ["-T4", "a"], ["-T", "+4", "a"], ["--tabsize="], ["--block-size=x"], ["--block-size=0"], ["--block-size="],
                 ["-l", "--time-style=x", "a"], ["--time-style=x", "a"], ["-l", "--time-style=+a\nb\nc", "a"], ["-l", "--time-style="], ["--sort=x"], ["--sort=n"], ["--sort=t", "a", "B"], ["--format=x"], ["--format=v"], ["--time=x"], ["--time=b", "-d"], ["--color=x"], ["--indicator-style=x"], ["--indicator-style=cl"], ["--indicator-style=slash", "-d", "dir"],
                 ["-I", "[", "a"], ["--hide=[", "a"], ["--hide=[!a]*"], ["-I", "[^a]*"], ["-I", "{a,B}"], ["-I", "*"], ["-I", ".*", "-a"], ["--hide=*", "-A"], ["-I", "?"], ["-j"], ["--nonsense"], ["--help"], ["--version"], ["--si", "-h", "-go", "big"], ["-go", "-h", "--si", "big"], ["-d"], ["-dR"],
                 ["--classify=never", "-F"], ["-F", "--classify=never"], ["--classify=auto"], ["--file-type", "-p"], ["-p", "-F"], ["--all"], ["--al"], ["--a"], ["-L", "loop"], [""], ["dir", ""], ["-R", "dir", "to-dir"], ["-RL", "dir"], ["-O"], ["--recursive", "-d"], ["--", "-dash"], ["-dash"]):
        yield listing(rich, *args)
    for env in ({"COLUMNS": "20"}, {"COLUMNS": "x"}, {"COLUMNS": ""}, {"COLUMNS": "0"}, {"COLUMNS": "+30"}, {"COLUMNS": "65536"}, {"COLUMNS": "-1"}, {"TABSIZE": "3"}, {"TABSIZE": "x"}):
        yield listing(rich, "-C", **env)
        yield listing(rich, "-x", "-w30", **env)
    for env in ({"BLOCKSIZE": "1K"}, {"BLOCK_SIZE": "1K"}, {"LS_BLOCK_SIZE": "2K", "BLOCK_SIZE": "1"}, {"BLOCK_SIZE": "x"}, {"BLOCKSIZE": "x"}, {"LS_BLOCK_SIZE": ""}, {"POSIXLY_CORRECT": "1"}, {"BLOCKSIZE": "7", "POSIXLY_CORRECT": ""}, {"TIME_STYLE": "iso"}, {"TIME_STYLE": "x"},
                {"TIME_STYLE": "+%F"}, {"TIME_STYLE": "posix-iso", "LC_ALL": "POSIX"}, {"TIME_STYLE": "posix-long-iso"}):
        for args in ([], ["-k"], ["-h"], ["--block-size=3"]):
            yield listing(plain, "-go", *args, "a", "big", "c.txt", **env)


def mask(text):
    """Hides the size of directories and the blocks in all, and with them the widths of the columns."""
    lines = []
    for line in text.split("\n"):
        words = [w for w in line.split(" ") if w]
        if words and words[0].rsplit("m", 1)[-1] == "total":
            words = words[:1]
        elif len(words) > 3 and re.fullmatch("d[-rwxstST]{9}", words[0].rsplit("m", 1)[-1]):
            del words[2]
        lines.append(" ".join(words))
    return "\n".join(lines)


def without_host(text):
    return re.sub(r"file://[^/\x1b]*", "file://", text)


def gnu_listing(one):
    """What GNU `ls` answers in the C locale, without tabs, which upstream never writes: status and output."""
    as_bytes = lambda text: text.encode("latin1")
    root = tempfile.mkdtemp()
    try:
        for name, text in one["files"].items():
            pathlib.Path(root, name).write_bytes(as_bytes(text))
        for kind, *step in one.get("setup", []):
            step = [os.path.join(root.encode(), as_bytes(x)) if isinstance(x, str) and not (kind == "link" and i == 0) else as_bytes(x) if isinstance(x, str) else x for i, x in enumerate(step)]
            if kind == "dir":
                os.mkdir(step[0])
            elif kind == "link":
                os.symlink(step[0], step[1])
            elif kind == "fifo":
                os.mkfifo(step[0], 0o666)
            elif kind == "mode":
                os.chmod(step[0], step[1])
            else:
                os.utime(step[0], ns=(step[1] * 10**9 + step[2],) * 2)
        got = subprocess.run(["/usr/bin/ls", "-T0", *map(as_bytes, one["argv"][1:])], cwd=root, capture_output=True, env={"LC_ALL": "C"} | one["env"])
        return got.returncode, got.stdout.decode("latin1").replace(root, "<root>"), got.stderr.decode("latin1")
    finally:
        subprocess.run(["/usr/bin/chmod", "-R", "u+rwx", root], check=False, stderr=subprocess.DEVNULL)
        shutil.rmtree(root)


def upstream_errs(args):
    """Whether omb answers as GNU does and not as upstream, which

    - with `-Ra` walks into `..`,
    - with `--dired` puts blocks in front of the indent, and an operand behind `--`,
    - sorts by the time that `-go` only shows.
    """
    return "-Ra" in args or "-Ds" in args or args[-3:] == ["-D", "--", "one"] or "--time=atime" in args and "-l" not in args


def listing_answer(one, want):
    """The answer to expect. A name that is not UTF-8 stays what it is in a grid, and a loop of links gets
    the message of the system; the machine's name and what `mask` hides are left out."""
    hide = mask if one.get("masked") else (lambda text: text)
    if upstream_errs(one["argv"]):
        status, out, err = gnu_listing(one)
        assert not err, (one["argv"], err)
        want = want | {"status": status, "out": out, "err": err, "instead": "GNU"}
    err = re.sub(r"unknown io error: (.*), 'Os \{ code: 40, .*\}'", r"cannot access \1: Too many levels of symbolic links", want["err"])
    out = without_host(want["out"].replace("\xef\xbf\xbd", "\xff"))
    if ":*.txt=31" in one["env"].get("LS_COLORS", ""):
        # The colour of a suffix goes before that of plain files (`fi`), as in GNU `ls`.
        out = out.replace("\x1b[32mc.txt", "\x1b[31mc.txt")
    return want | {"out": hide(out), "err": err}


def compare_listings(rows):
    """Prints where GNU `ls` shows something else than upstream."""
    count = 0
    for one, want in rows:
        hide = mask if one.get("masked") else (lambda text: text)
        status, out, err = gnu_listing(one)
        theirs, ours = (status, hide(without_host(out))), (want["status"], hide(without_host(want["out"])))
        if theirs != ours and (status != 2 or want["status"] != 2):
            count += 1
            print(json.dumps([one["argv"], {k: v for k, v in one["env"].items() if k != "TZ"}, {"gnu": theirs + (err,), "upstream": ours + (want["err"],)}]))
    print(count, "of", len(rows), "differ from GNU", file=sys.stderr)


def gnu_answer(one, want):
    """GNU's output where upstream's differs by one of these:

    - A reversed key that is the whole line (`-k1r`) is not reversed.
    - `-n` with keys compares whole lines that are numbers, not their keys.
    """
    args = one["argv"][1:]
    keys = [k for i, a in enumerate(args) for k in [args[i + 1] if a == "-k" and i + 1 < len(args) else a[2:] if a.startswith("-k") else ""] if k]
    if one["files"] or "--debug" in args or "\r" in one["stdin"] or not (any(k == "1r" for k in keys) or keys and any(a in ("-n", "-nr", "-ns", "-nu") for a in args)):
        return None
    as_bytes = lambda text: text.encode("latin1")
    got = subprocess.run(["/usr/bin/sort", *map(as_bytes, args)], input=as_bytes(one["stdin"]), capture_output=True, env={"LC_ALL": "C"})
    out = got.stdout.decode("latin1")
    return out if got.returncode == want["status"] == 0 and out != want["out"] else None


def main():
    tool = {"date": date, "sort": sort, "ls": ls}[sys.argv[2]]
    random.seed(1)
    if sys.argv[1] == "cases":
        for one in tool():
            print(json.dumps(one, separators=(",", ":")))
        return
    cases, answers, folder = map(pathlib.Path, sys.argv[3:6])
    given, got = (p.read_text().rstrip("\n").split("\n") for p in (cases, answers))
    assert len(given) == len(got), (len(given), len(got))
    if sys.argv[2] == "ls":
        compare_listings([(json.loads(c), json.loads(a)) for c, a in zip(given, got)])
    rows, worlds = [], []
    for one, want in ((json.loads(c), json.loads(a)) for c, a in zip(given, got)):
        gnu = gnu_answer(one, want) if sys.argv[2] == "sort" else None
        if sys.argv[2] == "ls":
            want = listing_answer(one, want)
            # The first row holds the files of all cases.
            world = {"files": one.pop("files"), "setup": one.pop("setup")}
            if world not in worlds:
                worlds.append(world)
            one["world"] = worlds.index(world)
        rows.append(json.dumps(one | {"want": want} | ({"gnu": gnu} if gnu is not None else {}), separators=(",", ":")))
    if worlds:
        rows.insert(0, json.dumps({"worlds": worlds}, separators=(",", ":")))
    folder.mkdir(exist_ok=True)
    (folder / f"{sys.argv[2]}.jsonl").write_text("\n".join(rows) + "\n")


if __name__ == "__main__":
    main()
