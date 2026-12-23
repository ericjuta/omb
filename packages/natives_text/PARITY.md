# omb_natives_text parity

The text half of upstream `crates/natives` 19.8.11 without its Node bindings. Every function works on the calling task; a caller that wants a worker forks one, so upstream's `...Async` variants have no counterpart.

| Upstream | Here |
|---|---|
| `visibleWidth`, `wrapTextWithAnsi`, `truncateToWidth`, `sliceWithWidth`, `extractSegments` | `visible_width`, `wrap_text_with_ansi`, `truncate_to_width`, `slice_with_width`, `extract_segments` |
| `setHangulCompatJamoWidthOverride` | the `jamo` field of `Cells`, which each of these takes |
| `parseKey`, `matchesKey`, `matchesKittySequence`, `matchesLegacySequence`, `parseKittySequence` | `parse_key`, `matches_key`, `matches_kitty_sequence`, `matches_legacy_sequence`, `parse_kitty_sequence` |
| `LineMatcher` | `LineMatcher`, with a `LineCache` that calls reuse |
| `diffLines`, `diffWords`, `structuredPatchHunks` | `omb_diff.diff_lines_u16`, `diff_words_u16`, `structured_patch_hunks_u16` |
| `diffLineRuns`, `diffLineRunsWithin`, `DiffStream` | `diff_line_runs`, `diff_line_runs_within`, `DiffStream` |
| `cosineSimilarityPairs`, `vectorIndexTopK`, `mmrRerankIndices` | `cosine_similarity_pairs`, `vector_index_top_k`, `mmr_rerank_indices` |
| `encodeSixel`, `decodeSixelToPng` | `encode_sixel`, `decode_sixel_to_png` |
| `highlightCode`, `supportsLanguage`, `getSupportedLanguages`, `warmHighlighter` | `Highlighter.highlight_code`, `supports_language`, `supported_languages`, `warm` |
| `HighlightStream` | `HighlightStream` |

## Not needed

- `altgr.rs` asks Windows for the state of AltGr and always answers `null` elsewhere.

## Differences

Terminal text:

- Text is UTF-8 and offsets are bytes. `parse_key` and the others for keys take bytes.
- A lone surrogate, which JavaScript can put into a string, does not exist here. Upstream passes it through and counts it as U+FFFD.
- `truncate_to_width` returns `.None` where upstream returns the string it was given.
- `Cells` replaces a process-wide setting. Its default is upstream's on Linux.

`DiffStream`:

- `open_file` returns when the file is read. `cancel` takes a `CancelSource`; a timeout is a cancelled source.
- A stream must be closed.

SIXEL:

- A picture with more than 256 colors gets a palette by median cut. Upstream sorts there with Rust's unstable sorts, whose order for equal keys is unspecified and changes between toolchains; here equal keys keep their order. The palette and so the bytes of such pictures, which includes every photo, differ from upstream's, and no more. The oracle compares with upstream's code after changing only those two sorts.
- JPEG decodes with Blood's `image`, whose samples differ from the Rust crate's by up to 4 of 255. A JPEG without Huffman tables decodes here and is refused upstream. PNG, GIF and WebP pixels are equal for the 51 files compared.
- PNG with 16 bits a sample loses the lower byte, where upstream rounds.
- The PNG that `decode_sixel_to_png` writes has the same pixels, but not the same compressed bytes.
- The text after `Failed to decode image: ` is not that of the Rust crate.

Highlighting:

- A program keeps a `Highlighter`, which holds the grammars and the compiled patterns, where upstream has them in process-wide statics. Any number of tasks use one at once. It needs `omb_onig.Onig`.
- The grammars are the tables in `syntax_data.blood`, made by `oracle/` from the syntax set that upstream's build makes: bat's 228 and upstream's 22. Scopes are already replaced by the numbers of their colors, with upstream's own function, and includes are followed. A new upstream version needs the file written again, no change of code.
- A pattern that Oniguruma refuses matches nothing. Upstream panics. Only a pattern with what an earlier match captured filled in can be refused; all others compile.
- `HighlightStream` takes the highlighter and the colors with every call, and `preview` borrows the stream for writing, though it leaves it as it was.
- A color can have any length. Upstream refuses one of more than 47 bytes.

## Checks

`oracle/` builds upstream's own files, with the Node attributes removed, and prints what they return for generated input:

```sh
cd packages/natives_text/oracle
ln -s <checkout of oh-my-pi> upstream
cargo run --release -- text 1 200000           # also keys, sixel, highlight, vectors, bench
cargo run --release -- syntax ../syntax_data.blood
cargo run --release -- licences > ../LICENSE-syntaxes
```

The fixtures are the start of its output for seed 1. In full, compared once and without a difference: 500,000 lines of text, 160,000 key sequences, 5,500 pictures, 5,500 SIXEL strings, and 2,019 highlighted texts: 843 source files with 196 different extensions and 1,176 mixtures of their lines, at least 4 for each of the 239 languages.

## Tests

All tests of the Rust files and of `packages/natives/test/diff.test.ts` and `packages/mnemopi/test/native-vector-parity.test.ts` are ported, except:

- `generated_syntax_set_preserves_*`, which compare upstream's generated set with its source: here every text of `fixtures/highlight.tsv` compares with upstream;
- the word diff tests of `diff.test.ts`, which belong to `omb_diff`;
- the tests of `mmrRerank`, the TypeScript function around the native one, which belong to `mnemopi`;
- `test_ascii_fast_path`, which tests a function that it defines itself.

## Speed

`blood bench packages/natives_text` against `oracle bench`, in ns for each call on a busy host:

| | Blood, median | Rust, best |
|---|---|---|
| width of a coloured line | 185 | 246 |
| width of 1 kB of ASCII | 204 | 1,280 |
| width of 1 kB of mixed text | 3,830 | 5,967 |
| wrap a coloured line | 2,155 | 3,585 |
| wrap 1 kB of ASCII | 17,425 | 30,946 |
| wrap 1 kB of mixed text | 33,072 | 33,201 |
| truncate a coloured line | 477 | 376 |
| truncate mixed text | 1,522 | 6,335 |
| slice a coloured line | 408 | 408 |
| extract segments | 600 | 542 |
| parse 5 keys | 154 | 132 |
| highlight 27 lines of TypeScript | 3,545,000 | 3,602,000 |
| highlight 11 lines of Rust | 505,000 | 651,000 |
| highlight 12 lines of Markdown | 269,000 | 324,000 |

The highlighting times are best runs of both, with all patterns compiled, on a host under load. `Highlighter.new` takes 9 ms and `warm` 85 ms.

## Licences

- `syntax.blood` follows syntect 5.3.0, under MIT (`LICENSE-syntect`).
- `syntax_data.blood` comes from many grammars under MIT, BSD, Apache-2.0 and similar licences (`LICENSE-syntaxes`).
- The sine in `sixel.blood` follows Arm's optimized routines, under MIT (`LICENSE-optimized-routines`).
