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
- `copy_state` gives the state at the end of the last command, also while the next one runs. A shell opened with it is a copy, and `adopt` gives the first one what the copy changed.

## The shell of a whole process

`run_shell_process(args, env, judged, judge)` runs one command on the process's own input, output and error and ends the process with its status. Its programs stay in the process's session and group, so on a pseudo-terminal that the process leads they own the terminal: `read -s`, editors, `^C` and `set -m` with `^Z` and `fg` work.

- `args` are the words after `omb_utils.SHELL_PROCESS_SELECTOR`, and `env` the variables of the process.
- `judge` decides about the commands that `judged` names, as with `ShellSetup.judged`. omb gives it those of `bash.gitGuard`: `omb_ca_exec.run_worker_shell`.
- Call it from `main` before any task starts, and outside of `omb_utils.postmortem.run_process`, which takes the same signals.
- `python3 oracle/shell_process.py PROGRAM SELECTOR` checks a built program. Run a built omb in `scripts/offline`.

## Files

`hall` is what programs call, `room` one shell between its task and the others, `host` the services of `omb_shell_base` that a shell gets, `process` the shell of a whole process, `tools` the command lines of `nohup` and `setsid`.

## Tests

They run real programs in a directory of their own and signal only processes that they started.
