# omb_natives_sys

What omp's native addon does with the operating system, on Linux: terminals, child processes, sockets between omp processes, process scans, the clipboard, and some small tools. [PARITY.md](PARITY.md) lists what differs from upstream's `crates/natives`.

| File | What it has |
|---|---|
| `pty.blood` | `Ptys`: programs on a terminal of their own |
| `rawproc.blood`, `fd_stream.blood` | `spawn_raw`, `spawn_breakaway`, `reap_child`, `exec_replace`; `FdStreams` for their pipes |
| `ipc.blood`, `ipc_endpoint.blood` | `Ipc`: connections with lines or bytes; `ipc_endpoint` names the socket |
| `touch_broker.blood`, `touch_owner.blood` | `TouchBroker`, `TouchOwner`: programs of a step report the files they are about to change |
| `ps.blood` | Processes by their environment, `kill_process_family` |
| `fuzzy_find.blood`, `workspace_list.blood` | Path completion, and the project tree at startup |
| `prof.blood` | `WorkProfiler`: where native work took its time |
| `oauth_callback.blood` | `NativeOAuthCallback`: receives a sign-in through a URL scheme registered on the desktop. Nothing listens on the network |
| `oauth_lease.blood` | `ExactFileLock`: a lock on a path as it is, for `daemon` and `perf` |
| `transcripts.blood` | Calls, matches, statistics and messages of session transcripts |
| `nonce.blood` | `random_id` |
| `clipboard.blood` | `Clipboard`: text and pictures, over X11 (`x11_*.blood`) or Wayland (`wayland_*.blood`) |
| `chromium.blood` | The processes of the user's Chromium browser, and asking it to quit |
| `power.blood` | `Power`: keeps the machine awake, over D-Bus (`dbus_*.blood`) |
| `memory.blood`, `crash.blood` | Give freed memory back; leave a report of a crash |

## Use

In `package.blood`: `Dep { name: "omb_natives_sys", allow_ffi: true }`, and `ffi: Ffi {}` where the layers are provided.

```blood
provide { std.sys.Host, NativeSys, omb_shell_sys.Sys, omb_shell_sys.Procs.Live, omb_shell_base.Bells.Live } {
    provide { Ptys.Live, Ipc.Live, FdStreams.Live } { .. }
}
```

`NativeOAuthCallback` and `ExactFileLock` need `OauthSys` in the first list too.

The second `provide` has to be inside of the first: its layers call C when they end.

## Nothing runs in the background

A program on a terminal gets the variables of this process with `env` over them, or with `whole_env` only `env`. `Ipc.peer_pid` tells who connected; the number may stand for another process by the time you use it.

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

## Clipboard and power

Neither uses a program such as `xclip`; they speak the protocols.

- Provide `Clipboard.Live(DesktopEnv.from_env(), ClipboardOptions {})`, and run the main work inside `with_clipboard() { .. }`. A copy can be pasted elsewhere only while that runs; at its end an X11 clipboard manager takes the contents over.
- Provide `Power.Live(PowerBuses.from_env())`. `Power.start` answers a value that `Power.stop` has to take.

## OAuth and transcripts

`NativeOAuthCallback.start` and `wait_for_callback` block their task. The variables of the environment come from `oauth_environment()`. A registration changes `mimeapps.list` and adds a desktop entry; `dispose` undoes it, and the next `start` undoes what a crashed omp or omb left. So tests must pass scratch directories for `HOME` and the `XDG_*` variables.

The transcript scans read the files they are given and take the time zone (the value of `TZ`) as an option.

## Tests

The tests start real programs, and signal only those. The clipboard and power tests need `Xvfb`, `xclip` and `dbus-daemon`, and fail without them. They use displays and buses of their own.

Three tests are skipped, and a full run says so, because they need a program from `oracle/`. To run one, take its `@skip` line away and set the variable:

| Test | Variable, with the path of the program |
|---|---|
| "omp undoes what a dead omb left" | `OMB_OAUTH_ORACLE`, from `oracle/oauth` |
| "arboard itself is on the other side of an X server", ".. of a compositor" | `OMB_ARBOARD_CLIP`, from `oracle/desktop` |

`OMB_TRANSCRIPT_CASES=<file>` compares other output of `oracle/transcripts` than the fixture.

`fixtures/natives.txt` has answers of upstream's code. To write it again:

```sh
cd packages/natives_sys/oracle
ln -s <checkout of omp> upstream
cargo build --release
S=$(mktemp -d)
../../../scripts/offline HOME="$S" ORACLE_SCRATCH="$S" target/release/natives-sys-oracle > ../fixtures/natives.txt
rm upstream   # Blood refuses a package with a link in it
```

`oracle/oauth` and `oracle/transcripts` are built outside of the package: copy the folder, link `upstream` in it to the checkout of omp, copy omp's `Cargo.lock` in, and run `cargo +nightly-2026-12-14 build --release --offline`. Run them only with `scripts/offline`, and `HOME` and the `XDG_*` directories in a scratch directory that holds a file `.oracle-scratch`; `oracle/oauth/run.sh` and `record.py` do that. `fixtures/transcripts.jsonl.gz` is the first 151 lines of `transcripts-oracle 7 2200`.
