# omb_edit parity

Port of `crates/edit` (omp 19.9.1) for Linux: the modes `replace`, `patch`, `apply_patch`, `hashline` and `sloppy`, previews of arguments that are still arriving, snapshots and tags, the path policy, notebooks, prompts and grammars.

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

An edit changes only what it was asked to change. `exact_bytes_tests.blood` checks this for all modes with tabs, blanks at the end of rows, both line endings, a byte order mark and a missing last newline. For that, omb differs from upstream:

- In a file with both `\r\n` and `\n`, every line that an edit leaves alone keeps its ending. A new line gets that of the line whose place it takes, or of the one above. Upstream writes the whole file with the kind that comes first. One limit: which lines were left alone is found by comparing the texts before and after. When neighbouring lines have the same text but different endings, and the edit removes or adds one of them, the one that stays can get the ending of the other.
- A hunk that only removes rows removes them with their line break. In the mode `patch`, without context, upstream leaves a blank row in their place, and one line break when nothing else is left of the file.
- When a patch removes the last row of a file without a final newline, the blank rows above it stay. Upstream removes them too.
- When `patch` finds a hunk only after it has collapsed repeated rows, the unchanged ones left keep the text of the file too. Upstream adapts them to the patch.
- A notebook keeps its byte order mark, its line endings and its final newline. Upstream drops the first and the last and writes `\n`.

Other differences:

- A hunk of the mode `patch` that would match beyond the last line is refused. Upstream panics, which only ends the call there; in omb it would end the program.
- `MV` of the hashline mode refuses a destination that exists, as the patch modes do. Upstream overwrites it.
- An unchanged notebook cell keeps its numbers beyond the precision of a double, and its `\r\n`. Upstream rounds and rewrites them.
- Arguments in JSON nested deeper than 256 levels are not repaired while they arrive.
- In the modes `apply_patch` and `patch`, an added row that has the text of an old row at another indentation keeps the indentation of the patch, also when the hunk matched only loosely. Upstream then gives it the indentation of the old line, so a hunk that moves a line in or out can leave it where it was.
- In the mode `patch`, a hunk is refused when one of its blank rows would fall on a line with text, and the row is removed or a new row would have no other place than beside it. When the file lacks the blank line, upstream deletes the line next to the hunk, joins it to the new text if the hunk has no context, or puts the new row next to a line that the hunk does not name. Other unchanged blank rows are accepted as in upstream, such as one that a model writes after `@@`.
- A refusal shows a row of up to 240 characters whole. Of a longer one it says how long it is and, in `apply_patch`, at which character the first difference is. Upstream cuts rows after about 80 characters. omb hides secrets in the finished message, where it would not recognize a part of one. For the same reason a refused match of a part of a line does not say what else the line has, and `sloppy` offers a copy-ready correction only when it covers whole lines.
- One limit of that: a secret of several lines, such as a private key, is recognized by its first and last line. When a refusal shows only rows from its middle, they are not hidden.
- In the retry that `sloppy` suggests for a missed find of several lines, a blank first row never takes in the text of the line above it.

Kept from upstream, though you may not expect it:

- Blank rows that a patch adds at the end of a file without a final newline are left out.
- `sloppy` removes the text of a last row without a final newline, but not the line break above it.
- A notebook is written with an indentation of one space, as Jupyter does, whatever it had.
- Without context, a hunk of the mode `patch` may match a part of a line, and then changes only that part.
- When a write in a call with several files fails, the files before it stay written.

## Tests

All tests of upstream are here, some of them joined into one, but for three: `plain_prefix_rebuilds_only_disk_and_unc_verbatim_prefixes` and `resolves_tmp_under_the_temp_dir` (Windows), and `snapshot_lookups_share_seen_line_provenance` (whether two results are the same `Arc`).

Added: `disk_writer_tests.blood` lets calls of the filesystem fail or change the file in between. `oracle_tests.blood` runs 300 generated edits, 60 for each mode, of which upstream refuses 132, and compares previews, replies, refusals and files with those of upstream. `fixtures/oracle.rs` made them. With `OMB_EDIT_ORACLE` it runs a longer file.

`fixtures/oracle.jsonl` was recorded from `crates/edit` of 19.9.1, but with `crates/diff` and the other crates of 19.8.11: 19.9.1 takes its diff from `stencil-diff`, which is in another repository and was not at hand. Two cases were changed by hand: 221, because omb leaves no blank row there, and 229, because its refusal does not quote the rest of a line. Of 15,000 further edits, 80 differed, each for a reason named under "Behaviour". That was before hunks with an unchanged blank row on a line with text were refused and long rows were no longer cut; the comparison was not made again since.

`fixtures/apply_patch/scenarios` is from OpenAI Codex, under Apache-2.0; its licence is beside it.
