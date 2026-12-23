# Parity with regex 1.13.2

Ports `regex` 1.13.2, `regex-syntax` 0.8.12 and the parts of `regex-automata` 0.4.19 under them.

## Proof

| Fixture | What it holds | Cases |
|---|---|---|
| `syntax.txt` | pattern and flags to HIR with every property, or the exact error text | 1,207 |
| `matching.txt` | all matches with groups, `find_at`, `shortest_match`, `split`, `splitn`, `replacen` | 1,656 |
| `sets.txt` | which patterns of a set match | 300 |
| `sizes.txt` | the smallest `size_limit` each pattern compiles under | 318 |
| `suite.txt` | the `regex` crate's own data files, with the results they expect | 1,141 |

The first four come from the real crates, on seeded random patterns and haystacks, invalid UTF-8 included. The tests also run the PikeVM and the backtracker on their own. Larger runs with other seeds matched too: 100,000 searches, 20,000 sets, 3,000 size limits and 60,000 patterns.

`suite.txt` leaves out what the crate's own runners leave out: earliest and overlapping spans, leftmost matches of several patterns, and all-matches mode for one pattern (57 tests). `regex-lite.toml` (9) is for another crate, and `regex` never loads it. The crate's hand-written tests are in `suite_tests.blood`, except those about Rust itself: `Debug` output, lifetimes, the `regex!` macro, replacement by `String` or `Cow`, panics on a missing group, and the nightly `Searcher` trait.

## Differences

- One `Regex` type with `Options.utf8` stands for `Regex` and `bytes::Regex`.
- Searches take a `mut Cache`; Rust keeps a hidden pool.
- `capture_names`, `split` and the iterators give plain values, not Rust iterators.
- `find_at` with a start more than one byte past the end finds nothing; Rust panics.
- `shortest_match` may report a different end, about once in 100,000 random searches. Rust documents the offset as free to vary: some of its shortcuts ignore the request to stop early, and one of those, the reverse-inner search, is not ported. `is_match` and `find` are not affected.

## Missing

Nothing the `regex` crate documents. From the crates below it:

- `regex-syntax`: comments in the AST, and printing an AST or HIR back to a pattern.
- `regex-automata`: the full DFA, one-pass DFA, overlapping searches, finding spans for several patterns at once, and serialized DFAs.

Some of Rust's shortcuts are not here either: the reverse-suffix and reverse-inner searches, and Aho-Corasick. They change speed, never results.

## Speed

Best Rust time and median Blood time over the 1 MiB text of `bench.blood`, on a busy 8-core host, in microseconds:

| Search | Rust | Blood |
|---|---|---|
| rare literal | 31 | 27 |
| common literal, 10,698 hits | 384 | 406 |
| `picture\|sentence\|animal\|mother` | 262 | 494 |
| `(?i)different` | 182 | 332 |
| `[a-z]+ture` | 1,745 | 1,831 |
| `\w+` | 11,878 | 14,659 |
| `(?-u)\b\w{8}\b` | 1,724 | 1,974 |
| `\banswer\b` | 85 | 117 |
| `(?m)^.*picture.*$` | 1,813 | 2,008 |
| `[0-9]{3}-[0-9]{4}`, no match | 9 | 81 |
| two groups around `(?:and\|or)` | 1,908 | 2,777 |
| `is_match` on each line | 1,007 | 1,052 |
| compile `foo[a-z]+(bar\|baz)?` | 41 | 5 |
| compile `(?i)\b\w+\s+\w+` | 466 | 234 |

## Upstream quirks kept

- Negating a class whose only gap is the surrogates matches U+D7FF and U+E000.
- Looking backwards, stray continuation bytes after a whole character are passed over, which affects `\b` in invalid UTF-8.

## Regenerating

```sh
cd packages/regex_rs/oracle
export REGEX_SYNTAX_TABLES=<cargo registry>/regex-syntax-0.8.12/src/unicode_tables
cargo build --release
O=target/release/rx-oracle
$O tables ../ucd/tables.blood
$O syntax 1 600 ../fixtures/syntax.txt
$O matching 1 400 ../fixtures/matching.txt
$O sets 1 300 ../fixtures/sets.txt
$O sizes 1 250 ../fixtures/sizes.txt
python3 suite.py <cargo registry>/regex-1.13.2/testdata ../fixtures/suite.txt
$O bench ../bench.blood
```

Two tables in `ucd/tables.blood`, for the letters a group name may use, follow the Unicode version of the Rust toolchain that builds the oracle.

## Licence

`regex`, `regex-syntax` and `regex-automata` are by The Rust Project Developers, under MIT or Apache-2.0: see `LICENSE-regex-MIT` and `LICENSE-regex-APACHE`. This package is derived from them, and `fixtures/suite.txt` is their test data. The Unicode tables come from the Unicode Character Database: see `LICENSE-UNICODE`.
