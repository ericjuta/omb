# Parity with upstream `crates/iso`

Upstream is that of omp 19.9.1, where only Windows has changed since 19.8.11 (`6259f67`). Every Linux backend and every public item is ported.

On macOS `LinuxReflink` clones files with `clonefile` and `Rcopy` is the portable fallback. There is no separate `Apfs` backend. Open-descriptor `FICLONE`, overlay mounts and lazy no-follow unmounts are unavailable.

Windows block-clone and ProjFS stay in `BackendKind` but are unavailable.

## API

| Upstream | Here |
|---|---|
| `backend(kind)`, `dyn IsolationBackend` | methods on `BackendKind`: `probe`, `start`, `clone_tree`, `stop`, `diff` |
| `BackendKind::native()`, `default_backend()`, `backend_kind()` | `NATIVE` |
| `auto_order()` | `AUTO_ORDER` |
| `omp_iso::cow` | namespace `omb_iso.cow`; its errors are `omb_vfs.VfsError`, and `clone_open` takes descriptor numbers |
| `IsoError::unavailable(..)`, `other(..)` | `IsoError.Unavailable(..)`, `.Other(..)` |
| process-wide statics | the `Session` service |
| `mount`, `umount2`, `ioctl` | the `Kernel` service |

## Different on purpose

- **Guard on the destination.** Upstream deletes whatever is at `merged`, the source included. Here `start` and `clone_tree` fail with `IsoError.UnsafeDestination`, before they touch anything, when `merged` is or holds `lower`, `/` or the home directory. For `Overlayfs` the same goes for `upper` and `work`, which it deletes too.
  - Symlinks and `..` are resolved first. Directories are compared by path, by device and inode, and by their place on the filesystem, which finds bind mounts.
  - The home directory is both the one in `HOME` and the one in `/etc/passwd`.
  - A `merged` inside `lower` is allowed, as upstream: `git worktree add` below a repository needs it. The copy must not meet itself: git has to ignore the place, or `skip` has to name it.
  - Limits: it does not look inside overlays, so it misses a source whose overlay keeps its files in a directory being deleted. Another process can still move directories after the check. `stop` is not told the source, so it has no such check.
- **Guard on what `stop` removes.** Upstream removes whatever is at `merged`; `git worktree remove` and `btrfs subvolume delete` follow a link there and delete somebody else's worktree or subvolume. Here `stop` fails with `IsoError.UnsafeDestination` when `merged` is a symbolic link, and when it is not the directory that `start` made, by device, inode and creation time.
  - Only the process that made a view has that record. For a view of another process, or one named by another path, only links are refused.
  - An overlay is unmounted first, since it hides its directory; `upper`, `work` and `merged` then stay. `umount2` follows no link at the end of the path.
  - `Btrfs.start` takes a link at its destination away itself, without the tool.
- **Programs that a repository names.** `Rcopy` and `diff` run git without hooks, file system monitor, external diff and text conversion. Filters run, for they make the files what they are.
- **FIFO in a tree.** Upstream blocks forever opening one (`Rcopy`, plain `diff`). Here it fails with the text of `fs::copy` for a source that is no regular file.
- **Cancelled task.** Upstream runs `git` on a thread that cannot be cancelled. Here a cancelled `start` kills its `git` and fails; `stop` runs to its end.
- **Paths that are not UTF-8.** std starts a child with text arguments only, so `Btrfs` and `Rcopy` or `diff` on a git tree refuse such a `lower` or `merged`. omp passes these paths as strings already. Names inside a tree may be any bytes, as upstream.
- **Untracked path that is not UTF-8.** Upstream's error ends with Rust's decoder text; here with the path.
- **Trailing slash.** `Rcopy` and `Overlayfs` drop one from `merged`, so it shows in no message.
- **`.cow-clone-*` temporaries** end in a random number instead of the process id and a counter.
- **Directory listings** are read whole before the walk. An error partway fails before the first entry is copied.

## Known upstream bugs, kept

- `git diff` output that is not UTF-8 gives no changes at all, not an error.
- In a git tree, a path with a space is cut at the first one: `un tracked/x` is reported as `tracked/x b/un tracked/x`. The patch text is right.
- A failed reflink clone cannot remove a read-only directory it had already finished, so part of `merged` stays.
- Overlay options are not escaped: a `,` or `:` in `lower` or `merged` breaks the mount.

## Tests

Upstream has 21. The 17 that apply on Linux are ported under their own names. Dropped: `apfs` 1, `projfs` 2, `rcopy` 1 (Windows directory links).

33 more cover what upstream leaves to its callers or to a real machine: a round trip per backend, symlink safety, the guards of `start` and `stop`, both git states, the `cow` rules, `resolve`, and every command given to `btrfs` and `zfs`.

| Backend | How it is tested |
|---|---|
| `Rcopy` | for real |
| `LinuxReflink` | for real when `TMPDIR` is on a filesystem that clones |
| `Overlayfs`, kernel | for real, in a private user and mount namespace |
| `Overlayfs`, `fuse-overlayfs` | for real in that namespace when it is installed |
| `Btrfs`, `Zfs` | against stand-ins for the tool and the filesystem; never against a real one |

The tests for bind mounts run in that namespace too. Nothing is mounted outside it, and every destructive path runs below a directory the test made. `/` and the real home directory are given only to the check, never to `start`.

`start`, `diff` and `stop` of `Rcopy`, `LinuxReflink` and the kernel overlay were also compared with the Rust original on 760 random trees, with and without git: same results, patches, contents, modes and file times.
