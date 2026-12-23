"""Cases for `flock`: how it reads its arguments, and what it says. Locks that others hold are tested in
`flock_tests.blood`."""

import random


def add_cases(t):
    t.tree("locks", {"lock": "", "ro": {"text": "", "mode": 0o444}, "shut": {"text": "", "mode": 0}, "dir/x": "", "gone": {"link": "nowhere"}, "loop": {"link": "loop"}, "run": {"text": "#!/bin/sh\necho ran\n", "mode": 0o755}})
    rows = lambda name, args, **how: t.rows(name, args, tree="locks", fresh=True, **how)

    rows("options_stop_at_the_first_operand", [["-n", "-E", "9", "lock", "echo", "-s", "--verbose"], ["lock", "echo", "--", "-n"]])
    rows("options_spell_as_getopt_long_reads_them", [["-sn", "0"], ["-xw5", "0"], ["-e", "-w", ".25", "0"], ["--shared", "--nb", "0"], ["--nonblock", "--timeout=1.5", "0"], ["--wait", "2", "--excl", "0"], ["-u", "--", "0"], ["-o", "--unl", "0"]])
    rows("command_forms", [["lock", "-c", "echo a; echo b"], ["lock", "--command", "true"], ["--fd", "0", "-c", "true"], ["--fd=0", "echo", "-j4"], ["lock", "--", "sh", "-c", "echo x"], ["9", "true"]])
    rows("help_and_version_act_where_they_stand", [["-n", "-h", "--bogus"], ["--version"], ["--help"], ["-hq"], ["-V="], ["-qh"], ["--help=1"], ["-V"], ["--h"], ["--vers"]])
    rows("usage_errors_read_like_util_linux", [[], ["--bogus", "3"], ["-q", "3"], ["--n", "3"], ["--shared=1", "3"], ["-w"], ["--timeout"], ["-w", "soon", "3"], ["-E", "x", "3"], ["-E", "256", "3"], ["--start", "x", "3"], ["-o", "-F", "3"], ["-n"], ["--fd", "3"],
                                               ["-c", "true"], ["-1"], ["--", "-1"], ["lockfile"], ["99999999999"], ["lock", "-c"], ["lock", "-c", "a", "b"], ["--fd", "3", "--command"]])
    rows("usage_error_exits_64_with_the_help_pointer", [["--bogus", "lock", "true"]])
    rows("command_runs_under_the_lock_and_its_status_propagates", [["lock", "echo", "held"], ["lock", "false"]])
    rows("command_string_and_signal_statuses_propagate", [["lock", "-c", "exit 7"], ["lock", "sh", "-c", "exit 3"], ["lock", "sh", "-c", "kill -TERM $$"], ["lock", "-c", "exit 300"]])
    rows("missing_command_exits_69", [["lock", "no-such-command-flock-test"], ["lock", ""], ["lock", "--"], ["lock", "@ROOT@/dir"], ["lock", "@ROOT@/lock"], ["lock", "@ROOT@/run"], ["lock", b"a\xffb"], ["lock", "@ROOT@/none/x"]])
    rows("unopenable_lock_file_exits_66", [["missing-dir/lock", "true"], ["shut", "true"], ["ro", "echo", "x"], ["loop", "true"], ["gone", "echo", "x"], ["lock/x", "true"], ["-w", "-1", "none/l", "true"], ["--fcntl", "ro", "true"], ["--fcntl", "-s", "ro", "echo", "x"], ["--fcntl", "-u", "ro", "echo", "x"], ["new", "ls"], ["--fcntl", "new", "ls"]])
    rows("a_directory_is_locked_as_it_is", [[".", "echo", "x"], ["", "echo", "x"], ["--fcntl", ".", "echo", "x"], ["--fcntl", "-s", "dir", "echo", "x"], ["/dev/null", "echo", "x"]])
    rows("closed_descriptor_exits_65", [["9"], ["--fd", "9", "true"], ["-w", "-1", "9"], ["--fcntl", "0"], ["--fcntl", "-s", "0"], ["1"], ["2"]])
    names = ["shared", "exclusive", "unlock", "nonblocking", "nonblock", "nb", "timeout", "wait", "conflict-exit-code", "close", "no-fork", "fcntl", "start", "length", "fd", "help", "version", "command"]
    for name in names:
        for n in range(1, len(name) + 1):
            rows("abbreviations", [["--" + name[:n], "0", "0"], ["--" + name[:n] + "=0", "0", "0"]])
            if n < 6:
                rows("abbreviations", [["--" + name[:n]]])
    for value in ("", "1", "-1", "-0", "+1", " 1", "1 ", "\t1", "01", "0x1", "1x", "x", "255", "256", "2147483647", "2147483648", "4294967297", "-99999999999", "99999999999999999999999", "+", "-", "1.5", "\u0661"):
        rows("numbers", [["--", value], ["--fd", value, "true"], ["-E", value, "0"]])
    for value in ("", "0", "-0", "-1", "+1", " 1", "1 ", "1e3", "1e", "1e+", "e1", ".", ".5", "5.", ".5.", "1,5", "0x1", "0x1p3", "inf", "-inf", "INF", "infinity", "infinit", "nan", "-nan", "nan(1)", "1e400", "-1e400", "1e-400", "1e18", "1e30", "9223372036854775807", "1_0", "1f", "1d", "--1", "+-1", "\u0661"):
        rows("timeouts", [["-w", value, "0"], ["-w" + value, "0", "true"]])
    sizes = ["1", "1K", "1KB", "1KiB", "1k", "1kB", "1kb", "1b", "1B", "1.5K", ".5K", "1.", "1.5", "010", "0x10", "0X10", "0x", "08", "08K", "1Ki", "1KIB", "1Kib", "1kiB", "8E", "7E", "16E", "0Z", "0.0Z", "0.5Z", "1Z", "1Y", "0Y", "9223372036854775808", "18446744073709551615", "18446744073709551616", "18446744073709551616K",
             "18446744073709551616x", "", " 1", "1 ", "+1", "-1", "-0", "0", "1.K", "1e3", "0x1K", "010K", "1,5K", "1.-5K", "1:2", "1\u00e9", "1K\u00e9", "1KK", "0x1G", "0xfg", "0x1.8K", "18014398509481983K", "18014398509481984K", "18014398509481983.99K", "15.99999E", "0x1E", "1_0", "K", "1Kx", "1 K", "1.5 K"]
    for value in sizes:
        rows("sizes", [["--start", value, "-s", "0"], ["--length", value, "-s", "0"]])
    rows("ranges", [["--start", "9223372036854775807", "--length", "5", "lock", "true"], ["--start", "1", "--length", "9223372036854775807", "lock", "true"], ["--start", "5", "--length", "2", "lock", "echo", "x"]])

    rng = random.Random(11)
    words = ["-n", "-s", "-x", "-u", "-o", "-F", "-w", "1", "0", "-E", "5", "-c", "--command", "--", "--fd", "--fcntl", "lock", "echo", "a", "-", "--fd=0", "--start=1", "--length", "-ns", "-nE", "-sw2", "--nb", "true", "-1", "-z", "--conflict=3", "ro", "exit 3", "9"]
    for n in range(500):
        rows("random", [[rng.choice(words) for _ in range(rng.randint(1, 6))]])
