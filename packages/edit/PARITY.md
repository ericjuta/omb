# omb_edit parity

Port of `crates/edit` (omp 19.8.11) for Linux: the modes `replace`, `patch`, `apply_patch`, `hashline` and `sloppy`, previews of arguments that are still arriving, snapshots and tags, the path policy, notebooks, prompts and grammars.

## Missing

Nothing that works on Linux. The Windows path prefixes are not looked for in paths of files.

## Shape

| Upstream | Here |
|---|---|
| `ModeEngine` objects, `engine_for` | `engine_inspect`, `engine_preview`, `engine_stage` with the mode |
| `omp_ast` called directly | the service `Syntax`; `Syntax.Ast` asks `omb_ast`, `Syntax.None` knows no language |
| the trait `EditWriter`; its host writes the file | the service `EditWriter` with the layer `EditWriter.Disk`, or `write_to_disk` |
| `WriteRequest` | also has `expected`, what the file must still hold |
| `Location::Disk` | `Location`, bytes of a path |
| `Clone` and `Drop` of `EditStore` and `Session` | `share`, `release` |
| `Patch`, `Tokenizer` | `parse_hashline_patch`, `HashlineTokenizer` |
| `include_str!` | constants in `prompts.blood`, which a test compares with `prompts/` and `grammars/` |

## Files are not lost

omp's host truncates a file and writes into it. `EditWriter.Disk` differs on purpose:

- The new text is written beside the file, forced to disk and renamed over it. After a crash or on a full disk the file holds the old text or the new one.
- An edit is refused when the file no longer holds what the edit was made from.
- Mode, owner and extended attributes stay. A symbolic link stays a link. A file with several names, or whose owner cannot be copied, is overwritten in place, and gets its old bytes back when that fails.
- A new or moved file never replaces one that is there.

## Behaviour

- `MV` of the hashline mode refuses a destination that exists, as the patch modes do. Upstream overwrites it.
- An unchanged notebook cell keeps its numbers beyond the precision of a double, and its `\r\n`. Upstream rounds and rewrites them.
- Arguments in JSON nested deeper than 256 levels are not repaired while they arrive.
- In the modes `apply_patch` and `patch`, an added row that has the text of an old row at another indentation keeps the indentation of the patch, also when the hunk matched only loosely. Upstream then gives it the indentation of the old line, so a hunk that moves a line in or out can leave it where it was.
- In the mode `patch`, a hunk is refused when one of its removed blank rows would fall on a line with text. When the file lacks the blank line, upstream deletes the line next to the hunk, or joins it to the new text if the hunk has no context.

Later than 19.8.11:

- In the body of an `apply_patch`, every row that begins with a blank, `+` or `-` is content (`8edad2109`, `6d1a4ec08`), also when it reads `--- x` or `+++ x`, as rows of Markdown, Lua or SQL do. 19.8.11 takes such rows for file headers and drops them without a word. The one exception is the file header of a git diff before the first hunk (`3dfdf34f`, `1d8c7027`, `febfe80f`, and from `15fdb1a1` that a bare `@@` may follow when the header names the file).
- The rows that a hunk leaves unchanged keep every byte they have in the file, however loosely they matched, in the modes `apply_patch` and `patch` (`aa565d9c`, `d19c7613`). 19.8.11 can write the patch's spelling in their place, or another line. One gap stays, as upstream: when `patch` finds a hunk only after it has collapsed repeated rows, the ones left are adapted as before.
- The description of the mode `sloppy` says that files in another repository need their own call (`912419108`); `omb_ca_files` refuses the others.
- When a find of several lines misses, the suggested retry corrects each of its lines, or there is none (`a68762c1`, `17edf827`). 19.8.11 puts the one closest line in place of all of them, so the retry loses or repeats the others. One case goes beyond upstream: a blank first row of the find never takes in the text of the line above it.

Kept from upstream, though you may not expect it:

- A file with both `\r\n` and `\n` is written with the kind that comes first.
- A file without a final newline gets none, and no blank rows at its end either: a patch that deletes its last row takes the blank ones before it along.
- A notebook loses its byte order mark and final newline.
- When a write in a call with several files fails, the files before it stay written.

## Tests

507 upstream, 505 here, some of them joined into one test. Left out: `plain_prefix_rebuilds_only_disk_and_unc_verbatim_prefixes` (Windows) and `snapshot_lookups_share_seen_line_provenance` (whether two results are the same `Arc`).

Added: `disk_writer_tests.blood` lets calls of the filesystem fail or change the file in between. `oracle_tests.blood` runs 300 generated edits, 60 for each mode, of which upstream refuses 132, and compares previews, replies, refusals and files with those of upstream. `fixtures/oracle.rs` made them. With `OMB_EDIT_ORACLE` it runs a longer file; 15,000 edits had no difference.

`fixtures/oracle.jsonl` was recorded from 19.8.11. Four cases were changed by hand to what the later code does: 98 and 118 for the retry of a missed find, 203 and 208 for unchanged rows.

`fixtures/apply_patch/scenarios` is from OpenAI Codex, under Apache-2.0; its licence is beside it.
