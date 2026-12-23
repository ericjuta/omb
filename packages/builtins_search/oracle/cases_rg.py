"""Cases for `rg`."""

import random


def add_cases(t):
    t.tree("glob", {"docs/evidence/a.txt": "needle\n", "docs/c.txt": "needle\n", "src/b.txt": "needle\n"})
    t.tree("nul", {"f": "a1\0b2\0", "g": "xx\0", "h": "a1\0b2", "ctx": "a1\0bb\0cc\0dd\0e2\0"})
    t.tree("count", {"a": "hit\nhit\n", "b": "miss\n"})
    t.tree("order", {n: "hit\n" for n in ("z.txt", "b/1.txt", "a/c/2.txt", "a/b/3.txt", "a/0.txt", "m.txt")})
    t.tree("links", {"real/a.txt": "hit\n", "real/sub/b.txt": "hit\n", "link": {"link": "real"}, "parent/inner": {"link": "../real"}, "parent/up": {"link": ".."}, "gone": {"link": "nowhere"}})
    t.tree("dash", {"--dir/file.txt": "hit\n"})
    gzip = bytes([31, 139, 8, 0, 0, 0, 0, 0, 2, 255, 203, 205, 44, 46, 230, 202, 200, 44, 225, 2, 0, 26, 30, 21, 140, 9, 0, 0, 0])
    t.tree("mix", {
        "utf16.txt": b"h\0i\0t\0\n\0", "bom16": b"\xff\xfeh\0i\0t\0\n\0", "bom8": b"\xef\xbb\xbfhit\n", "latin": b"caf\xe9 hit\n", "sjis": b"\x93\xfa\x96\x7b hit\n", "UPPER.TXT": "hit\n", "sample.gz": gzip,
        "bad.gz": b"no gzip hit\n", "a.rs": "fn hit() {}\nlet x = hit;\n", "b.py": "hit = 1\n", ".hidden": "hit\n", ".gitignore": "ignored\n*.log\n", "ignored": "hit\n", "x.log": "hit\n", "keep.txt": "hit\n",
        "skip.txt": "hit\n", "rules.ignore": "skip.txt\n!x.log\n", "bin": b"hit\n\0hit\n", "sub/deep/n.txt": "hit\n", "sub/a.txt": "miss\nhit\nmiss\n", "crlf": "hit\r\nax\r\nbx\n", "none": "",
        "patterns": "hit\nmiss\r\n", "badpatterns": b"\xff\n", "closed": {"text": "hit\n", "mode": 0}, "dark/x": "hit\n", "dark": {"dir": True, "mode": 0}, b"n\xff": b"hit \xff\n", ".git/config": "hit\n",
        "long": "hit " + "x" * 200 + "\n", "ml": "foo\nbar\nfoo\n\nbar\n",
    })
    t.tree("sparse", {"big": {"size": 300 << 20}, "small": "needle\n"})
    t.tree("out", {"out.txt": "needle\n", "other": "needle\n"})

    t.add("refuses_to_search_the_filesystem_root", ["--max-depth", "3", "needle", "/"])
    t.rows("refuses_grep_style_recursive_clusters", [["-rn", "hit", "-"], ["-ril", "hit", "-"], ["-nr", "hit", "-"], ["-nr"], ["-rhit", "x", "-"], ["-A1", "-rn", "x"], ["--regexp", "x", "-ir", "a b"]], "hit\n")
    t.rows("keeps_ripgrep_replace_spellings", [
        ["-r", "n", "hit", "-"], ["-nr", "$1", "h(i)t", "-"], ["-r$1", "h(i)t", "-"], ["-e", "-rn", "-"], ["--regexp", "-rn", "-"], ["-F", "--", "-rn", "-"]], "hit\na -rn\n")
    t.add("max_count_stops_after_one_match", ["-m1", "hit", "-"], "hit\nmiss\nhit\n")
    t.add("regexp_operand_may_start_with_a_dash", ["-e", "--canary", "-"], "x --canary\ny\n")
    t.add("crlf_anchors_end_of_line_before_carriage_return", ["--crlf", "-c", "x$", "-"], "ax\r\nbx\nc\r\n")

    def null_data(name, args):
        t.add(name, ["--null-data"] + args + ["-"], "a1\0b2\0")
        t.add(name, ["--null-data"] + args + ["f"], tree="nul")

    null_data("null_data_plain_records_end_with_nul", ["[0-9]$"])
    t.add("null_data_plain_records_end_with_nul", ["--null-data", "[0-9]$", "h"], tree="nul")
    null_data("null_data_line_number_records_end_with_nul", ["-n", "[0-9]$"])
    null_data("only_matching_anchors_at_the_end_of_each_null_data_record", ["-o", "[0-9]$"])
    null_data("only_matching_anchors_at_the_end_of_each_null_data_record", ["-xo", "a1"])
    null_data("null_data_count_records_end_with_nul", ["-c", "[0-9]$"])
    t.rows("null_data_count_records_end_with_nul", [["--null-data", "-c", "[0-9]$", "f", "g"], ["--null-data", "-0", "-c", "[0-9]$", "f", "g"]], tree="nul")
    for p in ("[0-9]$", "[a-z]|[0-9]$"):
        null_data("null_data_count_matches_counts_a_match_at_the_end_of_each_record", ["--count-matches", p])
        null_data("null_data_vimgrep_prints_a_match_at_the_end_of_each_record", ["--vimgrep", p])
        null_data("null_data_replace_replaces_a_match_at_the_end_of_each_record", ["--replace=X", p])
    null_data("null_data_column_is_that_of_a_match_at_the_end_of_the_record", ["--column", "[0-9]$"])
    null_data("null_data_byte_offset_records_end_with_nul", ["-b", "[0-9]$"])
    null_data("null_data_file_name_records_end_with_nul", ["-l", "[0-9]$"])
    t.rows("null_data_file_name_records_end_with_nul", [["--null-data", "-l", "[0-9]$", "f", "g"], ["--null-data", "--files-without-match", "[0-9]$", "f", "g"]], tree="nul")
    for args in (["-A", "1", "[0-9]$"], ["-n", "-C", "1", "[0-9]$"]):
        t.add("null_data_context_and_separator_end_with_nul", ["--null-data"] + args + ["-"], "a1\0bb\0cc\0dd\0e2\0")
        t.add("null_data_context_and_separator_end_with_nul", ["--null-data"] + args + ["ctx"], tree="nul")
    null_data("null_data_max_columns_omission_ends_with_nul", ["-M", "1", "[0-9]$"])
    t.rows("null_data_files_listing_keeps_newline_terminator", [["--null-data", "--files", "f"], ["--null-data", "--files", "-0", "f"]], tree="nul")
    t.rows("a_match_at_the_end_of_a_line_is_counted_located_and_replaced", [
        [a, p, "-"] for a, p in [("--count-matches", "[0-9]$"), ("--count-matches", "[a-z]|[0-9]$"), ("--column", "[0-9]$"), ("--vimgrep", "[0-9]$"), ("--vimgrep", "[a-z]|[0-9]$"),
                                 ("--replace=X", "[0-9]$"), ("--replace=X", "[a-z]|[0-9]$")]], "a1\nb2\n")
    t.rows("an_empty_match_is_not_found_after_the_line_terminator", [["--replace=X", "x*", "-"], ["--vimgrep", "x*", "-"]], "a1\nb2\n")
    t.rows("count_skips_files_without_matches_unless_include_zero", [
        ["-c", "hit", "a", "b"], ["--count-matches", "hit", "a", "b"], ["-c", "hit", "b"], ["-c", "--include-zero", "hit", "a", "b"], ["-c", "--include-zero", "--no-include-zero", "hit", "a", "b"]],
        tree="count")
    t.add("pcre2_supports_lookbehind", ["--pcre2", "(?<=foo)bar", "-"], "foobar\nbar\n")
    t.add("replacement_expands_named_capture", ["-o", "--replace=${word}-x", "(?P<word>foo)", "-"], "foo bar\n")
    t.add("json_emits_search_events_and_summary", ["--json", "hit", "-"], "miss\nhit\n")
    t.add("ignore_file_is_resolved_against_shell_cwd", ["--ignore-file=rules.ignore", "hit", "."], tree="mix")
    t.rows("follows_a_symlinked_root_operand_but_not_nested_links", [
        ["-l", "hit", "link"], ["-l", "--no-follow", "hit", "link"], ["--files", "link"], ["-l", "hit", "parent"], ["-l", "-L", "hit", "parent/inner"], ["-L", "--files", "parent"], ["-L", "hit", "."],
        ["hit", "gone"]], tree="links")
    t.rows("recursive_search_prints_files_in_path_order", [["-l", "hit", "."], ["--sortr", "path", "-l", "hit", "."], ["--sort", "path", "-l", "hit"]], tree="order")
    t.add("files_mode_preserves_relative_paths", ["--files", "sub"], tree="mix")
    t.rows("explicit_dot_operand_keeps_its_prefix", [["-l", "hit", "."], ["-l", "hit"], ["--files", "."], ["--files"]], None, "dash")
    t.add("auto_engine_and_byte_offsets_match_ripgrep", ["--engine=auto", "(?<=foo)bar", "-"], "foobar\nbar\n")
    t.add("auto_engine_and_byte_offsets_match_ripgrep", ["--byte-offset", "hit", "-"], "zero\nhit\n")
    t.rows("encoding_and_case_insensitive_globs_apply_to_files", [["--encoding=utf-16le", "hit", "utf16.txt"], ["--glob-case-insensitive", "--glob=*.txt", "hit", "."]], tree="mix")
    t.add("anchored_negative_glob_excludes_under_dot_operand", ["-n", "needle", "--glob", "!docs/evidence/**", "."], tree="glob")
    t.add("anchored_positive_glob_includes_under_dot_operand", ["-n", "needle", "-g", "src/*.txt", "."], tree="glob")
    t.add("anchored_glob_uses_dot_when_no_operand", ["-n", "needle", "--glob", "!docs/evidence/**"], None, "glob")
    t.rows("anchored_glob_is_relative_to_cwd_with_directory_operand", [["-n", "needle", "-g", "!docs/evidence/**", "docs"], ["-n", "needle", "-g", "!evidence/**", "docs"]], tree="glob")
    t.add("anchored_iglob_matches_case_insensitively_under_dot_operand", ["-n", "needle", "--iglob", "SRC/*.TXT", "."], tree="glob")
    t.rows("search_zip_decompresses_gzip", [["--search-zip", "hit", "sample.gz"], ["-z", "hit", "bad.gz"], ["-z", "-l", "hit", "."], ["-z", "--no-search-zip", "hit", "bad.gz"], ["-z", "--json", "hit", "sample.gz"]], tree="mix")
    t.rows("line_numbers_stay_off_when_piped_unless_requested", [["hit", "sub"], ["-n", "hit", "sub"], ["-n", "-N", "hit", "sub"]], tree="mix")
    t.rows("null_terminates_paths_without_trailing_newline", [["-l0", "hit", "sub"], ["-0", "hit", "sub"], ["-n0", "hit", "sub"], ["--files-without-match", "-0", "nope", "sub"]], tree="mix")
    t.rows("last_case_flag_wins", [["-s", "-i", "HIT", "-"], ["-i", "-s", "HIT", "-"], ["-i", "-S", "HIT", "-"]], "hit\n")
    t.rows("compat_flags_are_accepted", [["--no-config", "-j2", "-S", "hit", "-"], ["--threads", "4", "-n", "--column", "--no-column", "hit", "-"]], "hit\n")
    t.rows("path_separator_replaces_slash", [["--path-separator", "|", "hit", "sub"], ["--path-separator", "::", "hit", "."], ["--path-separator", "|", "-H", "hit", "sub/a.txt"]], tree="mix")
    t.add("text_search_of_a_line_longer_than_the_limit_is_a_file_error", ["-a", "needle", "."], tree="sparse")
    t.add("multiline_text_search_of_a_file_larger_than_the_limit_is_a_file_error", ["-U", "-a", "needle\\n", "."], tree="sparse")
    t.add("pattern_file_larger_than_the_limit_is_refused", ["-f", "big", "small"], tree="sparse")

    # Beside upstream's tests.
    t.rows("files", [
        ["hit"], ["hit", "."], ["hit", "a.rs", "b.py"], ["-tpy", "hit", "."], ["-Tpy", "-Trust", "-l", "hit", "."], ["-tnope", "hit", "."], ["--type-add", "foo:*.log", "-tfoo", "--no-ignore", "hit", "."],
        ["--type-add", "foo", "-tfoo", "hit", "."], ["--type-add", "foo:include:rust,py", "-tfoo", "-l", "hit", "."], ["--type-clear", "py", "-tpy", "hit", "."], ["-g", "[a", "hit", "."], ["--iglob", "{a", "hit", "."],
        ["-g", "*.rs", "-g", "!a*", "hit", "."], ["-g", "!*.rs", "--files", "."], ["-g", "*.log", "--files", "."], ["--hidden", "--files", "."], ["--no-ignore", "--files", "."], ["-u", "-l", "hit", "."],
        ["-uu", "-l", "hit", "."], ["-uuu", "hit", "."], ["-d1", "--files", "."], ["--max-depth", "2", "--files", "."], ["--max-filesize", "10", "--files", "."], ["--max-filesize", "1K", "-l", "hit", "."],
        ["--max-filesize", "x", "hit", "."], ["--max-filesize", "", "--files", "."], ["--max-filesize", "99999999999999999999", "hit", "."], ["--ignore-file", "missing", "hit", "."], ["--files", "missing"],
        ["--files", "keep.txt", "sub"], ["hit", "missing", "keep.txt"], ["-q", "hit", "keep.txt", "missing"], ["-q", "hit", "missing", "keep.txt"], ["--no-messages", "hit", "missing", "closed", "."],
        ["hit", "closed"], ["hit", "dark"], ["-f", "patterns", "sub"], ["-f", "badpatterns", "sub"], ["-f", "missing", "sub"], ["-f", "none", "sub"], ["hit", "bin"], ["-a", "hit", "bin"], ["--binary", "hit", "."],
        ["-c", "hit", "bin"], ["-l", "hit", "bin"], ["-v", "zzz", "bin", "sub/a.txt"], ["-M", "20", "hit", "long"], ["-M", "20", "--max-columns-preview", "hit", "long"], ["-o", "-r", "<$0>", "hit", "a.rs"],
        ["-o", "-b", "-n", "--column", "hit", "a.rs"], ["--vimgrep", "hit", "a.rs"], ["--json", "hit", "a.rs", "b.py", "none"], ["--json", "-C1", "hit", "sub"], ["--json", "hit", b"n\xff"], ["--json", "-r", "X", "hit", "a.rs"],
        ["--json", "-U", "foo\\nbar", "ml"], ["--json", "hit", "bin"], ["--json", "-c", "hit", "."], ["-U", "foo\\nbar", "ml"], ["-U", "-n", "foo\\nbar|\\n\\n", "ml"], ["-U", "-o", "foo\\s+bar", "ml"], ["-U", "--multiline-dotall", "foo.bar", "ml"],
        ["-U", "foo.bar", "ml"], ["-U", "-r", "X", "foo\\nbar", "ml"], ["-U", "--count-matches", "foo\\nbar", "ml"], ["-U", "--vimgrep", "foo\\nbar", "ml"], ["-n", "--passthru", "hit", "sub/a.txt"], ["--trim", "x", "a.rs"],
        ["-C1", "-n", "hit", "sub/a.txt", "a.rs"], ["-A1", "miss", "sub/a.txt"], ["-B1", "-c", "hit", "sub"], ["--files-with-matches", "--files-without-match", "hit", "keep.txt", "none"], ["-lc", "hit", "keep.txt"], ["--type-list", "-n"],
        ["-I", "hit", "keep.txt", "sub"], ["-H", "hit", "keep.txt"], ["-E", "latin1", "caf\u00e9", "latin"], ["-E", "none", "hit", "bom8"], ["-E", "none", "^hit", "bom8"], ["^hit", "bom8"], ["^hit", "bom16"], ["-E", "latin1", "hit", "bom16"],
        ["-E", "sjis", "\u65e5\u672c", "sjis"], ["-E", "shift_jis", "-o", "-b", "hit", "sjis"], ["-E", "nope", "hit", "latin"], ["-E", "auto", "hit", "latin"], ["-E", "utf-8", "hit", "latin"], ["-E", "hz-gb-2312", "hit", "latin"], ["-E", "utf-16be", "hit", "utf16.txt"],
        ["-E", "windows-1251", "--json", "hit", "latin"], ["--crlf", "hit$", "crlf"], ["hit$", "crlf"], ["--crlf", "-o", "x$", "crlf"], ["--crlf", "-r", "Y", "x$", "crlf"], ["", "none"], ["", "sub/a.txt"], ["-w", "hit", "a.rs"], ["-x", "hit", "keep.txt"],
        ["-F", "hit()", "a.rs"], ["-P", "(?<=let )x", "a.rs"], ["-P", "(", "a.rs"], ["(", "a.rs"], ["a{99999999}", "a.rs"], ["\\", "a.rs"], ["--engine=auto", "(", "a.rs"], ["-Pr", "$1-${a}-$$", "(h)(?<a>it)", "a.rs"], ["-m1", "hit", "."],
        ["--line-buffered", "hit", "sub", "a.rs"], ["--no-line-buffered", "hit", "sub"], ["--stats", "hit", "sub"], ["-i", "HIT", "keep.txt", "UPPER.TXT"], ["--no-unicode", "caf.", "latin"], ["--one-file-system", "--files", "sub"], ["-j1", "-l", "hit", "."],
        ["--no-ignore-vcs", "--files", "."], ["--no-ignore", "--ignore", "--files", "."], ["-." , "-l", "hit"], ["--version"], ["--nope"], ["-A", "x", "y"], [],
    ], None, "mix")
    t.add("standard_input_beside_files", ["hit", "-", "keep.txt"], "hit in\n", "mix")
    t.add("standard_input_is_searched_without_operands", ["-n", "hit"], "x\nhit in\n", "mix")
    t.add("patterns_from_standard_input", ["-f", "-", "sub"], "hit\n", "mix")
    t.add("patterns_from_standard_input", ["-f", "-"], "hit\n", "order")
    t.add("the_output_file_is_left_out", ["needle", "."], tree="out", fresh=True, stdout_file="out.txt")
    t.add("the_output_file_is_left_out", ["needle", "out.txt", "other"], tree="out", fresh=True, stdout_file="out.txt")
    t.add("the_output_file_is_left_out", ["--files"], tree="out", fresh=True, stdout_file="out.txt")

    rng = random.Random(21)
    pieces = ["a", "b", "ab", "x", ".", "[ab]", "[^a]", "(a|b)", "(ab)", "(?P<n>a)", "a*", "b+", "x?", "x*?", "(a*)*", "\\b", "\\w", "\\s", "^", "$", "\u00e9", "\\d", "a{2}", "b{1,}", "1", "\\.", "\\W", "(?i)B", "\\pL"]
    broken = ["(", ")", "[", "]", "{", "*", "\\", "a{2,1}", "[b-a]", "\\1", "|", "(?=a)", "\\n"]
    letters = [b"a", b"b", b"ab", b"x", b" ", b"1", b".", "\u00e9".encode(), b"\xff", b"\0", b"aa", b"B", b"\n", b"\n", b"\n", b"\r\n", b"\t", b"_"]
    flags = ["-n", "-o", "-c", "-v", "-i", "-w", "-x", "-b", "-l", "-m1", "-m2", "-A1", "-B1", "-C1", "-a", "-H", "--null-data", "-q", "-0", "--column", "--vimgrep", "--count-matches", "--passthru", "--trim", "-M3", "--max-columns-preview",
             "-rX", "-r<$0>", "-r$1.$n", "-S", "-F", "--crlf", "-U", "-P", "--json", "--files-without-match", "--include-zero", "--no-unicode", "--line-buffered", "--multiline-dotall"]
    for n in range(2000):
        parts = [rng.choice(pieces) for _ in range(rng.randint(1, 4))]
        if rng.random() < 0.12:
            parts.insert(rng.randint(0, len(parts)), rng.choice(broken))
        args = rng.sample(flags, rng.choice([0, 1, 1, 2, 2, 3])) + ["-e", "".join(parts)]
        if rng.random() < 0.15:
            args += ["-e", rng.choice(pieces)]
        stdin = b"".join(rng.choice(letters) for _ in range(rng.randint(0, 24)))
        if rng.random() < 0.6:
            stdin = stdin.replace(b"\0", b"").replace(b"\xff", b"")
        t.add("random", args + ["-"], stdin)
