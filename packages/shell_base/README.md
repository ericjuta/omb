# omb_shell_base

What every part of the shell shares: the seam to the host, ids, signals, descriptors, the shell's state, events, messages and arithmetic. Port of the base modules of upstream's `crates/shell/src/bash`. What differs is in [PARITY.md](PARITY.md).

Shell text is bytes: `Vec<u8>` and `[u8]`, never `str`.

## The host

One session of the engine runs inside `provide { .. }` of its host's layers. `Host`, `Fs`, `Terminal` and `Sockets` have one instance per host and take no id. What a host hands out is a small copied id, released once: `FileId`, `TaskId`, `ProcId`, `TimerId`, `TapId`.

No operation blocks. What needs time answers `Poll.Pending` and keeps the `Waker` it was given:

```blood
let bell = Bells.open()?
loop {
    let seen = Bells.count(bell)
    match ExtProc.poll_wait(proc, bell) {
        .Ready(status) => return status,
        .Pending => { let _ = Bells.wait(bell, seen, .None)? },
    }
}
```

`Bells.watch(w, fd, write)` and `Bells.alarm(w, at_ns)` let a bell ring for a descriptor or a time, so one wait covers pipes, `pidfd`s and deadlines. One task waits on a bell; others follow it with a bell of their own (`Bells.follow`).

`host_tests.blood` has a complete small host and an external process.

## Descriptors

`FdRef` names an object of `Fds` and is copied freely. Whoever keeps one owns a count: `Fds.retain` adds it, `Fds.release` gives it back, and the last release closes the object. `FdTable.share` and `FdTable.release` do this for a whole table. `Fds.open_count` finds leaks.

## State

`StateStore` holds the root shell's records by `Key`. `StateStore.snapshot` answers an `Image`, a layered copy-on-write view that costs the same however much state there is. Neither side sees what the other writes later. Images live in `StateStore.images`; each one is released once.

Change a stored variable with `StateStore.apply` or `Record.change_var`. A pattern such as `if r is .Var(var)` binds a copy.

## Control, events, messages

- `Control` pauses, cancels and signals a shell from other tasks.
- `Event` goes to `Host.event`; `push_event_json` writes it as upstream's JSON.
- `Diag` is every message; `render` and `render_zsh` make the line each shell prints.
- `postcard_encode` and `postcard_decode` read and write the stored form of anything that derives `bind.Pack`.

## Arithmetic

`Math` evaluates bash's arithmetic. It stops at each question for the shell, a variable's value or a subscript's expansion, and goes on with the answer. The loop is in the comment at the top of `arith.blood`.

## Fixtures

- `fixtures/arith.txt`: bash's answers, recorded by `oracle/arith.py`.
- `fixtures/upstream.txt`: upstream's answers, recorded by `oracle/src/main.rs`.
