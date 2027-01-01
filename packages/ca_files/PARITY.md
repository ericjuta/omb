# Parity of omb_ca_files

Upstream: omp 19.9.1, `packages/coding-agent/src`.

The answers to 1455 calls in 42 scenarios are the same as upstream's: text, failure, details and the files left behind. The fields `displayContent`, `oldText` and `newText` of the details are not compared.

## Not done yet

Each of these is refused by an error that names it, unless the table says otherwise.

| Missing | Upstream |
| --- | --- |
| a browser as the last way to draw a page of a PDF: the answer names `pdftoppm` and `mutool` instead | `read-pdf.ts` |
| a video through `video_read`, the tool of models behind the Responses API: they get the preview grid like models that take no videos | `tools/read.ts` |
| telling the user why a file that he named with `@` was not attached; the model reads it in the file's place, as in 19.8.11 | `utils/file-mentions.ts` |
| the hint that a path which is gone may stand in the archive of a `snapcompact` | `session/snapcompact-recovery.ts` |
| folders behind an address that is no file, and members of nested archives | `tools/grep.ts`, `url-filesystem.ts` |
| questions about a picture of the web, whose `?q=` belongs to the address | `read.ts` |
| bytes from an address (only text) | `read.ts` |
| edits of files on another machine | `edit/remote-mirror.ts` |
| the code of an executable (`tool:main`, `tool:imports`): only its headers are shown, and the answer says so where upstream offers its disassembler | `tools/read-binary.ts`, `disasm/*` |
| previews while the arguments of an edit still arrive | `edit/index.ts` |
| writing through an extension after the disk refused | `file-write-fallback.ts` |
| `ast_grep` and `ast_edit` on addresses that no file is behind | `tools/ast-*.ts` |
| grammars that omb does not contain are not downloaded; the answer says which files were left out | `tools/ast-*.ts` |
| the queue in which extensions change files, which belongs to their host | `file-mutation-queue.ts` |
| cards for files that a command or a cell changed: `bash` needs them, and it is in a package below this one | `file-changes.ts` |
| the resources of MCP servers for Cursor (an empty list, and none to read or download); its models can `read` them with `mcp://` | `cursor.ts` |
| context that a tool or a hook adds to a call of Cursor's server: a `ToolResultMessage` has no place for it | `cursor.ts` |

Terminal rendering belongs to the terminal interface.

## Different on purpose

- **One edit in the modes `sloppy` and `magic` stays inside one repository**, as in omp 19.9.1. A payload often quotes a file that itself has a payload for `edit`, and its `@@:open` rows then name files elsewhere. When a file of the call is not in the repository of the first (a git directory and a folder outside of all count as places of their own), nothing is written, and the model hears how to mark such a row as text. The description of `edit` says so.
- **An edit is judged as the file that the engine opens for it.** `PathPolicy.opens` in `omb_edit` reads a target, and the engine, the check for one repository, approvals and described edits all go by it. omp, also at 19.9.0, reads the target a second time for its checks, without taking `[path]` or `[path#TAG]` apart, so a copied row `@@:open [~/.bashrc]` gets past them. Nor does omb let an edit of several files go on with a file in another repository because the one that it names is missing.
- **A write is judged as the file that it changes.** `WriteTarget` reads the path of `write` once, and approvals, plan mode and the write go by it. omp, also at 19.9.0, takes `[path]` off once for its checks and twice for the write, so `[[/restricted/x]]` is judged as a file named `[/restricted/x]` below the working directory and written to the real one. In omb it is that file with brackets in both places; the same holds for an `edit` in plan mode. A member of an archive and a row of a database are judged by the file that a link leads to; omp takes the link for a file of its own. A link to something that is not there yet counts twice for `write` and `edit`: as the file that they make through it, and as the link. omp judges only the link.
- **Who deletes or moves a link is asked about the link**, and not only about the file that it leads to. omp asks only about that file, though the link is what goes. For Cursor's delete it is the same.
- **A read is judged by the files that it opens.** `open_path` finds them, for the question and for the read. So each part of a list counts, with or without selectors and filters: `a.ts:1-20;/restricted/b.ts` asks about the restricted folder, and a page of a PDF anywhere in a list counts as a program. A name with shell escapes or another spelling of macOS counts as the file that it finds, and a member of an archive or a filter (`x.json?q=.a`) as the file that a link leads to. omp judges the whole text as one name, which no folder has.
- **A write waits for an earlier `grep` or `glob` of its folder in the same message.** For ordering, a recursive search names the folder itself. For approvals, it keeps its separate tree key. A search of `src` does not delay a write in `src2`.
- **The text of a conflict is judged as its file.** `read` of `conflict://N` asks as a read of the file with the conflict does. omp judges the address, which is in no folder. `write` of `conflict://*` asks about every file with a known conflict, once the calls before it in the same message have ended, because one of them may find more. Both `conflict://N` and `conflict://*` can change only files the gate judged. A later read cannot add a file to that set, even if it was empty.
- **A missing file is not looked for in a restricted folder.** When a file is not there, `read` and `edit` take the only one with that name below the working directory, but in no mode one in a restricted folder. omp takes that one too, and has asked about the name as written, if at all.
- **A video goes out whole only when the user has turned `read.nativeVideo` on**, a setting of omb's own that a project cannot turn on, and for `@file` too. Until then a model that takes videos gets the grid like every other, and the result names the setting and what the video would cost: about 300 tokens for each second, in every later request. omp always sends the video. Its conversion to MP4 may take two minutes here, and then the grid takes its place; omp has no limit.
- **`:transcript` is off** until the user turns `read.transcripts` on, a setting of omb's own that a project cannot turn on: each transcript is one more billed request with the recording in it. omp always offers it when a model that hears is active or set for the role `vision` or `default`.
- The tags of `ast_edit` allow no line that was not seen before either, because its preview shows parts of lines; omp, also at 19.9.0, allows all lines of the file under them.
- A file is replaced at once by a finished new one. Upstream empties and fills it, so a crash can leave half of it.
- Writing into an archive keeps the archive's own permissions. A directory, pipe or device named like an archive is refused in words.
- The list of an archive's members is read again on every call; upstream keeps some.
- Converted documents are kept under names of omb's own, so omp and omb do not share them.
- A filter reads files of up to 256 MiB, has at most 1 GB for its values, and gets no environment and no modules. Upstream has no limit but the time of 30 seconds.
- Opening an archive, and a query to a database that takes long, cannot be stopped.
- JSON5 for database rows has a parser of its own. Its messages are those of Bun 1.5.0 in 31 recorded cases.
- `ast_edit` in plan mode is refused when the change is applied, as for every write.
- A change that `ast_edit` prepared is not made when it would now reach a file that was not in the preview and has omb's own rules, is in a git directory or is in a restricted folder. omp makes it and says that the preview was stale; omb does that for all other files. It writes only the files that it has just checked, so one that appears meanwhile stays as it is.
- A file in a git directory is not written, edited or deleted without a question, except in the mode `yolo`; see the PARITY.md of `omb_ca_builder`.
- An empty answer of the model that repairs an edit is refused. Upstream takes it, since a file without the broken region often parses, and so deletes up to 150 lines.
- A repair by a model compares and replaces the file in one step, so a save in between is never lost. A file that is not UTF-8 is not repaired.
- The note about another worktree is worked out after all files are written. It is absent in repositories that keep refs in tables.
- A pipe or device that takes a file's place between the look and the open is refused. Upstream waits for it.
- `read` stops after 256 GiB of one file.
- A summary is made again on every read; upstream keeps some in memory. The answer is the same.
- The arguments are checked again when a tool runs, and wrong kinds are refused in words.
- For both `conflict://N` and `conflict://*`, the disk writer checks the original text before replacing the file. If it detects an intervening edit or deletion, it rejects the resolution and keeps that file’s conflict numbers for retry.
- A conflict in a file that is not UTF-8 text is not resolved. Upstream writes such a file with its bytes damaged.
- `glob` does not follow links below `skill://`; `grep` does.
- Several replacements in one request of Cursor's server are carried out. Upstream sends them to a tool whose schema has only one replacement, which refuses them; its own test has a tool that takes anything.
- When the user stops a turn, the tools that Cursor's server started stop too. Upstream gives them no signal (`runBridgedTool` in `cursor.ts`): the turn ends at once, and a command runs on until it is done or its own time is up.
- Cursor's server gets the output of a command by whole lines, so that a secret in two halves is recognised. A secret of several lines, such as a private key, can still get out in parts while the command runs. Upstream sends every piece at once.
- The diff of an edit that Cursor's server made compares texts without secrets, so a placeholder that stands for what is in the file is no change.
- In plan mode Cursor's server cannot delete files. Upstream checks this only in its tools, and deleting for Cursor is none, so it deletes there.
- Whether Cursor's server may delete a file is asked of the tools `write` and `edit` of the session. A refusal, an unknown tool and a read of no lines are told without an event, as upstream does.
- In the edit mode `magic`, sizes of texts for the second model are counted in bytes, not in UTF-16 units. Drafts for several files are made at the same time, eight at most, and written in the order of the call.
- The preview of `ast_edit` and the draft tools of the edit mode `magic` cut a long line only where no known secret goes on. Upstream cuts at a fixed length. Secrets are hidden in the finished text, where a part of one is not recognized.
- In the edit mode `magic`, the requests about each file go out under an id of their own, as in omp 19.9.1, so that no provider takes them for the conversation or for those about another file. omp also keeps the state of the provider from one request to the next, such as a WebSocket, and closes it when the file is done. omb closes it after each request, however that ended, and uses no WebSocket. When no task is free for that within five seconds, the session stays open and the log says so. The closing itself is not limited here: the Antigravity CLI gets five seconds and is then left without a line in the log, and stopping a workflow of GitLab Duo waits for its server. The key, the limit on cost, the hiding of secrets and the record of the usage stay those of the conversation.
- The file with the picture of a PDF page is removed after the read, and the source of the result is the PDF. Upstream leaves the picture in the temporary directory and names it. What the picture lacks is told below it.
- The path of a file that Tern can show (`mediaPath`) is the one without links, as the read was judged. Upstream gives the path as it was found.
- An edit that has begun to write is not stopped between two files; the end of the call's own task still stops it.

## The same as upstream, but easy to get wrong

- An edit that Cursor's server makes, as a read and a write, has only an end event. If the program dies in between, the session file does not mention the edit.
- `mcp_approval_preflight` answers no when the user would be asked.
- Writing one file into an archive makes the archive anew from the names and bytes of its files. Modes, dates and empty directories are lost, and links become copies. `fixtures/archive_losses.json` records this for a tar with a program, a link and an empty directory.

## Tests

Ported, by upstream file:

| File | Not carried over |
| --- | --- |
| `write-line-endings` | formatting later in a batch, which `omb_ca_lsp` tests; the call is stopped before it starts, not in the middle of a scan |
| `write-byte-count`, `write-hashline-header` | |
| `write-read-selector-misfire` | |
| `write-shebang-chmod` | cases with a language server |
| `tools/write-special-files` | |
| `write-acp-fs` | the progress report |
| `read-acp-fs` | that JavaScript's `Bun.file` is not called |
| `tools/write-file-url-targets` | `vault://`, `proc://` and `ast_edit`, which belong to other packages |
| `read-edit-seen-lines` | file mentions with a cut line |
| `read-edit-out-of-cwd` | finding a file by the end of its path in the modes patch and apply_patch |
| `read-range-arguments` | addresses, the agent loop's checks, a file named like a selector, `lines` with two ranges |
| `read-single-pass` | the count of JavaScript calls |
| `tools/plan-mode-guard-local` | a session without a directory; deleting and renaming in plan mode |
| `tools/grep-exclude` | Windows drives |
| `tools/grep-pagination` | |
| `tools/multi-grep-path` | how a search is split into walks, which the answer does not show; drive letters |
| `tools/glob-directories` | drive letters; globs that another program carries out |
| `tools/search-approval-targets` | the prompt itself, which belongs to the approval gate; ast_grep |
| `tools/binary-metadata` | the calls of a disassembler; a slice table of 64 bits with too large offsets is covered by the record |
| `archive-write-concurrency` | writers in separate processes (here tasks of one process); a stop while another writer holds the lock (here before) |
| `file-mentions` | converting a workbook, and a stop between two files |
| `fetch-url-selectors`, `grep-url-selectors` | the server and the reading of addresses, which `omb_ca_web` tests; here its pages are made up |
| `tools/read-local-image` | only its cases for SVG are taken from it; pictures in other formats are in the recorded scenarios |
| `tools/read-image-question` | attachments; the key of a program that embeds the agent; levels of thinking with a model named `a:max`, which `omb_ca_models` tests |
| `utils/image-question` | the limit on cost and the journal, which `omb_ca_session` tests with `SideRequests.Session` |
| `tools/read-video` | the brightness of the second picture in the grid |
| `tools/native-media` (19.9.1) | a video that is too large to send, which gets a note beside its grid; the test of videos that are sent is `films` in `media_tests`, and that of the limits `media_limits_tests` of `omb_ca_session` |
| `tools/search-url-paths` (19.9.1) | drive letters |
| `edit/auto-repair`, `edit-auto-repair-region` | the count of requests to the model |
| `edit-auto-repair-cost-gate` | limits on cost, the journal and repeated requests, which belong to `omb_ca_session.SideRequests.Session` |
| `edit-magic` (19.9.1) | the choice of the model by a role in a whole session; the journal, which `omb_ca_session` tests; one session at the provider for all turns about a file: here each request opens its own and closes it, so the Antigravity CLI starts again for each turn |
| `edit-payload-scope` (19.9.1) | the names of a git directory on Windows |
| `edit-internal-url-targets` (19.9.1) | previews of arguments that still arrive; the question about a move in the modes patch and apply_patch |
| `edit-blackbox` | the edit modes other than replace |
| `cursor-exec` | what the program wires together in upstream (`bridgeToolMap`, wrappers of extensions, tools made for one call); the order of requests and their answers on the wire, which `omb_ai_agents` tests; resources of MCP servers; added context; the advisor; a `todo` tool, which is not ported |
| `cursor-todo-persistence` | the session file and the card, which belong to `omb_ca_session` and the terminal interface; a session without a list |
| `tools/read-archive-pdf` | the text of the PDF, which `omb_pdf_media` tests; the limit on a member's size, which `omb_utils` tests |
| `tools/read-pdf-rasterizer` | the share of black pixels, which `omb_pdf_draw` tests |
| `tools/read-routing` | only the pages of a PDF are taken from it |
| `utils/markit-cache` | leftovers of a stopped program, which `omb_utils` clears |
| `tools/read-directory-range` | sockets; ranges are in the recorded scenarios |

The recorded scenarios cover what `read-summary`, `read-multi-range`, `read-raw-line-numbers`, `read-leading-context-budget`, `block-context`, `edit-tool-details`, `tools`, `conflict-*`, `glob*`, `grep-*`, `search-url-paths`, `sqlite`, `ast-grep`, `ast-edit`, `read-archive-tar-range` and `read-pdf-line-range` test of these tools, but those files are not carried over one by one. All other test files of the slice belong to a row of the first table.

`fixtures/binaries.json` holds what upstream says of ten small executables (ELF, Mach-O, PE and universal), each whole, cut and damaged: 1723 cases.

Not proven: a read or write against a real editor, and files on network file systems. No repair was made by a real model, and no real server of Cursor made a call.
