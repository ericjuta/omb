# Parity of omb_ca_files

Upstream: omp 19.8.11 (6259f67), `packages/coding-agent/src`.

The answers to 1198 calls in 34 scenarios are the same as upstream's: text, failure, details and the files left behind. The fields `displayContent`, `oldText` and `newText` of the details are not compared.

## Not done yet

Each of these is refused by an error that names it, unless the table says otherwise.

| Missing | Upstream |
| --- | --- |
| reading web pages | `tools/fetch.ts`, another package |
| filters for JSON files (`a.json?q=.key`) | `read-json.ts` |
| pictures of PDF pages (`a.pdf:3:img`) and pictures inside documents | `read-pdf.ts` |
| video and audio | `read.ts` |
| searching web pages, folders behind an address that is no file, and members of nested archives | `tools/grep.ts`, `url-filesystem.ts` |
| questions about a picture | `utils/image-question.ts` |
| bytes from an address (only text) | `read.ts` |
| edits of files on another machine | `edit/remote-mirror.ts` |
| assembly of programs: they get the notice for binary files | `read.ts` |
| summaries of CPU profiles: the file is shown as text | `read.ts` |
| edit mode `magic`: the session uses `replace` | `edit/magic*.ts` |
| previews while the arguments of an edit still arrive | `edit/index.ts` |
| writing through an extension after the disk refused | `file-write-fallback.ts` |
| `ast_grep` and `ast_edit` on web pages, and on addresses that no file is behind | `tools/ast-*.ts` |
| grammars that omb does not contain are not downloaded; the answer says which files were left out | `tools/ast-*.ts` |
| the queue in which extensions change files, which belongs to their host | `file-mutation-queue.ts` |
| cards for files that a command or a cell changed: `bash` needs them, and it is in a package below this one | `file-changes.ts` |
| `@file` mentions, Cursor's file tools | `utils/file-mentions.ts`, `cursor.ts` |

Terminal rendering belongs to the terminal interface.

## Different on purpose

- A file is replaced at once by a finished new one. Upstream empties and fills it, so a crash can leave half of it.
- Writing into an archive keeps the archive's own permissions. A directory, pipe or device named like an archive is refused in words.
- The list of an archive's members is read again on every call; upstream keeps some.
- Converted documents are kept under names of omb's own, so omp and omb do not share them.
- Opening an archive, and a query to a database that takes long, cannot be stopped.
- JSON5 for database rows has a parser of its own. Its messages are those of Bun 1.5.0 in 31 recorded cases.
- `ast_edit` in plan mode is refused when the change is applied, as for every write.
- An empty answer of the model that repairs an edit is refused. Upstream takes it, since a file without the broken region often parses, and so deletes up to 150 lines.
- A repair by a model compares and replaces the file in one step, so a save in between is never lost. A file that is not UTF-8 is not repaired.
- The note about another worktree is worked out after all files are written. It is absent in repositories that keep refs in tables.
- A pipe or device that takes a file's place between the look and the open is refused. Upstream waits for it.
- `read` stops after 256 GiB of one file.
- A summary is made again on every read; upstream keeps some in memory. The answer is the same.
- The arguments are checked again when a tool runs, and wrong kinds are refused in words.
- A conflict in a file that is not UTF-8 text is not resolved. Upstream writes such a file with its bytes damaged.
- `glob` does not follow links below `skill://`; `grep` does.
- An edit that has begun to write is not stopped between two files; the end of the call's own task still stops it.

## Tests

Ported, by upstream file:

| File | Not carried over |
| --- | --- |
| `write-line-endings` | formatting later in a batch, which needs a language server; the call is stopped before it starts, not in the middle of a scan |
| `write-byte-count`, `write-hashline-header` | |
| `write-read-selector-misfire` | |
| `write-shebang-chmod` | cases with a language server |
| `tools/write-special-files` | |
| `write-acp-fs` | the progress report |
| `read-acp-fs` | that JavaScript's `Bun.file` is not called |
| `tools/write-file-url-targets` | `vault://`, `proc://` and `ast_edit`, which belong to other packages |
| `read-edit-seen-lines` | file mentions |
| `read-edit-out-of-cwd` | finding a file by the end of its path in the modes patch and apply_patch |
| `read-range-arguments` | addresses, the agent loop's checks, a file named like a selector, `lines` with two ranges |
| `read-single-pass` | the count of JavaScript calls |
| `tools/plan-mode-guard-local` | a session without a directory; deleting and renaming in plan mode |
| `tools/grep-exclude` | Windows drives |
| `tools/grep-pagination` | |
| `tools/multi-grep-path` | how a search is split into walks, which the answer does not show; drive letters |
| `tools/glob-directories` | drive letters; globs that another program carries out |
| `tools/search-approval-targets` | the prompt itself, which belongs to the approval gate; ast_grep |
| `archive-write-concurrency` | writers in separate processes (here tasks of one process); a stop while another writer holds the lock (here before) |
| `edit/auto-repair`, `edit-auto-repair-region` | the count of requests to the model |
| `edit-auto-repair-cost-gate` | limits on cost, the journal and repeated requests, which belong to whoever provides `RepairModel` |
| `edit-blackbox` | the edit modes other than replace |
| `utils/markit-cache` | leftovers of a stopped program, which `omb_utils` clears |
| `tools/read-directory-range` | sockets; ranges are in the recorded scenarios |

The recorded scenarios cover what `read-summary`, `read-multi-range`, `read-raw-line-numbers`, `read-leading-context-budget`, `block-context`, `edit-tool-details`, `tools`, `conflict-*`, `glob*`, `grep-*`, `search-url-paths`, `sqlite`, `ast-grep`, `ast-edit`, `read-archive-tar-range` and `read-pdf-line-range` test of these tools, but those files are not carried over one by one. All other test files of the slice belong to a row of the first table.

Not proven: a read or write against a real editor or language server, and files on network file systems. No repair was made by a real model.
