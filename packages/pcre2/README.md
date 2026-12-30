# omb_pcre2

PCRE2 10.50 for omb: Perl-compatible patterns with look-around and backreferences. It finds what omp's own wrapper (`crates/xfs/src/grep/pcre.rs`) finds, with the same error text. `PARITY.md` lists what differs.

Use `omb_regex_rs` for everything else: it cannot be made slow by a pattern, and this can.

```blood
fn first_repeat(text: str) -> Option<omb_pcre2.Match> needs { omb_pcre2.Pcre2 } fails { omb_pcre2.Error } {
    let m = omb_pcre2.RegexMatcher.new("(\\w+) \\1", omb_pcre2.MatcherOptions { ucp: true, jit: true })?
    defer m.release()
    let data = m.match_data()
    defer data.release()
    m.find_at(text, 0, mut data)?
}
```

- `RegexMatcher` is upstream's matcher: `new` for one pattern, `any_of` for several, `MatcherOptions` for the builder's settings.
- `Code` is the layer below: a pattern in bytes with PCRE2's own options.
- After a match, `data.get(i)` gives group `i`.
- Tasks may share a matcher, each with its own `MatchData`. Both must be released, and the compiler checks that.
- `jit: true` uses machine code when it can and falls back when it cannot. `is_jit` tells which.
- A search that passes the match limit fails with `ERROR_MATCHLIMIT`; the matcher stays usable.
- A haystack may lie anywhere, also right before memory that cannot be read. Machine code reads one byte too many after a broken UTF-8 character, so `shim.c` does without it when that byte could be on another page.

Use it from another package:

```blood
deps: [Dep { name: "omb_pcre2", allow_ffi: true }]
ffi: Ffi {}
```

`ffi` is only needed where the package itself writes `provide { omb_pcre2.Pcre2 }`, as its tests do.

## The PCRE2 source

`pcre2-10.50/` holds the files for Linux x86-64 and macOS arm64, unmodified, with PCRE2's licence (`LICENCE.md`, three-clause BSD) and sljit's (`deps/sljit/LICENSE`, two-clause BSD).

omp builds 10.46, the copy in the crate `pcre2-sys` 0.2.10. omb does not, because 10.46 has known memory errors that a pattern can trigger, one of them a write past the stack frame of machine code (GHSA-46fg-xrp3-pq67). **Whenever this version is reviewed, read <https://github.com/PCRE2Project/pcre2/security/advisories> first.**

| | |
|---|---|
| Downloaded | <https://github.com/PCRE2Project/pcre2/releases/download/pcre2-10.50/pcre2-10.50.tar.gz> |
| SHA-256 | `6b82c13aec938cc8187e31d067277160ebd2262524c3ecd2dbf392511d623e4d`, as GitHub publishes it |
| Signature | good, by Nicholas Wilson's key `A95536204A3BB489715231282A98E77EB6F24CA8`, which PCRE2's `SECURITY.md` names and Philip Hazel's key `45F68D54BBE23FB3039B46E59766E084FB0F43D8` has signed |

Three files have the names the build wants: `src/pcre2_chartables.c` is the release's `pcre2_chartables.c.dist`, and `include/config.h` and `include/pcre2.h` are `src/config.h.generic` and `src/pcre2.h.generic`.

On Linux `jit_compile.c` includes `src/pcre2_jit_compile.c`, and `cpu_shim.c` asks the processor what it can do in place of sljit's inline assembly. Blood compiles a file with inline assembly anew for every program that it links, and the large one takes 6 to 8 s. The machine code of its other 140 functions is the same.

Left out because nothing here calls them: the files for converting patterns, DFA matching, iterating, making tables, serialising, substituting and substrings, and sljit for other processors.

The defines are those of `pcre2-sys`'s build script, all with the value 1 except the first: `PCRE2_CODE_UNIT_WIDTH=8`, `HAVE_STDLIB_H`, `HAVE_MEMMOVE`, `HAVE_CONFIG_H`, `PCRE2_STATIC`, `STDC_HEADERS`, `SUPPORT_PCRE2_8`, `SUPPORT_UNICODE`, `SUPPORT_JIT`. The limits are PCRE2's defaults, the same as in omp:

| Setting | Value |
|---|---|
| `MATCH_LIMIT`, `MATCH_LIMIT_DEPTH` | 10,000,000 |
| `HEAP_LIMIT` | 20,000,000 KiB |
| `PARENS_NEST_LIMIT` | 250 |
| `LINK_SIZE` | 2 |
| `NEWLINE_DEFAULT` | LF |

Set `SOURCE_DATE_EPOCH` to any number when building, as `scripts/pkg` does, so that Blood compiles the C once and not on every run.
