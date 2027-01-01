"""Cases for `find`. Most sort (`-s`), because the order of a directory is not that of its copy."""

import random


def add_cases(t):
    nov = 1_700_000_000
    fixture = {"a.txt": {"text": "x", "mode": 0o755, "mtime": nov}, "b.md": "x", "c.rs": {"text": "x", "mode": 0o600}, "-E": "x", "sub/d.txt": "x", "old": {"text": "x", "mtime": 946_684_799}}
    t.tree("fixture", fixture)
    t.tree("names", {
        n: "" for n in ("a.txt", ".txt", "txt", "a.txt.bak", "abc", "aXbYc", "acb", "abab", "ab", "x.y", "xzy", "a+(b)|{c}$^", "a\nb.txt", "[a]", "a*b", "\u00c9t\u00e9", b"b\xffd", "A.TXT", "back\\slash", "]", "a-b", "sp ace")
    })
    t.tree("mix", {
        "big": {"size": 5000}, "k": {"size": 1024}, "k1": {"size": 1025}, "empty": "", "none": {"dir": True}, "run": {"text": "#!/bin/sh\n", "mode": 0o755}, "ro": {"text": "x", "mode": 0o444}, "suid": {"text": "x", "mode": 0o4755}, "pipe": {"fifo": True},
        "deep/1/2/3.txt": "deep\n", "deep/1/f": "f", "link": {"link": "deep"}, "gone": {"link": "nowhere"}, "loop": {"link": "loop"}, "tofile": {"link": "ro"}, "deep/up": {"link": ".."}, "dark/x": "", "dark": {"dir": True, "mode": 0},
        "list": "deep\0none\0", "badlist": b"deep\0\0missing\0\xff\0none", "sticky/f": "", "sticky": {"dir": True, "mode": 0o1777}, "old": {"text": "x", "mtime": 981_173_106}, "older": {"text": "x", "mtime": 0},
    })
    s = ["-s"]

    t.tree("ages", {"before": {"text": "x", "mtime": -1}, "first": {"text": "x", "mtime": -2147483648}, "last": {"text": "x", "mtime": 2147483647}})
    t.rows("printf_keeps_out_of_range_timestamps", [s + ["-type", "f", "-printf", f + "\n"] for f in ("%f %Tq", "%f %T@", "%f %t", "%f %TY-%Tm-%Td %TT", "%f %Ts %TI %Tp %Tj %TG %TV", "%f %T+")] + [s + ["-type", "f", "-newermt", d] for d in ("1969-12-31T23:59:59Z", "@-1", "@-2", "1901-01-01", "@1e30", "@-1e30", "@nan", "@inf")], tree="ages")
    zone = {"TZ": "Asia/Tokyo"}
    name = "printf_times_use_the_shell_time_zone"
    t.rows(name, [["a.txt", "-printf", f] for f in (
        "%TH:%TM %Tz %TZ|%AH:%AM %Az|%t|%a|%T@|%A@", "%Cz", "%TY-%Tm-%Td %TT %Tb %TB %Ta %TA %Tj %TU %TW %TV %TG %Tg %Tu %Tw %Te %Tk %Tl %TI %Tp %TP %Tr %TR %TD %Tx %TX %Tc %TF %Ts %Tn%Tt%Th %TC %Ty %Tv %Tf %TS %T+")],
        tree="fixture", env=zone)
    for z in ("UTC", "America/New_York", "", ":Europe/Berlin", "XYZ-3", "nonsense"):
        t.add(name, ["old", "-printf", "%t|%TZ|%T+|%Ts"], tree="fixture", env={"TZ": z})
    for predicate in ("-mtime", "-mmin"):
        for age in ("+3", "-3", "0", "+99999999", "-0"):
            t.add("daystart_days_use_the_shell_time_zone", s + ["-type", "f", "-daystart", predicate, age], tree="fixture", env=zone)
            t.add("ages", s + ["-type", "f", predicate, age], tree="fixture", env=zone)
    for date in (
        "2023-11-15", "2023-11-15 07:00", "2023-11-15T07:00", "2023-11-15 07:00:00", "2023-11-15T07:00:00", "Nov 15, 2023", "Nov 15, 2023 07:00:00", "2023-11-15T07:00:00+09:00", "2023-11-15T00:00:00Z", "@1699999999", "@1700000001", "@1700000000",
        "@1700000000.5", "@x", "-10 minutes", "10 minutes ago", "yesterday", "@946684800", "2000-01-01", "3000-01-01", "not-a-date", "", "tomorrow", "2023-02-30", "2023-11-15 25:00", "20231115", "1 week ago", "last monday"):
        t.add("newermt_accepts_relative_and_absolute_reference_times", s + ["-type", "f", "-newermt", date], tree="fixture", env=zone)
    # A date without its year and a time without its day change their answer with the clock: live_tests has them.
    name = "bsd_dash_e_selects_posix_extended_regexes"
    t.rows(name, [s + ["-E", ".", "-regex", r".*\.(txt|md)"], s + [".", "-E", "-regex", r".*\.(txt|md)"], ["-E", "-s", "sub", "-E"], s + [".", "-regex", "x", "-E"]], tree="fixture")
    t.add("default_regex_syntax_does_not_treat_groups_as_extended", s + [".", "-regex", r".*\.(txt|md)"], tree="fixture")
    t.add("valid_gnu_expression_can_use_dash_e_as_an_operand", [".", "-name", "-E"], tree="fixture")
    t.rows("resolves_relative_walk_roots_against_shell_cwd", [[".", "-name", "a.txt"], s + ["sub/.."], s + ["./sub/"], s + ["@ROOT@/sub"], s], tree="fixture")
    t.add("exec_uses_shell_cwd_and_captures_child_stdout", [".", "-maxdepth", "0", "-exec", "/bin/pwd", ";"], tree="fixture")
    t.rows("exec_variants_run_builtins_in_their_directories", [
        [".", "-name", "d.txt", "-execdir", "pwd", ";"], ["sub", "-name", "d.txt", "-exec", "sh", "-c", "for f do n=$(wc -c < \"$f\") || exit 1; printf \"%d %s\\n\" \"$n\" \"$f\"; done", "_", "{}", "+"], s + ["-type", "f", "-exec", "echo", "{}", "+"], s + ["-type", "f", "-execdir", "echo", "{}", "+"], s + ["-type", "f", "-execdir", "echo", "<{}>{}", ";"],
        s + ["-exec", "false", ";", "-print"], s + ["-exec", "sh", "-c", "exit 1", "{}", "+"], s + ["-name", "a.txt", "-exec", "no-such-command", "{}", ";"], ["a.txt", "-exec", "no-such-command", "{}", "+"], s + ["-print", "-exec", "echo", "x", ";"], ["a.txt", "-exec"],
        ["a.txt", "-exec", ";"], ["a.txt", "-exec", "echo", "{}"], ["a.txt", "-exec", "echo", "+"], ["a.txt", "-exec", "echo", "{}", "{}", "+"], ["a.txt", "-exec", "echo", "{}", "x", "+", ";"], ["a.txt", "-exec", "{}", "+"], ["sub", "-execdir", "pwd", ";"], ["/", "-maxdepth", "0", "-execdir", "echo", "{}", ";"],
    ], tree="fixture")
    t.rows("filesystem_root_is_refused_unless_shallow_or_allowed", [[r, "-maxdepth", "3", "-print", "-quit"] for r in ("/", "/usr/..")] + [["/", "-maxdepth", "2", "-print", "-quit"], ["/", "-allow-root", "-print", "-quit"]])
    t.add("files0_from_stdin_resolves_roots_against_shell_cwd", ["-files0-from", "-", "-maxdepth", "0"], "sub\0", "fixture")
    t.rows("files0", [["-files0-from", "list", "-maxdepth", "0"], ["-files0-from", "badlist", "-maxdepth", "0"], ["-files0-from", "missing"], ["none", "-files0-from", "list"], [".", "-files0-from", "list", "-maxdepth", "0"], ["-files0-from"], ["-files0-from", "empty"]], tree="mix")
    t.rows("newer_xy_compares_candidate_x_against_reference_y", [s + ["-type", "f", o, "a.txt"] for o in ("-neweram", "-newer", "-newermm", "-newerma", "-newermc", "-newercm", "-newerBm", "-newermB", "-anewer", "-cnewer", "-newerxy", "-newerm", "-xnewermmx")]
           + [["-newer", "missing"], ["-newermm", "missing"], ["-newer"], ["-newermt"]], tree="fixture")
    t.rows("perm_plus_mode_matches_any_set_bits", [s + ["-perm", p] for p in ("+111", "/111", "-111", "755", "644", "u=rwx,go=rx", "-u=x", "/u=x,g=x", "0", "-0", "/0", "4755", "-4000", "a=rw", "u+w", "=", "999", "x", "-", "+", "o-r", "ug=r,o=")], tree="mix")
    t.rows("type_accepts_comma_separated_list", [s + ["-type", p] for p in ("f,d", "w", "l", "p", "f,w", "D", "x", "", "f,", "s", "b,c")] + [s + ["-xtype", p] for p in ("f", "d", "l", "f,l")] + [["-L"] + s + ["-type", "l"], ["-L"] + s + ["-xtype", "l"], ["-type"]], tree="mix")
    t.rows("regex_matches_whole_path_only", [s + a for a in [
        ["-regex", r".*\.rs"], ["-regex", r"c\.rs"], ["-regextype", "posix-extended", "-regex", r".*/c|.*/c\.rs"], ["-iregex", r".*\.RS"], ["-regextype", "posix-extended", "-regex", r".*[/\\]c|.*[/\\]c\.rs"], ["-regextype", "nope"], ["-regextype", "sed", "-regex", r"\./\(a\|c\)\..*"], ["-regextype", "grep", "-regex", r"\./\(a\|c\)\..*"],
        ["-regextype", "posix-basic", "-regex", r".*\.[a-z]\{2\}"], ["-regex", "["], ["-regex", r"\("], ["(", "-regextype", "posix-extended", ")", "-regex", r"\./(a|c).*"], ["-regextype"]]], tree="fixture")
    t.rows("size_accepts_t_and_p_suffixes", [s + ["-type", "f", "-size", z] for z in ("-2T", "+1P", "0", "1", "2", "+1", "-1", "1k", "+1k", "2k", "1025c", "-1025c", "513w", "3b", "10b", "1M", "+0G", "x", "1x", "+-5c", "", "a5cz", "5c\n1", "99999999999999999999")], tree="mix")
    t.rows("bsd_leading_flags_x_and_s_parse", [["-s", "-x", ".", "-type", "f"], ["-O3", "-H", "-s", "."], ["-s", "--", "."], ["-s", "--", "-E"]], tree="fixture")
    t.add("fprintf_write_error_is_reported", [".", "-maxdepth", "0", "-fprintf", "/dev/full", "%p\\n"], tree="fixture")

    globs = ["*.txt", "a*", "*", "**", "a*b*c", "*ab*ab", "x.y", "", "*.", "a+(b)|{c}$^", "?", "??", "[ab]*", "[!a]*", "[^a]*", "[]]", "[a", "[[:alpha:]]*", "[[:upper:]]*", "[a-c]b*", "a\\*b", "back\\\\slash", "\\", "*\\", "\u00c9*", "\u00e9*", "*\u00e9", "b?d", "[[.a.]]*",
             "[[=a=]]*", "[a-", "[[:nope:]]*", "[\\a]*", "sp ace", "a?b.txt", "*txt*", "[z-a]", "[!]]*", "A*", "*/*"]
    for g in globs:
        for o in ("-name", "-iname", "-path"):
            t.add("piece_matching_agrees_with_the_regex", s + [o, "./" + g if o == "-path" else g], tree="names")
    t.rows("lname", [s + [o, g] for o in ("-lname", "-ilname") for g in ("*", "DEEP", "[dn]*", "..")] + [["-L"] + s + ["-lname", "*"]], tree="mix")
    for f in (
        "%p", "%P", "%f", "%h", "%H", "%d %y %Y", "%m %M %n", "%l", "%5d|%-5d|%05d|% 5d", "%%", "%q", "%", "\\n", "\\t\\a\\b\\f\\r\\v\\0\\\\", "\\101\\60", "\\777", "\\8", "\\1", "\\c after", "%p\\c%p", "\\", "%T", "%-20f|", "%.3f", "%S",
        "\u00e9%f\u00e9", "%20p", "%b %k", "%F", "%U %G"):
        t.rows("printf", [s + ["deep", "-printf", f + "\n"]], tree="mix")
    # The size of a directory depends on the file system.
    t.rows("printf", [s + ["-type", "f,l", "-printf", "%p %s %8s|%-8s|\\n"]], tree="mix")
    t.rows("printf", [["-s", "@ROOT@/deep/", "-printf", "%p|%P|%h|%H|%f\\n"], ["-s", "./deep/.", "-printf", "%p|%P|%h|%H|%f\\n"], ["/", "-maxdepth", "0", "-printf", "%p|%P|%h|%H|%f|%y\\n"], ["-s", ".", "-maxdepth", "1", "-printf", "%p %y %Y %l %M\\n"],
                      ["-L", "-s", ".", "-maxdepth", "1", "-printf", "%p %y %Y %l %M\\n"], ["-H", "link", "-printf", "%p %y %Y %l\\n"], ["older", "-printf", "%T@ %t\\n"], ["-printf"]], tree="mix")

    t.rows("expressions", [s + a for a in [
        ["-true"], ["-false"], ["-not", "-type", "d"], ["!", "-type", "d"], ["!", "!", "-type", "d"], ["-type", "d", "-o", "-name", "k*"], ["-type", "d", "-or", "-name", "k*", "-print"], ["-name", "k*", "-a", "-size", "2k"], ["(", "-name", "k*", "-o", "-name", "r*", ")", "-type", "f"],
        ["-type", "d", ",", "-name", "k*"], ["-type", "d", "-print", ",", "-name", "k*", "-print"], ["("], [")"], ["(", ")"], ["(", "-true"], ["-true", ")"], ["-o", "-true"], ["-true", "-o"], ["-a", "-true"], ["-and", "-true"], [",", "-true"], ["-true", ","], ["-not"], ["!", ")"], ["-true", "-o", "-o", "-true"],
        ["-nope"], ["-maxdepth", "1"], ["-maxdepth", "0"], ["-mindepth", "2"], ["-mindepth", "3", "-maxdepth", "1"], ["-maxdepth", "x"], ["-maxdepth"], ["-maxdepth", "-1"], ["-d"], ["-depth", "-name", "[123]*"], ["-name", "deep", "-prune"], ["-name", "deep", "-prune", "-o", "-print"], ["-depth", "-name", "deep", "-prune", "-o", "-print"],
        ["-name", "k", "-print", "-quit"], ["-name", "k", "-quit", "-o", "-print"], ["-print0"], ["-print", "-print"], ["-empty"], ["-readable"], ["-writable"], ["-executable"], ["-xdev"], ["-mount", "-sorted", "-noleaf"], ["-follow", "-maxdepth", "1"], ["-links", "1"], ["-links", "+1"], ["-links", "x"], ["-inum", "+0", "-maxdepth", "0"],
        ["-user", "root"], ["-user", "no-such-user"], ["-user", ""], ["-group", "no-such-group"], ["-group", ""], ["-user", "0"], ["-uid", "0"], ["-uid", "+0", "-maxdepth", "0"], ["-gid", "-1"], ["-gid", "x"], ["-nouser"], ["-nogroup"], ["-samefile", "ro"], ["-samefile", "tofile"], ["-samefile", "missing"], ["-fstype", "nope"],
        ["-help"], ["--version"], ["-version", "-nope"], ["-true", "-help", "(", ], ["missing"], ["none", "missing", "k"], ["dark"], ["dark", "-empty"], ["link"], ["link/"], ["gone"], ["loop"], ["-name"], ["-size"], ["-perm"], ["-user"], ["-fprint"], ["-fprintf", "x"]]], tree="mix")
    t.rows("follows", [["-L"] + s + ["-maxdepth", "2"], ["-L"] + s + ["deep"], ["-H"] + s + ["link"], ["-H"] + s + ["gone"], ["-P"] + s + ["link"], ["-L", "-P"] + s + ["link"], ["-L"] + s + ["-samefile", "ro"], ["-L"] + s + ["-type", "f", "-size", "1c"]], tree="mix")
    for args in (["-name", "k*", "-delete"], ["deep", "-delete"], ["none", "-delete"], ["-type", "d", "-delete"], ["link", "-delete"], ["-L", "tofile", "-delete"], ["dark", "-delete"], ["gone", "-delete"], ["missing", "-delete"], [".", "-name", "nothing", "-delete"]):
        t.add("delete", s + args, tree="mix", fresh=True)
        t.add("delete", s + args + [",", "-true"] , tree="mix", fresh=True)
    for args in (["-fprint", "out"], ["-fprint0", "out"], ["-fprintf", "out", "%f\\n"], ["-fprint", "out", "-fprint", "out"], ["-fprint", "none/x", "-print"], ["-fprint", "missing/x"], ["-fprint", "none"]):
        t.add("writes", s + ["deep"] + args + ["-exec", "cat", "out", ";"], tree="mix", fresh=True)

    rng = random.Random(24)
    tests = [["-type", "f"], ["-type", "d"], ["-name", "*e*"], ["-name", "[k-r]*"], ["-size", "+1"], ["-empty"], ["-true"], ["-false"], ["-prune"], ["-print"], ["-perm", "/111"], ["-links", "1"], ["-path", "*deep*"], ["-xtype", "f"], ["-newer", "old"], ["-printf", "%f "], ["-quit"], ["-maxdepth", "2"], ["-depth"]]
    links = [[], [], [], ["-o"], ["-a"], [","], ["!"], ["("], [")"]]
    for n in range(500):
        args = []
        for _ in range(rng.randint(1, 5)):
            args += rng.choice(links) + rng.choice(tests)
        t.add("random", rng.choice([[], [], ["-L"], ["-H"]]) + s + rng.choice([["."], [], ["deep", "none"], ["link"]]) + args, tree="mix")
