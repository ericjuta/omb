# omb_utils parity

Port of `packages/utils` of omp 19.9.1, but for `dirs` and `read-selector` (see there). Fixtures and recorded results come from omp 19.8.11 (`6259f67`) run with Bun 1.5.0; what 19.9.1 changed since is tested with the cases of its own tests.

Class:

- **a**: ported here, or done by Blood's `std` or a `pkg/*` library.
- **b**: waits for a package that is not ported yet.
- **c**: exists only for the JavaScript runtime.

Windows, musl and WebAssembly code is left out everywhere and is not listed again.

## macOS

- The client identity stays `linux-x64` on macOS, where omp says `darwin-arm64`. Project paths keep `/private/tmp` and `/private/var`, where omp drops `/private`, so the two do not find each other's sessions of such a directory.
- macOS has no child subreaper. The supervisor follows observed parent links, including across later reparenting. It can miss a child orphaned before a scan, a traced child or a process hidden from inspection. It does not signal an unverifiable identity. SIGKILL of the supervisor itself prevents cleanup.
- macOS has no abstract Unix sockets. Native omb file locks use open-file-description locks, which end when the last open description closes. The abstract-socket probe returns `ENOTSUP`; it cannot detect an older omp owner on macOS.
- `eventfd` uses an unnamed pipe on macOS. It is a wakeup, not an event counter.
- `set_process_name` names the calling thread on macOS. It does not change the process name shown by `ps`.
- macOS has no Linux `oom_score_adj`. Raising the score is unavailable.
- macOS has no Linux cgroups. Both host limits are absent.
- Process start tokens on macOS are epoch microseconds, not Linux boot ticks. Names and arguments are absent if the kernel withholds them or they are not UTF-8. A process without a controlling terminal has no foreground group.
- Darwin SIGEMT and SIGINFO have no Linux signal number. Reaping a child killed by either returns `ENOTSUP`; `ptree` does not yet report this error as an ending.

## Missing

- `registerSqliteQuarantineRelease` stores callbacks. Its one user, `agent-storage`, also compares `sqlite_file_identity` before it reuses a connection; settle it when that is ported.
- Class b below.

## Modules

| Upstream module | Class | Here |
|---|---|---|
| `abortable`, `async` | a | same names, on `CancelToken` |
| `acp`, `acp/connection`, `acp/transport`, `acp/stream` | a | `omb_utils.acp` |
| `acp/protocol` | a | method names and the version; the rest are types, so payloads are `std.json.Value` and unknown fields survive |
| `acp/schema` | a | `omb_utils.acp` in `acp/schema.blood`, on `omb_omptype`. `safeParse` and `parse` are one `Validator.check`, whose failure holds the issues and the message. `undefined` has no JSON form, so an optional member is absent, null or set |
| `aes-gcm` | a | `aes_gcm`, on `std.crypto` |
| `ansi-escape` | a | `ansi_escape` |
| `ar/*` | a | `omb_utils.ar`; gzip, deflate and zstd are `std.compress` behind upstream's error text |
| `binary` | a | `binary` |
| `bounded-json` | a | `bounded_json` |
| `browsers` | a | `browsers`, over the service `BrowserDownload` |
| `bun/*` (19.9) | c | stands in for Bun under other runtimes |
| `bytes` | c | tells `ArrayBuffer`s apart |
| `cgroup` | a | `cgroup` |
| `chalk`, `color` | a | `omb_utils.chalk`, `color` |
| `cli` | a | `omb_utils.cli` |
| `dataless-files` | | macOS only |
| `dates` | a | `omb_utils.dates`, on `omb_js_date` |
| `dirs` | a | `dirs`, service `Dirs` |
| `docx`, `docx/*` | a | `omb_utils.docx` |
| `dom`, `dom/*` | a | `omb_utils.dom` |
| `dotenv-pin` | a | `dotenv_pin` |
| `edit-input-paths` | a | `edit_input_paths` |
| `env` | a | `env`, `env_file`, service `Env`; `isCompiledBinary` is c |
| `executable` | a | `executable` |
| `fetch-retry` | a | `fetch_retry`; the transport is passed in |
| `file-lock` | a | `file_lock`, on `std.os` open-file-description locks |
| `format` | a | `format` |
| `frontmatter`, `yaml-config` | a | same names, on Blood's `yaml` |
| `fs-error` | a | `fs_error`, on `std.sys.IoError` |
| `graphemes` | a | `graphemes`: `std.text` splits, a generated table has `Bun.stringWidth`'s widths |
| `headers` | a | `headers` |
| `held-file` | a | `held_file`, on `omb_sqlite` |
| `incoming-json` | a | `incoming_json` |
| `index` | a | `structuredCloneJSON` and `cloneJsonTree` are `.clone()` |
| `jit-dump` | c | keeps JavaScriptCore's JIT dump to one process |
| `json` | a | `json`, `js.stringify`, `js.stringify_indent` |
| `json-lexer`, `json-parse` | a | same names; `json_tree` is `JSON.parse` |
| `laps`, `loop-phase`, `oom`, `pid`, `process-name`, `timing-buffer` | a | same names |
| `logger`, `logger/rotating-file` | a | `omb_utils.logger`, behind `std.Log` |
| `lru` | a | `lru`, on Blood's `cache` |
| `marked`, `marked/*`, `marked-list` | a | `omb_utils.marked`, `marked_list` |
| `materialize-string` | c | detaches a JavaScript substring from its source |
| `math-delimiters` | a | `math_delimiters` |
| `mermaid-ascii` | a | in `omb_mermaid`: `render_mermaid_ascii`, `render_mermaid_ascii_safe`, `mermaid_blocks` |
| `mime`, `peek-file` | a | same names |
| `path`, `path-tree` | a | same names |
| `postmortem` | a | `omb_utils.postmortem` |
| `process-qos` | | macOS only |
| `procmgr` | a | `omb_utils.procmgr` |
| `project-trust` (19.9) | a | `project_trust`; each package that reads files of the project asks it |
| `prompt`, `template` | a | `omb_utils.prompt` |
| `ptree` | a | `omb_utils.ptree`, over the service `ProcessTable` |
| `readability`, `readability/*` | a | `omb_utils.readability` |
| `regex`, `regex/*` | a | the package `omb_js_regex`; `regex/literal-test` is `literal_test` here |
| `regex/{jit,scanner,scanner-prefix,native-exec}` | c | generate code for the JavaScript engine and wrap its own `RegExp` |
| `runtime-install` | c | installs npm packages and patches Bun's module resolver; belongs to the `bun` extension host |
| `sanitize-text`, `tab-spacing` | a | same names; they include `Bun.stripANSI` and `Bun.Glob` matching |
| `seeded-random`, `slash-command`, `slugify`, `snowflake`, `version` | a | same names |
| `read-selector` (19.9) | a | `omb_ca_contract_data`, where its functions were before; compaction has to get it from there |
| `shake-text`, `spill-url`, `view-split` | a | same names |
| `sqlite` | a | `sqlite`, `sqlite_salvage`, on `omb_sqlite` |
| `stream` | a | `stream` |
| `temp` | a | `temp`; the remove and rename retries act only on Windows, so use `std.sys.Fs` |
| `terminal-output-guard` | a | `terminal_output_guard` |
| `test-runtime` | a | `PI_TEST_RUNTIME` only; Bun's entry file name is c |
| `tls-fetch` | a | `tls_fetch`: the extra CA certificates; the transport applies them |
| `turndown`, `turndown/*` | a | `omb_utils.turndown` |
| `type-guards` | a | `std.json.Value` has them; `string_property` is added, `toError` and `errorMessage` are c |
| `unset-env`, `which` | a | same names |
| `vterm`, `vterm/*` | a | `omb_utils.vterm` |
| `worker-host` | a | the selectors; the worker inbox is c |

`js`, `posix`, `bun_hash`, `os_host`, `collate`, `process_table` and `error` have no upstream module: they hold JavaScript's string and number rules, `node:path`, `Bun.hash`, host facts, `localeCompare`, the process list of `pi-natives` and the plain `Error`.

## Differences

### Prompts

- All 432 files under upstream's `packages/*/src/**/*prompts*` render and format byte for byte as upstream's engine does, over 4,516 generated renders and 1,296 formattings, error text included: `prompt_corpus_tests.blood`.
- Compiled templates are not cached behind `render`. Keep a `Template` to reuse one.
- A filter or a `$` substitution of the caller comes through `Hooks`, not a global registry.
- Tracked items are named by an id (`Value.tracked`), since a value has no identity here. `==` between two lists is false.
- `tagged` without a nonce takes one from the text's SHA-256 instead of a random one. The text still cannot hold its own closing tag.
- Misusing an anchor fails with a `TemplateError` whose line is 0, where upstream throws an `Error`.

### DOM, Readability, Turndown

- `insert_before` puts an earlier sibling in the right place; upstream lands one position too far.
- Where Readability climbs to the document node upstream throws a `TypeError`; here it stops at the root element.
- Very deep markup converts; upstream runs out of stack.
- `&constructor;` and other names of JavaScript object members are not entities.
- Not ported, having no consumer outside `collab-web`: events, `DOMWindow`, `style`, `classList` editing, `dataset`, `Attr` nodes, reflected properties, `importNode`, `adoptNode`, `compareDocumentPosition`, `splitText`, string arguments of `append`, the `outerHTML` setter, `getElementsBy*`, `head`, the title setter, `visibilityChecker`.

### JSON and streams

- A lone surrogate reads as U+FFFD.
- Nesting stops at 1,000 levels.
- `read_jsonl` survives a `\uXXXX` escape split between chunks and keeps its place after invalid UTF-8; Bun's reader does neither.
- `parseJsonlLenientAsync` only yields to the event loop and is c.

### Archives

- `ByteSource.Http` works against its `HttpFetch` service. The real layer is `omb_http.HttpFetches`.
- Valid xz files with the ARM64 filter decode; upstream has a sign error and refuses them.
- A RAR4 member over 4 GiB is read at its full size; upstream ignores the high half.
- Damaged input can get another message than upstream's in two cases: gzip past the in-memory limit, and zstd tables ("Data corruption detected" for "Dictionary is corrupted").
- Past the in-memory limit, a gzip member after zero bytes is decoded; upstream stops there.
- Compressed bytes differ from zlib's and libzstd's. The contents are the same.
- `locale_compare` stands in for `localeCompare`: exact for single characters up to U+024F except four titlecase digraphs; later characters sort by code point.
- ASAR header JSON nests at most 256 levels.
- `mtime_ms` is a whole number.

### Markdown and DOCX

- Tokens hold byte ranges of their document, not text. Extensions are one trait, `marked.Extension`.
- Left out, having no consumer: marked's `async`, `gfm`, `pedantic`, `silent` and `walkTokens` options, `Lexer.rules`, and DOCX `styleMap` and `includeDefaultStyleMap`.
- 20,000 nested quotes lex; upstream throws a `RangeError`.
- DOCX XML nested deeper than 1,000 elements is an error.
- Letters and numbers next to `_` emphasis are Unicode 16 (Blood's tables); Bun's `RegExp` has 17.

### System and logging

- YAML anchors for shared objects are not written.
- With `OMP_UNTRUSTED_PROJECT=1` `project_env` gives nothing, so no provider gets a key from the project's `.env`. Its values stay hidden and out of the environment of programs.
- `fetch_retry` knows the words of omp 19.9.1 for a connection that broke before any response ("connection lost after 1.2s, 500KB request body, no response received"). They come with the transport of 19.9.1, which omb does not have yet: nothing in omb says them, `omb_ai.Error.connection_lost` still has those of 19.8.11, and nobody calls it. Until then such a break is retried by its code and by the other patterns.
- The project's `.env` does not go into the environment; `project_env` has its uses. `load_project_dotenv` reads that of another project when omb goes there; omp keeps the one of the launch.
- `filter_child_shell_env` leaves out direnv's notes for itself too, `DIRENV_DIFF` first of all: it holds all values of an `.envrc`. So do `worker_env`, for MCP servers and workers, and commits with their hooks. Upstream keeps them.
- A Blood trap ends the process at once, so buffered log records, cleanup and recovery hints are lost. Upstream handles every uncaught exception.
- The timing report says "process clock" where omp says "Bun process clock".
- Not ported (c): `setLogForwarder`, module load events, expected-cleanup markers, `reportUnsettledEntry`, `drainStdout`, worker IPC faults, the SIGUSR1 inspector.

### SQLite and processes

- `open_sqlite_database` covers the async and the sync form (`retry_busy: false`). The initializer gets the preserved store itself, in place of `onCorruptionPreserved`.
- Differs from omp on purpose: `open_sqlite_database` holds a share in the lock of `<store>.recovery` from before it opens the file until the initializer is done. So `<store>.recovery.lock` stands beside every store it opened, not only beside those that were damaged once, and omp waits for the share before it moves a store aside. In omp two processes that open a damaged store at once can lose committed rows: SQLite finds `-journal` and `-wal` by name, so a connection to the old file that reads late, or closes in the middle of a transaction, deletes the journal of the replacement or writes into its log. An omp that opens the store takes no share, so beside omb it can still do that.
- A failed opener ends an open transaction before its files are copied, and closes after the originals are removed, not before. It waits up to 30 seconds for the recovery lock, omp 5; when it cannot get its share in that time, opening fails as busy. With `retry_busy: false` it asks for the share once. After 2 seconds the user reads `Waiting for another omb that has agent.db open`, on stderr or on the screen.
- Who moves a damaged store aside keeps the lock until its initializer has filled the new one; omp releases it before. A process that is killed in between leaves the mark `<store>.recovery` (names, sizes and times of files, nothing of their content), and the next opener with `recover_corruption` gets the copy as if it had moved the store itself. In omp the next start makes an empty store and tells nobody. omp does not know the mark. The mark also stays when the initializer says that a later start may save the rows, such as after a full disk. A file under that name that is no mark is renamed to `<store>.recovery.unread-<ms>`, not deleted.
- After the copy and before the first removal the originals are compared with what was copied (size, time, inode, and whether a file has come or gone). When another session has written meanwhile, the copy is made again, five times at most; then opening fails and the store stays. omp removes what is there, and with it such a commit.
- From before the copy until the originals are gone the mover holds SQLite's write lock, if the damage allows it, so another session cannot commit a row that is in neither file.
- After a busy store the next attempt holds that lock alone, so it waits until the initializers beside it are done and then has no competition from them. omp only tries four times, which can be over in 0.7 s, because SQLite does not wait at all when a new store changes to WAL mode. So of several omp that start at once in a new home one can fail with `database is locked`.
- The copies are synced to the disk before the originals go.
- Only in a read-only place, or where the user may not make the lock file, does a store open without a share; the log says so once in a process. Any other trouble with the lock file fails the opening as `SQLITE_CANTOPEN`.
- `ensureSqliteLockShim` is gone: `omb_sqlite` always has the lock shim.
- A quarantined store keeps its mode; its copies are 0600.

### Network helpers

- Nothing here depends on `omb_http`. It provides the layers `HttpFetches` (for `HttpFetch`) and `BrowserDownloads` (for `BrowserDownload`), and `attempt`, which `fetch_with_retry` runs.
- `resolve_extra_ca` reads the certificate file on every call, so a renewed bundle counts at once. Upstream caches it.
- `extract_retry_hint` adds up every unit of a stated wait, as in `try again in 6m50.832s` or `resets in 9d 7h` (omp since `0a23d7c13`, after 19.8.11, which reads none or the first).
- `browser_download_url` returns its text without JavaScript's `URL` normalization. There is no platform argument.

### Terminal

- `Terminal.write` returns the terminal's replies instead of calling `onData`. `hex()` styles pick their colour format when painted.
- Widths differ from `Bun.stringWidth` for about 0.015% of odd random clusters, such as a bare conjunct linker with a variation selector. `grapheme_cells` measures one grapheme; there is no whole-string `Bun.stringWidth`.
- `Bun.Glob`: a few patterns without practical meaning differ (`****/**/`, `*{**/*}`), as does a class that can match `/` after a `*` (`*[!a]*`).
- Where upstream throws after the grid shrinks under a saved alternate-screen cursor, the row is clamped.

### ACP

- Handlers are cancelled when the connection closes; upstream lets them run on.

## Limits of time in tests

The limits of two seconds for `marked` and `math-delimiters` count the time that the thread worked (`/proc/thread-self/schedstat`), and the time by the clock where the system does not tell.

## Dropped tests

| Upstream test | Reason |
|---|---|
| `dirs`: 3 Windows paths; `procmgr`: 2 `resolveWindowsShell`; `temp-remove`; `temp-rename` | Windows |
| `ar/extract-symlinks`: 4 | fake Windows without the symlink privilege |
| `browsers`: Mac and Windows layouts, linux/arm64 refusal, the opt-in network test | platform; needs the network |
| `dom`: "renders and unmounts a React root" | runs React |
| `env`: `_test.ts` entry point, Windows proxy, Windows `OTEL_*` folding | Bun; Windows |
| `fetch-retry`, `tls-fetch`: forwarding of `prepareInit` and `timeout`, identity of the wrapper, wrapping twice | there is no `fetch` function to wrap |
| `json`: 6 on `undefined`, BigInt, a circular value and a throwing `toJSON` | no such values |
| `logger-contract`: "drops native JSON failures" | no cyclic or BigInt context |
| `logger-runtime-closure` | inspects Bun's module cache |
| `logger-startup`: the module read and evaluation half of "keeps module observations out of app accounting" | no module loads; the span half is ported |
| `loop-phase`: async prefix | no async functions |
| `marked`: "startFrom reports none as -1/null/false"; "linear time once another lexer's start hint is compiled" | no such return values; no JIT |
| `mermaid-ascii` | a |
| `migrate-prompt` | tests an upstream repository script that rewrote Handlebars prompts once |
| `path`: 2 `stripWindowsExtendedLengthPathPrefix`, half of `isFullyQualifiedPath` | Windows |
| `postmortem-cleanup-error`: 2 markers, 2 "survives" rows; `postmortem-guard-exit`: poisoned `process.exit`, rejection storm | unhandled rejections do not exist |
| `postmortem-epipe`: worker IPC, 2 `node:net` | Bun workers and sockets |
| `profiles`: worker-host import | Bun worker entry |
| `runtime-install` | c |
| `ptree-kill`: freeze; `ptree-timeout`: libc name fallback, killed before launch | the states cannot occur: no `dlopen`, and `spawn` returns after the launch |
| `regex-jit`: 3, `regex-jit-skip`: 3, `linear-regexp`: 1 | generated code and the hand-over to the native engine, see `omb_js_regex` |
| `sanitize-text`: cyclic values, lone surrogates, malformed replacement | no such values |
| `slugify`: limits `-1` and `1.5` | the limit is a `u64` |
| `stream`: "cancels the still-open source when the consumer breaks early"; `bounded-json`: an aborted signal with no body | readers pull from a source the caller holds and cancels |
| `worker-host`: 2 inbox tests | Bun `MessagePort` |

## Licences

The RAR decoders are adapted from unrar5j, as upstream's are (`LICENSE-APACHE`).
