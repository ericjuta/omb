# omb_builtins_stream

The stream editors that omb's shell runs in its own process: `sed` and `sd`. `PARITY.md` says what differs from omp.

`<name>_utility()` gives the name and options of a utility, and `run_<name>` does the work. `omb_builtins` has the table that joins them; nobody else calls them.

```blood
omb_builtins_host.run_rewritten(omb_builtins_stream.sed_utility(), move inv, omb_builtins_stream.rewrite_sed) { move m, mut host => omb_builtins_stream.run_sed(m, mut host) }
omb_builtins_host.run_utility(omb_builtins_stream.sd_utility(), move inv) { move m, mut host => omb_builtins_stream.run_sd(m, mut host) }
```

`rewrite_sed` joins `-i` with a suffix that follows it and drops the empty argument of BSD's `-i ''`.

`run_sed` needs `omb_onig.Onig` for lines that are not UTF-8, and `omb_shell_sys.Sys` for the commands of `e`. It starts these with `sh` from the shell's `PATH`.

| File | What is in it |
|---|---|
| `sed.blood` | options, and how a run is put together |
| `sed_script.blood`, `sed_compile.blood` | the text of a script, and its commands |
| `sed_program.blood` | what a compiled script consists of |
| `sed_regex.blood` | a regex of a script: `omb_fancy_regex` for text, Oniguruma for other bytes |
| `sed_input.blood`, `sed_output.blood` | records, the files of `R` and `w`, edited files |
| `sed_run.blood` | the commands at work |
| `sd.blood` | all of `sd` |
| `scratch_tests.blood` | how the tests call a utility |
| `replay_tests.blood`, `fixtures/` | calls that omp's code answered |
| `oracle/` | how the fixtures are made; `prepare.py` says how to run it |

## Good to know

- `sed` reads pipes line by line and files whole. Under `-u` it never reads ahead further than the next line, so that a program can answer line by line.
- `sed -i` writes a new file beside the old one and renames it at the end of the input. After an error the old file is as it was. `sd` uses `replace_file` of the host.
- Blocks of a script are kept on a list and not on the stack: 100,000 may be nested.
- `OMB_STREAM_FIXTURES=<directory>` replays other recordings than those in `fixtures/`.
