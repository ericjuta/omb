# omb_shell_sys

The operating system below the shell: processes, terminals, host files, sockets, locales. Port of upstream's `crates/shell/src/sys` and the process modules beside it, for Linux x86_64. What differs is in [PARITY.md](PARITY.md).

The layers implement the services of `omb_shell_base`:

| Layer | Gives |
|---|---|
| `Spawner.Native(config)` | `Spawner`, which starts externals, and `ExtProc`, which tells about them |
| `SharedInput` | `Fds` for the shell itself, inside of `Spawner.Native`: a read also finds what was taken out of an object for a program that shares it |
| `HostFiles.Native` | `HostFiles.adopt`, which makes a file of a descriptor, and `File` |
| `NativeFs(umask, temp_dir)` | `Fs` |
| `NativeTerminal(restore)` | `Terminal` |
| `NativeSockets` | `Sockets` |

For a shell inside of another program provide `omb_vfs.Host.Apart` outside of `NativeFs`, which opens through `omb_vfs.Host`. `HostFiles.Native` hands files of other kinds to the `File` below it, so provide `File.None` or another layer outside of it. A layer that refuses or redirects writes must answer `open` with a file of its own kind: passing the open on to `NativeFs` hands programs the real file. Provide `NativeSockets` inside of the layers it needs, not in the same list.

## Externals

```blood
let p = Spawner.spawn(spec, false, .None, Relays.new())?
// Poll `ExtProc.poll_wait(p, bell)` until it is ready, then:
ExtProc.release(p)
```

`Spawner.spawn` owns the descriptors of `spec`, also when it fails. Some work outlives a release: the `KILL` after the grace, reaping, late output. Run `tend(stop)` in a task of its own to do it. Without that task, polling any external does it.

`SpawnConfig.sessions` decides where externals live: in a session each (`Detach`), as jobs in this session (`Share`), or in this process's group (`Inherit`).

With `SpawnChanges`, `Spawner.spawn` also tells an `omb_vfs.ChangeCollector` of every file that the program and its descendants are about to change (Linux 5.8). Such programs get no rights that their caller does not have. Run `Spawner.watch_trees` in a task of its own, or they wait whenever the task that does the chores is busy, and end it with `dismiss_watcher`. Both take the number of the turn, from 1 up, so that a watcher that starts late does not outlive its end. When the caller has its answer, `Spawner.end_tracking` leaves what still runs to itself and names the programs that lost rights.

## Processes that are not externals

`Process` and `TerminationTargets` (`proctree.blood`) hold processes by pidfd, so a signal never reaches a number that was used again. `list_processes` and `signal_pinned` (`procs.blood`) read `/proc`.

## A plain child

`start_child(spec)` (`child.blood`) runs a program with three given descriptors, an environment and a directory, for callers that need no shell. It answers a `ChildProcess`: `signal` reaches the child, or the group it leads, `wait` blocks until it ends, and `end` kills it. `leave` lets go of one that is to outlive this process. One of the three must take every child, and only `wait` and `end` may reap it, so no zombie stays and no signal reaches a pid that was used again.

## Ending a command

`end_family(pid, marks)` ends a child that is not reaped, with everything it started and still starts meanwhile: all are held with `STOP` until none moves, asked with `TERM`, and killed after a second. `marks` are entries of the environment that only this command's processes have; by them it finds processes that lost their parents. A small `sh` lets the held ones go on if this program dies in between.

A caller with work between those steps uses `Ending` (`new`, `add`, `ask`, `kill`, `finish`). `Spawner.start_ending` and `finish_ending` do that for the externals of a shell; detached ones are not in it.

## Tests

The tests start real processes and signal only those. The change tracking tests need a process that is not tracked itself; elsewhere they say so and pass. The warm Python tests need a `python3` of version 3.10 or later with ctypes.
