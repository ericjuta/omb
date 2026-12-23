# Parity of omb_ca_files

Upstream: omp 19.8.11 (6259f67), `packages/coding-agent/src`.

The answers to 699 calls in 25 scenarios are the same as upstream's: text, failure, details and the files left behind. The fields `displayContent`, `oldText` and `newText` of the details are not compared.

## Not done yet

Each of these is refused by an error that names it, unless the table says otherwise.

| Missing | Upstream |
| --- | --- |
| reading web pages | `tools/fetch.ts`, another package |
| members of archives, read and write | `read-archive*.ts`, `write.ts` |
| SQLite tables, read and write | `read-sqlite.ts`, `sqlite-reader.ts` |
| filters for JSON files (`a.json?q=.key`) | `read-json.ts` |
| PDF and office documents | `read-pdf.ts` |
| video and audio | `read.ts` |
| searching web pages, folders behind an address that is no file, and members of nested archives | `tools/grep.ts`, `url-filesystem.ts` |
| progress of a glob while it runs | `tools/glob.ts` |
| questions about a picture | `utils/image-question.ts` |
| bytes from an address (only text) | `read.ts` |
| edits of files on another machine | `edit/remote-mirror.ts` |
| assembly of programs: they get the notice for binary files | `read.ts` |
| summaries of CPU profiles: the file is shown as text | `read.ts` |
| edit mode `magic`: the session uses `replace` | `edit/magic*.ts` |
| repair of an edit by a model: the edit is applied with its warning | `edit/auto-repair.ts` |
| the notice that a checkout changed under the session | `edit/checkout-notice.ts` |
| previews while the arguments of an edit still arrive | `edit/index.ts` |
| the setting that hides finished edits from the model | `edit/blackbox.ts` |
| writing through an extension after the disk refused | `file-write-fallback.ts` |
| the tools ast_grep and ast_edit | `tools/*.ts` |
| `@file` mentions, Cursor's file tools | `utils/file-mentions.ts`, `cursor.ts` |

Terminal rendering belongs to the terminal interface.

## Different on purpose

- A file is replaced at once by a finished new one. Upstream empties and fills it, so a crash can leave half of it.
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
| `write-read-selector-misfire` | archive members |
| `write-shebang-chmod` | cases with a language server |
| `tools/write-special-files` | SQLite |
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
| `tools/read-directory-range` | sockets; ranges are in the recorded scenarios |

The recorded scenarios cover what `read-summary`, `read-multi-range`, `read-raw-line-numbers`, `read-leading-context-budget`, `block-context`, `edit-tool-details`, `tools`, `conflict-*`, `glob*`, `grep-*` and `search-url-paths` test of these tools, but those files are not carried over one by one. All other test files of the slice belong to a row of the first table.

Not proven: a read or write against a real editor or language server, and files on network file systems.
