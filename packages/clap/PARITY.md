# Parity with clap 4.6.10

Ports the part of `clap_builder` that the commands of upstream's 98 utilities use, with `clap_lex` 1.1.2, `anstream`'s `strip_str` 1.0.0, `strsim::jaro` 0.11.1 and uucore's `ShortcutValueParser` 0.8.0.

## Proof

`oracle/prepare.py` builds upstream's own `omp-builtins` against a clap with a dump added, so the commands are the utilities' own.

| Fixture | What it holds | Count |
|---|---|---|
| `commands.jsonl` | every field of every command | 98 commands |
| `cases.jsonl` | arguments, width, and clap's matches (values, uses, indices, origin) or error kind and text | 2,326 cases |

Each utility has `--help` and `-h` at two widths, odd program names, and random arguments: options, typos, wrong values, invalid UTF-8, control characters. Larger runs matched too: 51,774 cases over all utilities with help at nine widths, and 48,034 more for `ast-grep`, `fd`, `watchexec`, `sd`, `cp`, `env`, `xargs` and `mktemp`.

`written_tests.blood` holds four of the commands in Blood, from `oracle/spec.py`, and runs the same cases. All 98 were tried that way once.

clap's unit tests for wrapping and suggestions are in `style_tests.blood`: 14 for wrapping, 5 of the 9 for suggestions. The other 4 test a wrapper that has no counterpart here.

## Differences

- A command is a value; there is no builder and no derive. Matches keep the checked text, not a typed value.
- A value parser that is a Rust function is a name in the command, and the caller's `ValueCheck` does the work.
- The caller passes the terminal width. clap looks at the terminal and then `COLUMNS`.
- `Command.problems` lists mistakes; clap panics on them in debug builds. An unknown id traps in both.
- Colours are never shown. Upstream prints every text with `Display`, which drops them.

## Missing

No utility uses these, so they are not here:

- Commands: `long_about`, `before_help`, `author`, aliases and flags for subcommands, external subcommands, multicall, `flatten_help`, `allow_missing_positional`, `infer_subcommands`, `ignore_errors`, `no_binary_name`, `next_line_help`.
- Arguments: `env`, `last`, `exclusive`, `allow_negative_numbers`, several value names, conditional defaults, `requires_if`, `required_if_eq_all`, hiding from one help only, `SetFalse`, `HelpShort`.
- Groups that limit or require their arguments.
- Value parsers `Falsey`, `Boolish` and `UnknownArgument`.
- `{:?}` of a default value or choice with whitespace escapes ASCII control characters only, not unprintable Unicode.
