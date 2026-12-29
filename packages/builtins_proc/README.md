# omb_builtins_proc

`ps`, `top`, `lsof`, `pgrep`, `pkill` and `pidwait` as process builtins that run inside the shell. Port of those files of upstream's `crates/builtins`. What differs is in [PARITY.md](PARITY.md).

[omb_builtins_host](../builtins_host/README.md) says how a process builtin runs (`run_process`). The rows in the table of `omb_builtins` are in `../builtins/extras_proc.blood`:

```blood
"pgrep" => omb_builtins_host.run_process(move u, move inv) { move m, mut host => try omb_builtins_proc.run_pgrep(m, mut host) },
```

They need the services of `ProcNeeds`, `ps` `std.sys.Fs` for the time zone, `top` `std.tasks.Tasks` for its waits, and `lsof` `LsofNeeds`. The rows of `top` and `lsof` rewrite the words with `rewrite_top` and `rewrite_lsof` first, as upstream's `rewrite_argv` does, and `omb_builtins.lacks_option` does so too. `ps` gives way to the system's for an option it lacks: `omb_builtins.lacks_option` asks `ps_lacks_option`. `ProcSys` is the C shim of this package: the program provides it where it starts, as `omb` does in `main.blood`.

## Where things are

| File | What is in it |
|---|---|
| `proc_match.blood` | options, the selection, the output of `pgrep`, the wait of `pidwait`, help |
| `pkill.blood` | the delivery of `pkill`'s signals |
| `proc_snapshot.blood` | one process of `/proc`, signals through a pidfd, and the processes a signal must never reach |
| `proc_pattern.blood` | patterns, through the C library's `regcomp` |
| `proc_select.blood` | the comma lists of `-p`, `-u`, `-t` and the others |
| `proc_shim.c`, `proc_sys.blood` | `sigqueue` through a pidfd, `sysconf`, and `statx`'s mount facts |
| `pgrep.blood`, `pidwait.blood` | the two front ends |
| `ps.blood` | `ps`: options, the rows, their order and the table |
| `top.blood` | `top`: snapshots until `-n` or a cancellation, macOS's one-dash long options |
| `lsof.blood` | `lsof`: options, the selection, host and port names, the table and `-F` |
| `lsof_linux.blood` | the open files of a process from `/proc`, sockets of `/proc/net`, `/proc/locks`, and mount points (`statx` through `mount_facts`, else `/proc/self/mountinfo`) |

## Who may be signalled

`pkill` signals what the kernel lets this user signal, as the system's `pkill` does, but never this process, its ancestors or the other shells of the same omb. Native utilities run in the shell worker, so "this process" is the worker and its ancestors are omb and what started omb. Each signal goes through a pidfd after the start time is read again, so it cannot reach a process that took a number over. More than 32 targets, or every process the user may signal, is refused before anything is sent. `PARITY.md` says what that leaves open.
