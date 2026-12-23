# Parity with fancy-regex 0.19.2

The crate as omp builds it: features `std`, `unicode` and `perf`. The parts that need no
backtracking run on `omb_regex_rs`, as the crate runs them on `regex-automata`.

## Proof

The oracle in `oracle/` runs the real crate. The tests compare every line.

| Fixture | What it holds | Cases |
|---|---|---|
| `suite_trees.txt` | every pattern the crate's own tests use: its tree, or the exact error text | 1,932 |
| `suite_programs.txt` | the steps those patterns compile to | 1,191 |
| `suite_searches.txt` | every search the crate's own tests make: captures, matches, split, replace | 2,041 |
| `trees.txt`, `programs.txt`, `searches.txt` | the same for random patterns, options and texts, seed 1 | 1,200, 1,197, 1,458 |

One long run used 40,000 random patterns (seed 777): 40,000 trees, 39,849 programs and 47,862
searches were the same. The random patterns include look-around, `\K`, `\G`, backreferences,
conditions, atomic groups and subroutine calls, on ASCII and multi-byte text.

To make the fixtures again:

1. Copy the crate, apply `oracle/log-tests.patch`, and run its tests with `FRX_LOG=<file>`.
2. `cargo run --release -- suite <file> ../fixtures`
3. `cargo run --release -- random 1 1200 ../fixtures`

## Differences

| Subject | Rust | Blood |
|---|---|---|
| Search memory | hidden in the `Regex` | a `Cache` argument, as in `omb_regex_rs` |
| Texts | `str`, or bytes with `BytesMode` | bytes that must be valid UTF-8 |
| `find_iter`, `captures_iter` | iterators | `MatchIter`, or `find_all` |
| `split`, `splitn` | an iterator with a result for each part | a list; the first error ends it |
| Replacement | a trait | `replacen`, `replacen_literal` and `replacen_with` |
| `(?(9)a\|b)` without a group 9 | reads another slot, or panics | reads the same slot, or counts as not set |
| `(?<=\Ka)` in an iterator | returns the same match forever | moves on |
| Left recursion error | names a group that depends on hash order | names the lowest group |
| Names in `\p{..}` | lowercased with Unicode rules | lowercased with ASCII rules |

These upstream oddities are kept, because results depend on them: `is_match` ignores `anchored`
for patterns that need no backtracking, a look-behind of variable length that holds a group does
not move, and `replacen` searches for one match more than its limit.

## Missing

omp uses none of these:

- `BytesMode`, `RegexSet` and the optional `leftmost_longest` feature
- `run_trace`, `debug_print` and the `Debug` text of trees and programs
- the reverse-suffix search of `regex-automata`, which only makes some patterns faster

## Upstream tests

Every pattern and search of the upstream tests is in the `suite_*` fixtures. These tests are not
ported as tests of their own: `regexset` (15), `leftmost_longest` (13) and `bytes` (46) test
features that are missing; `seek` (17) tests a shortcut that does not exist here; `send_sync` (9)
tests Rust traits; the 7 unit tests of the matcher's state and the 4 of `to_hir` test functions with
another shape, and the program and search fixtures cover what they are for.

## Speed

Milliseconds for one pass over 1 MiB, on a busy host.

| Pattern | Rust | Blood |
|---|---|---|
| tokenizer with a negative look-ahead | 44 | 52 |
| backreference | 70 | 48 |
| look-behind | 42 | 41 |
| look-ahead | 0.47 | 3.1 |
| negative look-ahead | 55 | 48 |
| `sed`-like backreference | 120 | 111 |
| no backtracking needed | 2.6 | 3.6 |

The tokenizer pattern compiles in 0.85 ms.
