# omb_builtins_host

The shell as its in-process utilities (`cat`, `rm`, `grep`, ...) see it, and what they share. Port of the host part of upstream's `crates/builtins`. What differs is in [PARITY.md](PARITY.md).

## Depend on it

```blood
Dep { name: "omb_builtins_host", allow_ffi: true, caps: [.Fs] }
```

It reads time zones and the locale from the system's files, so every package that uses it grants `.Fs`.

## Write a utility

Two functions for each one. The first says what it is, the second runs it:

```blood
pub fn whoami_utility() -> omb_builtins_host.Utility {
    omb_builtins_host.Utility { name: "whoami", command: omb_clap.Command { name: "whoami", version: "0.8.0" } }
}

pub fn run_whoami(m: omb_clap.Matches, mut host: omb_builtins_host.Host) -> i32 needs { omb_vfs.Vfs, omb_uucore.UuSys } {
    match (try omb_uucore.uid_to_user(omb_uucore.geteuid())) {
        .Ok(name) => if (try host.stdout.write_all("$name\n")) is .Err(e) { host.error("failed to print username: ${e.message()}", 1) },
        .Err(e) => host.error("failed to get username: ${e.message()}", 1),
    }
    host.status()
}
```

`omb_clap`'s `oracle/spec.py` writes the `Command` of any upstream utility.

## Its row in the table

`omb_builtins` joins all packages. Report these lines for each utility:

```blood
"whoami" => .Some(omb_builtins_x.whoami_utility()),                          // in `utility`
"whoami" => run_utility(u, move inv) { move m, mut host => run_whoami(m, mut host) },   // in `run`
```

| Upstream | Here |
|---|---|
| `Utility::USAGE_ERROR`, `RUNS_COMMANDS`, `OWNS_CANCELLATION`, `CHECKS_STDOUT_PATH`, `DEFERS_TO_PATH` | the fields of `Utility` |
| `AsyncUtility` | `holds_output: true` |
| `Process`, `ProcContext` | `is_process: true` and `run_process`, with the same `Host` |
| `rewrite_argv` | `run_rewritten` with a function of your own |
| a value parser that is a function | `run_checked` inside `provide { YourChecks }` |

## The host

| Upstream | Here |
|---|---|
| `host.stdin`, `.stdout`, `.stderr` | the same; `stdout` has no buffer |
| `writeln!(host.stderr, ..)` | `host.stderr.print("..\n")` |
| `host.stdout_writer()` | the same; end it with `defer out.release()` |
| `host.fail(code)`, `host.exit_code()` | `host.set_status(code)`, `host.status()` |
| `host.var(name)` | `host.get_var(name)` |
| `host.resolve(path)`, `host.fs()`, `host.paths()` | `host.resolve(path)`, `host.fs()`, `host.paths` |
| `BufReader`, `stdio::Source` | `Input`, `Lines` |
| `context.flush_output()` of a process builtin | `host.sync_output()` |
| `host.cancel_flag()`, `cancel_token()` | `host.cancel_source()` |
| `RunningCommand` | `CommandId` with `host.wait_command`, `wait_any_command`, `poll_any_command` |
| `host.child_env()`, `ChildEnv::command`, `forward_stderr` | `host.child_env()`, `env.start(argv, stdin, stdout)`, then `child.wait()` or `child.end()` |
| `oom::enable()` | `Invocation.raise_oom_score`, for each invocation |
| `ShellCommand::signals` | `takes_signals: true` and `host.signal_command` |

- Pass every operand through `host.resolve` before it reaches `host.fs()`.
- Read variables with `host.get_var`, never from the process.
- Errors are `omb_vfs.VfsError` everywhere. `strip_errno` words one as GNU utilities do.
- Once the utility is cancelled or its reader has gone, its messages are dropped and its status is settled for it. Do not handle either case.
- A trap in a utility ends all of omb, the session with it. Take every index, slice, conversion and sum that depends on an operand, a variable or a file as reachable: check the range first, and use saturating or checked arithmetic. Test each utility with broken input: empty operands, bytes that are not UTF-8, numbers at and beyond their limits, files cut short.
- A loop that neither reads nor calls `flush_output` asks `host.is_cancelled()`.
- A utility that writes while it reads says so: `Input.open(..)?.feeding(out)`, or `feed(out)` on `Input` and `Lines`, for every input it reads meanwhile. Then its lines go out together before the next read. Before it waits for anything else, it calls `out.catch_up()` or `out.flush()`. One that never waits calls `out.collect()` at its start. Without any of this each line is a write of its own, which is always right and slow. `testing.Ran.writes` counts the writes, and `testing.converse` proves that nobody waits in vain.
- `OpenFile`, `StreamWriter`, `Stdin`, `Input` and `ShellPaths` are handles: `share` for a worker task, `release` for each. The compiler insists.

## Programs a utility starts itself

`Host.run_command` goes through the shell, so builtins and URL paths work in it. Use it where upstream does. `host.child_env()` starts a program past the shell, as `sort --compress-program` does. Upstream's `rsync` starts `ssh` so too; whether omb gets an `rsync` of its own is not decided yet.

```blood
let env = host.child_env()
defer env.release()
let child = env.start(argv, .Some(input), .None)?      // `None` is the null device
let status = child.wait()
```

What the program says is on the utility's standard error when `wait` returns. Without a descriptor there it waits in a nameless file in the shell's `TMPDIR`, else in `/tmp`. `share` the `ChildEnv` for a worker task.

## Shared parts

| Upstream | Here |
|---|---|
| `duration::parse_duration` | `parse_duration`, nanoseconds or `FOREVER` |
| `time_zone::shell_time_zone(host)` | `host.time_zone()` |
| `root_guard::check` | `root_refusal`, the message or `None` |
| `atomic_write::replace` | `replace_file` |
| `exec_line` | `exec_room`, `argument_cost`, `ExecLine` |
| `file_backup` | `backup_options`, `backup_mode`, `backup_suffix`, `backup_display`, and `omb_uucore.backup_path` |
| `quoting_style_by_name` | the same |
| `block_size::BlockSize` | the same; `Scale.Bytes { n }` for `-k`, `-m` and `-b`, and `RefusedSize` for a wrong `--block-size` |
| `bre::bre_to_ere(pattern, backrefs, stacked, case, encoding)` | `bre_to_ere(pattern, PosixSyntax { .. })` |
| `ere_to_rust`, `fold_dotless_i`, `utf8_letter_classes` | the same; `bytes: true` is `Encoding::Bytes` |
| `date_parser::parse_date` | `parse_date` |
| `locale` | `host.locale_name`, `ctype_is_utf8`, `locale_is_utf8`, `collation_failed`, `numeric_symbols`; `locale_loads`, `codeset_is_utf8`. They need `LocaleSys` |

## Run one

```blood
provide { std.sys.Host, omb_builtins_host.testing.Machine } {
    let ran = testing.run_utility(whoami_utility(), ["--help"], testing.Setup {}) { move m, mut host => run_whoami(m, mut host) }
    assert ran.status == 0 && ran.err_text() == ""
}
```

For a utility that runs commands, `testing.run_with_programs` inside `provide { testing.Programs.Real }` runs the machine's programs and `/bin/sh`. It knows no builtins.

`testing` works over streams in memory. For real files, build an `Invocation` and call `run_utility` with it: see `host_tests.blood`. Call `std.sys.Process.ignore_sigpipe()` first when a reader may go away.

An embedding program fills an `Invocation`, implements `CommandRunner` for utilities that run commands, and calls `omb_builtins.run` on a task of its own.
