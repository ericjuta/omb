# Parity of `omb_shell_sys`

Upstream: `crates/shell/src/sys` and `cancel.rs`, `child_session.rs`, `output_decode.rs`, `paths.rs`, `proctree.rs` of `crates/shell/src`; the `proc_sys` functions of `crates/builtins/src/proc_snapshot.rs` that `proctree.rs` uses.

## Missing

Nothing of the Linux code. Two groups of tests need the engine and belong to the session slice (H1): see the table.

## Different on purpose

- `kill_process_group` also refuses group 1. Upstream would pass it on, and `kill(-1)` signals every process of the user. `Sys.kill` itself refuses -1, 0 and 1.
- A stopped command is held with `STOP` while its processes are looked for, and processes that began during the stop are found by their environment (`ending.blood`).
- macOS hides the environment of Apple programs such as `/bin/sleep`. An ending follows parent links and groups and sessions led by the family, including during the TERM grace. A process that loses all such links before it is seen cannot be found by hidden marks alone.
- On macOS `status` reports only this process's startup umask. Other processes' masks are unavailable. There are no Linux per-thread `children` files or seccomp user notifications.
- The leader of an external that was given up is not reaped while something of it runs, at the latest until the `KILL` after the grace, so nothing else can have its number by then. Upstream reaps it first and then kills by number. When all of it has ended by itself, the grace is over at once.
- `leftovers` drops a group or session when a process has the number of its reaped leader: it is somebody else's.
- Giving up the open of a FIFO meets the other end until the helper thread is through (at most about 200 ms). Upstream does it once, and a thread that has not reached its `open` yet stays for good.
- Handles that upstream clones and drops (`Process`, `CancelToken`, `AbortToken`, `Deadline`, `TerminationTargets`) have `share` and `release`. Descriptors are `OwnedFd`, which the compiler insists on closing.
- What upstream awaits blocks the calling task here (`Process.terminate_tree`, `Process.wait_for_exit`, `CancelToken.wait`) or is polled with a bell of `omb_shell_base`.
- Bells replace the readiness thread (`ready.rs`), the parker (`park.rs`) and `Exits`. Only a job has a waiter thread, because a pidfd does not tell of stops.
- **A tracked program never waits long for a spawner that does not answer** (`keeper_shim.c`). In omp the listener of the change filter is omp's alone: while omp is stopped, every open for writing in the tree hangs, and once omp has ended, each fails with `ENOSYS`, in a server that a command left running too. Here a small process, `omb-keeper`, has a copy of every listener. It lets the calls pass, untracked, when the spawner has left the tree (`Spawner.end_tracking`), when it has ended, or when a call has waited for about a second. It is forked at the first tracked program and ends with the last process that has a filter. If somebody kills it with `KILL`, a tree that was left to it gets `ENOSYS` for each write; nothing is known against that.
- `Spawner.watch_trees` serves the calls on a task of its own, as omp does on a thread. The shell starts it with the first command whose programs are watched and ends it with the next one whose programs are not, because it holds a thread of the pool. Where none runs it (the shell inside omb's process), the chores do, at most 2 ms at a time, and a program waits while the shell is busy.
- The filter also tells of programs that start. `Spawner.end_tracking` names those that got none of the rights that their files give them. Neither these nor files with capabilities (`ping`) are tracked when the spawner starts them itself; omp looks at the set-user-ID and set-group-ID bits only. A program that another one starts by `fexecve` is not named.
- The filter goes in with `SECCOMP_FILTER_FLAG_WAIT_KILLABLE_RECV` (Linux 5.19), so that a signal ends a held `open` or `rename` with `EINTR` only before the spawner has taken the call. That stays possible: in a test with a signal each millisecond 5 of 10,000 opens. Without the filter it does not happen. `SECCOMP_FILTER_FLAG_SPEC_ALLOW` keeps kernels before 5.16 from slowing the tree down.
- Nothing is tracked while this process is under a tracer (`strace`, `rr`), nor again after a filter was refused, as below another listener or in a container that forbids filters. omp tries each time. At most 256 programs are tracked at once; the collector hears of the others that they ran unseen.
- Work after a release (escalation, reaping, late output, change tracking) is done by `tend` or by polls, not by threads and a runtime.
- **The shell gets the input that was read ahead for a program** (`shared_input.blood`, `Feed` in `pump.blood`; omp since `5b01d1b75`, after 19.8.11). A program that shares a pipe or a here-document with the shell reads an OS pipe, which is filled before anybody reads it. 19.8.11 keeps those bytes from a builtin that reads meanwhile, so `seq 20 | while read x; do prog "$x" & done` stops early without a word. Where no second descriptor of the pipe can be opened (macOS, or no `/proc`), the shell takes back what lies there and the programs read the end from then on, as in omp. Upstream asks the object itself for its reader; here the layer `SharedInput` stands before `Fds`. So a descriptor that `Fds.dup` or zsh's `cat` made of the same object reads past the feed.
- There is one way to spawn, a `clone` that shares memory until the exec, or a fork when the child opens its redirections. Upstream chooses between `posix_spawn` and fork and caches signal dispositions, umask and C environments for the former.
- A program gets the descriptors that the shell gives it and no other: what omb itself was started with, such as the lock of a script, stops there. Upstream has no such step, so there a new interpreter can see more than a waiting one.
- On Linux, `HostFiles.Native` keeps an open directory alive while `omb_vfs.list_open_directory` gets its entries. Only the current directory name and the listing cross the utility bridge. The descriptor number stays with the owner.
- Waiting for a tree to exit sleeps on the pidfds instead of looking 20 times a second.
- The pool of warm interpreters belongs to a spawner, not to the process. It compares whole environments instead of digests. As in 19.9.1 (`d63472d8b`, `c0eafcb95`), the shim of a version manager such as mise gets no waiting interpreter: it could be of another version than the directory of the command asks for.
- `TermiosGuard` and `NativeTerminal` put the modes back when they are closed. Upstream also does that on a panic; Blood ends the process then.
- `open_pty` opens both sides close-on-exec from the start. `openpty` leaves a moment in which another thread's child inherits them.
- A `/proc` directory that fails half way through is taken as failed; upstream uses the entries before the failure for errors other than `ENOENT` and `ESRCH`.
- An IPv6 address has no flow label, which Blood's `SocketAddr` lacks. Service lookups use the reentrant calls.
- `child_session_action` has no parameter for the pipeline, which upstream ignores.

- An ending looks at most 20 times for a process that cannot be told yet (it has just begun another program and shows no environment), without a pause between the looks. On a very busy host such a process could be taken as gone. In 200 traced endings, 50 of them on a host with no processor left, it never happened.

## Skipped

macOS and Windows parts and their tests: `console`, `job`, `spawn/windows`, `cmdline`, `pathext`, `Launch::for_windows`, named pipes, the ANSI code page fallback of `output_decode`, and `paths.rs`, whose two functions return their argument on Linux.

## Tests

| Upstream | Ported | Dropped |
|---|---|---|
| `cancel.rs` 2 | 2 | |
| `output_decode.rs` 19 | 5 | 14 for Windows |
| `proctree.rs` 12 | 10 | 1 for Windows; `a_thread_that_forked_a_sleep` is only the helper process of another test, which here uses the test's own thread |
| `child_session.rs` 6 | 6, in one test | |
| `sys/proc.rs` 4 | 4 | |
| `sys/tty.rs` 3 | 1 | 1 for macOS; `pty_open_does_not_redrive_errors_on_other_platforms` tests a loop that exists for macOS only |
| `sys/lifecycle.rs` 5 | 5 | |
| `sys/rlimit.rs` 2 | 2 | |
| `sys/pump.rs` 2 | 2 | |
| `sys/ready.rs` 3 | 0 | the readiness thread does not exist; the socket tests check that a watch is gone before its descriptor closes |
| `sys/relay.rs` 13 | 6, on the spawner instead of a session | 7 need a session: H1 |
| `sys/spawn/unix/tests.rs` 52 | 50, some joined | `missing_spawn_chdir_uses_fork_with_the_requested_cwd` and `signal_the_host_ignores_after_a_spawn_is_reset_in_later_children` test the `posix_spawn` path and its cache; the umask probe's test under a changing mask is reduced to reading the mask |
| `sys/spawn/unix/seccomp.rs` 4 | 4 | |
| `sys/spawn/unix/warm/tests.rs` 7 | 7 | |
| `sys/suites/cancel_externals.rs` 5 | 0 | need the engine: H1. The spawner's side (`TERM` at once, `KILL` after the grace, only the child under `Inherit`) is tested here |
| `sys/fs.rs` 14 | 11 | 3 for Windows |
| `sys/shebang.rs` 9 | 9 | the `for_windows` half of one |
| `sys/socket.rs` 3 | 3 | |
| `sys/utmp.rs` 1 | 1 | |
| `sys/user.rs` 1, `cmdline.rs` 6, `pathext.rs` 3, `job.rs` 4, `console.rs` 1 | 0 | for Windows |

Added: `start_child` for callers without a shell, job control on a real terminal (`^Z`, `^C`, handing the terminal over), the launch shim, locales, `regcomp`, PCRE, the user database, TCP and Unix-domain connections.
