# omb_xutf parity

`xutf` 2.4.1, the version upstream's `Cargo.lock` pins: how wide text is in a terminal, where its characters begin and end, and what to do with broken UTF-8. Every function here reads UTF-8, the only encoding upstream uses.

Offsets are absolute byte offsets, and `b: [u8]` also takes a `str`. Nothing allocates except `nfc` and the lossy text a caller asks for.

| Crate | Here |
|---|---|
| `width_char`, `width_str`, `width::<Utf8>` | `width_char`, `width_str`, `width_bytes` |
| `width_ansi_str`, `width_ansi::<Utf8>` | `width_ansi_str`, `width_ansi_bytes` |
| `graphemes_str`, `grapheme_indices_str`, `graphemes::<Utf8>` | `graphemes` for text, `next_cluster` for bytes; both also give the cells |
| `truncate_measured_str`, `truncate_str` | `truncate_measured_str`, `truncate_bytes` |
| `plain_prefix` | `plain_prefix` |
| `lines_str(text, LineEnds::Lf)` and `.count()` | `lines`, `count_lines` |
| `transcoded_len::<Utf8, Utf16>` | `utf16_len` |
| `transcoded_len::<Utf8, Utf32>` | `std.text.char_count` |
| `unit_offset::<u16>`, `unit_offset::<u32>` | `utf16_offset`, `char_offset` |
| `decode`, `valid_prefix` | `decode`, `valid_prefix`; both give byte counts |
| `DecodeError::Incomplete`, `Incomplete::try_complete` | `Incomplete`, `Incomplete.try_complete` |
| `BufReadDecoder` and hand-written loops over `decode` | `Incomplete.push_lossy`, `Incomplete.finish_lossy`, or a loop over `decode` where malformed bytes matter |
| `Utf8Decoder`, `Utf8Step` | the same names |
| `to_nfc`, `into_nfc` | `nfc` |
| `is_nfc`, `is_nfc_codepoints`, `canonical_combining_class` | the same names |
| `general_category`, `script(c) == Script::Han` | `general_category`, `general_category_group`, `is_letter`, `is_han` |
| `rfind_ignore_ascii_case_str` | `rfind_ignore_ascii_case` |
| `find_ignore_ascii_case` | `std.text.find_fold_from`, which folds ASCII only |
| `find`, `rfind`, `find_iter` | `std.bytes.find`, `std.bytes.rfind` |
| `UnitSet` | `std.bytes.ByteSet` |

## Versions

Widths, clusters and normalization follow Unicode 17, categories and scripts Unicode 16: the crate mixes them the same way. `omb_idna.nfc` follows Unicode 18, as Bun 1.5 does, so the two differ on characters added since; use it for JavaScript's `normalize`.

`tables.blood` is written by `gen_tables.py` from the crate's own data.

## Checks

`oracle/` is a small program linked with the crate. It records what the tests compare:

- `fixtures/code_points.txt`: every code point, alone and in 14 contexts for cells and clusters, its category and Han, and its combining class and form C in 7 contexts, as one hash per 4,096.
- `fixtures/texts.txt`: 400 random texts of escapes, emoji sequences, marks, Hangul, controls and broken UTF-8 with every answer written out; `fixtures/soup.txt` has the hashes of 32,000 more.
- `fixtures/grapheme_break_test.txt`: Unicode's own test file, version 17.

## Tests

The crate's tests for these functions are ported under their own names. Left out: the parts that compare UTF-16 and UTF-32 with UTF-8, backward iteration, and the tests of functions listed below.

## Not included

No omp code uses these:

- UTF-16 and UTF-32 text, byte orders, transcoding, `encode`, `compare` and `read`.
- `wrap`, `strip`, `skip_columns`, `width_within`, `visible_width`.
- NFD, NFKC and NFKD. `omb_idna` has them for Unicode 18.
- Scripts other than Han.
- `LossyDecoder`, and `Cluster` for building one character at a time, backward iteration, `is_control`, `simple_width`, `wide_run`, `valid_text_prefix`.

## Speed

`blood bench packages/xutf` and `oracle/ bench` time the same lines. On a busy 8-core host, best runs: 90 columns of ASCII 13 ns against 7, mixed CJK 227 ns against 140, coloured text 69 ns against 56, splitting ASCII 115 ns against 194.

## Licences

The crate is under MIT (`LICENSE-xutf`). Unicode data is under the Unicode License v3 (`LICENSE-UNICODE`).
