# omb_pcre2 parity

Port of `crates/xfs/src/grep/pcre.rs` (omp 19.8.11), which follows the crates `grep-pcre2` 0.1.10 and `pcre2` 0.2.11 by Andrew Gallant (Unlicense or MIT).

## Not here

What only `crates/builtins/src/perl` uses is left to its port: callouts, `pcre2_dfa_match`, `(*MARK)` names, an own heap limit, `\R` settings and its allocation budget. `crates/shell/src/sys/pcre.rs` can be built on `Code`; its PCRE1 error texts belong to the shell.

## Shape

| Upstream | Here |
|---|---|
| `RegexMatcherBuilder` | `MatcherOptions` |
| `build`, `build_many` | `RegexMatcher.new`, `RegexMatcher.any_of` |
| a hidden pool of match data | `match_data()`, one for each task |
| `find_at`, `captures_at` | `find_at`; the groups are in the match data |
| `Clone`, `Drop` | share by borrowing; `release` |
| `Display` for `Error` | `text()` and `std.Show` |
| asking the linked library whether it has `EXTRA_ASCII_BSD` | always on, since the library is part of the package |

Errors of the kinds `Jit`, `Info` and `Option` cannot occur: upstream drops the first, and the others only follow from a wrong call.

Smart case follows Unicode 17, as Rust does, though PCRE2 knows Unicode 16. The 28 uppercase letters in between are listed in `matcher.blood`.

## PCRE2 10.50 instead of 10.46

omp ships 10.46, whose published memory errors omb does not have. For example, the pattern `^(?>(?:)){0}(?>(?:)){119}` on the text `a` crashes omp's own wrapper with its default settings.

omp's wrapper was built with both versions and given the same 62,616 random and hand-written searches. 17,429 answers differ, in two ways:

| Difference | Searches | Cause |
|---|---|---|
| The offset in the text of a compile error is larger, mostly by one: it now points behind the faulty item. The message is the same. | 17,428 | Meant: "Improved error offsets", 10.47 change 13 (#756) |
| One search finds another match in plain 10.50. This package gives 10.46's answer. | 1 | A fault in 10.50, with a workaround here: see below |

### `^` at the offset a search starts from

Since commit `5827ef5d69` (#1132, first in 10.50), PCRE2 no longer reads before the part of the text it has checked to be UTF. That mended a read out of bounds, but `^` now also fails at the first checked character when a line does begin there. It happens without machine code, in UTF mode, when CR, LF and CRLF all end lines. That first character is where the search starts, or as far before it as the longest lookbehind goes. A tool that starts each search where the last match ended would find a first line and silently miss later ones.

The workaround is in `matcher.blood`. For `crlf` with `utf` or `ucp` the pattern is compiled a second time with `(?(DEFINE)(?<=[\s\S]{n}))` after it, where `n` is one more than its longest lookbehind. PCRE2 never runs a `DEFINE` group, but checks the text that much further back. Only searches without machine code where that first character follows a CR or LF use it. Errors come from the pattern as it was given.

- 480,000 random searches in this mode, with branch reset, back references by number and name, recursion, conditionals, verbs, inline options and `^` in lookbehinds; PCRE2 accepted 199,347 of them. Without the workaround 2,292 of those differ from omp's wrapper with 10.46 (with PCRE2's fix for GHSA-9qww-pwc4-77qq, or it crashes). With it 69 do: 67 in text that is not UTF-8, where 10.46 took a place behind a broken character for the start of a line, and 2 where 10.46 gave the internal error -999.
- It costs about 2.5 µs once for each matcher with `crlf`, and nothing that could be measured in a search. The match limit stops the same pattern.
- It can go when PCRE2 matches the cases below. `line_tests.blood` shows whether it does.

For the PCRE2 project, as input for `pcre2test`:

```
/^y/m,utf,newline=anycrlf
    \ny\=offset=1,no_jit
    \ny\=offset=1

/(?<=^foo)bar/m,utf,newline=anycrlf
    x\nfoobar\=offset=5,no_jit
    x\nfoobar\=offset=5
```

10.49 matches all four. 10.50 says "No match" for the two with `no_jit`, though the text is valid UTF-8 and a line begins there. Without `utf`, or with `newline=lf`, it matches. The cause is that `WAS_NEWLINE` returns false when the position is `check_subject`. Moving `check_subject` back by one more character than `max_lookbehind` when the text is checked, for the newline types that are not fixed, would keep the bound and see the line end.

## Security advisories

`fixtures/advisories.txt` has PCRE2's own regression cases with the results its test data gives. The tests run them with and without machine code, in ordinary memory and against unreadable pages; `oracle/advisories.c` does the same under AddressSanitizer. All 348 runs pass.

| Advisory | In 10.46 | Here |
|---|---|---|
| GHSA-46fg-xrp3-pq67, stack write by machine code after a `{0}` group | yes, by default | tested |
| GHSA-9qww-pwc4-77qq, reads before text that is not UTF-8 | yes, without machine code | tested |
| GHSA-rfj8-xwmg-p66r, GHSA-r9hj-j2rw-4q3m, big frames of machine code | only with a JIT stack of one's own, which neither omp nor omb uses | tested, with such a stack in `advisories.c` |
| GHSA-x6q9-rrjj-fq64, assertions repeated `{65535,}` | not with this link size, which refuses them | tested |
| GHSA-xp6h-2mfg-88g9, GHSA-q9x7-hgmq-fm6m, GHSA-c2gv-xgf5-5cc2 | no, other versions only | tested |
| GHSA-x6g7-56qr-5xwv, patterns with a string of about 4 GiB | yes | not tested: PCRE2 published no case, and it needs about 20 GB of memory |
| GHSA-2p8c-ff85-vh9x, falling back from machine code for partial matching | only with partial matching, which neither uses | not tested: PCRE2 published no case |

The others are about 32-bit or ARM processors, or files that are left out: DFA matching, substrings, converting and serialising.

## Tests

- Upstream's seven: six ported. `ascii_bsd_needs_pcre2_10_43` is dropped, because it tests reading the version of a library that may be older.
- Six for `Code`: the limits, a catastrophic pattern with and without machine code, falling back from the JIT compiler, errors, names, and sharing between tasks.
- Three beside unreadable pages, one of them the advisories.
- Six for `^` where a search starts, in `line_tests.blood`.
- `fixtures/matching.txt`: 2,408 searches by omp's own `pcre.rs`, 1,100 of the patterns random, built with the PCRE2 here. `fixtures/uppercase.txt`: every character Rust calls uppercase.
- `fixtures/crlf.txt`: 2,400 of the random searches with `crlf`, with 10.46's matches and 10.50's error offsets.
- `oracle/` writes these three; the top of `src/main.rs` says how. To build it with 10.50, give Cargo a copy of `pcre2-sys` whose `upstream` directory has the files of the new release, through `[patch.crates-io]`.

Speed: finding all 18,199 matches of `(\w)\1` in 1 MiB took 9 to 11 ms here and 7 to 11 ms in Rust, on a busy 8-core host, both with 10.46.
