# Parity of omb_builtins_ast

`ast-grep` and `sg` of omp 19.9.1 (`crates/builtins/src/ast_grep.rs` and `ast_grep/`), which answers as ast-grep 0.50.0 does without a terminal: `run`, `scan`, `test`, `new` and `outline`. Patterns, rewrites, outlines and the walk are those of `omb_ast`; rules and selectors are those of `omb_ast_rules`. Snapshots are written as `serde-saphyr` 2.1.1 writes them, whose licence is `LICENSE-serde-saphyr`.

## Not here

- `lsp` and `completions` are not in omp either, which only refuses them. Here an installed `ast-grep` runs them, and without one the message is omp's.
- `-i` and `--interactive` are refused as in omp, also when a program is installed: they need a terminal. So does what `new` would ask for; without `--yes` it says `The input device is not a TTY`, as omp.
- `scan --format`, `--off` and the like are not in omp's `scan`. An installed `ast-grep` runs them.
- `--custom-languages` is read and changes nothing, as in omp. Only the grammars that omb has are used.

## Differences

- **`sg GROUP -c COMMAND`, `sg GROUP` and `sg - GROUP` go to the installed `sg`**, on purpose. On Linux that is the program that runs a command under another group. omp takes `docker` in `sg docker -c 'docker ps'` for a path to search and refuses the command for its missing pattern. Here words without `-p` or `-k` whose first is `-`, or neither an option nor a subcommand, are left to it.
- For the same reason `sg` with an option or a subcommand that is not here stays here on Linux, and says what is missing. omp gives `sg --nope` to the group program, whose answer is about groups.
- **`-U` of `run` and `scan` replaces a file at once** instead of emptying and filling it, so nobody reads half of it and nothing is lost when it is stopped. Permissions stay, a link stays a link, and a read-only file is refused as in omp. In a directory that may not be written, the file itself is written, as omp does. Another hard link to the file keeps the old contents, as with `sed -i`.
- A cancelled `-U` writes nothing more after the file it is at. omp may stop in the middle of one. `scan -U` writes nothing at all until every file was scanned.
- **A rule that cannot be used ends the command** with status 1 and `Cannot apply rule ...`, before anything is written. Such rules are named in the `PARITY.md` of `omb_ast_rules`. omp ends with `internal error` for some of them, and for a rule that leads back to itself its whole shell ends.
- `test -U` does not write a snapshot that is the same already. A rule whose id would lead out of the snapshot directory, as `../../x`, is refused; omp writes there.
- **Snapshots can be read again.** omp refuses some that it wrote itself: those with a key of more than about 1000 bytes, and those with a text that begins with a tab. The files are the same.
- `scan --stdin --files-with-matches` prints `STDIN` only when there was a finding. omp always prints it.
- `new rule` in a project without any rule directory says so with status 5. omp ends with `internal error`.
- Of several `labels`, findings and snapshots list them in the order of the rule. In omp the order changes from run to run, and with it whether `test` passes.
- For an `sgconfig.yml`, a test or a snapshot that is wrong, status and message are the same, but the cause lacks the line and column, and text that is no YAML at all is described in the words of another YAML reader.
- `--kind` with `--stdin` in a language without a grammar gives status 8 and says so. omp gives `internal error` with status 1.
- A long selector such as `a b c d` remembers which nodes did not match. omp tries them again for each way through the tree, which can take forever. The matches are the same.

- Of several keys in `metadata`, `--include-metadata` lists them in the order of the file. In omp that order changes from run to run too.
- A pair of escapes such as `\ud83e\udd84` in a quoted YAML text is the one character that it stands for. omp refuses such a file.

`scan` finds code below a comment `ast-grep-ignore`, and the fixes of `scan` and `test` replace only the match itself, whatever `expandStart` and `expandEnd` say: those only count inside of rewriters. omp has both that way, unlike ast-grep.

## Tests

omp's 30 tests are here, some joined. New ones are about selectors, links and permissions, a cancelled rewrite, a search that is cancelled or loses its reader, wrong configurations, rules without an end, marks below code, texts in snapshots, ids that lead out of the snapshot directory, and what is left to installed programs.

`oracle/compare.py` runs the same command lines in omp's shell and in a program of this package, each in a tree of its own with files of 16 languages, and compares status, both outputs, and every file, mode and link left behind. 392 command lines are written by hand: usage, operands, unreadable and read-only files, links, projects, standard input, globs, and rule files, tests and snapshots that are right, wrong or odd. Others are made from a seed: searches, rewrites and outlines, and scans and tests with one to three random rules.

With seeds 1 and 2, and 2000 random searches and 2000 random scans and tests each, 8784 cases in all, every one was the same but 96, which are of the kinds named above: 35 snapshots that omp wrote and could not read, 18 with a wrong `sgconfig.yml`, 16 that omp gave to the other `sg`, 14 internal errors of omp, 8 wrong tests or snapshots, 3 names of standard input, and 2 hard links. In about a quarter of all cases omp refused the rule or the query, with the same words here.

A scan of omp's own repository (9583 files of TypeScript and Rust) with three rules gave the same 36 MB of JSON and the same 2 MB of short reports. On 8 processors it took 5.7 s and 0.22 GB for the reports, where omp took 24 s and 0.27 GB; for JSON 7.5 s and 26.5 s. omp scans one file after the other.
