# omb_utok

Counts the tokens of a text as the model's own tokenizer does, without a network.

```blood
provide { omb_utok.Tokens.WithFiles(dir) } {
    let n = omb_utok.Tokens.count(text, .O200kBase)
    let ids = omb_utok.Tokens.encode(text, .Qwen3)          // Option: some encodings only count
    let cut = omb_utok.Tokens.cut_for_jev(text, 32_000)     // cut.bytes, cut.units
}
```

Provide one layer once, around the whole program. It unpacks a vocabulary when a text first needs it and keeps it, for all tasks. `PARITY.md` has the times and sizes.

- `Tokens.WithFiles(dir)` is the one for the main program. It needs `std.sys.Fs`, and `dir` is a directory of the program's own data that may hold the files below. The directory does not have to exist.
- `Tokens.Embedded()` reads no files. It is enough for tests.

- `Encoding` lists the families of models. Claude, Gemini 4 and Jev publish no tokenizer; their counts are rebuilt from measurements. For Gemini 4 they are close, not exact.
- `Tokens.is_estimate(encoding)` says whether a file is missing, see below.
- `Tokens.count_all` adds up texts that are counted one by one.
- `MessageCounter` says what a message of a conversation costs. `MessageCounter.count` takes the JSON that sessions keep. Code that has typed messages uses `fragment`, `json` and `AssistantTally`.

A function that calls the service writes `needs { omb_utok.Tokens }`.

`NOTICE.md` says whose vocabularies these are.

## Gemma 3 and Gemini 4

The vocabularies for `.Gemma3` and `.Gemini4` are under the Gemma Terms of Use. They are not in this repository, and no program that is built from it contains them. Without them:

- counts for both come from the vocabulary of Gemma 4, for `.Gemini4` with the rules by which Google bills. `PARITY.md` has the errors: next to none for `.Gemma3`, less than 1 % on average for `.Gemini4`, more for Indian languages;
- `Tokens.is_estimate` is true for them, and `Tokens.encode` answers `None` for `.Gemma3`.

Whoever has a checkout of oh-my-pi and accepts the terms can write the two files:

```sh
python3 oracle/pack.py <oh-my-pi checkout> --gemma <dir>    # gemma3.utok, gemini4.utok
```

A file is used only if it is the very one that this command writes; `files.blood` has the SHA-256. Any other counts as missing. Files are looked for once, when they are first needed.

Some tests compare the real counts and are skipped. To run them, take their `@skip` away and name the directory in `OMB_UTOK_GEMMA`.
