# omb_builtins_tar

`tar` as a utility that runs inside the shell. It creates, lists and extracts tape archives the way upstream's `crates/builtins/src/tar.rs` does: GNU tar 1.35's command line, messages and statuses (0, or 2 after errors), and its listing. It writes and reads headers the way upstream's `tar` crate does. gzip and zstd are done here. The other compressions, and extracting files as root, are left to the system's `tar`. [PARITY.md](PARITY.md) lists what differs.

[omb_builtins_host](../builtins_host/README.md) explains how a utility runs. The table row in `omb_builtins` is `../builtins/extras_tar.blood`:

```blood
omb_builtins_host.run_rewritten(move u, move inv, { argv => omb_builtins_tar.rewrite_tar(argv) }) { move m, mut host => omb_builtins_tar.run_tar(m, mut host) }
```

`rewrite_tar` expands GNU's old-style first word (`tar czf - dir`). `omb_builtins.lacks_option` asks `tar_lacks_option` whether the shell should run the system's `tar` instead. It does so for bzip2, xz, lzip, lzma, lzop and compress and for what root extracts, and `cwd` is the shell's working directory. The utility needs `TarNeeds`.

## Where things are

| File | What is in it |
|---|---|
| `tar.blood` | the utility, the command line and its old style, the configuration, `tar_lacks_option`, the messages, the quoting of names, and the names and patterns (`--exclude`, `--strip-components`, the prefixes removed from names) |
| `tar_header.blood` | a 512-byte header as tar-rs writes and reads it: octal and base-256 numbers, the checksum, ustar's prefix, PAX records |
| `tar_codec.blood` | the archive's bytes: the file or standard stream, gzip and zstd in both directions, padding to whole records |
| `tar_write.blood` | `-c`: files, directories, symlinks, hard links, FIFOs and devices, GNU long names |
| `tar_read.blood` | `-t` and `-x`: the members with their GNU long names and PAX records, member operands, and extraction into the root: where a member may go, what it may replace, and what is done at the end |
| `tar_list.blood` | the names `-t` and `-v` write, and GNU's long listing |

## What it reaches

Every path goes through the shell's filesystem view and is resolved against the shell's working directory. This covers the archive, `-C` directories, `-T` lists and the files archived or extracted. `tar` reads standard input only for `-f -` (the default) and `-T -`. It writes the archive, `-O` data and its listings to standard output, and its messages to standard error. It starts no program and opens no connection. `tar_lacks_option` runs before the command. It reads at most 512 bytes, and only of a regular file named by `-f`.

Extraction writes only below the extraction root, which is the real path of `-C` or of the working directory:

- It never writes through a symlink, and it refuses a parent reached through a symlink that leads out of the root.
- What is done after other members were extracted, setting the modes and times of directories, first makes sure that the path still leads to the directory that was extracted. Whoever adds work of that kind has to do the same.
- It removes what a member replaces: a file, a symlink or an empty directory of the same name. A link or FIFO is made first and then renamed into its place, so one that cannot be made costs no file. A regular file or directory cannot be: what stood there is gone before it is written, as with GNU tar.
