# Parity of omb_natives_sys

Upstream: `crates/natives/src` of oh-my-pi at `6259f67` (19.8.11), the Linux branch of the operating-system files.

## Files

| Upstream | Here |
|---|---|
| `pty.rs`, `pty/` | `pty.blood`, `input_wait.blood`, `spawn_shim.c` |
| `rawproc.rs` | `rawproc.blood`, `fd_stream.blood`, `spawn_shim.c` |
| `ipc/` | `ipc.blood`, `ipc_endpoint.blood`, `ipc_lines.blood`, `ipc_shim.c` |
| `ipc/touch/` | `touch_wire.blood`, `touch_broker.blood`, `touch_owner.blood` |
| `ps.rs` | `ps.blood` for the scans. `Process`, trees, waiting and signals are `omb_shell_sys` (`proctree.blood`, `procs.blood`) |
| `fd.rs` | `fuzzy_find.blood` |
| `workspace.rs` | `workspace_list.blood` |
| `prof.rs`, `prof/flamegraph.rs` | `prof.blood`, `flamegraph.blood` |
| `memory.rs` | `memory.blood` |
| `crash_handler.rs` | `crash.blood`, `crash_shim.c` |
| `held_files/`, OFD locks | `packages/sqlite` (`locks.c`) and `utils/held_file.blood` |
| `file_lock/` | `utils/file_lock.blood`, which adds `.lock` to the path as most callers do; `oauth_lease.blood` for the path as it is |
| `oauth_callback/`, `nonce.rs` | `oauth_*.blood`, `oauth_shim.c`, `nonce.blood` |
| `transcripts.rs` | `transcripts*.blood` |
| `clipboard.rs`, with the crates `arboard`, `x11rb`, `wl-clipboard-rs` | `clipboard.blood`, `x11_*.blood`, `wayland_*.blood`, `desktop_socket.blood`, `desktop_shim.c` |
| `chromium.rs` | `chromium.blood` |
| `power.rs`, with the crate `zbus` | `power.blood`, `dbus_*.blood` |

Nothing to do on Linux: `spelling.rs`, `appearance.rs`, `console_input.rs` and `dir_watch.rs` (Windows only; elsewhere omp watches with `omb_xfs.watch`).

Belongs to the voice slice: `live.rs`, which wraps `omp-voice`.

## Differences

General:

- Upstream pushes events at callbacks from its own threads. Here the owner polls, and queued writes move only while somebody polls. Backpressure follows from that: what nobody reads stays in the kernel.
- `ref` and `unref` are gone: they hold Node's event loop.

Terminals:

- macOS revokes the controlling terminal when the session leader exits. Its master then reads EOF even if a background process holds the slave.
- On macOS `awaits_input` detects disabled echo and answers `None` for a running session with echo on. The kernel does not expose the current read or poll and its descriptor set as Linux does.
- macOS has no `oom_score_adj` for making the terminal child the first choice of the out-of-memory killer.
- Input is queued. Upstream's control thread blocks in `write` when a program does not read, and with it resizing and killing.
- `pause_output` answers the rest of a cut character instead of sending it as a last chunk. Chunks are in the caller's hands already, so nothing is waited for.
- `PtyStart.whole_env` and `Ipc.peer_pid` are new. omb's daemon needs them.
- After a cancel, `KILL` goes to the group before the program is reaped, while nobody else can have its number. That holds for the group that the program leads. Another process that had the terminal when the session began is signalled by its number alone, as upstream does.
- A cancelled session hands out for up to 300 ms what the terminal still holds. Upstream drops it.

Raw processes:

- `reap_child` fails at once for a process that is not a child, as `waitpid` does, and holds no thread.
- `FdStream` has no `pause`: not polling is pausing.
- `SpawnRaw.own_session` is omb's own: the child leads a session without a terminal, and with it its process group. omb tries the extensions of a new plugin in such a child.

IPC:

- On macOS `Ipc.peer_pid` answers `None` after the peer disconnects.
- Unix sockets on macOS need a filesystem path. There is no abstract namespace.
- Every `send` is a system call. Upstream joins the frames of one JavaScript task. The bytes are the same.
- TCP connects try all addresses of a host in turn, as in upstream; the time limit covers the lookup.

Touch reports:

- Answers to an owner go out before reports that wait for it. An owner cannot tell.
- At most 8 routes of one process are snapshotted at the same time; upstream starts a thread for each.

Processes:

- `kill_process_family` leaves out the numbers 1 and below.
- The fallback for the boot time is rounded to milliseconds, so that two scans agree; upstream reads its clocks once.

Chromium:

- `chromium_processes` lists what upstream lists: also a process that has the launcher's path anywhere in an argument.
- `chromium_exit` asks fewer than upstream, which sends `TERM` to all of those, an editor with the launcher open included. Here a process must run the browser's image (upstream's rule), or have the launcher as its argument 0, or as argument 1 of a shell, as a wrapper script has. It is checked again behind a pidfd, together with the start time, the user and `--type=`. The numbers 1 and below and this process itself are left out.
- An empty `executable` names no process. Upstream then takes every process of the user.
- `chromium_device_id` answers an empty text, as upstream on Linux: Chrome has no such id there, and nothing is read.

OAuth callback:

- macOS cannot register a callback scheme with a freedesktop entry. Registration returns an error.
- The relay uses `chmod`, `od`, `rm`, `sync` and `ln` (`link` on macOS). Upstream installs a program of its own.
- The calls block.
- Letting go of the last handle releases only the lock. The next start undoes the registration.
- A registration journal written with JSON arrays is refused.
- Texts of rare I/O errors are less exact.

Transcripts:

- A scan with limit 0 answers nothing; upstream panics.
- Buckets of the statistics are in the order first seen.
- A `grep` match that begins or ends inside of a character fails with a message of our own.
- Scans use at most 8 workers.

Clipboard:

- X11 contents too long for one request go out in pieces (`INCR`). Upstream fails there.
- All text types that are offered are served. `arboard` offers some that it does not serve.
- At the end the contents go to the clipboard manager. In omp the clipboard is a static, so that never happens.
- The next piece of an X11 transfer may take 4 s, not 10 ms.
- X11 and Wayland answers have a limit of 10 s, a display on another host 10 s for the lookup and for each address, and so has a Wayland source that goes quiet. Upstream waits without end.
- A display or bus on a link-local IPv6 address (`fe80::1%eth0`) is not reached: the interface is lost with the lookup, as with omb's other TCP sockets.
- After the display server is lost, the next copy connects again.
- `DISPLAY` with the path of a socket connects to that path. `x11rb` goes to display 0.
- Pictures have the same 8-bit pixels as upstream's, but other PNG bytes. 16-bit samples may differ by one. The limit is 67 million pixels.
- `Clipboard.copy_png` is new.
- `WAYLAND_SOCKET` is not supported.

Power:

- login1 and the screen saver see `omb`, not `omp`; the default reason is "omb agent session".
- Connecting to a bus also has the limit of 2 s, and a session bus that broke is connected again.
- Bus addresses of the kinds `nonce-tcp`, `unixexec`, `ibus` and `vsock` are not supported.

Profiler: regions with equal times are in the order they were first used. Upstream's order is random.

Memory: a task has to run `HeapTrimmer.tend`. Blood's own memory comes from `malloc`, so trimming covers it too.

Crash reports:

- They cover failed checks of Blood and the signals `SEGV`, `BUS`, `ILL`, `FPE` and `ABRT`. Upstream covers Rust's panics and allocation failures. A failed allocation ends in the same report here.
- Blood has no hook. `crash_shim.c` defines `_exit`, which Blood calls with 101 after it has written the failure to stderr. The report therefore has the time, thread, module and frames, but not the text of the failure.
- The caller gives the directory. The rules for it, with upstream's tests of them, are in `utils/dirs.blood`.
- Nothing is recoverable, so there is no quiet report.

## Tests

Ported: `endpoint.rs`, `lines.rs`, `fd.rs`, `workspace.rs`, `memory.rs` (the first), `flamegraph.rs`, `ps.rs` (5), the input-wait and zombie tests of `pty.rs`, `ipc/touch/owner.rs`; `packages/natives/test/ipc.test.ts`, `workspace.test.ts`, the terminal and `fuzzyFind` cases of `native.test.ts`; the first case of `coding-agent/test/daemon/touch.test.ts`; the Linux, journal, lease, relay and receiver tests of `oauth_callback/`, `oauth-callback.test.ts`, and the scan cases of `archive-prelude.test.ts`; `power.rs` (2). From the crates: the display and cookie cases of `x11rb`, and the parsing and printing of addresses of `zbus`.

`linked_process_tests.blood` tells the keeper of a child the time: it stands still where an end must not wait for a signal.

`chromium.rs` has no tests; those here use programs of their own in a scratch directory and no real browser.

Dropped:

| Test | Why |
|---|---|
| `pty.rs`: `drain_*`, `delivered_pause_resolves_while_reader_is_held` | They test the queue between a reader thread and JavaScript. The behaviour is covered by the tests of slow readers, of a terminal held open, and of pauses |
| `endpoint.rs`: `windows_pipe_name_shape` | Windows |
| `lines.rs`: `classifies_text_for_string_creation` | JavaScript string encodings; lossy decoding is tested |
| `memory.rs`: `work_during_a_trim_neither_blocks_nor_goes_untrimmed` | The trim runs outside of the lock by construction |
| `ipc/mod.rs`: `accept_retry_keeps_listening_after_permission_error` | Needs a listener made of a list; the retry is one line |
| `ipc.test.ts`: `an unref'd idle client ..` | Node's event loop |
| `crash_handler.rs`: formatting, recoverable panics, paths | Rust's panic machinery; the paths are tested in `utils` |
| `clipboard.rs` (4) | They test `dib_to_png`, which only Windows uses |
| `arboard`: the case for URI lists | omp does not copy files |
| `zbus`: addresses of unsupported kinds, connections over TCP | See above; TCP needs a server on the network |
| `wl-clipboard-rs` | Not ported one by one. A fake compositor covers what omp uses of it |
| `oauth_callback/`: `darwin_compiler` (2) and the Windows tests | Other systems |
| `archive-prelude.test.ts` outside of the scans | Belong to the archive prelude |
| `dedicated-wait-threads.test.ts` | Threads of libuv |
| The other cases of `daemon/touch.test.ts` | They run omp's daemon |

`oracle/` compares 6,149 random cases with upstream's code: scores of paths, socket names, line splitting and flamegraphs. `oracle/transcripts` found no difference in 8,800 queries over 2,200 random and damaged sets, of which 600 queries are a fixture. `oracle/oauth` compares 3,000 edits of `mimeapps.list`, and the recovery of what a dead omp left, in both directions.

Not proven: a sign-in on a real desktop. The tests have stand-ins for `xdg-mime` and `update-desktop-database`. `oracle/desktop` recorded 1,485 display names, 1,500 bus addresses and 8 failures of a bus; its second program copies and pastes with `arboard` itself.

Not proven: the clipboard on a real compositor (none was installed), a real login1 or screen saver, displays and buses over TCP (so also SSH forwarding), and pictures against `arboard` itself.
