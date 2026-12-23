# Parity of `omb_shell_sys`

Upstream: `crates/shell/src/sys` and `cancel.rs`, `child_session.rs`, `output_decode.rs`, `paths.rs`, `proctree.rs` of `crates/shell/src`; the `proc_sys` functions of `crates/builtins/src/proc_snapshot.rs` that `proctree.rs` uses.

Done: `cancel`, `output_decode`, `proctree`, `sys/proc` (`procs.blood`), the free functions and the guard of `sys/tty`.

## Missing

Every other file of `sys`, `child_session` and `paths`: in work.

## Different on purpose

- `kill_process_group` also refuses group 1. Upstream would pass it on, and `kill(-1)` signals every process of the user.
- Handles that upstream clones and drops (`Process`, `CancelToken`, `AbortToken`, `Deadline`, `TerminationTargets`) have `share` and `release`. Descriptors are `OwnedFd`, which the compiler insists on closing.
- What upstream awaits blocks the calling task here (`Process.terminate_tree`, `Process.wait_for_exit`, `CancelToken.wait`) or is polled with a bell of `omb_shell_base` (`CancelToken.poll`).
- Waiting for a tree to exit sleeps on the pidfds instead of looking 20 times a second.
- `TermiosGuard` puts the modes back in `restore_and_close`; Blood has no destructors.
- `open_pty` opens both sides close-on-exec from the start. `openpty` leaves a moment in which another thread's child inherits them.
- A `/proc` directory that fails half way through is taken as failed; upstream uses the entries before the failure for errors other than `ENOENT` and `ESRCH`.

## Skipped

macOS and Windows parts, among them the ANSI code page fallback of `output_decode`, and their tests.

## Tests

| Upstream | Ported | Dropped |
|---|---|---|
| `cancel.rs` 2 | 2 | |
| `output_decode.rs` 19 | 5 | 14 for Windows |
| `proctree.rs` 12 | 10 | 1 for Windows; `a_thread_that_forked_a_sleep` is only the helper process of another test, which here uses the test's own thread |
| `sys/proc.rs` 4 | 4 | |
| `sys/tty.rs` 3 | 1 | 1 for macOS; `pty_open_does_not_redrive_errors_on_other_platforms` tests a loop that exists for macOS only |
