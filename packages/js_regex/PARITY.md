# omb_js_regex parity

JavaScript's `RegExp` for all of omb: both the native engine upstream calls directly and the linear-time one in `packages/utils/src/regex` (19.8.11). Every fixture was recorded with Bun 1.5.0.

Its own parser, a backtracker that remembers failures, and lazily built automata. Blood's `regex` package only supplies the Unicode 16.0 character tables: its linear engine has no lookbehind, back-references or JavaScript capture rules, prefers the longest match, and works on whole characters, while its PCRE engine gives up when its budget runs out.

## API

| JavaScript | omb_js_regex |
|---|---|
| `new RegExp(source, flags)` | `RegExp.new(source, flags)`, which fails with `SyntaxError { message }` in Bun's words |
| `test`, `exec` | `test`, `exec`, `exec_at(text, from)` |
| `lastIndex` with `g` or `y` | `search(text)`, a cursor with `next()` and a `last_index` to set |
| `matchAll`, `replace`, `split` | `match_all`, `replace`, `replace_with`, `split`, `split_at_most` |
| `match.index`, `indices`, `groups` | `start`, `end`, `group(i)`, `named(m, name)` |
| `source`, `flags`, `RegExp.escape` | `source_text()`, `flags.text()`, `escape` |
| `LinearRegExp.stream`, `streamsExactly`, `countCapturingGroups` | `stream`, `streams_exactly`, `count_capturing_groups` |

- Offsets are bytes. `Match.in_units(text)`, or `Search.units(m)` along a scan, gives UTF-16 units; `unit_offset` and `byte_offset` convert one.
- A pattern without `u` or `v` can match half of a character beyond U+FFFF, as in JavaScript. That offset is two bytes into the character, and the half reads as U+FFFD, which is what JavaScript writes to a file.
- `exec` and `test` never depend on earlier calls. `cache()` with `test_with` and `exec_with` reuses working memory across texts.
- The flag `d` changes nothing: spans are always there.
- `split` gives an empty string for a group that took no part, where JavaScript gives `undefined`.

## Differences from Bun

- Groups or classes nested more than 1,000 deep fail with "too many nested disjunctions". Bun takes 20,000.
- A pattern whose counted groups come to more than 1,048,576 instructions fails with "regular expression too large". A counted single character, class or fixed block has no limit.
- Bun 1.5.0 reports Unicode 18.0 in `process.versions`, but its `RegExp` still has the 17.0 properties and emoji. This package follows the `RegExp`.
- `stream()` exists for some large `u` patterns where upstream has none, because upstream spells out UTF-16 pairs.

Known to differ in nothing else: 210,000 random and 22,000 enumerated patterns gave the same error text or none, and 15,800 random patterns the same matches, captures and streamed answers.

## Tests

| Upstream file | Tests | Ported | Dropped |
|---|---|---|---|
| `linear-regexp.test.ts` | 21 | 20 | "refuses native search when retries could rescan an unbounded span" tests the choice to hand a pattern to the native engine |
| `regex-jit.test.ts` | 6 | 3 | three that read the state of a generated WebAssembly kernel |
| `regex-jit-skip.test.ts` | 3 | 0 | the same; "a long self-loop stops at the first symbol that leaves it" checks what they protect |
| `regex-literal-test.test.ts` | 2 | 2 | in `packages/utils/literal_test_tests.blood`, without two half surrogate pairs that no `str` can hold |

"coerces lastIndex and the input" is ported without the coercions, which Blood's types rule out.

Not ported: `jit.ts`, `scanner.ts` and `scanner-prefix.ts` generate code for the JavaScript engine, `native-exec.ts` picks patterns for the native one, and `greedy.ts` and `literal-alternatives.ts` are shortcuts for work the automata do here.

`fixtures/record.ts` writes every fixture. After a Bun upgrade:

```sh
scripts/offline bun packages/js_regex/fixtures/record.ts <oh-my-pi checkout> <scratch>
```

`unicode_tables.blood` was generated from the same Bun by a script that is not kept; "every property has the characters Bun gives it" fails when it is out of date.

The case pairs and emoji sequences come from the Unicode Character Database, under `LICENSE-UNICODE`.

## Speed

Upstream's benchmark patterns, release build on the loaded 8-core host, milliseconds for the whole text:

| Case | Bun native | here |
|---|---|---|
| email, no match, 1 MB | 5.0 | 6.6 |
| email, 20,000 matches in 2.6 MB | 11.6 | 76 |
| lookaround boundaries, 20,000 matches | 2.6 | 17 |
| repeated word, 1 MB | 6.9 | 33 |
| lookbehind, 1 MB | 3.3 | 11 |
| 2,500 literals | 0.2 | 1.5 |
| three captures a line, 20,000 lines | 2.3 | 6.8 |
| `a{20000,30000}$` on 22,000 characters | 32 | 0.07 |
| ambiguous rule, 9 lines | 55 | 0.01 |
| ambiguous rule, 5,000 and 50,000 lines | does not finish | 0.3 and 2.2 |

Compiling a pattern takes 10 to 80 microseconds, about a millisecond with thousands of alternatives or `\p{RGI_Emoji}`.
