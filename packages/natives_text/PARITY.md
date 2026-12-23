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

## Missing

- `highlight.rs`: `highlightCode`, `supportsLanguage`, `getSupportedLanguages`. Not ported yet.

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
- JPEG decodes with Blood's `image`, whose samples differ from the Rust crate's by up to 4 of 255. A JPEG without Huffman tables decodes here and is refused upstream. PNG, GIF and WebP pixels are equal for the 62 files compared.
- PNG with 16 bits a sample loses the lower byte, where upstream rounds.
- The PNG that `decode_sixel_to_png` writes has the same pixels, but not the same compressed bytes.
- The text after `Failed to decode image: ` is not that of the Rust crate.

## Checks

`oracle/` builds upstream's own files, with the Node attributes removed, and prints what they return for generated input:

```sh
cd packages/natives_text/oracle
ln -s <checkout of oh-my-pi> upstream
cargo run --release -- text 1 200000    # also keys, sixel, vectors, bench
```

The fixtures are the start of its output for seed 1. In full, compared once: 500,000 lines of text, 160,000 key sequences, 5,500 pictures and 5,500 SIXEL strings, without a difference.

## Tests

All tests of the Rust files and of `packages/natives/test/diff.test.ts` and `packages/mnemopi/test/native-vector-parity.test.ts` are ported, except:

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

## Licences

The sine in `sixel.blood` follows Arm's optimized routines, under MIT (`LICENSE-optimized-routines`).
