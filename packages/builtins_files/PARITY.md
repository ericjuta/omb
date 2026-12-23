# Parity

Upstream: `crates/builtins/src/{rm,cp,mv}.rs` of oh-my-pi at 6259f67 (19.8.11), which come from uutils coreutils 0.8.0 (MIT, `LICENSE-uutils-MIT`).

## Missing for now

`chmod`, `dd`, `df`, `du`, `ln`, `mkdir`, `mktemp`, `readlink`, `realpath`, `rmdir`, `stat`, `touch` and `truncate`.

## Differences

- Cross-filesystem `mv` stages a replacement file beside the destination, so a failed or cancelled copy does not discard the old destination. This needs room for both versions. The fallback removes only an empty destination directory; source entries not recorded as copied are kept and reported.
- When `cp` has to replace a destination rather than write through it, it attempts to restore the old entry if the replacement fails. `--remove-destination` still removes it first. This does not make ordinary in-place copies atomic.

- `rm.rs` names a GNU function at the place that decides which failures `-f` forgives. That function was not looked at; the list (`ENOENT`, `ENOTDIR`, `EINVAL`, `EILSEQ`) is the one that upstream's tests ask for.
- `cp` keeps its own stack. Upstream calls itself for each level.
- `cp -r` makes a socket with `mknod`. Upstream binds one, which gives the same file.
- Files with holes are copied in parts of 4 MiB at most, and not 16.
- Only Linux: nothing of `clonefile`, dataless files, junctions and drive letters.

As upstream does, `cp` looks for a cancellation only between files and between the parts of a file that goes through the shell's file system. A regular file of the machine is copied in one call.

## Tests

`oracle/` runs upstream's real code over a tree and records the status, both outputs and the tree afterwards: kinds, modes, times that were kept, targets, contents and hard links. `fixtures/` has 643 calls. 4,000 random ones were compared as well (`cases.py 4000 1`); none differed, apart from 23 that named the test's own directory. The lines of an output are compared in any order, because a directory is listed in the order of its file system.

Upstream's unit tests of `cp` (10) and `mv` (7) are covered by the fixtures or ported in `failure_tests.blood`, and so are those of `rm`, except:

- `interactive_native_open_or_listing_failure_requires_confirmation` and `force_reports_a_directory_it_has_no_descriptor_to_open` lower the process's limit of descriptors. Here the listing fails with the same error through `TreeDirs`; a failure to open is not tested.
- `concurrent_forced_removals_both_succeed`: a file goes at a certain moment instead of by chance.
- `eperm_from_unlinkat_is_operation_not_permitted` needs root; the error comes from a provider here.
- `reports_a_directory_that_is_its_own_ancestor` needs root and is ignored upstream. The message has no test.
- `relative_operand_resolves_against_host_cwd`: every recorded call runs in another directory than the process.
- The tests for macOS and Windows.

Not tested: copies of device nodes and of files with another owner, which need root.
