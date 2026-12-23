# omb_utok parity

Upstream `crates/natives/src/utok` and `src/tokens` 19.8.11, with their vocabularies, without the Node bindings.

| Upstream | Here |
|---|---|
| `countTokens(text, encoding)` | `Tokens.count` |
| `countTokens(texts, encoding)` | `Tokens.count_all` |
| `Encoding::encode` (Rust only) | `Tokens.encode`, `None` where `Encoding.has_ids` is false |
| the cut for a budget of Jev tokens | `Tokens.cut_for_jev`: `Cut { bytes, units }` |
| `MessageCounter` and its callbacks | `MessageCounter` and the trait `Prices` |
| a turn counted block by block | `AssistantTally`, for callers with typed messages |
| lazy statics | the layers `Tokens.WithFiles(dir)` and `Tokens.Embedded()` |
| no counterpart | `Tokens.is_estimate` |

## Compared with upstream's code

`oracle/` builds upstream's own Rust files as an addon and records its answers.

For Gemma 3 and Gemini 4 the following holds with their files; see the next section.

- 102,400 random texts in all 17 encodings: counts, token numbers where there are any, and three Jev budgets for each text. All agree. The usual test takes 512 of them; `OMB_UTOK_ALL=1` takes the rest.
- 455 files of upstream's checkout, the same way. All agree. This test is skipped unless its `@skip` is taken away, because it needs the checkout.
- 1,496 messages under four counters. All agree.
- `oracle/pack.py` reads every packed vocabulary back and compares it with upstream's file.

## Gemma 3 and Gemini 4 without their files

Their vocabularies are under the Gemma Terms of Use and not in the repository; `README.md` says how to add them. Without them, both are counted with Gemma 4's vocabulary, which is under the Apache License, and Gemini 4 with the rules for white space, CR LF, `▁` and capitals as well. The errors against the real vocabularies, in tokens:

| | Texts | Sum | Mean | 95th percentile | Largest | Largest under 50 tokens |
|---|---|---|---|---|---|---|
| Gemma 3, even | 257 | 0.00 % | 0.00 % | 0.00 % | 0.7 % | 0 tokens |
| Gemma 3, odd | 257 | 0.00 % | 0.00 % | 0.00 % | 0.0 % | 0 tokens |
| Gemini 4, even | 257 | -0.09 % | 0.92 % | 3.03 % | 25.0 % | 6 tokens |
| Gemini 4, odd | 257 | -0.03 % | 0.75 % | 3.61 % | 17.6 % | 7 tokens |
| Gemini 4, the 455 files alone | 455 | -0.05 % | 0.30 % | 1.09 % | 3.6 % | 0 tokens |
| Gemini 4, the 41 languages alone | 41 | -2.77 % | 5.76 % | 17.65 % | 22.0 % | 7 tokens |
| Gemma 3, random | 2,048 | +1.31 % | 3.71 % | 14.29 % | 600 % | 116 tokens |
| Gemini 4, random | 2,048 | -1.42 % | 5.04 % | 18.18 % | 267 % | 96 tokens |

The even and odd texts are the 455 files of upstream's checkout, mostly code in English, then `corpus.json` and `gemini4-language-tax.json`, numbered in this order. Percentages leave out texts whose real count is 0; the estimate is 0 for these too.

- For Gemma 3, 509 of the 514 texts are exact. Worst are texts full of HTML tags or of the names of special tokens, such as `<start_of_turn>`: many of these are one token in Gemma 3 and several in Gemma 4, and the names of Gemma 4 the other way round. Nearly all errors in the random texts are such names.
- For Gemini 4, Indian languages are worst: eight of the nine are 9 to 22 % too low. The largest error in percent is one short text of joined emoji, 25 % too high. English and code are close.
- Against what Google billed for the 41 languages, the estimate is off by 6.7 % (140 of 2,083 tokens, 19 % at worst), upstream's vocabulary by 2.2 %.
- There is no factor. Fitted to the even texts it is 1.000 for Gemma 3 and 1.001 for Gemini 4, which changes nothing. One for Indian scripts alone, fitted to the even texts, made the odd ones worse.
- The other free vocabularies are much further off, also with a factor fitted to the even texts. The mean error of the odd texts is 5.0 % with `o200k_base`, 5.4 % with Llama 4 and 4.5 % with Qwen 3 for Gemma 3, and 5.0 %, 5.1 % and 4.3 % for Gemini 4.

## Differences

- Text is UTF-8. Counts are the same. A cut also says its length in UTF-16 units, which upstream answers. A lone surrogate cannot exist in a `str`, so none is counted.
- `count_all` works on the calling task. Upstream uses a thread pool from 16 texts on.
- The memo of merged pieces belongs to a buffer that a task borrows for one text. Up to 16 buffers are kept. Upstream has one memo for each thread.
- `MessageCounter` limits the texts it remembers by bytes, upstream by UTF-16 units. That changes when a text is counted again, not its count.
- Arguments of tool calls are counted as `JSON.stringify` prints them, provided that `omb_wire` read or normalized the value. Upstream's hook for values that JavaScript has to print itself (`toJSON`, getters) has no counterpart.
- A message with fields of the wrong type counts 0 for them where upstream throws. An assistant message without a `ReplayPlan` fails with `MissingPlan` in both.
- Upstream embeds its vocabularies compressed with zstd. Here they are Blood constants of packed text, 7.9 MB, some of them stored as changes to another one, without Gemma 3 and Gemini 4.

## Tests

Of upstream's 60 Rust tests 50 are ported, some of them together in one test, and the 3 tests of `native.test.ts` that count tokens.

Not ported:

- 7 tests that UTF-16 and UTF-32 input give the counts of UTF-8: there is one kind of text here.
- `o200k_differential` and `cl100k_differential` compare with the crate `tiktoken-rs`. The comparison with upstream's code replaces them.
- `class_pin_tracks_xutf_ucd_generation` guards a version number in upstream's manifest. `classes_match_reference_regex_on_every_scalar` is ported and checks the classes themselves.
- From `native.test.ts`, the parts about lone surrogates, N-API terminators and values with `toJSON`.

## Times

The 455 files, 5.6 MB, on one task; the best of three rounds, `--release`. The host was busy with other work (load 30 to 55 on 8 cores), so a difference of less than about two times says little. "First use" unpacks the vocabulary, in the order of the table: memory that an earlier one freed is used again. The rows for Gemma and Gemini 4 were measured later, in a run in which `o200k_base` got 10.3 MB/s, so their speed here is too low. Without their files Gemma 3 and Gemini 4 use the vocabulary of Gemma 4.

| Encoding | First use here | MB/s here | First use upstream | MB/s upstream |
|---|---|---|---|---|
| o200k_base | 80 ms, 11 MB | 35.5 | 44 ms, 7 MB | 45.0 |
| cl100k_base | 233 ms, 5 MB | 25.1 | 88 ms, 5 MB | 11.3 |
| Claude 3 | 26 ms, 3 MB | 12.3 | 142 ms, 3 MB | 14.5 |
| Claude 5 Sonnet | with Claude 4.7: 1 ms | 17.3 | with Claude 4.7: 2 ms | 16.1 |
| Qwen 3 | 22 ms, 6 MB | 31.1 | 136 ms, 16 MB | 23.7 |
| DeepSeek V3 | 18 ms, 7 MB | 25.5 | 206 ms, 6 MB | 31.5 |
| Kimi K2 | 18 ms, 4 MB | 33.2 | 228 ms, 6 MB | 49.6 |
| GLM 5 | 17 ms, 4 MB | 30.7 | 23 ms, 6 MB | 42.0 |
| Qwen 2 | 11 ms, 3 MB | 31.7 | 69 ms, 6 MB | 37.5 |
| MiniMax | 25 ms, 7 MB | 31.2 | 74 ms, 6 MB | 42.9 |
| Llama 4 | 68 ms, 10 MB | 25.2 | 154 ms, 8 MB | 54.6 |
| Gemma 3, from its file | 33 ms, 9 MB | 2.7 | 426 ms, 19 MB | 4.8 |
| Gemma 4 | 25 ms, 11 MB | 4.4 | 1687 ms, 131 MB | 2.1 |
| Gemini 4, from its file | 18 ms, 7 MB | 5.5 | 626 ms, 1 MB | 2.7 |
| Jev | 31 ms, 14 MB | 19.0 | 188 ms, 1 MB | 27.7 |

With all of them unpacked the test process held 109 MB, 5.6 MB of it the files; that was before Gemma 4 was stored whole.

## Licences

`NOTICE.md` lists the source and the licence of each vocabulary. Upstream states none for several; they are from the publishers' pages. No data under the Gemma Terms of Use is in the repository.
