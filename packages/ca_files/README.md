# omb_ca_files

The tools `read`, `write`, `edit`, `grep`, `glob`, `ast_grep` and `ast_edit` of the coding agent, from `src/tools` and `src/edit` of omp's coding-agent package. `omb_edit` parses and applies edits, `omb_ast` makes outlines, `omb_xfs` searches; this package turns a tool call into file reads and writes and words the answer. `PARITY.md` says what differs and what is missing.

## Use

| Tool | What the model sees | Runs | Approval |
| --- | --- | --- | --- |
| read | `read_tool(env)` | `run_read(run, turn, args)` | `read_approval`, `read_approval_targets` |
| write | `write_tool(read_active)` | `run_write(run, turn, args)` | `write_approval` |
| edit | `edit_tool(env)` | `run_edit(run, turn, args)` | `edit_approval`, `edit_approval_details`, `edited_files` |
| grep | `grep_tool(hints)` | `run_grep(run, turn, args, GrepLimits {})` | `search_approval`, `search_approval_targets`, `search_approval_details` |
| glob | `glob_tool()` | `run_glob(run, turn, args)` | the same three |
| ast_grep | `ast_grep_tool(hints)` | `run_ast_grep(run, turn, args)` | the same three |
| ast_edit | `ast_edit_tool()` | `run_ast_edit(run, turn, args)`, then `apply_ast_edit(run, data)` | `ast_edit_approval`, `ast_edit_approval_details` |

`run` says for which session a call runs, who makes it and what stops it. `turn` holds the message that the call belongs to, and where its progress goes. The functions for read, write and edit need `FileTools`, the searches `SearchTools`; `harness_tests.blood` shows a complete set of layers.

`run_ast_edit` changes nothing: it stages an action of the tool `ast_edit` with `SessionState.stage`. When the action is accepted, `StagedActions` calls `apply_ast_edit` with its data, which refuses if a file has changed since.

`extract_file_mentions` finds the paths a text names with `@`; give it only words of the user, or look at the paths as `mentions_of` of `omb_ca_cli` does, and `read_file_mentions` reads them into the message that goes before the prompt.

`FileTools` asks for seven things a program chooses: `omb_ca_web.WebPages` for addresses of the web, `omb_documents.PdfConverter` (`omb_pdf_media.NativePdf`), `omb_natives_media.SvgPainter` (`SvgPainter.Live()`, above `omb_fonts.SystemFonts`), and these four:

- `RepairModel`, the small model that repairs an edit after which a file no longer parses.
- `ImageQuestions`, for `picture.png?q=what is this`.
- `MagicEdits`, below.
- `omb_pdf_draw.PageShots`, for `doc.pdf:page2.png`: `Native`, above `PageRenderer.Native`, `omb_shell_sys.Procs` and `omb_utils.Snowflake`.

The first three have a layer `None`, which repairs nothing or refuses, and a layer `Models`, which chooses the model and asks it through `SideRequests`. The program's `SideRequests` is `omb_ca_session.SideRequests.Session`: it uses the key of the model's own provider, hides secrets, keeps to the session's limit on cost and records what was spent.

A session makes one `FileMemoryCell` and provides `FileMemory.Live(cell.share())`. It holds the versions of files that the model has seen, which tagged edits check, and the merge conflicts that were shown to it. It starts empty when the session moves to another conversation.

These functions do not ask for approval: the caller does, through `omb_ca_contract_api.ToolGates`, before it runs a call.

`touched_files(env, tool, args)` names the files a call reads or changes. A call waits for earlier calls of its message that touch the same files.

This package answers `conflict://` itself. The scheme must still be registered with `omb_ca_contract_api.UrlHandlers`, so that other tools know it.

## Changes in words

In the mode `magic` the model gives `edit` a section `# path` for each file and says in words what to change. `MagicEdits` asks another model to do it, on a draft in memory with three tools of its own that touch no file. The draft is written like any other edit, only when it still parses and the file has not changed since. `MagicEdits.Models` takes the model of `edit.magic.model` or of the role `smol`, and sends it the file, or parts of it, through `SideRequests`. With `MagicEdits.None` the mode counts as `replace`. `edit_tool` needs `MagicEdits` too.

## Cursor

Cursor's server runs tools through its client. `omb_ai.CursorExec.Session(CursorSession { env, tools, auto_approve })` carries out its calls with the session's tools, each through `omb_ca_contract_api.run_gated_tool`. It needs `CursorNeeds`; the `omb_agent.AgentTools` in it must run a call without asking, since `ToolGates` has asked already. For a model of Cursor `edit_tool` takes replacements, so `env.active_model` is set before the tools are made.

`ResultMask` hides secrets: everything the layer tells the interface, the session and the server goes through it, except the arguments, which are told as the server sent them. `ResultMask.None` is for sessions without secrets.

## What may be touched

- `write` and `edit` change the file that the call names, through `omb_edit.write_to_disk`: a new file is written beside it and takes its place. Links are followed.
- They refuse pipes, devices, sockets, a SQLite database that a program holds open, and generated files (setting `edit.blockAutoGenerated`).
- A write into an archive loses what the archive holds besides names and bytes: the modes of its files (a program is no longer executable), dates and empty directories are gone, and links become copies of their targets. omp does the same.
- A member of an archive is written by making the whole archive anew beside the old one, under a lock that omb and omp share. A row of a database is written through SQLite.
- A repair writes the edited file once more, and only if it still holds what the edit left.
- With `edit.blackbox.enabled`, edits that break a file are appended with their texts to `edit-blackbox.jsonl` in the agent directory.
- Cursor's server may delete one regular file for each call, or a link to one, if the session has `write` or `edit` and the policy of the tool `delete` allows it without a question.
- In plan mode only files below the session's `local://` directory may change. Links are followed before this is decided.
- When an editor is connected, `write` goes through it, except for `local://` files and the plan.
- A recording or video that a model hears, or that a prompt names, is copied to `attached-<kind>-<hash>` below `local://`. `read` runs `ffprobe` and `ffmpeg` on such files; the pictures go through a temporary directory that is removed.
- With `ImageQuestions.Models` a question sends the picture to the model of the role `vision`, or to another configured model that sees. `images.blockImages` forbids it, `images.questionRouting: active` allows only the model of the conversation, and `models.offline` only its provider.
- A page of a PDF is drawn into a file of the temporary directory, which is removed. When omb cannot draw it, `pdftoppm` or `mutool` is started, so this read needs the approval of a command.
- `read` opens regular files only, and never waits for a pipe that took a file's place.
- Writing to `conflict://1` replaces that conflict in its file, and only if the block still stands there as it was shown.
- `grep`, `glob` and `ast_grep` change no files. A search below `local://` first makes that directory of the session if it is missing. A member of an archive is put in a new temporary directory for the search, which is removed afterwards.

## Tests

`oracle/arguments.ts` records the schemas of the tools and what the check of their arguments says, for `schemas_tests.blood`. `oracle/tools.ts` runs upstream's own tools on the scenarios of `oracle/scenarios.ts` and writes `fixtures/tools.jsonl`; `oracle_tests.blood` repeats every step and compares texts, failures, details and the files left behind. `tools_tests.blood`, `search_tests.blood`, `container_tests.blood` and `repair_tests.blood` have upstream's own tests and those for broken input. `cursor_tests.blood` does the same for Cursor's calls. `oracle/binaries.ts` records what the headers of whole and damaged executables say, for `binary_tests.blood`. `oracle/mentions.ts` and `oracle/archive_losses.ts` record `@path` in prompts and what a write into an archive loses. To record again, run `oracle/tools.ts <output>` with `bun --no-install` (without it Bun downloads another version when packages are missing) from an upstream checkout with its packages installed, in an empty environment whose home and XDG directories are scratch.
