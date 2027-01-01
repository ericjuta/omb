# omb_vfs parity

Ports upstream `crates/vfs` at 19.9.1, which has changed since 19.8.11 only for Windows. No Linux behaviour is known to be missing. Windows code, including `msys.rs`, is not ported.

## Exports with another shape

| pi-vfs | omb_vfs |
|---|---|
| `Fs` and its blocking twin, async file traits | one `Fs` and one `File`; Blood has no `async` |
| `Arc<dyn FileSystem>`, `Arc<dyn FileHandle>` | the `FileSystem` service, with `ProviderId` and `HandleId` naming the instance |
| `Arc<dyn ChangeSink>` | the `ChangeSink` service and `SinkId` |
| `Clone`, `Drop` | `share`, and `release` or `File.close` |
| `io::Error` | `VfsError { kind, code, text }` |
| `Fs::copy` | `Fs.copy_file`; Blood reserves `.copy` |
| `Fs::ptr_eq` | `Fs.same_view` |
| `ReadDir` iterator | `Vec<DirEntry>`; `DirEntry.metadata` and `file_type` take the `Fs` |
| `File::read(&mut [u8])` | `File.read` appends to a `Bytes` |
| `std::time::SystemTime` | `SystemTime`, seconds and nanoseconds, so times before 1970 survive |
| `decode_touch_path` | none: on Linux it returns its input, and paths here are already bytes |
| the global touch route table | the `TouchRoutes` service |

## Behaviour that differs

- `read_dir` reads the whole directory first. An error partway fails the call; upstream yields it as one entry and goes on.
- On macOS a wait for something to read is cut into naps of 1 to 100 ms, each with a fresh registration. While the writer of a FIFO is blocked on a full pipe, neither `poll` nor `kqueue` reports the data that is there, and a single long wait would hang. `shell_base` waits the same way.
- On macOS the mount snapshot's device identity comes from `f_fsid`; a later mount can make `stat` on the mount path report a different device.
- `File.release` closes a provider's file before it returns. Upstream closes in the background.
- Cancelling asks a running provider call to stop, and the caller waits until it does. If the call succeeds anyway, its result stands. Upstream drops the call.
- Reads that can block look at the descriptor for 5 ms, then let other tasks run for 5 ms, so data or cancellation can be noticed about 10 ms late.
- `Fs.with_collector` is added: units of work done through such a view count to the collector, so that a program and a utility of one command give one report. `ChangeCollector` can also take a touch back (`distrust`), and tell that something was missed (`has_missed`) or that somebody worked for it unseen (`has_unseen`). Several that change files for one collector each take a part of it (`part`) and say when they are done (`settle`); a file that is different after that was changed by somebody else, and `ChangeSink.note_foreign` says so before `changed` (`parts.blood`). It says the same of what a part has only brought: the target of a rename, a link or a copy and all below it, what `Fs.note_unpacked` names, and a file with just the content of another one that was read. A file that the scope has made itself can be moved and copied on. `ChangeSink.hides_move` lets a sink say that nothing may be told of a file under the new name that a rename, a link or a copy gives it.
- `Host.Apart` is added: the filesystem for a shell inside of this process, which keeps back what is this process's below `/proc` (descriptors, `environ`, `mem`, `cwd`, every write) and `/dev/tty`. On Linux it judges by what opens, with `openat2`; before Linux 5.6 it follows the path itself. A number below `/proc/self/fd` is a descriptor of the shell, also when this process has none with that number. On macOS it follows links, checks for `/dev/fd` and opens the resolved path with `O_NOFOLLOW_ANY`. Upstream compares the text of the path in the shell and in its utilities, so that a link to `/proc/self/fd/N` reaches omp's own file.
- `Fs.read_dir_apart` lets the shell supply its own list of descriptors. `Host.list_apart` checks the open directory before it reads any names. It returns `None` for this process's descriptor directory, not for an empty directory or another process's descriptors. Ordinary `read_dir` and the rules for opening files do not change.
- A mounted directory can supply `DirectoryView` through its handle. On Linux the owner reopens the pinned directory through procfs for each listing. This preserves the offset and checks the open directory before reading entries. Child paths use the current directory name after a device and inode check. A concurrent rename after this check can still affect later path lookups. macOS lacks the procfs reopen and reports this operation as unsupported.

## Tests

Upstream has 47. 37 are ported:

- 35 of the 37 in `tests.rs`, and both in `file.rs`.
- Dropped as Windows-only: `drive_relative_paths_resolve_against_the_shell_cwd_not_the_process_cwd`, `native_path_metadata_matches_the_open_file_identity`, and the 8 in `msys.rs`.

12 more cover what upstream leaves to other crates or to Rust's standard library: host calls, error text, path rules, mount types, `MemFs`, pool limits, guards, access reports, excluded parents and narrower tokens.

Two ports check something slightly different:

- `dropped provider files close once and drain`: the close is inline, so there is no background task to wait for.
- `whole file reads end at the token`: there is no async runtime, so it runs on the thread pool.
