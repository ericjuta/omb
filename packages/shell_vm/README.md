# omb_shell_vm

The shell's engine: compiled commands, the state of virtual processes, expansion, and the scheduler that runs scripts. It stands for upstream's `crates/shell/src/bash` with its `ir` and `vm`. Of the builtins those that steer the shell are here, and those for variables, options, names, tests, input, output, directories and limits; `PARITY.md` names what is missing.

Text is bytes everywhere. The package touches the system only through the services of `omb_shell_base`: `Host`, `Fs`, `File`, `Fds`, `Timer`, `Bells`.

## Running scripts

```
let s = Shell.create(EngineConfig {}, ShellInit { env, cwd, command: true })?
let run = s.submit(Script.command("echo a | tr a b"))
loop {
    match s.step(Budget {}) {
        .Done { run: over, status } => if over == run { break },
        .Call { call } => s.complete(call.id, carry_out(call)),
        .Blocked | .Paused => wait_for(s.control()),
        .Yield => {},
        .Idle | .SuspendReady => break,
    }
}
s.close()
```

`Shell.step` never waits. It runs the processes of the shell in turn and says why it stopped. After `Blocked` ask `Control.poll_runnable` when to go on, and wait on the shell's own bell, `Control.waker`: descriptors and alarms are left with that one, and a bell that only follows it hears of them when somebody waits there. After `Yield` look at the bell too (`Bells.wait` with a timeout of 0), or a loop that never blocks hides that a program ended. `Shell` is linear: `close` ends it with all it still runs.

A live snapshot (`Shell.externalize`) contains versioned execution frames. The CLI does not persist these to disk or session JSONL. Worker copies use `Shell.copy_state`, which omits running frames and lists the jobs as those of another shell (`RestoreOpts.copies`). When a copied function has an older compiled-code blob, restore with `drop_frames: true` recompiles its source. A full snapshot of an older layout is refused before its body is decoded. A caller can then restore without frames: old runs end with status 255 and are not replayed.

- Whoever calls it provides `Machine`: the services of `omb_shell_base`, `omb_shell_sys.Sys`, `Dialect` and `Editor`.
- `Control` may be used from other tasks: `cancel`, `signal`, `pause`, `resume`. Whoever asked for one releases it.
- Commands come from the `Host`: `resolve` says whether a name is a builtin, a native command (`start`), a program (`spawn`) or a tool. A tool stops the step with `Call`; `call_read` and `call_write` use the descriptors of its command.
- Until `complete`, a call can ask about its command and work beside it (`api.blood`): `call_var`, `call_set_var`, `call_positional`, `call_cwd`, `call_option`, `call_lineage`, `call_diag`, `call_emit`. `call_subshell` runs a script in a copy of the process, `call_exec` in place of the command. A `Lineage` names the tree such a script starts, for signals (`SigTarget.Label`) and `label_live`.
- `Host.start` and `Host.spawn` own the descriptors they are given.
- With `ShellInit.events` the host hears of commands, assignments, redirections, jobs and messages (`Host.event`), and may pause or cancel in its answer.

## One shell for many commands

`session.blood` has what a host needs for that; `omb_shell_host` is one. `reset_streams` gives the next command new standard streams, `keep_vars` and `put_back_vars` hide variables for one command, and `mark_boundary` after each command keeps the state for `copy_state`, from which `Shell.restore` with `drop_frames` starts a copy, also while the first shell runs. `changed_state` and `adopt_changes` bring back what the copy changed. The copy lists the jobs of the first shell; the host carries `take_job_ends` of the one to `job_ended_elsewhere` of the other, and says `lose_elsewhere` when the first shell ends.

## Storing a running shell

```
let control = s.control()
control.request_suspend()
control.release()
// Step until `SuspendReady`, then:
let report = s.externalize()?
let bytes = s.into_store().to_bytes()

let back = Shell.restore(EngineConfig {}, StateStore.from_bytes(bytes)?, RestoreOpts {})?
```

`externalize` writes processes, half-done commands, scopes, pipes in memory and compiled code into the state store, and the shell can go on after it. `into_store` ends the shell and gives the store. `restore` goes on in this process or another one, and announces to the host the code it may still tell of. Both reports name what is lost: programs that ran, native commands without `Task.checkpoint`, and files the shell held open, but for its standard streams, which are asked of `Host.stdio` again. Whoever waits for a lost command sees status 137.

A snapshot of another version, or one whose bytes changed, is refused. With `RestoreOpts.drop_frames` the main shell's variables, functions and options still come back, and the scripts that ran end with status 255. `restore` uses up its store, so keep the bytes for that second try.

What is stored are the engine's own types. Raise `LAYOUT_VERSION` in `snapshot.blood` whenever a field or variant below `StoredShell` changes; a test notices it.

## Inside

A `Vproc` has a stack of `CodeFrame`s: a script, a function, a trap, a substitution. `run_slice` runs one operation of the top frame after the other. An operation that has to wait keeps what it did in `Work` and is called again; its answer is a `Flow`. Files: `run_loop` the loop, `control` leaving code, `command` and `launch` simple commands, `redirect`, `compound`, `cond`, `spawn` subshells and jobs, `jobctl` jobs that stop, `jobs`, `fg`, `bg`, `disown`, `suspend` and notices about signals, `substitute`, `traps`, `signals`, `hooks` and `builtins`, with `read`, `select`, `dir` (`cd`, `pwd`), `umask`, `test`, `printf`, `declare` (also `local`, `export`, `readonly`, `unset`), `set` (also `shopt`), `shift` (also `let`), `names` (`alias`, `type`, `hash`, `enable`, `command -v`), `getopts`, `mapfile`, `stack` (`pushd`, `popd`, `dirs`) and `limits` (`ulimit`, `times`, `caller`). `xtrace` prints what `set -x` shows, `prompt` decodes the escapes of `${x@P}` and `PS4`. `float80` has the numbers of `printf`, `strftime` its dates. `Kernel.read_line` reads a line for `read` and `select`, and keeps what it has in `Work.line`.

## Compiled commands

`lower(cc, src, mode, features, deferred)` compiles a parsed command to a `Unit`: flat operations beside tables of words, redirections and patterns. With `deferred` the bodies of functions keep their syntax until `materialize` compiles them for the first call. `compile_all` does a whole source. A unit is plain data that `bind.Pack` stores; its id is a hash of source, mode, features and aliases. `disasm` and `asm` write and read it as text. `unit_syntax` gives the syntax tree back, in the form that traces store.

`Units` keeps compiled units by id. Nothing counts references: when `is_full` says so, the owner marks what is still named and calls `sweep`.

## State

`Root` holds the main shell's state in a `StateStore` and what is derived from it. A `Vproc` is a virtual process. The main shell's variables, options and scopes are in the store; a subshell has an image, made by `Root.fork`, that shares records until one side writes, and scopes of its own. Every function takes both and answers for that process:

```
let v = root.lookup(vp, "PATH")
root.store_var(mut vp, "x", .Some(Var.scalar("1", Attrs.NONE)), .Dynamic)
root.push_scope(mut vp, Scope { function: .Some(name), params: .Some(args) })
root.option(vp, .Nullglob)
```

- Whoever gives a process up also releases its image: `root.store.images.release(image)`.
- After changing the store without `Root`, call `Root.reload`.
- `Root.sync` writes `$?`, jobs and the like to the store after a step, and `Root.load` reads them back.

`Kernel` is what all processes of a shell share: `Root`, `Units`, the caches of patterns and arithmetic, and messages that wait to be printed (`notes`).

## Expansion

Expansion never waits. When it needs the output of a command or an answer of the filesystem it stops with `Stop.Need`. The caller gets the answer, adds it and calls again with the same `Expansion`:

```
let x = Expansion {}
loop {
    match (try { k.expand_words(mut vp, unit, words, mut x)? }) {
        .Ok(args) => return args,
        .Err(.Need { need }) => x.answer(get(need)),
        .Err(.Error { diag, gives_up }) => return fail_with(diag, gives_up),
    }
}
```

`Expansion` keeps the finished words and a log of what the interrupted part has read and assigned, so nothing is done twice. `expand_text` is for the value of an assignment, `expand_pattern` for `case`, `expand_regex` for `=~`, `expand_elems` for `a=(..)`, `expand_document` for here-documents, `evaluate` for `((..))`. `assign` and `assign_items` store values.

`GivesUp` says how much a failure ends: the rest of the line, or the shell.

`Kernel.perform` answers a `Probe` (files, `PATH`, globs, users, input) and is called again with its `ProbeIo` while something is pending. `Kernel.request` does the same for the file operations of zsh's modules, whose failures carry an `errno`, and `Kernel.fd_request` for their work on descriptors: reads with a timeout, `select`, locks, sockets.

## zsh and editing

The core never looks into zsh. `shell_zsh` provides the `Dialect` layer, `shell_zle` the `Editor` layer; the default ones refuse. A layer keeps what it needs for a process under its `vpid`.

`ShellArgs.parse_exe` (`invocation.blood`) reads the command line of `bash`, `sh` and `zsh`, and `JobTable` (`jobs.blood`) numbers jobs and finds them by `%spec`.

## Tests

`fixtures/expand.txt` holds over 3,500 scripts and what bash 5.3 prints for them; `BASH53=/path/to/bash oracle/expand.py` writes it. `test_kit_tests.blood` has the small shell that runs them. `fixtures/run.txt` and `run_signals.txt` do the same for whole scripts (`oracle/run.py`, `run_tests.blood`); `run_skips.txt` lists the ones that differ, and why. `fixtures/builtins.txt` (`oracle/run.py --builtins`) is about the builtins that do not steer the shell, and holds the scripts of upstream's suites.

`omb_shell_vm.testing` is a whole machine in memory for tests here and in other packages: host, filesystem, clock, commands and programs. `testing.blood` shows how to use it. The clock moves only when it is read or told to, faults and latency come from seeds, and `leaks` names what a test left behind. `testing_run.blood` runs a script on it to its end, with pauses in between if asked (`Fault`), and `testing_snapshots.blood` with the shell stored and restored in between.

`real_tests.blood` runs every 40th script of `run.txt` on real files and with the real `cat`, `head`, `tr`, `sleep` and `yes`, in a directory of its own. It signals only programs it started.
