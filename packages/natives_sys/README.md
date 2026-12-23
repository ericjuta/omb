# omb_natives_sys

What omp's native addon does with the operating system, on Linux: terminals, child processes, sockets between omp processes, process scans, and some small tools. [PARITY.md](PARITY.md) lists what differs from upstream's `crates/natives`.

| File | What it has |
|---|---|
| `pty.blood` | `Ptys`: programs on a terminal of their own |
| `rawproc.blood`, `fd_stream.blood` | `spawn_raw`, `spawn_breakaway`, `reap_child`, `exec_replace`; `FdStreams` for their pipes |
| `ipc.blood`, `ipc_endpoint.blood` | `Ipc`: connections with lines or bytes; `ipc_endpoint` names the socket |
| `touch_broker.blood`, `touch_owner.blood` | `TouchBroker`, `TouchOwner`: programs of a step report the files they are about to change |
| `ps.blood` | Processes by their environment, `kill_process_family` |
| `fuzzy_find.blood`, `workspace_list.blood` | Path completion, and the project tree at startup |
| `prof.blood` | `WorkProfiler`: where native work took its time |
| `memory.blood`, `crash.blood` | Give freed memory back; leave a report of a crash |

## Use

In `package.blood`: `Dep { name: "omb_natives_sys", allow_ffi: true }`, and `ffi: Ffi {}` where the layers are provided.

```blood
provide { std.sys.Host, NativeSys, omb_shell_sys.Sys, omb_shell_sys.Procs.Live, omb_shell_base.Bells.Live } {
    provide { Ptys.Live, Ipc.Live, FdStreams.Live } { .. }
}
```

The second `provide` has to be inside of the first: its layers call C when they end.

## Nothing runs in the background

`Ptys`, `FdStreams` and `Ipc` have no threads. A poll reads, writes what was queued, and sees deadlines and exits. If the answer is `Pending`, the bell `w` rings when a new poll is worth it. One bell can stand for many sessions and connections:

```blood
let seen = Bells.count(w)
if Ptys.poll(p, w)? is .Ready(event) { .. }
if Ipc.poll(c, w) is .Ready(event) { .. }
let _ = Bells.wait(w, seen, .None)?
```

So keep polling a connection that has unwritten bytes, with `poll` or `poll_drained`, also when you expect nothing from it. A sender that only waits for something else stops when the socket is full.

`next_pty_event`, `next_ipc_event`, `next_fd_event` and the like wait on a bell of their own, for programs with one thing to do.

Three things want a task: `TouchBroker.serve`, `TouchOwner.run` and `HeapTrimmer.tend`.

## Crash reports

The program's `main` must call `install_crash_reports` with omb's logs directory. Only the process that called it leaves reports. No test may call it with a real logs directory: give it a scratch directory in a process of its own, as `memory_tests.blood` does.

## Terminals

```blood
let ct = omb_shell_sys.CancelToken.new(.Some(60_000))
let p = Ptys.start(PtyStart { command: .Shell { command: "make", shell: .None }, cwd: .Some(dir) }, ct)?
loop {
    match next_pty_event(p)? {
        .Output(text) => show(text),
        .Ended(result) => break,
    }
}
```

`release` kills a session that still runs. To keep a program across `exec_replace`, pass `master_fd` and `pid` on, and `adopt` them in the new program.

## Tests

The tests start real programs, and signal only those. `fixtures/natives.txt` has answers of upstream's code. To write it again:

```sh
cd packages/natives_sys/oracle
ln -s <checkout of omp> upstream
cargo build --release
S=$(mktemp -d)
env -i PATH="$PATH" HOME="$S" ORACLE_SCRATCH="$S" target/release/natives-sys-oracle > ../fixtures/natives.txt
rm upstream   # Blood refuses a package with a link in it
```
