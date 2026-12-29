# Parity of omb_builtins_proc

Port of `pgrep.rs`, `pkill.rs`, `pidwait.rs`, `proc_match.rs`, `proc_pattern.rs`, `proc_select.rs` and the Linux part of `proc_snapshot.rs` in upstream's `crates/builtins` (omp 19.8.11), for Linux x86_64. The macOS and Windows branches are not ported: `pkill -I` and `pkill -l`, `-a` for ancestors, `-v` for `pkill`, BSD's messages and libproc.

## Different on purpose

- **`pkill` spares the other shells of the same omb.** The worker of each shell is a child of omb with the same command line. Beside this process and its ancestors, which upstream spares too, `pkill` refuses to signal a child of this process's parent that has this process's command line, and says `refusing to signal pid N (another shell of this omb)`. `pkill -f omb` thus ends neither this omb nor another of its shells. It does reach another omb of the same user and that omb's shells, as the system's `pkill` would, and the processes omb starts for a command with a terminal or for a service (`__omp_worker_shell_process`): they run the user's commands, as a program the shell starts does.
- **`pkill -q VALUE` sends through the pidfd.** Upstream pins the process with a pidfd and then calls `sigqueue` on the bare number, which another process can have taken by then. omb sends the same `SI_QUEUE` record (sender, user and value) with `pidfd_send_signal`. The receiver sees what `sigqueue` would send.

## Different from the shell's own `kill`

The shell's `kill` signals only what the shell started (`omb_shell_host/PARITY.md`). `pkill` follows the kernel instead: root may signal anybody, everybody else the processes whose real user is theirs, as the system's `pkill` on `PATH` does. A script can therefore `pkill` a process that `kill PID` refuses, as it could with the installed `pkill` before.

## What the shell changes

- Native utilities run in the shell worker. "This process" is the worker: `-g 0` and `-s 0` mean the worker's group and session, and `-A` leaves out the worker's ancestors.
- `$$` is a number above every pid (`omb_shell_host/PARITY.md`), so `pgrep -P $$` finds nothing.
- The three are foreground tasks of the room; `pidwait` cannot be paused, as no native task can.

## Tests

The tests of the files above are ported, but those that check Rust or tokio: that a `pidwait` holds no thread of the blocking pool (here a test waits for an end and a cancellation instead), that the chain stays in inline storage, and the parsing of macOS's `KERN_PROCARGS2`. The test of `sys::env_value`, `ignores_hangup` and `output_file` belongs to `omb_natives_sys`, where those live. Upstream's tests of the guard send `SIGCONT` across the user's whole process table; here they choose from made-up tables and send nothing, and every test that signals selects only its own children (`-P`). Tests of omb's own: the other shells of one omb, `pkill` refusing an ancestor and never selecting this process, `-q`, pidfiles, usage errors and help.

Not proven:

- A process whose `stat` is not UTF-8 is left out of the snapshot, as upstream reads it as text.
