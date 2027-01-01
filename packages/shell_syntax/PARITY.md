# Parity with upstream

Upstream: `crates/shell/src/bash/syntax` (bash part), `crates/shell/src/bash/pattern` (bash part) and `crates/shell/src/approval.rs`.

## Written independently

Upstream's lexer, word parser, grammar, printer, pattern matcher and file name helpers follow the sources of GNU bash, which is GPL-3. They were not ported. `lex`, `scan`, `word`, `sub`, `param`, `assign`, `grammar`, `cond`, `parser`, `input`, `quote`, `print`, `pattern`, `pattern_class` and `pattern_glob` were written from the bash manual, POSIX, upstream's golden files, suites and test modules, the trees upstream's built library returns, and the behaviour of an installed bash 5.3.15 (`bash -n`, `declare -f`, `[[ x == p ]]`, `${x#p}`).

The tree, features, JSON and approval analysis are ports of upstream's own MIT code.

## Checked against bash 5.3

- `fixtures/corpus.txt` holds over 5,000 generated scripts with bash's verdict; for part of them also `declare -f`. `oracle/corpus.py` writes it.
- Once, outside of the tests: 40,000 more generated scripts and 2,758 shell scripts installed on the host are accepted and refused alike, and 2,694 of those scripts, put in a function, print byte for byte as `declare -f` prints them.
- Patterns: 17,500 random pairs in the C and `C.UTF-8` locales, each with `[[ ]]`, the four removals and `${x/p/r}`. 188 differ in one of the six results, 48 of them in whether the whole text matches. 63 of the 188 were looked at. They are:
  - the comparison's own: it gave every form the shell's options, but bash always has `extglob` on in `[[ ]]` and does not fold case in `${x#p}` and `${x%p}`; and an empty match, whose replacement is the caller's;
  - patterns where bash contradicts its manual: groups with an empty branch or none, such as `*+()`, an unclosed group, and `!(..)` after `*`;
  - in `${x/p/r}`, a pattern that ends in a lone backslash or has an unclosed `[[.a.]`, which bash never replaces and this does.

## Where this follows bash and upstream does not

- `$` or `${` followed by a joined line, `x=` and a joined line before `(`, and `${x[}` are accepted.
- `$x\<newline>y` names `xy`.
- `b|esac)` is a `case` pattern.
- `<((a);;)` is accepted, and printed as written: bash parses its text when it runs it.
- The spans of the clauses of `for ((..))` are where they are in the source.

## Differences from bash

- `time` before an option with a letter other than `-p` is a command, as with upstream (`time -v make`). bash takes the keyword and looks for a command `-v`. In posix mode it is a command before every option.
- `${ x=(a \) y=$(b);}` is refused. bash 5.3 loses its own error there.
- A joined line in single quotes inside `"${x:-'..'}"` is dropped when printed, as it is when it runs; bash prints it.
- Groups in patterns nested more than 200 deep match nothing.
- `to_shfmt_json` gives nothing when its output would nest too deep to read, from some 600 operators in one and-or list or pipeline on; the shfmt schema nests one level for each.
- In UTF-8, 266 modifier letters that the C library calls lower case are not in `[[:lower:]]`, and the Unicode version of the tables may differ from the C library's.

## Approval: stricter than upstream

Every answer in upstream's bash tests is the same. In these cases upstream misses a command that bash runs, and this finds it, or says that its list is incomplete:

- in single quotes in arithmetic, `$(( '$(cmd)' ))`, and in subscripts that are expanded twice, `$(( a[\$(cmd)] ))`, `[[ -v 'a[$(cmd)]' ]]`, `unset 'a[$(cmd)]'`;
- in the arguments of `eval` and `trap` and in the value of an `alias`;
- in backquotes with escapes, whose text upstream cuts at the wrong place, and in backquotes or `$((..);..)` that do not parse as a whole;
- in `${x y $(cmd)}`, and in a here-document after a `)` in a comment;
- after `$\<newline>(`.

Text that is not UTF-8 gives `valid: false`; upstream's caller could not pass any.

## Not here yet

- The zsh dialect: its parser, printer and tokens, and the approval of zsh commands. Until then `analyze_approval(.., .Zsh)` gives `valid: false`, so the user is asked. Upstream's zsh tests of the parser (`zsh_parser.rs`, `zsh_features_select_the_zsh_grammar`), of zsh patterns, and the zsh halves of the approval tests go with it.
- `with_function_redirs` and the helpers that build a renamed or replaced parameter, which only the engine uses.
- Regular expressions for `=~` are `omb_shell_sys.ere_match`, with the C library's `regcomp`. Upstream's tests of its own engine (`pattern/ere/tests.rs`) are not ported here.
