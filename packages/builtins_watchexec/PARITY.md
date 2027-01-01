# Parity of omb_builtins_watchexec

The reference is omp 19.9.1 (`crates/builtins/src/watchexec.rs`, `watchexec/events.rs`, `watchexec/filter.rs`), which follows watchexec 2.3.2. Options, messages, event forms, filters, ignore files, signals and exit statuses are omp's. The manual page and the completion scripts are byte for byte those of the release of watchexec 2.3.2 (Apache-2.0, `LICENSE-watchexec`); `oracle/texts.py` packs them into `texts.blood`.

## Checked against omp

`oracle/compare.py`, on Linux, 2026-12-31:

- Command lines that end at once, 477 with seed 1 and 1,577 with seed 2 (77 of them the same), with 0 differences in standard output, standard error and exit status. They have every option with good and bad values, `@argfile`, `--help`, `--version`, `--completions`, `--manual`, `--filter-prog` and starts that fail.
- 62 live runs with changing files, with 0 differences: filters, `--exts`, ignore files of every kind, `--no-vcs-ignore` and its kin, each form of `--emit-events-to`, `--only-emit-events`, `--fs-events`, renames, restart, queue, signal, do-nothing, `--stop-signal`, `--stop-timeout`, `--postpone`, `--delay-run`, `--poll`, `--shell`, `--workdir`, `--env`, `--filter-prog` and exit statuses.

Two things are made equal before the comparison: times, and what the shells themselves say, because omp runs a line in its own shell and the program of the comparison gives it to `/bin/sh`. A command that writes into the watched directory starts itself again, as in omp: 29 and 28 runs in two seconds.

## As in omp, and unlike watchexec 2.3.2

- `--socket` and `--map-signal` are unknown, so the shell looks for an installed `watchexec`.
- `--log-file` needs its file, although the help shows it as optional.
- `--wrap-process` and `--no-process-group` are read and change nothing: the shell runs every command as a tree that it signals as one.
- A leading `@argfile` is not looked for in the file itself.
- When the command ends at the stop signal, what it started and what ignores that signal lives on. The stop timeout counts for the command, and the forced stop after it ends the whole tree.

## Different on purpose

- **A cancelled `watchexec` sees to it that its command ends.** The shell ends it, as with omp. What still runs a second later gets the stop signal, and after another second, or the stop timeout if that is shorter, a `KILL`.
- **It ends when nobody reads its output.** With `--only-emit-events` into a reader that has gone, the next event ends it with status 141, as `SIGPIPE` would. omp's goes on until it is cancelled.
- **A desktop notification runs through the shell**, as every command of a utility does, so approvals and stops reach it. When `watchexec` ends, the last one has a second to be shown. omp starts the program itself and never looks at it again.
- **The events file of `--emit-events-to=file` lies in the shell's `$TMPDIR`**, or in `/tmp`. omp takes the variable of its own process.
- **One task does everything.** While a `--filter-prog` program runs, changes wait in the kernel's queue; omp reads them on a thread of its own. If the queue overflows, that is told as an event, and the command runs.
- The end of the command is noticed within 20 ms.

## macOS

- Changes are found by scans once a second, or as often as `--poll` says: the watcher has no FSEvents yet. So a file that is made and deleted between two scans is not seen, `--fs-events=access` reports nothing, and ignored directories are scanned too.
- `--wrap-process` shows `session` as its default, as omp's does there.

## Not here

Windows: drive letters, `cmd`, `%APPDATA%` as the only home, and `;` between paths. The variables `APPDATA` and `HOME` are still read as omp reads them on Unix.
