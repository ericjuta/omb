# omb_vfs

The filesystem the embedded shell, its utilities and the file tools share. It is a port of omp's `crates/vfs`. One `Fs` value sends each path either to the host or to a provider such as an in-memory tree or a remote store.

## Use it

```blood
// package.blood
ffi: Ffi {}
deps: [Dep { name: "omb_vfs", allow_ffi: true }]
```

The package that provides the layers needs both lines. Without `allow_ffi`, `check` passes and the link fails.

```blood
fn size(fs: omb_vfs.Fs, path: str) -> u64 needs { omb_vfs.Vfs } fails { omb_vfs.VfsError } {
    fs.read(std.bytes.of_str(path))?.len()
}

pub fn main() needs { std.sys.Host } {
    provide { omb_vfs.Machine, std.tasks.PoolTasks, omb_vfs.FileSystem.None, omb_vfs.ChangeSink.None } {
        let fs = omb_vfs.Fs.native()
        defer omb_vfs.Fs.release(move fs)
        match (try size(fs, "/etc/hostname")) {
            .Ok(n) => std.sys.Stdio.eprintln("$n"),
            .Err(e) => std.sys.Stdio.eprintln(e.message()),
        }
    }
}
```

Functions that touch files declare `needs { omb_vfs.Vfs }`. Tests also provide `std.sys.Host`.

`wait_fd(fd, timeout_ms)` and `wait_fds([FdWait { fd, write, either }], timeout_ms)` (`wait.blood`) are the one way in which omb waits for a descriptor, also for a pidfd, and `fd: -1` only takes the time. They need `std.sys.Clock` and `std.sys.Poll`. A C function must not wait itself (see `PORTING.md`). They may come back early, so look again at what you wait for.

Whoever runs a user's commands inside of this process provides `Host.Apart(number, environ, console)` around them. An `open` that fails with `ELOOP` may name a descriptor: `Host.whose` tells which, and the caller gives its own one of that number.

## Main types

| Type | Purpose |
|---|---|
| `Fs` | A view of the filesystem. `share`, `with_cancellation`, `with_creation_mask`, `with_change_sink`, `begin_changes` and `mount_file` return another view |
| `File` | An open host descriptor or provider handle |
| `FileSystem` | The service a provider implements. `ProviderId.kind` tells stacked providers apart |
| `ChangeSink` | The service that hears which files changed, and their text before and after |
| `ChangeCollector`, `TouchRoute` | Changes reported by another process: `report_touch`, `report_splice`, `report_touch_changes` |
| `VfsError` | `kind`, the OS `code` if there was one, and `message()` |

## Rules

- Paths are bytes (`[u8]`), so names that are not UTF-8 work. Results are `std.path.OsPath`.
- `scheme://` paths are URLs. Without a provider they fail with `NotFound`; they never resolve against the working directory.
- End every `Fs` with `Fs.release` and every `File` with `File.close` or `File.release`. The compiler insists.
- `begin_changes` reports when the last share of that view, or guard from it, is released.
- `File.release` hides a provider's close failure; `Fs.drain_closes` returns the first one.
- A cancelled view fails with `cancelled()`, which `is_cancelled` recognises.

## Tests without a disk

`omb_vfs.testing.MemFs()` is an in-memory provider. Fill it with `testing.MemTree`, then open `Fs.new(testing.MEM)`.
