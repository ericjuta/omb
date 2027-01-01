# Parity of omb_ast_rules

`ast-grep-config` 0.41.1, the crate behind `ast-grep scan` and `test` in omp 19.9.1. Its licence is `LICENSE-ast-grep`. Rules are read from YAML, checked, and compiled into a book of numbered rules, which run on the trees and patterns of `omb_ast`.

## Not here

- `combined.rs`, which runs many rules in one walk and honours comments `ast-grep-ignore`. omp does not use it: it runs rule by rule, and such comments change nothing.
- Writing rules back as YAML, and the JSON schema of rules.

## Differences

- **A rule that leads back to itself ends.** `precedes` and `follows`, or a rewriter that uses itself, can go on without end; upstream then overflows its stack and the program is gone. Here 2000 rules may be under way inside of each other, where a transformation counts as 8, and a rule that needs more cannot be used on that source: `Work.problem` says why. Three times as many still fit on the stack of any thread. A chain of 2000 utilities that only name the next one is refused as well.
- The texts that rules make for one source end at 256 MiB, for the same reason.
- **What upstream finds out only while it runs is an error here too, and no crash**: a `replace` with a wrong regular expression, a rewriter whose fix reaches out of the text it is given, and `$$$` or `$_X` as the source of a transformation. omp prints `internal error`.
- Two rewriters with one name, and a `kind` in a language whose grammar is not there, are errors of the rule file with a message. omp prints `internal error`.
- `labels` keep the order of the file. Upstream has them in a map, whose order changes from run to run.
- An error of YAML has the place of the value as keys (`rule.all[1]`) and not as line and column. `RuleError.text` gives the one line that ast-grep shows, which has neither.
- Aliases that make a small text stand for a huge one are refused with `repetition limit exceeded`, as upstream, but the limit is counted in values looked at.
- Regular expressions are those of `omb_regex_rs`, which takes the syntax of the `regex` crate.

## Tests

`rule_tests.blood` has upstream's 182 tests outside of `combined.rs`, as tables: each rule with code and what comes of it. Those that look into the crate (tokens of selectors, the `Maybe` type, writing YAML) are covered by what the rule finds or by its error. New ones are for rules without an end, also on a second thread, whose stack is smaller.

The comparison with omp is that of `omb_builtins_ast`.
