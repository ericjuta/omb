# omb_onig

Oniguruma 6.9.10 for omb: regular expressions with look-around, backreferences and several syntaxes. It has what omp calls through the `onig` crate: syntax highlighting (`syntect`), jq's regex functions, `find -regex` and its globs, and `sed` on text that is not UTF-8. `PARITY.md` lists what differs.

```blood
fn first_repeat(text: str) -> Option<omb_onig.Span> needs { omb_onig.Onig } fails { omb_onig.Error } {
    let regex = omb_onig.Regex.compile("(\\w)\\1", 0, .Oniguruma)?
    defer regex.release()
    let found = omb_onig.Region.new()
    if regex.search(text, 0, text.len(), 0, mut found)? is .None { return .None }
    found.pos(0)
}
```

- A `Regex` ends in `release`. Any number of tasks may search with one at once, each with its own `Region`, which is plain memory and can be reused for any pattern.
- `Regex.compile` is for UTF-8 patterns and text, `Regex.compile_bytes(.., .Ascii)` with `search_bytes` for any bytes.
- A search takes the range in which a match may start. Look-around still sees the whole text.
- Each `Syntax` brings its own options; others are added with a sum of `IGNORECASE` and so on.
- A failed search, for example past the retry limit, is an `Error`, not "nothing found".

A package that provides `omb_onig.Onig` needs:

```blood
deps: [Dep { name: "omb_onig", allow_ffi: true }]
ffi: Ffi {}
```

`ffi` is only needed where the package itself writes `provide { omb_onig.Onig }`.

## The Oniguruma source

`oniguruma-6.9.10/` holds the files the build compiles or includes, unmodified, with the library's licence (`COPYING`, two-clause BSD). `config.h`, the defines and the list of files are those of `onig_sys`'s build script for 64-bit Linux. The limits are the library's defaults, as in omp:

| Limit | Value | Error |
|---|---|---|
| retries for one start of a match | 10,000,000 | -17 `retry-limit-in-match over` |
| retries for a whole search | none | |
| size of the backtracking stack | none | |
| nesting of a pattern | 4,096 | -16 `parse depth limit over` |
