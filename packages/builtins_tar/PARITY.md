# Parity of omb_builtins_tar

Port of `tar.rs` in upstream's `crates/builtins` (omp 19.8.11), with the parts of the `tar` crate (tar-rs 0.4.46) that it uses: header fields, `Builder`, and the reading of `Archive::entries`. It targets Linux x86_64.

It runs inside the shell's worker, on archives from anywhere. Where upstream would write outside the extraction root, lose a file or miss that an archive is damaged, this `tar` does what GNU tar 1.35 does, or is stricter. "GNU" below means what `/usr/bin/tar` 1.35 did when it was run on the same archive on 2026-12-29.

## Left to the system's `tar`

The shell runs the `tar` on `PATH` instead (`tar_lacks_option`) for:

- **Compressions other than gzip and zstd**: bzip2, xz, lzip, lzma, lzop and compress, for which omb has no codec. They are chosen as GNU chooses them:
  - by an option: `-j`, `-J`, `--bzip2`, `--xz`. `--lzip`, `--lzma`, `--lzop`, `-Z` and `-I` go there like every option that this `tar` does not have;
  - by the suffix with `-a` when creating: `.bz2`, `.tz2`, `.tbz2`, `.tbz`, `.xz`, `.txz`, `.lz`, `.lzma`, `.tlz`, `.lzo`, `.Z`, `.taZ`;
  - by the magic bytes of a `-f` archive when reading without a compression option, or by its suffix when its first bytes say nothing. A file that starts with a valid tar header is a plain archive, whatever its first member is called (`BZh1`, `LZIP`).
- **Files that root extracts.** Root restores owners and whole modes, and nothing here changes an owner. `-t`, `-c` and `-O` stay here for root too.

To look at the archive, `tar_lacks_option` pins the named file, read against the shell's working directory, with `O_PATH`, which opens nothing for reading, and checks the pinned file. Only a regular file is then opened through `/proc/self/fd`, read-only, without waiting and never as a controlling terminal, and its first 512 bytes are read. A FIFO, device or socket is never opened, even one swapped in under the name between the look and the open. Nor is a name for a descriptor (`/dev/stdin`, `/dev/fd/N`, `/proc/PID/fd/N`): it means the shell's descriptor, and the look would reach the worker's own.

When this `tar` runs all the same, it refuses with status 2:

- `xz compression is not supported by the shell's tar, and no tar was found on PATH`, for an option, a suffix or a file that the shell has looked at;
- `Archive is compressed. Use -J option`, for a pipe, a descriptor or a FIFO, into which nobody has looked. This is GNU's answer for standard input, and with the option the system's `tar` runs. GNU also gives it for gzip and zstd, which are detected here, as upstream does;
- `extracting as root is left to the system's tar, ..`. With `--no-same-owner` root's files are extracted here, as an ordinary user's are: with the umask, and without special bits unless `-p` is given. GNU then restores the whole mode.

## Differences

- **gzip output is a series of members**, one for each MiB of the tar stream, because omb's gzip encoder works one member at a time. gzip, GNU tar and this `tar` read such a stream whole, and `gzip -t` accepts it. The compressed bytes also differ from flate2's, and the header says OS 3 (Unix) where flate2 says 255.
- **A compressed archive is read to its end**, after the members are listed or extracted, so that a wrong checksum or length and data after the stream are reported, with status 2, by `-t` and `-x` alike. Upstream stops at the end of the tar archive and reports none of them. GNU reports them while what follows the archive fits into a pipe: with 300 MB of zeros after the last member it ended with 0 on a wrong checksum. Zeros after gzip data are padding, as for gzip. The read ends at once when the command is cancelled, and does not start when the reader of the listing has gone. A plain archive is not read further, as with GNU.
- **Decoder messages are omb's**: `invalid gzip header`, `corrupt deflate stream`, `corrupt gzip stream does not have a matching checksum` (also for a wrong length) and `decompression OK, trailing garbage ignored` for gzip. For zstd they are `Unknown frame descriptor` (also for what follows a frame), `Restored data doesn't match checksum`, `Frame requires too much memory for decoding` and `Data corruption detected`. A stream cut short is `Unexpected EOF in archive`, as upstream's. Upstream passes on the decoder's own text, which may differ in other cases. zstd frames may use windows of up to 128 MiB, libzstd's default limit.
- **A command can be cancelled between two steps of the decoder** (256 KiB), and while it matches `--exclude` patterns. It ends with status 130.
- **`--exclude` takes time in proportion to the name and the pattern.** Upstream tries every part of a name against every other, which for a name of 1 MiB with many slashes does not end. The answers are the same.
- **A GNU long name, long link or PAX record set above 1 MiB is refused**: such a set is read into memory whole, inside the shell's worker. Upstream reads any size. For the same reason `Removing leading '/' from member names` is said for at most 32 different prefixes.
- **GNU sparse members are listed but not extracted**, also with `-O`: `NAME: Cannot extract a GNU sparse member`, status 2. This covers the type `S` and the three formats in PAX archives (0.0, 0.1, 1.0), which upstream extracts as they are stored: under a name such as `GNUSparseFile.1/name`, without the holes. They are listed as GNU lists them, by their real name and size, and the members after them are read. Upstream rebuilds the type `S`.
- **Volume labels and parts of files.** A label (`V`) is named among the members and makes no file. A member that goes on from another volume (`M`) is refused with `NAME: Cannot extract -- file is continued from another volume`, status 2. The long listing adds `--Volume Header--` and `--Continued at byte N--`. All that is GNU's. Upstream extracts both as regular files. The label of a PAX archive is not listed.
- **A name with a trailing slash is a directory**, also in archives from before POSIX, where its type is that of a file (NUL, `0` or `7`), as with GNU. Upstream makes a file of it.
- **Set-user-ID, set-group-ID and sticky bits come only with `-p`**, as with GNU. A directory keeps those that it has. On Linux every directory made below one with the set-group-ID bit, also a missing parent that has no member of its own, gets that bit and the group from the system when it is made, and keeps them. Upstream sets the bits of the member always.
- **A link or FIFO that cannot be made costs nothing.** Where something stands already, it is made under a name of its own (`.tar-` and a number) in the same directory, and then renamed over what stands there. A hard link to the file that is there already succeeds and changes nothing; GNU tar writes such a member for a file that is named twice. Upstream removes the old file first. GNU keeps it when the target is missing, but loses it when the target is a directory.
- **Directory modes and mtimes are set at the end and only on the directory that was extracted.** Later members may have replaced a directory, or one on the way to it, with a symlink that leads elsewhere. So a directory is remembered by its real path and its device and inode, and is left alone when either differs. For several members of one directory the last counts, as with GNU. The modes are also set when an archive breaks off, as with GNU. Upstream follows the symlinks, and lets the first member win.
- **The extraction root is the real path of `-C` or the working directory**, found once at the start. When its name leads through a symlink that lies inside the root itself, a member may replace that symlink, and with upstream the members after it land where the new one leads.
- **Only a directory may stand for the extraction root itself.** Another kind of member whose name is the root (`./` as a regular file with data, `.` as a symlink) is refused with `NAME: Cannot open: Is a directory`, status 2. Upstream would remove an empty root to put the member there.
- **A member name longer than 4095 bytes is refused** with `File name too long`, before a directory of it is made.
- **A directory that `tar -c` is already inside is refused**: `NAME: File system loop detected; not dumped`, status 2. Examples are a symlink to `.` or `..` under `-h`, or a bind mount. The walk keeps its own stack instead of recursing, so a deep tree cannot exhaust the worker's stack. Upstream recurses, and GNU tar 1.35 has no such check: under `-h` it follows `l -> .` until names are too long or the kernel reports a loop, and two such links make it write paths without end.
- **An archive on standard output is not stored in itself** (`tar -cf - . > backup.tar`), as one named by `-f`. GNU does the same, but not when it compresses. Upstream stores it.
- **Times before 1970 are read**, from GNU's negative numbers and from PAX records, as GNU reads them. It also warns of an `implausibly old time stamp`. Upstream takes the number for one far in the future.

These differences from GNU tar come from upstream. Directories are archived in byte order, not in readdir order. `-T` lists are taken verbatim, with no `-C` lines. `--overwrite` replaces files as the default does. A member name that contains `..` is refused instead of having its prefix stripped. Device nodes are not extracted. A damaged header ends the read. `-c` stores a time before 1970 as 1970. An archive that would contain itself is announced with `file is the archive; not dumped`, where GNU says `archive cannot contain itself; not dumped`. Headers follow tar-rs: the checksum is 7 octal digits and a NUL, where GNU writes 6, a NUL and a space.

## Tests

The tests of `tar.rs` are ported, except the bzip2 and xz round trips. They are replaced by tests of how those formats are refused and deferred: by option, by suffix and by magic; a relative and an absolute `-f`; a FIFO operand that must not be opened; and a relative name read against each working directory. `omb`'s own tests in `tar_tests.blood` cover:

- the path safety of extraction: absolute symlinks as parents, a member in a symlink's place, a directory replaced by a symlink, members standing for the root, and hard links out of the root;
- long names, hard links and FIFOs in a round trip, and damaged and truncated archives;
- the quoting of names, header numbers, and GNU wildcards;
- a FIFO with a writer waiting to open it is not opened by the look at the archive;
- cancellation during the skip of a 16 GiB member, and the skip's own check with an input that knows nothing of the cancel;
- the decoder's staged input stays within one input chunk on a gzip stream of about 650 to 1;
- `-h` with `l -> .`, a second such link, and `up -> ..`, and a tree some 2000 levels deep;
- archives made by GNU tar 1.35 (`fixtures/`, made with `--format=gnu` and `--format=pax`, plain, gzip and zstd), which must list as that tar lists them (`gnu.tar.tv`) and extract whole.

`hostile_tests.blood` has a test for each difference above that keeps an archive from doing harm or a user from losing data. `--exclude` is compared there with a plain reading of the rules, on all patterns of up to 4 and all names of up to 5 characters of a small alphabet. The `sparse-*` fixtures are one file with six pieces of data and an ordinary file after it, made by GNU tar 1.35 with `-S` and `--format=gnu`, or `--format=pax` and `--sparse-version` 0.0, 0.1 and 1.0. The tests run as an ordinary user would, also when root runs them.

GNU tar 1.35 listed and diffed (`tar -d`) archives made by this `tar`, plain, gzip and zstd, against the files they came from, with no difference. That check was run by hand.
