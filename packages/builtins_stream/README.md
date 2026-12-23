# omb_builtins_stream

The stream editors that omb's shell runs in its own process: `sed`, `sd` and `awk`. `PARITY.md` says what differs from omp.

`<name>_utility()` gives the name and options of a utility, and `run_<name>` does the work. `omb_builtins` has the table that joins them; nobody else calls them.

```blood
omb_builtins_host.run_rewritten(omb_builtins_stream.sed_utility(), move inv, omb_builtins_stream.rewrite_sed) { move m, mut host => omb_builtins_stream.run_sed(m, mut host) }
omb_builtins_host.run_utility(omb_builtins_stream.sd_utility(), move inv) { move m, mut host => omb_builtins_stream.run_sd(m, mut host) }
omb_builtins_host.run_rewritten(omb_builtins_stream.awk_utility(), move inv, omb_builtins_stream.rewrite_awk) { move m, mut host => omb_builtins_stream.run_awk(m, mut host) }
```

`rewrite_sed` joins `-i` with a suffix that follows it and drops the empty argument of BSD's `-i ''`.

`run_sed` needs `omb_onig.Onig` for lines that are not UTF-8, and `omb_shell_sys.Sys` for the commands of `e`. It starts these with `sh` from the shell's `PATH`.

`rewrite_awk` marks where the options of `awk` end, because `awk` reads them itself. `run_awk` needs a `CommandRunner` for `system`, `print | command` and `command | getline`: the shell runs these, so its builtins work in them. It needs `std.sys.Fs` for the time zones of `strftime`.

| File | What is in it |
|---|---|
| `sed.blood` | options, and how a run is put together |
| `sed_script.blood`, `sed_compile.blood` | the text of a script, and its commands |
| `sed_program.blood` | what a compiled script consists of |
| `sed_regex.blood` | a regex of a script: `omb_fancy_regex` for text, Oniguruma for other bytes |
| `sed_input.blood`, `sed_output.blood` | records, the files of `R` and `w`, edited files |
| `sed_run.blood` | the commands at work |
| `sd.blood` | all of `sd` |
| `awk.blood` | options of `awk`, the program text, and how a run is put together |
| `awk_lexer.blood`, `awk_parser.blood`, `awk_tree.blood` | the text of a program, and its tree |
| `awk_resolve.blood`, `awk_code.blood` | which names are arrays, and the instructions the tree is turned into |
| `awk_run.blood`, `awk_functions.blood`, `awk_streams.blood` | the machine that runs them, its functions, its files and commands |
| `awk_value.blood`, `awk_decimal.blood`, `awk_case.blood`, `awk_random.blood` | values, `printf`, all digits of a number, letters, `rand` |
| `awk_records.blood`, `awk_regex.blood` | how input is cut into records; regexes, leftmost and longest |
| `scratch_tests.blood` | how the tests call a utility |
| `replay_tests.blood`, `fixtures/` | calls that omp's code answered |
| `oracle/` | how the fixtures are made; `prepare.py` says how to run it |

## Good to know

- `sed` reads pipes line by line and files whole. Under `-u` it never reads ahead further than the next line, so that a program can answer line by line.
- `sed -i` writes a new file beside the old one and renames it at the end of the input. After an error the old file is as it was. `sd` uses `replace_file` of the host.
- Blocks of a script are kept on a list and not on the stack: 100,000 may be nested.
- A program of `awk` is run from a list of instructions, so calls of functions do not use the stack. The parser does; it refuses programs nested deeper than `AWK_NESTING`.
- `print | command` runs the command when it is closed or at the end, with all that was printed, as in omp.
- `OMB_STREAM_FIXTURES=<directory>` replays other recordings than those in `fixtures/`.
