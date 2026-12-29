# Parity of omb_builtins_tar

Port of `tar.rs` in upstream's `crates/builtins` (omp 19.8.11), with the parts of the `tar` crate (tar-rs 0.4.46) that it uses: header fields, `Builder`, and the reading of `Archive::entries`. It targets Linux x86_64.

## Differences

- **bzip2 and xz go to the system's `tar`.** omb has no bzip2 or xz codec. The shell runs the `tar` on `PATH` in these cases: `-j`, `-J`, `--bzip2` or `--xz`; `-a` with a suffix of theirs when creating (`.bz2`, `.tz2`, `.tbz2`, `.tbz`, `.xz`, `.txz`); and, when reading without a compression option, a `-f` archive whose first bytes are bzip2's or xz's magic. To decide that last case, `tar_lacks_option` pins the named file, read against the shell's working directory, with `O_PATH`, which opens nothing for reading, and checks the pinned file. Only a regular file is then opened through `/proc/self/fd`, read-only, without waiting and never as a controlling terminal, and at most 6 bytes are read. A FIFO, device or socket is never opened, even one swapped in under the name between the look and the open. Without a `tar` on `PATH`, or for an archive on standard input, `tar` ends with `tar: xz compression is not supported by the shell's tar, and no tar was found on PATH` (or `bzip2`), status 2.
- **gzip output is a series of members**, one for each MiB of the tar stream, because omb's gzip encoder works one member at a time. gzip, GNU tar and this `tar` read such a stream whole, and `gzip -t` accepts it. The compressed bytes also differ from flate2's, and the header says OS 3 (Unix) where flate2 says 255.
- **Decoder messages are omb's**: `invalid gzip header`, `corrupt deflate stream` and `corrupt gzip stream does not have a matching checksum` for gzip. For zstd they are `Unknown frame descriptor`, `Restored data doesn't match checksum`, `Frame requires too much memory for decoding` and `Data corruption detected`. A stream cut short is `Unexpected EOF in archive`, as upstream's. Upstream passes on the decoder's own text, which may differ in other cases. zstd frames may use windows of up to 128 MiB, libzstd's default limit.
- **Skipping a member asks for cancellation between decoder steps.** A command cancelled while it skips a large member, during a list or a selection, ends promptly with status 130.
- **A GNU long name, long link or PAX record set above 1 MiB is refused**: such a set is read into memory whole, inside the shell's worker. Upstream reads any size.
- **GNU sparse members (`S`) are listed but not extracted**: `NAME: Cannot extract a GNU sparse member`, status 2. With `-O` they are written as stored. Upstream rebuilds their holes.
- **A directory that `tar -c` is already inside is refused**: `NAME: File system loop detected; not dumped`, status 2. Examples are a symlink to `.` or `..` under `-h`, or a bind mount. The walk keeps its own stack instead of recursing, so a deep tree cannot exhaust the worker's stack. Upstream recurses, and GNU tar 1.35 has no such check: under `-h` it follows `l -> .` until names are too long or the kernel reports a loop, and two such links make it write paths without end.
- **Only a directory may stand for the extraction root itself.** Another kind of member whose name is the root (`./` as a regular file, `.` as a symlink) is refused with `NAME: Cannot open: Is a directory`, status 2. Upstream would remove an empty root to put the member there.
- **A directory replaced before the end keeps its target's mode.** Directory modes and mtimes are set at the end, as upstream does. A directory that a later member has replaced, for example with a symlink, is left alone. Upstream would change the mode and mtime of whatever the symlink points to.

These differences from GNU tar come from upstream. Directories are archived in byte order, not in readdir order. `-T` lists are taken verbatim, with no `-C` lines. `--overwrite` replaces files as the default does. A member name that contains `..` is refused instead of having its prefix stripped. Device nodes are not extracted. A damaged header ends the read. Headers follow tar-rs: the checksum is 7 octal digits and a NUL, where GNU writes 6, a NUL and a space.

## Tests

The tests of `tar.rs` are ported, except the bzip2 and xz round trips. They are replaced by tests of how those formats are refused and deferred: by option, by suffix and by magic; a relative and an absolute `-f`; a FIFO operand that must not be opened; and a relative name read against each working directory. `omb`'s own tests cover:

- the path safety of extraction: absolute symlinks as parents, a member in a symlink's place, a directory replaced by a symlink, members standing for the root, and hard links out of the root;
- long names, hard links and FIFOs in a round trip, and damaged and truncated archives;
- the quoting of names, header numbers, and GNU wildcards;
- a FIFO with a writer waiting to open it is not opened by the look at the archive;
- cancellation during the skip of a 16 GiB member, and the skip's own check with an input that knows nothing of the cancel;
- the decoder's staged input stays within one input chunk on a gzip stream of about 650 to 1;
- `-h` with `l -> .`, a second such link, and `up -> ..`, and a tree some 2000 levels deep;
- archives made by GNU tar 1.35 (`fixtures/`, made with `--format=gnu` and `--format=pax`, plain, gzip and zstd), which must list as that tar lists them (`gnu.tar.tv`) and extract whole.

GNU tar 1.35 listed and diffed (`tar -d`) archives made by this `tar`, plain, gzip and zstd, against the files they came from, with no difference. That check was run by hand.
