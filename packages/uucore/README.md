# omb_uucore

What the shell's own utilities share: quoting names, number and size formats, checksums, modes, users and groups, mounts, backups, and safe work on directory trees. It is a port of the parts of the crate `uucore` 0.8.0 that omp uses, with `os_display`. `PARITY.md` lists what differs.

```blood
fn remove_empty(root: str, name: str) needs { omb_uucore.Traversal } fails { omb_vfs.VfsError } {
    let dir = omb_uucore.DirFd.open(root, true)?
    defer omb_uucore.DirFd.close(move dir)
    dir.unlink_at(name, true)?
}
```

| File | Purpose |
|---|---|
| `display`, `quoting_style` | `quote` and `maybe_quote` for messages, `escape_name` for `ls` |
| `num_parser`, `extendedbigdecimal`, `bigdecimal`, `format` | Decimal numbers of any size, and the float formats of `printf` for `seq` |
| `parse_size`, `parse_time`, `human` | `10K`, `1.5h`, and sizes for people |
| `sum`, `checksum`, `block_hash`, `encoding` | All digests of `cksum`, their names and lengths, and the encodings of `basenc` |
| `version_cmp`, `ranges`, `fast_inc`, `glob` | `sort -V`, `cut -f`, counting in place, `*` patterns |
| `mode`, `fs`, `fsext`, `time` | `chmod` modes, permissions, paths, mounts, file times |
| `safe_traversal` | `DirFd`: work below a directory that links cannot lead astray |
| `entries`, `signals`, `pipes`, `hardware`, `i18n` | Users and groups, signal names, `splice`, CPU features, locales |
| `backup_control`, `update_control`, `shortcut_value` | `--backup`, `--update`, shortened option values |

## Rules

- Names and paths are bytes (`[u8]`). A `str` can be passed as it is.
- Functions never read the environment. The caller passes the values of `VERSION_CONTROL`, `LC_ALL` and so on, because each shell has its own.
- To walk a tree that others can change, open every directory below the first with `open_subdir(name, false)`. Do not go back to paths.
- End each `DirFd` with `DirFd.close`. The compiler insists.
- Calls on the machine need `UuSys`; `Traversal` is `UuSys` with `std.os.Libc`. A package that provides `UuSys` needs:

```blood
deps: [Dep { name: "omb_uucore", allow_ffi: true }]
ffi: Ffi {}
```
