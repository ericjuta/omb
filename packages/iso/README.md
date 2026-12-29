# omb_iso

Gives a task a writable view of a source tree without a deep copy, and shows what the task changed. It is a port of omp's `crates/iso`.

## Use it

```blood
// package.blood
ffi: Ffi {}
deps: [Dep { name: "omb_iso", allow_ffi: true }, Dep { name: "omb_vfs", allow_ffi: true }]
```

Any package that provides the layers needs these lines, tests included. Without `allow_ffi`, `check` passes and the link fails.

```blood
fn patch_of(lower: str, merged: str) -> str needs { omb_iso.Iso } fails { omb_iso.IsoError } {
    for kind in omb_iso.resolve(.None).candidates {
        let started = try kind.start(lower, merged)
        if started is .Err(e) {
            // This backend does not work for this path: try the next one.
            if e.is_unavailable() { continue }
            fail e.clone()
        }
        // ... work in `merged` ...
        let changes = kind.diff(lower, merged)?
        kind.stop(merged)?
        return changes.unified_text()
    }
    ""
}

pub fn main() needs { std.sys.Host } {
    provide { omb_iso.Machine } { /* ... */ }
}
```

Functions that use a backend declare `needs { omb_iso.Iso }`. Programs and tests provide `std.sys.Host` and `omb_iso.Machine`.

## Backends

| Kind | How | Needs |
|---|---|---|
| `Btrfs` | `btrfs subvolume snapshot` | `lower` is a subvolume root |
| `Zfs` | snapshot and clone | `lower` is a dataset's mount point |
| `LinuxReflink` | a tree of `FICLONE` or `clonefile` file clones | btrfs, XFS with reflink, bcachefs, APFS; one filesystem |
| `Overlayfs` | kernel overlay, or `fuse-overlayfs` | root or a user namespace, or that tool |
| `Rcopy` | `git worktree`, or a recursive copy | nothing |

`AUTO_ORDER` is this order. `Apfs`, `WindowsBlockClone` and `Projfs` exist as names only and are always unavailable.

## Functions

| Call | Does |
|---|---|
| `kind.probe()` | Says whether the host has what the backend needs, and why not |
| `resolve(preferred)` | Lists the available backends in fallback order |
| `kind.start(lower, merged)` | Makes the view |
| `kind.diff(lower, merged)` | Lists the changes, with patch text for `git apply` |
| `kind.stop(merged)` | Takes the view down. Stopping one that is gone is fine |
| `clone_candidates(preferred)`, `kind.clone_tree(lower, merged, skip)` | Clones a tree without the top-level names in `skip` |
| `cow.clone_file(src, dst)`, `cow.clone_open(src_fd, dst_fd)` | Clones one file. `cow.is_unsupported(e)` means copy it instead |

## Rules

- **`start` and `clone_tree` delete whatever is at `merged`.** They fail with `UnsafeDestination` first if that is or holds `lower`, `/` or the home directory. Do not fall back on that error: it means the path is wrong.
- `stop` also deletes `merged`, and is not told the source. Give it only a path you started.
- `Overlayfs` also deletes `upper` and `work` beside `merged`. Give each view a parent directory of its own.
- `probe` looks at the host, not the path. Handle `Unavailable` from `start` and go on to the next candidate.
- A binary file has no `diff` text. Read its bytes from `merged`, or from `lower` when it was removed.
- Paths are bytes. `Rcopy` on a git tree, `Btrfs` and `diff` in a git tree need them to be UTF-8.
- `start` in a cancelled task fails; `stop` still works there.

## Tests

`scripts/pkg test iso --show-output` prints a `NOT RUN on this host` line for each backend this machine cannot run. Without the flag, `blood test` hides the output of tests that pass.
