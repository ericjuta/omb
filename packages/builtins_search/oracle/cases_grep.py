"""Cases for `grep`. `BASIC` names those whose pattern is a basic regular expression with operators."""

import random

from cases import C, UTF8


def add_cases(t):
    abc = "a\nb\nc\n"
    late = [["b\n", 1], ["x\n", 600_000], ["\0\nb\n", 1]]
    t.tree("limit", {"t": "x\n", "abc": abc, "bt": "a" * 40 + "b\n", "d/t": "x\n", "d/sub/u": "a\n"})
    t.tree("nul", {"f": "a1\0b2\0", "g": "xx\0"})
    t.tree("nulgroup", {"f": "a1\0bb\0cc\0dd\0e2\0"})
    t.tree("groups", {
        "abc": abc, "t": "x\n", "endb": "x\nb\n", "startb": "b\nx\n", "twog": "b\nx\ny\nz\nb\n", "bin": "a\nb\0\nc\n", "dsep/1": abc, "dsep/2": abc, "dsep2/f": "b\n",
        "zabc": "a\0b\0c\0", "ztwog": "b\0x\0y\0z\0b\0", "dz/1": "a\0b\0c\0", "dz/2": "a\0b\0c\0",
    })
    t.tree("late", {"ipqr/p": abc, "ipqr/q": {"parts": late}, "ipqr/r": abc, "iq/1": {"parts": late}, "iq/2": abc})
    t.tree("order", {f"t/{n}": "hit\n" for n in ("z.txt", "b/1.txt", "a/c/2.txt", "a/b/3.txt", "a/0.txt", "m.txt")})
    t.tree("walk", {
        "keep.rs": "hit\n", "drop.txt": "hit\nno\nhit\n", "vendor/hidden.rs": "hit\n", ".dot/h.rs": "hit\n", "sub/.h": "hit\n", "sub/a.rs": "no\nhit\n", "patterns": "alpha\nbeta\n",
        "haystack": "alpha\ngamma\nbeta\n", "none": "", "crlf": "hit\r\nx\r\n", "globs": "*.rs\nsub\n", "data": "x\na\0b\n", "link": {"link": "sub"}, "sub/back": {"link": "../keep.rs"},
        "broken": {"link": "nowhere"}, "nonl": "no\nhit", "closed": {"text": "hit\n", "mode": 0}, "dark/x": "hit\n", "dark": {"dir": True, "mode": 0},
        "caf\u00e9.rs": "hit\n", b"b\xffd.rs": b"hit \xff\n",
    })
    t.tree("sparse", {"big": {"size": 300 << 20}, "small": "needle\n"})
    t.tree("out", {"out.txt": "needle\n", "tree/out.txt": "needle\n", "patterns": "", "other": "needle\n"})
    t.tree("byte", {"optional": b"ab\xff?c\n", "bracket": b"[\xe9]\n"})
    t.tree("classes", {"classes": "[[:alpha:]]\\{1,40\\}\n" * 100, "eclasses": "[[:alpha:]]{1,40}\n" * 100})

    t.add("recursive_search_refuses_the_filesystem_root", ["-rq", "e", "/"])
    t.rows("binary_detection_applies_to_the_whole_read", [
        ["a"], ["-n", "x"], ["-o", "a"], ["-s", "a"], ["z"], ["-a", "a"], ["--text", "a"], ["--binary-files=without-match", "x"], ["-I", "a"], ["-c", "a"], ["-cI", "a"],
        ["-l", "a"], ["-lI", "a"], ["-q", "a"], ["-qI", "a"], ["-oI", "a"], ["-L", "a"], ["-vI", "a"], ["-v", "a"], ["-z", "b"], ["-m1", "a"], ["-A1", "x"],
    ], "x\na\0b\n")
    t.add("binary_file_reports_its_operand_on_stderr", ["-n", "x", "data"], tree="walk")
    t.rows("max_count_and_no_match_statuses_are_gnu_compatible", [["-m1", "hit"], ["absent"]], "hit\nmiss\nhit\n")
    t.add("max_count_and_no_match_statuses_are_gnu_compatible", ["-n", "-m1", "-A2", "hit"], "hit\nhit\nctx\nhit\n")
    t.rows("files_without_match_at_a_zero_limit_lists_each_input", [
        ["-L", "-m0", "x", "t"], ["-L", "-m0", "x", "t", "abc"], ["-c", "-L", "-m0", "x", "t", "abc"], ["-L", "-m0", "-P", "^(a|aa)+$", "bt"], ["-rL", "-m0", "x", "d"], ["-L", "-m0", "x"],
        ["-q", "-L", "-m0", "x", "nosuch"], ["-l", "-m0", "x", "t"], ["-l", "-m0", "-E", "a(", "abc"], ["-q", "-L", "-m0", "-E", "a(", "abc"], ["-L", "-l", "-m0", "-E", "a(", "abc"],
        ["-L", "-m0", "-E", "a(", "abc"], ["-L", "-m0", "x", "t", "nosuch"], ["-L", "-P", "^(a|aa)+$", "bt"], ["-L", "-m0", "x", "/dev/zero"],
    ], "x\n", "limit")
    t.rows("regexp_operand_may_start_with_a_dash", [["-e", "--canary"], ["-ne", "->", "--regexp", "-z"]], "x --canary\n-> y\nz\n")
    v = "v1.2.3\nx=42\n"
    vz = "v1.2.3\0x=42\0"
    for args, stdin in [
        (["-o", "c$"], "abc\n"), (["-o", "c$"], "abc"), (["-oE", "[0-9]+$"], v), (["-nboE", "[0-9]+$"], v), (["-zoE", "[0-9]+$"], vz), (["-zE", "[0-9]+$"], vz), (["-ox", "abc"], "abc\nab\n"),
        (["-o", "^.*$"], "a\nb\n"), (["-coE", "[0-9]+$"], v), (["-zo", "b$"], "ab\ncd\0"),
    ]:
        t.add("only_matching_anchors_at_end_of_terminated_lines", args, stdin)
    for name, flag in [("null_data_count_ends_with_newline", "c"), ("null_data_files_with_matches_ends_with_newline", "l"), ("null_data_files_without_match_ends_with_newline", "L")]:
        t.add(name, [f"-z{flag}", "[0-9]$"], "a1\0b2\0")
        t.add(name, [f"-z{flag}", "[0-9]$"], "xx\0")
        t.rows(name, [[f"-z{flag}", "[0-9]$", "f", "g"], [f"-zZ{flag}", "[0-9]$", "f", "g"]], tree="nul")
    for args in [["-zA", "1", "[0-9]$"], ["-zn", "-C", "1", "[0-9]$"], ["-zA", "1", "--group-separator=XX", "[0-9]$"], ["-zA0", "[0-9]$"]]:
        t.add("null_data_group_separator_ends_with_newline", args, "a1\0bb\0cc\0dd\0e2\0")
        t.add("null_data_group_separator_ends_with_newline", args + ["f"], tree="nulgroup")
    t.add("pattern_file_is_resolved_against_shell_cwd", ["-f", "patterns", "haystack"], tree="walk")
    t.add("line_longer_than_the_limit_is_a_file_error_not_unbounded_memory", ["-arl", "needle", "."], tree="sparse")
    t.add("pattern_file_larger_than_the_limit_is_refused", ["-f", "big", "small"], tree="sparse")

    own = dict(tree="out", fresh=True, stdout_file="out.txt")
    both = dict(own, stdin_file="out.txt")
    t.add("searching_the_output_file_itself_is_refused", ["-m2", "needle", "out.txt"], **own)
    t.add("reading_standard_input_that_is_the_output_file_is_refused", ["needle", "-"], **both)
    t.add("the_label_names_standard_input_in_the_refusal_diagnostic", ["--label=foo", "needle", "-"], **both)
    t.add("no_messages_suppresses_the_refusal_message_but_not_its_status", ["-s", "needle", "out.txt"], **own)
    t.rows("no_messages_silences_a_directory_operand", [["-s", "hit", ".", "keep.rs"], ["hit", ".", "keep.rs"]], tree="walk")
    t.add("a_recursive_search_refuses_the_output_file_it_walks_into", ["-r", "needle", "tree"], **dict(own, stdout_file="tree/out.txt"))
    for args in [["-q", "needle"], ["-c", "needle"], ["-l", "needle"], ["-L", "absent"], ["-m1", "needle"]]:
        t.add("modes_that_cannot_feed_their_output_back_still_read_the_output_file", args + ["out.txt"], **own)
        t.add("modes_that_cannot_feed_their_output_back_still_read_standard_input", args, **both)
    t.add("a_search_with_no_patterns_is_not_refused_as_the_output_file", ["-f", "patterns", "out.txt"], **own)
    t.add("an_inverted_search_with_no_patterns_is_still_refused", ["-v", "-f", "patterns", "out.txt"], **own)
    t.add("an_inverted_empty_pattern_is_not_refused_as_the_output_file", ["-v", "-e", "", "out.txt"], **own)
    t.rows("a_constrained_inverted_empty_pattern_is_still_refused", [["-v", "-x", "-e", "", "out.txt"], ["-v", "-w", "-e", "", "out.txt"]], **own)

    t.add("perl_mode_supports_lookbehind", ["-P", "(?<=foo)bar"], "foobar\nbar\n")
    for env in (UTF8, C):
        for args, stdin in [
            (["-Pc", r"\d"], "\u0663\n"), (["-Pc", r"\D"], "\u0663\n"), (["-Pc", r"[\d]"], "\u0663\n"), (["-Pc", r"[^\d]"], "\u0663\n"), (["-Po", r"\d+"], "1\u06632\n"), (["-Pc", r"\d"], "7\n"),
            (["-Pcw", r"x)|(\d"], "\u0663\n"),
        ]:
            t.add("perl_mode_matches_only_ascii_digits_with_d", args, stdin, env=env)
    t.add("compact_numeric_context_is_rewritten_before_clap", ["-1", "--group-separator=@", "hit"], "a\nhit\nb\ngap\nc\nhit\nd\n")
    t.add("recursive_rules_filter_walk_and_preserve_relative_names", ["-r", "--include=*.rs", "--exclude-dir=vendor", "hit", "."], tree="walk")
    t.add("recursive_search_prints_files_in_path_order", ["-rl", "hit", "t"], tree="order")
    t.add("quiet_match_wins_over_later_error", ["-q", "hit", "keep.rs", "missing"], tree="walk")
    t.rows("byte_offsets_labels_and_nul_separators_are_rendered", [["-bn", "hit"], ["--label=pipe", "-HZ", "hit"]], "no\nhit\n")

    for args, stdin in [
        (["-w", "[[:alpha:]]"], "\u00c0B\n\u00df\n"), (["-x", "[[:alpha:]]"], "\u0663\n3\n"), (["-x", "[[:alnum:]]"], "\u0663\n3\n"), (["-x", "[[:lower:]]"], "\u00aa\n\u01c5\nA\n"),
        (["-x", "[[:upper:]]"], "\u01c5\n\u00c0\na\n"), (["-ix", "[[:lower:]]"], "\u4e2d\n3\nx\n"), (["-x", "-e", "[[:alpha:]]", "-e", r"\(y\)\1"], "\u216b\n"),
        (["-c", "-e", "^[[:alpha:]]", "-e", r"\(x\)\1"], b"\xc3\xa9\xff\n"), (["-c", "-e", "^[[:alpha:]]", "-e", "\ufffdx"], b"\xc3\xa9\xff\n"),
    ]:
        t.add("utf8_letter_classes_answer_as_gnu", args, stdin, env=UTF8)
    for args, stdin in [
        (["-c", r"[[:alpha:]]\{1,42\}"], "\u00e9\n"), (["-c", r"[[:alpha:]]\{1,43\}"], "\u00e9\n"), (["-ci", r"[[:upper:]]\{1,42\}"], "\u00e9\n"), (["-ci", r"[[:upper:]]\{1,43\}"], "\u00e9\n"),
        (["-c", r"[[:alpha:]]\{1,5000\}"], "a\n"), (["-cE", "[[:alpha:]]{1,5000}"], "a\n"), (["-c", "-e", r"[[:alpha:]]\{1,5000\}", "-e", r"\(b\)\1"], "a\n"), (["-c", "-f", "classes"], "a\n"),
        (["-Ec", "-f", "eclasses"], "a\n"),
    ]:
        t.add("repeated_letter_classes_past_the_size_bound_are_ascii", args, stdin, "classes", UTF8)
    for args in [["-c", "[[:alpha:]]"], ["-c", "^.$"], ["-ci", "\u00c9"], ["-Fic", "\u00c9"]]:
        for env in ({"LC_CTYPE": "C.UTF-8"}, {"LC_CTYPE": "C.UTF-8", "LC_COLLATE": "xx_YY.UTF-8"}):
            t.add("an_unloadable_category_leaves_grep_in_the_c_locale", args, "\u00e9\n", env=env)

    name = "basic_mode_is_posix_bre_and_extended_mode_is_strict"
    t.add(name, ["-A", "1", "fail)"], "ok\n(1 fail)\nnext\n")
    t.add(name, ["-E", "fail)"], "fail)\n")
    t.rows(name, [["-e", "fo+", "-e", "bar)", "-h"], ["-e", r"fo\+", "-h"]], "foooo\nbar)\nbaz\n")
    name = "gnu_basic_alternation_and_color_aliases_are_supported"
    t.add(name, ["-c", r"tools.commands\|tools.toolbox"], '"tools.commands": {}\n"tools.toolbox": {}\n"tools.other": {}\n')
    t.rows(name, [[c, "foo"] for c in ("--color=auto", "--color=always", "--color=never", "--color")], "foo\nbar\n")
    t.rows("version_is_reported_on_stdout", [["--version"], ["--help"], [], ["--nope", "x"], ["-A", "x", "y"], ["-m-2", "x"], ["-m", "-1", "x"], ["--color=blue", "x"]])
    plus = "alpha\n+added\n-removed\n context\n+another\n"
    name = "repetition_with_no_operand_is_literal_in_bre_and_invalid_in_ere"
    t.rows(name, [["-c", p] for p in ("^+", "^*", "^?", "*x", "^\\+", "+added", "[+]", "a\\+")], plus)
    t.rows(name, [["-Ec", p] for p in ("^+", "a^+", "a$*")], plus)
    t.rows("no_operand_brace_interval_is_rejected_through_grep", [["-c", p] for p in (r"^\{2\}", r"^\{1,4\}", r"\{1,4\}", r"\(\{2\}\)", r"a\|\{2\}", r"a\{1,2\}")], plus)
    t.rows("literal_brace_is_not_rejected_by_the_operand_check", [["-c", "^{"], ["-Ec", "^\\{"], ["-Ec", '^\\{"'], ["-c", "{foo"]], '{"a":1}\n{foo\nplain\n')
    t.add("unsupported_backreference_falls_back_to_the_users_own_text", ["-c", r"\(a\)\1"], "x\\(a\\)\\1y\nnope\n")
    t.add("unsupported_backreference_falls_back_to_the_users_own_text", ["-c", r"\(a\)\1"], "x(a)\\1y\nnope\n")
    t.rows("only_the_first_caret_of_a_branch_anchors", [["-c", "^^"], ["-c", r"^\^"]], "^a\naaa\n^^b\n")
    t.rows("a_dollar_before_a_branch_boundary_still_anchors", [["-c", r"a$\|b"], ["-c", r"b\|a$"], ["-c", r"\(a$\)"]], "a\nb\nca\nxb\nz\nax\n")
    t.add("a_dollar_before_a_branch_boundary_still_anchors", ["-c", "a$b"], "a$b\nab\n")
    t.add("posix_brackets_match_literal_square_brackets", ["-oE", r"[][\.^$*+?(){}|\\]"], "a.b[c]\n")
    t.add("posix_brackets_match_literal_square_brackets", ["-o", "[.[]"], "a[b\n")
    i = "\u0131"
    name = "case_insensitive_ranges_and_the_dotless_i_answer_as_gnu"
    for args, stdin in [
        (["-ic", "I"], i + "\n"), (["-ic", "[^I]"], i + "\n"), (["-iFc", "I"], i + "\n"), (["-ic", i], "I\n"), (["-ic", "[[:upper:]]"], i + "\n"), (["-ic", "[^[:upper:]]"], i + "\n"),
        (["-ic", "[a-Z]"], "b\n"), (["-iEc", "[a-Z]"], "b\n"), (["-ic", "[^a-Z]"], "a\n\n"), (["-ic", "[A-z]"], "_\n"), (["-ic", "[Z-~]"], "a\n"), (["-ic", "[a-Z]"], "a\nB\n"),
        (["-iEc", "[a-Z]"], "a\nB\n"), (["-ci", "[Z-a]"], "x\n"), (["-ic", "[[.a.]-Z]"], "b\n"), (["-ic", "[[=a=]A-z]"], "_\n"), (["-c", "[Z-a]"], "Z\n"), (["-ci", f"[Z-{i}]"], "Z\n"),
        (["-ci", "-e", "^[[:lower:]]$", "-e", r"\(y\)\1"], "A\n"), (["-ci", "-e", "^I$", "-e", r"\(y\)\1"], i + "\n"), (["-ci", "-e", "[A-z]", "-e", r"\(y\)\1"], "_\n"),
    ]:
        t.add(name, args, stdin, env=UTF8)
        t.add(name, args, stdin, env=C)
    name = "bracket_expressions_are_not_translated_as_bre"
    t.add(name, ["-c", r"[\(]"], "has ( paren\nhas \\ slash\nplain\n")
    t.rows(name, [["-c", p] for p in ("[]x]", "[^abc]", "[[:digit:]]", "[*+]")], "]\nq7\n*\nabc\n")
    t.add(name, ["-c", "a[d"], "a[d\nplain\n")
    t.rows("malformed_bre_is_a_gnu_error", [["-q", p] for p in (
        r"\(", r"a\)", "[", "[^", "[a", r"a\{1", r"a\{1,x\}", r"a\{2,1\}", "a\\", r"\(a\)\2", r"\(a\1\)", "[z-a]", r"a\{,2\}")], "aa(a)\n")
    t.rows("a_brace_that_opens_no_interval_is_literal_in_an_ere", [["-Ec", p] for p in ("{a}", "a{", "{foo", "}", "[{]", r"\{a\}", "a{1}", "a{1,2}", "{1}")], "{a}\na{\n{foo\na{1}b\nplain\n}\n[{]\n")
    t.rows("an_unterminated_ere_interval_is_literal", [["-E", p] for p in ("a{1", "a{1,", "a{,2", "a{1,2", "a{,2}")], "a{1\na{1,\na{,2\na{1,2\nab\naa\n")
    t.rows("invalid_regex_is_one_gnu_diagnostic_line", [
        ["-E", "a("], ["-E", "a["], ["-E", "[a"], ["[[:alpha:"], ["-E", "[[:foo:]]"], ["-E", "[[.ab.]]"], ["-E", "[z-a]"], ["[a-[:alpha:]]"], ["-E", "a{}"], ["-E", "a{2,1}"], ["-E", "a{99999}"],
        ["-E", "a\\"], ["-E", r"(a\1)"], ["-E", r"(a)\1"], ["-P", "a("], ["-P", "[a"], ["-P", "a", "-e", "b("],
    ], "a\n")
    for env in (C, UTF8):
        t.rows("a_back_reference_to_a_group_of_another_alternative_is_refused", [
            ["-c", r"\(a\)\|\(b\)\1"], ["-c", r"\(a\)\|b\1"], ["-c", r"\(\(a\)\|\(b\)\2\)"], ["-E", "-c", r"(a)|(b)\1"], ["-E", "-c", r"(a)|b\1"], ["-E", "-c", r"((a)|(b)\2)"],
        ], "bb\n", env=env)
    t.rows("explicit_zero_context_separates_non_adjacent_matches", [
        ["-A0", "-e", "5", "-e", "15"], ["-A0", "-e", "5", "-e", "6", "-e", "15"], ["-C0", "--group-separator=XX", "-e", "5", "-e", "15"], ["-B0", "--no-group-separator", "-e", "5", "-e", "15"],
        ["-e", "5", "-e", "15"], ["-o", "-A0", "-e", "5", "-e", "15"],
    ], "".join(f"{n}\n" for n in range(1, 21)))

    one = ["b", "abc", "abc"]
    t.rows("context_groups_of_different_inputs_are_separated", [
        ["-A1"] + one, ["-B1"] + one, ["-C1"] + one, ["-A0"] + one, ["-c", "-A1"] + one, ["-l", "-A1"] + one, ["-L", "-A1", "b", "abc", "t"], ["-A1", "b", "abc"], ["-h", "-A1"] + one,
        ["-n", "-A1"] + one, ["-A1", "b", "abc", "t"], ["-A1", "b", "t", "abc"], ["-A1", "b", "abc", "t", "abc"], ["-A1", "b", "-", "abc"], ["-A1", "b", "abc", "-", "abc"],
        ["-A1", "b", "endb", "startb"], ["-B1", "b", "endb", "startb"], ["-A1", "b", "twog"], ["-A1", "b", "twog", "abc"], ["-m1", "-A1", "b", "twog", "abc"], ["-v", "-A1"] + one,
        ["-A1", "--group-separator=XX"] + one, ["-A1", "--group-separator="] + one, ["-A1", "--no-group-separator"] + one, ["-z", "-A1", "b", "zabc", "zabc"], ["-z", "-A1", "b", "ztwog"],
        ["-z", "-r", "-A1", "b", "dz"], one, ["-o"] + one, ["-o", "-A1"] + one, ["-o", "-A1", "-e", "b", "-e", "q*", "t", "abc"], ["-o", "-A1", "-e", "b", "-e", "q*", "abc", "t", "abc"],
        ["-I", "-A1", "b", "abc", "bin", "abc"], ["-r", "-A1", "b", "dsep"], ["-r", "-A1", "b", "dsep", "abc"], ["-r", "-A1", "b", "dsep2", "dsep"], ["--line-buffered", "-A1"] + one,
        ["--line-buffered", "-r", "-A1", "b", "dsep"], ["--line-buffered", "-A1", "b", "abc", "-"], ["-A1", "b", "abc", "bin", "abc"], ["-A1", "b", "bin", "abc"], ["-A1", "b", "abc", "bin"],
        ["-A1", "b", "abc", "dsep", "abc"],
    ], abc, "groups")
    t.rows("a_file_skipped_as_binary_after_printing_keeps_its_group_separator", [
        ["-r", "-I", "-A1", "b", "ipqr"], ["-I", "-A0", "b", "ipqr/q", "ipqr/p"], ["-r", "-I", "-A0", "b", "iq"], ["--line-buffered", "-r", "-I", "-A0", "b", "iq"],
    ], tree="late")
    t.add("a_file_skipped_as_binary_after_printing_keeps_its_group_separator", ["-I", "-A0", "b", "-", "ipqr/p"], tree="late", stdin_file="ipqr/q")
    t.rows("missing_files_report_plain_strerror", [["x", "missing"], ["-f", "missing", "x"]])

    c = b"caf\xe9 foo\nx\xc3(y foo\nplain foo bar\ncafe\nf\xe9o\n"
    name = "the_c_locale_reads_a_line_that_is_not_utf8_a_byte_to_a_character"
    for env in (C, UTF8):
        t.rows(name, [
            ["-o", "f.o"], ["caf."], ["-n", "x.("], ["-i", "X.(Y"], ["-iE", "^[A-z][\u00e9]"], ["-v", "[^a-z ]"], ["-c", r"^.\{8\}$"], ["-oE", "caf|x."], ["-w", "caf"], ["-ow", "f.o"], ["-P", "caf."],
            ["-cP", r"x.\("],
        ], c, env=env)
        t.rows(name, [["-c", "[[=\u00e9=]]"], ["-c", "[[.\u00e9.]]"], ["-cE", "[[=\u00e9=]]"], ["-cE", "[[.\u00e9.]]"], ["-c", "[[=e=]]"]], b"e\n\xc3\n\xc3\xa9\n", env=env)
        t.rows(name, [["-c", "ab\ufffd*c"], ["-cE", "ab\ufffd?c"], ["-cP", "ab\ufffd?c"], ["-cEf", "optional"], ["-c", b"ab\xff*c"]], "abc\n", "byte", env)
        t.rows(name, [["-c", "[\ufffd]"], ["-cf", "bracket"]], b"a\xbd\n", "byte", env)
        t.add(name, ["-c", "[a-\ufffd]"], b"\xee\n", env=env)
        t.rows(name, [["-c", "x\u00e9*\\+y"], ["-cE", "x\u00e9*+y"]], b"x\xc3\xc3y\n", env=env)
        t.rows(name, [["-cx", "\u00e9*\\+"], ["-o", "\u00e9*\\+"]], b"\xc3\xc3\n", env=env)

    # Beside upstream's tests: directories, globs, links and files that cannot be read.
    t.rows("walks", [
        ["-r", "hit"], ["-r", "hit", "."], ["-R", "hit", "."], ["-rh", "hit", "sub"], ["-rn", "hit", "sub", "keep.rs"], ["-rs", "hit", "."], ["-rL", "hit", "sub"], ["-rc", "hit", "."],
        ["-r", "--exclude=*.rs", "hit", "."], ["-r", "--exclude-from=globs", "hit", "."], ["-r", "--include=*.rs", "--exclude=keep*", "hit", "."], ["-r", "--exclude=keep*", "--include=*.rs", "hit", "."],
        ["-r", "--exclude-dir=sub", "hit", "."], ["-r", "--exclude-dir=.", "hit", "."], ["-r", "--include=[a-", "hit", "."], ["-d", "skip", "hit", "sub", "keep.rs"], ["-d", "recurse", "hit", "sub"],
        ["-D", "skip", "hit", "keep.rs", "/dev/null"], ["hit", "closed"], ["-s", "hit", "closed"], ["hit", "broken"], ["-r", "hit", "link"], ["-rO", "hit", "link"], ["-rS", "hit", "."],
        ["hit", "nonl", "drop.txt"], ["-c", "hit", "nonl", "drop.txt"], ["-v", "hit", "nonl"], ["", "none"], ["-c", "", "none"], ["-L", "", "none"], ["-U", "hit$", "crlf"], ["hit$", "crlf"],
        ["-T", "hit", "keep.rs", "nonl"], ["-nbTH", "hit", "drop.txt"], ["-Z", "-l", "hit", "keep.rs", "nonl"], ["--exclude=keep.rs", "hit", "keep.rs", "nonl"], ["-f", "patterns", "-f", "none", "haystack"],
        ["-vf", "patterns", "haystack"], ["-xf", "none", "haystack"], ["-e", "alpha\nbeta", "haystack"], ["-F", "alpha\nbeta", "haystack"], ["-qs", "x", "missing"], ["-lr", "hit", "caf\u00e9.rs", b"b\xffd.rs"],
        ["-m1", "-r", "hit", "."], ["-m1", "-c", "hit", "drop.txt"], ["-HA1", "hit", "drop.txt"], ["-B3", "-A1", "-n", "beta", "haystack"], ["-r", "hit", "sub", "missing", "keep.rs"],
    ], "hit on stdin\n", "walk")
    t.add("no_operand_searches_standard_input", ["hit"], None)

    rng = random.Random(20)
    pieces = ["a", "b", "ab", "x", ".", "[ab]", "[^a]", "(a|b)", "(ab)", "a*", "b+", "x?", "(a*)*", "\\b", "\\w", "\\s", "^", "$", "\u00e9", "[[:digit:]]", "[[:alpha:]]", "[[:space:]]", "a{2}", "b{1,}", "1", "\\.", "\\<", "\\>", "\\W"]
    broken = ["(", ")", "[", "]", "{", "}", "*", "+", "\\", "a{2,1}", "[b-a]", "[[:nope:]]", "\\1", "|", "a{,3}", "(?i)", "\\d"]
    letters = [b"a", b"b", b"ab", b"x", b" ", b"1", b".", "\u00e9".encode(), b"\xff", b"\0", b"aa", b"B", b"\n", b"\n", b"\n", b"\r\n", b"(", b"_"]
    flags = ["-n", "-o", "-c", "-v", "-i", "-w", "-x", "-b", "-l", "-L", "-m1", "-m2", "-A1", "-B1", "-C1", "-a", "-I", "-H", "-z", "-q", "-T", "-Z", "--line-buffered", "--no-group-separator", "-U"]
    for n in range(1500):
        syntax = rng.choice(["-E", "-E", "-P", "-F", ""])
        parts = [rng.choice(pieces) for _ in range(rng.randint(1, 4))]
        if rng.random() < 0.15:
            parts.insert(rng.randint(0, len(parts)), rng.choice(broken))
        args = rng.sample(flags, rng.choice([0, 1, 1, 2, 2, 3])) + ([syntax] if syntax else []) + ["-e", "".join(parts)]
        if rng.random() < 0.2:
            args += ["-e", rng.choice(pieces)]
        stdin = b"".join(rng.choice(letters) for _ in range(rng.randint(0, 24)))
        if rng.random() < 0.6:
            stdin = stdin.replace(b"\0", b"").replace(b"\xff", b"")
        t.add("random" if syntax else "random_basic", args, stdin, env=rng.choice([UTF8, UTF8, C]))
