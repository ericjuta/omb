# Parity

Upstream: `crates/builtins/src/<utility>.rs` of oh-my-pi 19.9.1, which changed none of them since 19.8.11, which come from uutils coreutils 0.8.0 (MIT, `LICENSE-uutils-MIT`).

`chmod`, `dd`, `df` and `rmdir` of upstream follow GNU's source. Those files were not read. The four are written from the manual, from upstream's tests and from what upstream's program answers, so a case that nobody asked may differ.

## Differences

- Cross-filesystem `mv` stages a replacement file beside the destination, so a failed or cancelled copy does not discard the old destination. This needs room for both versions. The fallback removes only an empty destination directory; source entries not recorded as copied are kept and reported.
- When `cp` has to replace a destination rather than write through it, it attempts to restore the old entry if the replacement fails. `--remove-destination` still removes it first. This does not make ordinary in-place copies atomic.

- `rm.rs` names a GNU function at the place that decides which failures `-f` forgives. That function was not looked at; the list (`ENOENT`, `ENOTDIR`, `EINVAL`, `EILSEQ`) is the one that upstream's tests ask for.
- `cp` keeps its own stack. Upstream calls itself for each level.
- `cp -r` without `-p` limits the mode of a new directory by the umask, as GNU does. Upstream gives it the whole mode of the source. A new directory of `cp` and `mkdir` also keeps the set-group-ID bit that it inherits, which upstream's `cp` clears.
- On Linux `cp -r` makes a socket with `mknod`. On macOS it binds a socket as upstream does. The path must fit in `sun_path`.
- macOS has `clonefile`, not `FICLONE` or `copy_file_range`. `cp` can clone to a new name. A required clone cannot replace a file with other hard links. Automatic copies into existing files write through the open file.
- Files with holes are copied in parts of 4 MiB at most, and not 16.
- `dd` with a regular file as input and output reads only what was there at the start. Upstream does not end with `if=f of=f seek=1 bs=4`. It also stops at a directory with `conv=noerror`, where upstream tries for ever.
- On macOS `dd` rejects `direct`, `noatime` and `nocache`. They have no open flags.
- On Linux `dd` takes the flags `direct` and `nocache` and ignores them. Flags have no effect on standard input and output. Behind the last possible offset (`skip=9223372036854775807B`) it reads nothing, where upstream tells an error. `dd seek=N > file` does not cut the file.
- `dd` refuses `conv=sync` with `ibs`, and `conv=block` with `cbs`, over 4 GiB, and does not try to get the memory.
- `ln` takes `VERSION_CONTROL` and `SIMPLE_BACKUP_SUFFIX` from the shell, as `cp` and `mv` do. Upstream's `ln` looks only at what `omp` was started with.
- Where upstream's program panics and tells `internal error`, the utility goes on or refuses: `stat` with a very large negative width or `\777`, `truncate -s +18446744073709551615`.
- `chmod -R` compares each directory with the one it listed before it changes an entry. If another process exchanged it, the entry is refused. With `-L` a directory that is its own ancestor is not entered again.
- `df` without operands tells the devices apart by their number, and by their name where that cannot be read.
- No special handling of dataless files, junctions or drive letters.

As upstream does, `cp` looks for a cancellation only between files and between the parts of a file that goes through the shell's file system. A regular file of the machine is copied in one call.

## Tests

`oracle/` runs upstream's real code over a tree and records the status, both outputs and the tree afterwards: kinds, modes, times that were kept, targets, contents and hard links. A case can have a second call in the same tree, such as `stat` after `touch`. `fixtures/` has 3,061 calls, among them every letter as an option of the utilities other than `rm`, `cp` and `mv`. 15,997 random ones were compared as well (`cases.py 6000 7` and `6000 8` without `rm`, `cp` and `mv`, `4000 1` with only these): the last run had no difference but for three calls of `mv` that name the test's own directory. `df` and `mktemp` have no random calls.

The lines of an output are compared in any order, because a directory is listed in the order of its file system. Not recorded, because they hang on the machine: sizes of directories, blocks in use, the numbers of real file systems, the time and rate of `dd`, and names from `mktemp`. For `df`, `du` and `stat` such answers were compared once on one machine.

Upstream's unit tests of `cp` (10) and `mv` (7) are covered by the fixtures or ported in `failure_tests.blood`, and so are those of `rm`, except:

- `interactive_native_open_or_listing_failure_requires_confirmation` and `force_reports_a_directory_it_has_no_descriptor_to_open` lower the process's limit of descriptors. Here the listing fails with the same error through `TreeDirs`; a failure to open is not tested.
- `concurrent_forced_removals_both_succeed`: a file goes at a certain moment instead of by chance.
- `eperm_from_unlinkat_is_operation_not_permitted` needs root; the error comes from a provider here.
- `reports_a_directory_that_is_its_own_ancestor` needs root and is ignored upstream. The message has no test.
- `relative_operand_resolves_against_host_cwd`: every recorded call runs in another directory than the process.
- The tests for macOS and Windows.

Upstream's tests of the other utilities are calls in the fixtures (`UPSTREAM` in `oracle/cases.py`) or, where the answer changes from run to run, in `upstream_tests.blood` and `failure_tests.blood`. Except:

- `eperm_from_utimensat_is_operation_not_permitted` of `touch` needs root; the error comes from `RiggedHost` here.
- `df` uses `/proc` for recordings that require a mount with zero blocks and inodes. On macOS the mount-name tests use `/dev`.
- `preserve_root_refuses_recursion_on_root` of `chmod` runs over a provider that can change nothing.
- The tests for macOS and Windows.

Not tested: copies of device nodes and of files with another owner, which need root.
