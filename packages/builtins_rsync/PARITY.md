# Parity of omb_builtins_rsync

Upstream has an rsync of 57,000 lines, a clean-room one of version 3.5.1 that speaks the protocol, also between two local directories. This one only does the local part. It is written after upstream's code and after what upstream's rsync and the installed rsync 3.2.8 do with the same files. The source of rsync was not read. Messages have the places of 3.5.1 (`at main.c(1412) [sender=3.5.1]`).

## When it runs

Only where `PATH` has no `rsync`: `rsync` is in `AFTER_PATH` of [`extras.blood`](../builtins/extras.blood), the one place that decides it. It stays there until a comparison with the installed rsync leaves no difference that is not explained. An rsync that omb brings along does not count as `PATH`.

## Refused

Where there is no other rsync, these end with an error before anything is read or written. When `rsync` leaves `AFTER_PATH`, they are what still goes to the program on `PATH`.

- Everything with another machine: `host:path`, `rsync://`, `-e`, the daemon.
- Every option that is not in the [README](README.md), among them `-L`, `-P`, `--progress`, `-b`, `--link-dest`, `--files-from`, `--filter`, `--delete-excluded`, `-A`, `-X`, and more than one `-v`.
- Usage errors, so that they have rsync's words.
- Root, who may keep owners and make devices, and macOS, whose rsync has other options.
- A source directory that is the target, in it, or above it, also by a link or by a second mount of the target.

## Differences

- **After an error in a source nothing is deleted.** All sources are read before anything is written, and an unreadable directory is noticed then. A file is opened only when it is copied: when that fails, or its bytes cannot be read, `--delete-after` deletes nothing, but `--delete`, `--delete-before` and `--delete-during` have deleted before, as rsync's. rsync also reads the directories while it deletes, so it may have deleted in the directories before; and with a source that is not there at all it deletes in the others.
- **One directory alone, to a place that is not there** (`rsync -a s new`), makes `new/s`, as the installed rsync does. Upstream's sometimes makes `new` a file, or ends with 23.
- A source directory that cannot be entered (`s/`) is left out with an error, as by the installed rsync. Upstream's takes over its mode, and locks the target.
- New directories keep the group bit that they have from the one above (`g+s`), and an error comes before the target is made, or after it, as with the installed rsync where the two are not the same.
- **The bytes in the last lines of `-v` and `--stats`** are those of the files. rsync counts its protocol. The lines of `--stats` about the file list and the disk blocks are left out.
- **The order of the lines** is that of the files, with what is deleted in a directory in front of it. rsync has several processes, whose lines come in blocks.
- **A file that cannot be read, where the target has a directory, a link or a pipe**: that stays. rsync takes it away before it finds out.
- Hard links (`-H`): which of the names is copied and which become links to it can be another one than with rsync, and so the letters of `-i` and the count of `--max-delete` that was left. The files are the same. With `--size-only` the first name whose size fits is the one that stays, and the others become links to it. With `-u` something newer in the place of one of the names stays; rsync replaces it.
- **With `--ignore-existing`, a link or a file that stands in the place of a directory** stays, and what is in the source directory is left out, with one error and status 23. rsync tries each name, with an error for each, and sets the time of the link or the file. Some of the installed rsyncs write through a link to a directory. It also ends with 0 where it had nothing to try, and with 23 or 25 where it looked for something to delete.
- When no source is there, `created 1 directory for` names the directory above the target, not the target.
- With `-u` something newer stays, also when it is a directory in the place of a file, as with the installed rsync. Upstream's, and rsync's manual, replace it.
- A pipe or a socket that takes the place of a link gets the source's mode under the umask without `-p`; rsync gives it the link's 0777.
- **Every write that fails ends the run** with 11, and nothing is deleted after it: a full disk, a quota, a file too large, an error of the disk. rsync does the same.
- **`--remove-source-files` keeps more.** A source stays when no copy stands under its name, when it changed since the list was made, and when the copy is the same file, by a hard link or a second mount. The installed rsync has the last rule too, with these words.

## Tests

The tests copy and delete small trees, with the lines, statuses and messages of rsync. Most are about what must stay: the target when a source is missing or cannot be read, what a link leads to, what `--max-delete` protects, everything with `-n`, a source that was not copied or has changed, and all after a cancel.

By hand, on 2026-12-31, this rsync and the installed 3.2.8 got the same 5118 generated trees: 2000 with random options, every pair of 29 options that touch deleting three times over, and 1900 more with `--ignore-existing`, `--remove-source-files -H` and `--delete-after`. In 1927 a source had an error: a name that is not there, a directory or files that cannot be read. In half of them, and in all of the last 1900, links stood in place of directories of the target, at every depth, to a directory outside of it that has the same names. Compared were the status, the lines, and of source, target and that directory every name, content, mode, group, time and link. This one refused 318, most for two ways of deleting at once.

- It changed nothing outside of the target. The installed one changed the mode of an outside directory through a link twice.
- What it deleted or replaced, 3.2.8 deleted or replaced too, but for two runs with `-H`. In one 3.2.8 broke off with `protocol incompatibility (code 2)` before it did anything. In the other the source could not be read, and with `--size-only` this one took another name of the target for the one that is up to date. In two more 3.2.8 hung.
- 129 runs differed, all in the ways above: 76 with `--ignore-existing`, 44 after an error in a source, where this one keeps more, and 9 in letters, in `g+s`, or in a mode that 3.2.8 does not copy exactly.

Another 1200 trees with `-H` had links and pipes with several names, without `-l` or without `--specials`, and directories in their places. Where 3.2.8 did not break off, this one deleted nothing that 3.2.8 kept. It broke off in five of them.

Mounts were tried by hand in a user namespace: the target mounted a second time as the source, and a directory of the source mounted in the target. Upstream's got 1000 trees too; besides its two faults with one directory alone and with a locked source it differs in the group bit and in `-u`.
