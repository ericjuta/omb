# omb_diff parity

Ports upstream `crates/diff` (`omp-diff`) at 19.8.11. Nothing is missing.

omp 19.9.1 has no `crates/diff` any more. It takes the same functions, under some other names, from the crate `stencil-diff` of another repository, whose source was not at hand here. Its callers, the results that their tests expect and the characters that count as parts of words are the same as before. One difference shows in the callers: `crates/natives/src/diff.rs`, here `omb_natives_text`, compares texts exactly only up to 5,120 added and removed lines and uses a cheaper diff above that.

## API differences

| omp-diff | omb_diff |
|---|---|
| `&[u16]` token | `Utf16Token { units }`, lengths in UTF-16 code units |
| `&str` token | `Utf8Token { text }`, lengths in bytes |
| `LineToken::strip_lf` | `has_lf()` and `body()` on each token type |
| `structured_patch_hunk_rows<T: LineToken>` | `structured_patch_hunk_rows_u16` and `structured_patch_hunk_rows_str` |
| `usize` limits | `u64` |

- Blood 0.0.19 cannot store what a generic trait method borrows, so the generic row builder is one function per text type. Upstream implements `LineToken` for only those two types.
- `diff_line_tokens`, `intern` and `build_changes` stay generic.
- `intern` hashes without a seed, where Rust's `HashMap` uses a random one.
- The two "value must end/start with" assertions in word whitespace cleanup are not repeated. A slice that breaks them traps on its length instead, when it is too short.
- Runs flagged both added and removed, which no function here produces, are laid out differently in hunks.

## Tests

All 14 upstream tests are ported. "common runs take values from new tokens" compares contents instead of pointers.

`fixtures/oracle.txt` (480 cases) and `fixtures/classes.txt` (the word tokenizer's class of every code point) are output of the upstream crate, through a driver kept outside the repository. To regenerate:

```sh
cd ~/.cache/omb/diff-oracle && cargo build --release
./target/release/diff-oracle fixtures 1 480 > <repo>/packages/diff/fixtures/oracle.txt
./target/release/diff-oracle classes > <repo>/packages/diff/fixtures/classes.txt
```

`diff-oracle bench` times the inputs of `bench.blood` in Rust; run the Blood side with `scripts/pkg bench diff --samples 5 --warmup-ms 5 --min-ms 20`.
