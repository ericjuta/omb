# omb_shell_host

The embedded shell on this machine: shells that run one command after the other, for programs that would otherwise start `bash -c`. It stands for upstream's `crates/shell/src/{host,session}.rs` and the parts of `shell.rs` that keep a session. The engine is `omb_shell_vm`, the system below it `omb_shell_sys`. `PARITY.md` says what differs, and lists every place where the shell deletes, overwrites or signals something.

## A hall of shells

```
let hall = Hall.new(HostFacts.read())
let answer = hall.serve(|| work(hall))
hall.release()

fn work(hall: Hall) -> str needs { HallNeeds } {
    let shell = hall.open(ShellSetup { env, cwd })?
    // `output` is the end of a pipe; the shell closes it.
    if hall.start(shell, CommandAsk { script: b"x=1; echo $x".to_vec(), output: writer }, bell) {
        // Read the pipe, wait on `bell`, and ask `hall.poll_end(shell)` until it says `Ended`.
    }
    hall.close(shell)
}
```

- Each shell has a task of its own with its own layers, so that background jobs go on between commands. `serve` gives them their tasks and closes all shells at its end. `serve_shells` does the same for a program whose user may not want a hall.
- Provide `Bells.Live` outside of `serve`: the shell and its users ring each other.
- `HostFacts.read` reads the environment, which works only before tasks are forked.
- Whoever starts a command reads its output meanwhile. A command that writes to a full pipe waits.
- `stop` ends a command with `TERM` or `KILL`, `stop_and_wait` with the one and a second later the other. Jobs of earlier commands go on.
- `ShellSetup.judged` names commands that the user of the hall decides about: take them with `take_questions` and answer with `rule`. The shell asks after it has expanded the command, also in functions, substitutions and behind `command`; not for a path such as `/usr/bin/git`, nor for `exec git`.
- `ShellSetup.through` names the program that asks about a judged command which a program starts and not the shell (`timeout 60 git ..`, `bash -c`): `Reroute` puts it in front of that command when the program starts, and in front of a shell that has such a command in reach, also through the scripts that it calls. The program then asks `Reroute.shell_start` how that shell starts. omb gives its own worker, `omb_ca_exec.run_guarded_command`.
- `copy_state` gives the state at the end of the last command, also while the next one runs. A shell opened with it is a copy, and `adopt` gives the first one what the copy changed. With the state comes the end of a pipe (`ShellSetup.hears`), on which the first shell tells the copy how each job ends: eight bytes, the number of the job's process and its status. Its end of file says that the first shell has gone.

## The shell of a whole process

`run_shell_process(args, env, judged, own_program, judge)` runs one command on the process's own input, output and error and ends the process with its status. Its programs stay in the process's session and group, so on a pseudo-terminal that the process leads they own the terminal: `read -s`, editors, `^C` and `set -m` with `^Z` and `fg` work.

- `args` are the words after `omb_utils.SHELL_PROCESS_SELECTOR`, and `env` the variables of the process. `--stand-in` in front of them is for a shell that needs a program of one utility (`HostFacts.stand_in`).
- Signals that the process was started to ignore stay ignored, in its programs too.
- `judge` decides about the commands that `judged` names, as with `ShellSetup.judged`. omb gives it those of `bash.gitGuard`: `omb_ca_exec.run_worker_shell`.
- Call it from `main` before any task starts, and outside of `omb_utils.postmortem.run_process`, which takes the same signals.
- `python3 oracle/shell_process.py PROGRAM SELECTOR` checks a built program. Run a built omb in `scripts/offline`.

## Shells in processes of their own

`Hall.far(facts, FarStart { program, argv, env })` gives a hall whose shells each run in a process of their own, so that a fault of a shell ends that process and not the program. Its calls are those of `Hall.new`'s.

- `program` with `argv` must call `run_shell_room(3)`: omb starts itself with `omb_utils.SHELL_ROOM_SELECTOR`. The process gets `/dev/null` for its standard streams, a session of its own, `env` and nothing else, and the socket to the hall as descriptor 3.
- The two speak in frames (`frames.blood`). Whoever reads trusts nothing: a frame that is too long, unknown or cut short ends the shell. The process decides nothing itself: what a judged command may do comes from the hall.
- When the process ends without being asked, its shell is gone, and `Hall.lost(id)` says how it ended.
- A worker hall has no waiting keeper task in the caller. `Hall.clean_ended` handles marked descendants after a failed open, stop or close. `Hall.end` and `serve_shells` also drain them.
- `close` asks the process to close its shell and gives it the time to stop its command, then sends `TERM`, a second later `KILL`. When the process did not end well, `Hall.clean_ended` ends what the shell started, which its programs' entry `OMB_SHELL_PROCESS` tells, but for `nohup` and `setsid`. When the program ends (`Hall.end`), the end of the socket tells all processes at once, and their jobs go on as with `Hall.new`.
- A send waits ten seconds at most; a process that takes nothing for so long loses its shell.

## Files

`hall` is what programs call, `room` one shell between its task and the others, `host` the services of `omb_shell_base` that a shell gets, `process` the shell of a whole process, `tools` the command lines of `nohup`, `setsid` and `nice`, `timed` and `timed_plan` `timeout` and `time`, `reroute` what other programs and shells are started with so that they ask about judged commands, `reach` which scripts can start one, `frames` what a hall and a shell in a process of its own say to each other, `far` the hall's side of it and `worker` the process's.

## Tests

They run real programs in a directory of their own and signal only processes that they started.

## Native foreground utilities

`Hall.new_with_utilities` pairs with `RoomDriver.Native` and `serve_with_utilities` or `keep_shells_with_utilities`. The rooms of any other hall run utilities on `PATH`, whatever driver is in scope, because a trap in a utility ends its process; only the shell worker makes such a hall. The driver binds utilities inside each room's own descriptor table and Apart filesystem view. Hosts provide one `UtilityTaskSlots` budget around the driver; accepted work owns a credit through descriptor cleanup, and exhausted admission falls back to PATH without waiting or starting native work. A one-room worker uses a fixed 64-leaf budget. `run_shell_room_with_utilities` enables that driver on the separate command-room protocol; the PTY process entry remains plain. Existing Hall APIs still choose the plain driver. Utilities that run commands get a `CommandRunner` of the room (`runners.blood`): each command is a subshell of the process whose command the utility is, started by the room's task, so lookup, judged tools and signals are the shell's. See `PARITY.md` for dispatch exclusions and job-control fallback.
