"""Cases for `fd`."""

import random


def add_cases(t):
    t.tree("filters", {".gitignore": "*.log\n", ".fdignore": "!keep.log\nskip/\n", "a/x.txt": "12345", "a-b.txt": "", "a.txt": "1", "keep.log": "", "drop.log": "", "skip/inner.txt": "", "vendor/v.txt": ""})
    t.tree("prune", {"p/node_modules/dep/node_modules/inner.js": "", "q/src/node_modules/z.js": ""})
    t.tree("exec", {"a.txt": "", "-dash/c.md": "", "sub/b.tar.gz": ""})
    t.tree("spell", {"--a/x.txt": "", "sub/y.txt": ""})
    t.tree("links", {"real/a.txt": "", "real/sub": {"dir": True}, "link": {"link": "real"}, "parent/inner": {"link": "../real"}, "gone": {"link": "nowhere"}})
    old = 981_173_106  # 2001-02-03T04:05:06Z
    t.tree("mix", {
        "old.txt": {"text": "x" * 1000, "mtime": old}, "new.txt": "y" * 1024, "Run.SH": {"text": "", "mode": 0o755}, "caf\u00e9.TXT": "z", b"b\xffd.txt": "", ".hidden/h.txt": "", "empty": {"dir": True}, "full/a.b.c": "", "full/.rc": "",
        "pipe": {"fifo": True}, "mark/.keep": "", "mark/in.txt": "", "rules": "new.txt\nfull/\n!full/.rc\n", "CACHEDIR": "", "dark/x": "", "dark": {"dir": True, "mode": 0}, "deep/1/2/3/4.txt": "", "sp ace/a b.txt": "",
    })

    t.add("refuses_to_search_the_filesystem_root", ["--max-depth", "3", "needle", "/"])
    t.rows("filters_during_the_walk_and_prints_in_path_order", [
        ["-t", "f"], ["-t", "f", "-E", "vendor", "--min-depth", "2"], ["-t", "f", "--size", "+2b"], ["-t", "f", "-u", "log"], ["--exact", "a.txt"], ["--exact", "A.txt"], ["--exact", "-i", "A.TXT"]], tree="filters")
    t.rows("prune_lists_matching_directories_but_not_their_contents", [
        ["-u", "-t", "d", "--prune", "^node_modules$"], ["-u", "-t", "f", "--prune", r"^(node_modules|.*\.js)$"]], tree="prune")
    f = ["-t", "f"]
    t.rows("exec_runs_commands_per_match", [f + a for a in [
        ["-x", "echo"], ["-x", "echo", "{/}", "{//}", "{.}", "{/.}", "L{{}}R", "{}}"], ["-x", "echo", "1", ";", "-x", "false", ";", "-x", "echo", "2", ";", "a.txt"], ["-0", "-x", "echo", ";", "b"],
        ["-C", "sub", "-x", "sh", "-c", "printf \"%s\\n\" \"$PWD\" \"$@\"", "_"], ["-x", "no-such-command-here", ";", "c.md"], ["-x", "sh", "-c", "exit 3"], ["-C", "sub", "-x", "echo"], ["-x", "echo", "--path", "{}", ";", "--path-separator", "|"]]], tree="exec")
    t.rows("exec_batch_passes_matches_as_arguments", [f + a for a in [
        ["-X", "echo", "a", "{}", "b", ";", "-X", "echo", "{/}"], ["--batch-size", "2", "-X", "echo"], ["-X", "no-such-command-here"], ["-X", "echo", "{}", "{/}"], ["-X", "{}", "x"], ["-X", "false"], ["-X", "echo", ";", "nothing"],
        ["-x"], ["-X"], ["-x", "echo", ";", "-X", "echo"], ["-l", "-x", "echo"], ["--batch-size", "2"]]], tree="exec")
    t.add("walk_completes_normally", ["a", "@ROOT@"], tree="exec")
    t.rows("prints_paths_as_fd_spells_them", [
        ["-t", "f"], ["-t", "f", ".", "."], ["-t", "f", "-0"], ["-t", "f", "--strip-cwd-prefix=never"], ["-t", "f", ".", "sub"], ["-t", "f", "--format", "{//} {.} {/.}"], ["-t", "d", "--path-separator", "|"],
        ["-t", "d", "--format", "{}"], ["-0", "--strip-cwd-prefix"], ["-0", "--strip-cwd-prefix=auto"], ["-a"], ["-a", ".", "sub/../sub"], [".", "./sub"], [".", "sub/"], [".", "sub", "--search-path", "sub"], ["--search-path", "sub", "y"],
        ["-C", "sub"], ["-C", "sub", ".", ".."], ["-C", "missing"], ["--format", "{{}} {}} { } {", "x"], ["--path-separator", "", "x"], ["--path-separator", "::", "--format", "{} {//}", "x"]], tree="spell")
    t.rows("walks_a_symlinked_root_operand_but_not_nested_links", [
        [".", "link"], [".", "parent"], ["-L", ".", "parent"], ["-t", "l"], ["-L", "-t", "l"], ["-L", "-t", "d"], [".", "gone"], ["-L"], [".", "link", "parent"]], tree="links")

    t.rows("filters", [
        [], ["-H"], ["-I"], ["-u"], ["-uu"], ["txt"], ["TXT"], ["-s", "txt"], ["-i", "TXT"], ["-e", "txt"], ["-e", ".txt", "-e", "SH"], ["-e", "c"], ["-t", "x"], ["-t", "e"], ["-t", "e", "-t", "f"], ["-t", "e", "-t", "d"], ["-t", "p"],
        ["-t", "s"], ["-t", "nope"], ["-t", "executable", "-t", "file"], ["-S", "+1k"], ["-S", "-1k"], ["-S", "1ki"], ["-S", "1000"], ["-S", "+0b"], ["-S", "x"], ["-S", "+5q"], ["-S", "99999999999999999999b"], ["-S", "+99999999t"],
        ["--changed-within", "1d", "-t", "f"], ["--changed-before", "1d", "-t", "f"], ["--changed-before", "2001-02-03 04:05:06"], ["--changed-before", "2001-02-03 04:05:07"], ["--changed-within", "2001-02-03", "-t", "f"],
        ["--changed-before", "@981173107"], ["--changed-before", "@981173106"], ["--changed-within", "1fortnight"], ["--changed-within", "2001-13-01"], ["--changed-within", "2001-02"], ["--changed-within", "1969-01-01"], ["--changed-within", "@x"],
        ["--changed-within", "x-1-1"], ["--changed-within", "2001-02-03 04:05"], ["--changed-within", "99999999999999999999d"], ["--changed-within", "9999999999999999d"], ["--changed-within", ""], ["--changed-before", "2030-1-1 ", "old"],
        ["-o", "0"], ["-o", "!0", "old"], ["-o", ":0"], ["-o", "root"], ["-o", "!0:!0", "old"], ["-E", "*.txt"], ["-E", "full/*"], ["-E", "deep"], ["-E", "[a"], ["-g", "*.txt"], ["-g", "*.TXT"], ["-g", "{old,new}.txt"], ["-g", "[a"],
        ["-p", "full/"], ["-p", "-g", "**/full/*"], ["-p", "-g", "full/*"], ["-F", "a.b"], ["-F", "."], ["a.b"], ["("], ["a{99999999}"], ["--and", "t", "o"], ["--and", "[", "o"], [""], ["", "full"], [".", "missing"], [".", "old.txt"],
        ["-d1"], ["-d", "0"], ["--min-depth", "3"], ["--exact-depth", "2"], ["--max-depth", "2", "--min-depth", "2"], ["--max-results", "2"], ["--max-results", "0"], ["-1", "txt"], ["-q", "old"], ["-q", "nothing"], ["nothing"],
        ["--show-errors", "x"], ["--ignore-file", "rules"], ["--ignore-file", "rules", "-I"], ["--ignore-file", "missing"], ["--ignore-contain", ".keep"], ["--ignore-contain", "nope", "in"], ["--one-file-system", "old"], ["-j1", "txt"],
        ["-c", "always", "old"], ["-c", "blue"], ["--hyperlink", "old"], ["-H", "--no-hidden", "h"], ["--no-ignore-vcs"], ["--no-ignore-parent"], ["-C", "full", "-E", "a.*"], ["-C", "deep/1", "-p", "2/3"], ["--nope"], ["--version"],
        ["-t", "f", "--format", "{.}|{/.}", "."], ["\\s"], ["caf\u00c9"], ["-F", "caf\u00c9"], [r"^\."], ["-H", r"^\."], ["-t", "d", "."],
    ], tree="mix")

    rng = random.Random(22)
    flags = [["-H"], ["-I"], ["-u"], ["-s"], ["-i"], ["-g"], ["-F"], ["-p"], ["-t", "f"], ["-t", "d"], ["-t", "l"], ["-e", "txt"], ["-d2"], ["--min-depth", "2"], ["-L"], ["-E", "*b*"], ["-0"], ["--prune"], ["--max-results", "3"], ["-S", "-1k"], ["-a"]]
    patterns = [".", "a", "t$", "^[a-f]", "*", "*.t?t", "{a,b}*", "x|y", "\\.", "[!a]*", "d", "E", "**/*", "\\d", "(", "b.d", "[^e]"]
    for n in range(400):
        args = [a for pair in rng.sample(flags, rng.randint(0, 3)) for a in pair]
        # `-p` sees the whole path, which is different on each machine.
        args += ["--", rng.choice(["t$", "/deep/1", "/2/3", "(", "sp ace/", "\\.txt$|SH$"] if "-p" in args else patterns)]
        if rng.random() < 0.2:
            args.append(rng.choice(["full", "deep/1", ".", "./mark"]))
        t.add("random", args, tree="mix")
