"""Cases for `xargs`."""

import random


def add_cases(t):
    t.tree("files", {"items.txt": "a b\n", "one.txt": "a\n", "plain": "not a program\n"})
    sh = ["sh", "-c"]
    name = "unmatched_quotes_run_preceding_arguments"
    t.add(name, ["echo"], "a 'b")
    t.add(name, ["echo"], 'a "b')
    t.add(name, ["echo"], "'b")
    t.add("sigpipe_signal_yields_125", sh + ["kill -13 $$", "_"], "x\n")
    t.add("signalled_child_yields_125", sh + ["kill -9 $$", "_"], "x\n")
    for code in (141, 137, 1, 254, 255):
        t.add("exit_255_child_yields_124" if code == 255 else "exit_137_child_yields_123_not_signal" if code == 137 else "exit_141_is_an_ordinary_failure", sh + [f"exit {code}", "_"], "x\n")
    t.add("child_stdout_is_captured_through_host", ["echo"], "a b c\n")
    t.add("max_args_batches_into_two_invocations", ["-n", "2", "echo"], "a b c\n")
    t.add("default_mode_honors_quotes", sh + ["echo $#", "_"], '"a b" c\n')
    t.add("null_mode_preserves_spaces_and_newlines", ["-0", "echo"], "a b\0c\nd\0")
    t.add("replace_places_item_mid_command", ["-I", "{}", "echo", "hello", "{}", "!"], "world\n")
    t.add("failing_child_yields_123", ["false"], "x\n")
    t.add("missing_command_yields_127", ["definitely-not-a-real-command-xyz"], "x\n")
    t.add("unexecutable_command_yields_126", ["./plain"], "x\n", "files")
    t.add("no_run_if_empty_skips_command", ["-r", "echo"])
    t.add("empty_input_without_r_runs_default_echo_once", [])
    t.add("replace_mode_skips_empty_input_without_r", ["-I", "{}", "echo", "{}"])
    t.add("verbose_echoes_command_line_to_stderr", ["-t", "echo", "a"], "b\n")
    t.add("children_run_in_host_cwd", sh + ["pwd; ls", "_"], "x", "files")
    t.add("children_see_host_environment", sh + ['echo "$XVAR"', "_"], "x\n", env={"XVAR": "hello"})
    t.add("arg_file_resolves_against_host_cwd", ["-a", "items.txt", "echo"], tree="files")
    for answer in ("y\n", "n\n", "", "Yes", " y\n"):
        t.add("interactive_confirmation_reads_stdin_and_prompts_stderr", ["-a", "one.txt", "-p", "echo"], answer, "files")
    t.add("interactive_confirmation_reads_stdin_and_prompts_stderr", ["-a", "items.txt", "-n1", "-p", "echo"], "n\ny\n", "files")
    t.add("large_input_is_split_into_successful_external_commands", ["/bin/sh", "-c", 'echo "$#"', "sh"], "x\n" * 40_000)

    # `test_delimiter_parsing`, and what else a delimiter can be.
    for d in ["a", "\\x61", "\\x00061", "\\0141", "\\0000141", "\\n", "\\0", "\\x", "\\", "abc", "", "\\a", "\\b", "\\f", "\\r", "\\t", "\\v", "\\\\", "\\q", "\\x1ff", "\\xg", "\\x+61", "\\08", "\\0777", "\u00e9", ","]:
        t.add("test_delimiter_parsing", ["-d", d, "-t", "echo"], "1a2,3\n4\t5\\6")
    t.add("test_whitespace_delimited_reader", ["-n1", "echo"], "abc  def\nghi\t\tjkl\nmn\\\t\\ o 'ab \"' \"xy' z\"")
    t.add("test_byte_delimited_reader", ["-d!", "-n1", "echo"], "abc!de!!ef!!gh!ij")

    words = "a b\nc d e\n\nf\n"
    t.rows("limits", [
        ["-L", "1", "echo"], ["-L", "2", "echo"], ["-n", "2", "-L", "1", "echo"], ["-L", "1", "-n", "2", "echo"], ["-n", "1", "-I", "X", "echo", "X"], ["-n", "2", "-I", "X", "echo", "X"], ["-I", "X", "-n", "2", "echo", "X"],
        ["-I", "X", "-L", "1", "echo", "X"], ["-L", "1", "-I", "X", "echo", "X"], ["-s", "10", "echo"], ["-s", "7", "echo"], ["-s", "6", "echo"], ["-s", "5", "echo"], ["-s", "4", "echo"], ["-x", "-n", "3", "-s", "9", "echo"], ["-x", "-s", "9", "echo"],
        ["-n", "0", "echo"], ["-n", "x", "echo"], ["-n", "", "echo"], ["-n", "-1", "echo"], ["-n", "99999999999999999999", "echo"], ["-s", "0"], ["-L", "0"], ["-P", "0", "-n9", "echo"], ["-P", "x"], ["-P", "2", "-n", "10", "echo"], ["-i", "echo", "{}"],
        ["-i=X", "echo", "X"], ["-iX", "echo", "X"], ["--replace", "echo", "{}-{}"], ["--replace=X", "echo", "aXbX"], ["-I", "", "echo", "ab"], ["-I", "X", "X", "a"], ["-0", "-d", ",", "echo"], ["-d", ",", "-0", "echo"], ["-I", "X", "-d", ",", "echo", "[X]"],
        ["-a", "missing", "echo"], ["-n1", "-t", "echo"], ["-n1"] + sh + ['[ "$0" != c ] || exit 255; echo "$0"'], ["-n1"] + sh + ['[ "$0" != c ] || exit 5; echo "$0"'], ["--help"], ["--version"], ["--nope"], ["echo", "-n", "x"], ["--", "echo", "-n"],
    ], words)

    rng = random.Random(23)
    letters = [b"a", b"b", b"cc", b" ", b" ", b"\n", b"\n", b"\t", b"'", b'"', b"\\", b"\0", "\u00e9".encode(), b"\xff", b"\x0b", b"\r", b","]
    # With `-P` a command that cannot start is reported behind what is wrong with the input.
    t.add("late_failure", ["-P2", "printf", "[%s]"], "a\0b 'c")
    t.add("late_failure", ["-P1", "-n1", "printf", "[%s]"], "a\0b 'c")
    flags = [["-n1"], ["-n2"], ["-L1"], ["-L2"], ["-s", "12"], ["-0"], ["-d,"], ["-x"], ["-t"], ["-r"], ["-I", "a"], ["-i"]]
    for n in range(500):
        args = [a for pair in rng.sample(flags, rng.randint(0, 3)) for a in pair] + ["printf", "[%s]", "a", "{}"]
        t.add("random", args, b"".join(rng.choice(letters) for _ in range(rng.randint(0, 20))))
