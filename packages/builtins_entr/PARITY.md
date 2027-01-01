# Parity of omb_builtins_entr

Port of `crates/builtins/src/entr.rs` of omp 19.9.1, which follows entr 5.9. The usage text, the option summary, the example status script and the messages are upstream's. Options, statuses, `/_`, the variables `ENTR_FOLLOW_SYMLINK`, `ENTR_INOTIFY_SYMLINK`, `ENTR_INOTIFY_WORKAROUND`, `ENTR_RESTART_SIGNAL`, `ENTR_STATUS_SCRIPT`, `EV_TRACE`, `PAGER` and `SHELL`, the times of a burst and the keys are all there.

## Different on purpose

- **`-s` runs the program that `$SHELL` names.** Upstream runs the line in its own shell when that is called `sh`, `bash` or `zsh`; omb has none that a utility could ask for as a program. So the messages about a wrong line are those of the installed shell, and what only omb's shell has inside is not there, unless a program of that name is installed. `$0` is the file in both.
- **A reader that is gone ends `entr`**, with status 141, as soon as `entr` itself writes something (`-c`, a message). Upstream goes on. As with upstream, a reader that only the utility writes to is the utility's own business.
- `entr -z .` says that `.` cannot be run, as entr does. Upstream's shell runs its builtin `.`.
- **Messages appear at once**, also in a file. Upstream keeps them until the utility starts again or `entr` ends.
- **A cancelled `entr` sees to it that its commands end.** The shell ends them, with upstream too. What still runs a second later gets the signal of `ENTR_RESTART_SIGNAL`, or `TERM`, and after another second a `KILL`.
- More than 65,536 changes to listed files while the utility runs count as lost ones: the utility runs again, and every directory is counted. Upstream keeps them all.

## How it waits

Upstream waits for changes, a key, the utility and the status script at once. Here `entr` sleeps on the watcher (`omb_xfs.watch`), so a change wakes it. It looks at the others in between: at the utility of `-r` and `-z` after 1 ms, 2 ms and so on up to every 20 ms, at the rest every 100 ms. So a key can take 100 ms. Ten seconds of waiting used less than one tick (10 ms) of processor time, also beside a utility of `-r`.

While it waits for a utility it goes on reading changes, as upstream's watcher does on a thread of its own. Otherwise the kernel's queue (16,384 events) could overflow during a long build, and `-a` would run the utility for changes to other files.

## The terminal

A key is read only while nothing runs that `entr` waits for. The terminal has its own modes back whenever a utility runs, and when `entr` ends in whichever way. It is opened by its name. Behind the files that omb's shell lends to a utility, which have no number of a descriptor, the name comes from the device; that finds the pseudo-terminals of Linux (`/dev/pts/N`), and no others. There, and wherever neither output is a terminal, `entr` runs as with `-n`.

## macOS

It compiles. The watcher compares scans there, one each second: a change can take that long, and a file that is made and gone again within it is not seen. With `/dev/pts` missing, keys work only where standard output or error is a descriptor of the machine.

## Tests

All 17 tests of upstream are ported: the three of the command line, and the 14 that change files beside a running `entr`. In their place upstream's test runner is `omb_builtins_host.testing.Programs.Real`, so the commands are programs, awk included.

Added are: a cancelled `entr` ends its child, one that is waited for and one that does not listen to `TERM` as well; a command that cannot start; a status script that ends; a reader that is gone; the terminal's modes in the utility and after every way out; a terminal behind a lent file; more changes than the queue of the kernel holds, and lost ones.

`oracle/compare.py` runs the same calls in upstream's shell and through `oracle/dispatch.blood.in`. On 2026-12-31, against the installed omp 19.9.1:

- 529 command lines, 140 of them random: status, both outputs and the files left behind.
- 46 watches while files change: writes, saves by renaming, files deleted and made again, permissions and times, links, tracked and listed directories, `-r` with several signals, `-z`, `-p`, `-a`, `-x`, `-c`, bursts, `EV_TRACE`.
- 6 runs at a pseudo-terminal with keys, with the modes that the utility finds and those that are left.

None differed. The calls avoid the differences above: `-s` always has a `$SHELL` that upstream runs as a program or a line on which the shells agree.

Not proven: `entr` inside of omb's own shell, whose commands may be omb's utilities, and anything on macOS.
