# omb_predict parity

Ports upstream `crates/predict` (`omp-predict`) at 19.8.11, and `TextPredictor` from `crates/natives/src/predict.rs`: the `ngram` engine, the `smollm` engine with its CPU decoder, GGUF reader and tokenizer, and the prose gates.

Nothing is missing on Linux. Upstream has 34 tests. 31 are ported under their own names; three cover macOS only and are dropped: `single_letter_prefixes_get_no_completion` (AppKit), `metal_session_rows_match_fresh_scoring` and `metal_matches_the_cpu_decoder_through_cache_growth_and_trims` (Metal). 29 tests are ours.

Skipped as macOS code: the `apple` engine and the Metal decoder. `apple` as a method, and a Metal device, are refused with an error, as upstream refuses them on Linux.

## Differences

- **Shared handle.** Upstream gives each engine a thread and a queue, to keep JavaScript's thread free. `TextPredictor` here is a lock: a call runs on the caller's task, one at a time. Load errors still come back from every call, and `close` returns once the engine is freed.
- **Decoder threads.** Upstream splits each step evenly and spins at a barrier; here the workers take parts as they come free, so a busy host does not stall a pass. The log-sum-exp is always taken in eight parts, as upstream does on eight or more cores. On fewer cores upstream's last bits vary with the core count.
- **Confidence of `smollm`.** The decoder's log-probabilities have upstream's bits. The search then sums them with `std`'s `exp`, `ln` and `expm1`, which round otherwise than glibc's, so a confidence can differ in its last bits (at most 1.2e-6 of its value in the comparison below).
- **Hostile files.** Counts and lengths in model files and snapshots are checked before anything is reserved, where upstream reserves first. Token ids stop at 16 million and a snapshot's payload at 1 GiB. The rotary tables grow with use instead of being built for `max_position_embeddings`.
- **Diagnostics.** The engines' heap size report is left out; omp does not read it.
- **Search.** `complete_nbest` over a `Rows` trait is a `Search` that is asked for the next path and handed its row, because a trait method in Blood 0.0.19 cannot declare effects.
- **Spelling.** `Engine.knows`, `guesses` and `learned` are ours: omp asks macOS for spelling, omb the words of the web prior and its word list (`ngram/spelling.blood`).
- **Web prior.** Blood 0.0.19 cannot embed a file, so `ngram/web_data.blood` holds upstream's `web-prior.bin.zst` in Base64. A test checks its SHA-256.

## Checks against upstream

The Rust crate, built from the upstream sources with `-Ctarget-cpu=x86-64-v2`, answers the same inputs:

| Part | Compared | Differences |
|---|---|---|
| `prose` | 25,000 texts: masking, words, fraction and gates | 0 |
| `ngram` | 50,519 answers of generated sessions with saves and restores, confidence to the bit | 0 |
| `ngram.snapshot` | written by each side and read by the other, 2,000 answers | 0 |
| `smollm/tokenizer` | 20,000 texts, ids and offsets | 0 |
| `smollm/cpu` | log-probabilities of small random models and of one in the shape of SmolLM2-135M, after up to 600 tokens and single steps, to the bit | 0 |
| `smollm/expf` | every `f32` of either sign from 2^-30 to 128 against glibc | 0 |
| `smollm` | 717 answers of generated sessions | 0 other words, 1 other confidence |
| `memory.json` | written after the same prompts | 0 |

The models were random weights: no trained model was downloaded, so the real SmolLM2 weights have not been run.

`fixtures/` was recorded with that Rust build: the inputs are generated, the weights random.

Speed, on a busy 8-core host with the SmolLM2-135M shape: a single-token step takes 24.7 and 25.5 ms on one thread (upstream 25.8 and 23.3 ms), and 5.4 to 7.2 ms on eight (upstream 4.8 to 9.4 ms).

## Data and licences

- `smollm/expf.blood`: from Arm Optimized Routines, MIT (`LICENSE-optimized-routines-MIT`).
- `ngram/web_data.blood`: upstream's artifact, built from Peter Norvig's `count_1w` and `count_2w` word lists and a system word list. Upstream ships it without a licence notice; `NOTICE-word-list` says where it comes from.
