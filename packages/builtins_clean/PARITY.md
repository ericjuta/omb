# Parity of omb_builtins_clean

Counterparts of `strings.rs`, `column.rs` and `env.rs` in upstream's `crates/builtins` (omp 19.9.1; the recordings are of 19.8.11), for Linux x86_64, and of the part of `ls.rs` that reads `LS_COLORS`.

## Written without upstream's source

Upstream's `strings.rs` and `column.rs` follow GPL sources of GNU binutils and util-linux, and a part of `ls.rs` follows GNU coreutils. Nobody who wrote the files here has read those or the GNU programs' source. `env.rs` was not read either when `env.blood` was written; for the bytes of names and values (see below) the change `e9329f36` to it was, which is about upstream's own type for environment changes. Each file comes from these:

| File | Written from |
|---|---|
| `strings.blood` | `strings(1)`, the installed GNU `strings` 2.42, what upstream's `strings` answered, the test module of `strings.rs` |
| `column.blood`, `ansi_cut.blood` | `column(1)`, what upstream's `column` answered, the test module of `column.rs` |
| `env.blood`, `env_split.blood` | `env(1)`, what upstream's `env` answered and asked its shell to run, the test module of `env.rs` |
| `ls_colors.blood` | `dir_colors(5)`, `dircolors(1)`, what the installed GNU `ls` 9.4 printed and said |

Upstream's utilities answered inside a small program made from omp's own crate (`oracle/`), which was only run. The descriptions of the options (names, help texts) come from the help texts those utilities print. How wide a table's columns get was found with a model in Python, which was corrected until it agreed with some ten thousand random tables.

## Differences

- `column` with a `width=` of many billions writes spaces until it is stopped; upstream hangs without output.
- `env` says "No such file or directory" and "Permission denied" for these errors whatever words the shell's error has.
- `env` hands a command the bytes of names and values that are not UTF-8, as omp since `e9329f36` (19.8.15). 19.8.11 replaces them with U+FFFD. The three recorded calls with such bytes have been changed by hand for it. A variable that `env` prints or inherits is text to it, as in omp.
- `env` leaves out an inherited variable whose name contains `=`; upstream passes it on.

## Tests

`fixtures/<utility>.txt` has calls that upstream's code answered, and `fixtures/ls_colors.txt` texts that GNU `ls` read. Every one is answered here with the same status, outputs and commands. The modules of upstream's tests are ported in `strings_tests.blood`, `column_tests.blood` and `env_tests.blood`; what they had a real shell do is checked on the commands `env` asks for. The calls of `env` were recorded with no signal ignored, so their test sets `INT` and `QUIT` back first. At the last port 26,000 more random calls (`oracle/cases.py`) were compared the same way: 18,000 of `column` and 4,000 each of `strings` and `env`.
