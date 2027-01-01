# Parity with upstream `packages/coding-agent`, `src/lsp`

Upstream is omp 19.9.1.

| Upstream | Here | Checked by |
|---|---|---|
| `config.ts`, `servers.ts`, `defaults.json` | `config`, `lookup`, `defaults` (generated) | `lookup_tests` |
| `client.ts`, `idle` and `reload` of it | `hub`, `server_state`, `server_process`, `client`, `documents` | `state_tests`, `tool_tests` |
| `diagnostics.ts`, `completeness.ts` | `diagnostics`, `completeness` | `tool_tests`, `observer_tests` |
| `writethrough.ts`, `batch.ts`, `diagnostics-ledger.ts` | `observer` | `observer_tests` |
| `clients/{biome,swiftlint}-client.ts` | `linters` | `linters_tests` |
| `edits.ts` | `edits`, `file_edits` | `oracle_tests`, `tool_tests` |
| `utils.ts`, `uri.ts`, `format-options.ts` | `text`, `places`, `uri`, `disk_text` | `oracle_tests` |
| `tool.ts`, `workspace-diagnostics.ts`, the prompt | `tool*`, `reload`, `workspace_checks`, `prompts` (generated) | `tool_tests` |

`fixtures/words.jsonl` holds 1,351 answers of upstream's own functions: applying edits, overlaps, diagnostics, symbols, code actions, hovers, columns, indents, workspace edits and addresses. Upstream's tests start its servers inside of Bun and could not be replayed; those about finding servers and the most important of the others were written again with `fixtures/server.py`.

## Missing

- The daemon that shares servers between several omb processes (`lsp.shared`) and `lspmux`. Sessions and agents of one process share them.
- Watching files for servers (`watched-files.ts`). omb tells a server that it cannot do that, so servers that need it watch by themselves; `watchFiles` in a definition has no effect. Files that omb's tools write are announced.
- Diagnostics that arrive after the tool has answered. omb waits 3 seconds, as omp does, and then says that the server has not reported yet; omp sends them to the agent later. The tool `lsp` gives them when it is asked again.
- The list of servers on the start screen, and a message there when one has started or failed. The tool's `status` has it, and the log.
- Colors and folding of the tool's results on the screen: they are shown as text.

## Different on purpose

**Which servers start.**
- **Deliberate: no server starts in a project before you allow it.** omp starts all that it finds, and a language server runs code of the project: build scripts, plugins, its own compiler. The interactive mode asks at the start, in one question for all servers that are there, with the program, its arguments and who defined it; your prompts do not wait. A server that only a later file needs is asked about when the tool `lsp` needs it, and waits for the answer for five seconds, once in a run. After that every call is answered at once: the servers are off until you say yes, and the agent is to go on without them. The question stays open, and a yes counts from the next call on. `write` and `edit` never ask and never wait for an answer. With `-p`, and for an agent whose session has no screen, such a server stays out, with one line on stderr; the tool tells the model. The answers are in `project-trust.json`, as for MCP servers: a yes holds for this project and for what the question has shown, a no until omb ends.
- With `OMP_UNTRUSTED_PROJECT=1` there are no language servers, as in omp: the program starts with `lsp.enabled` off.
- The question is about all servers at once. To leave one out, put `{"servers": {"<its name>": {"disabled": true}}}` into your own `~/.omp/agent/lsp.json`; the question says so too. In omp a project can turn such a server on again, and for one that only the project defines the entry does nothing. In omb it stays off.
- **`lsp.projectServers`** is a setting that omp does not have: `ask`, or `own` to start your own servers unasked everywhere, also with `-p`. Your own are those that omb or you define and whose program is not in the project. Only your settings count, never the project's. With `own` **the code of any project that you open runs as soon as one of its files is written or looked up**: rust-analyzer runs its build scripts, a TypeScript server loads the project's own TypeScript, ESLint its plugins. What `own` still asks about is a server that the project defines, changes or brings.
- A server that the project redefines takes the place of yours only after a yes. Until then yours runs.
- **A yes holds for one checkout.** A file of another one is opened in a server only when you have allowed the server there too, because it can run that one's code; the tool `lsp` asks, and `write` leaves the servers out. omp opens every file, and tells a server of its checkout. A directory without `.git` is no checkout, for example an unpacked archive or a library: compilers' servers open a file there without a question and are not told of the directory, but one that looks beside the file for its configuration can find it. Linters are left out there, because they run their configuration and plugins.
- What a yes does not cover: when the project replaces the program that it brought itself, or a script that only an argument names, nobody asks again.
- The project's `.venv` comes first in the `PATH` only for a server that the project brings. omp does that for all, and then a `node` or `python` of the project runs in place of yours. For pyright, name the environment in `pyrightconfig.json` or allow the project's own pyright.
- `PATH` entries that are relative do not count.
- After a no, the next start of omb asks again. To be left alone, set `lsp.enabled` to `false`, or turn off single servers as above; the question says both.
- After `reload` a server whose definition changed is ended at once, also when the user has not allowed the new one yet. Servers of other projects stay, as in omp.
- **No server, linter or checker gets keys.** omp gives them its whole environment. In omb they get what a command of `bash` gets, so nothing that comes from the project's `.env` files, and also not the variables with keys and logins of model providers, web search and the other services that omb uses (the names in `models.yml` too, and `AWS_ACCESS_KEY_ID` and its like), nor any that begin with `OMB_`, `OMP_`, `PI_` or `MNEMOPI_`. Others stay: `GH_TOKEN` and `GITHUB_TOKEN`, which omb reads for pages of GitHub, and `NPM_TOKEN` belong to your own tools, and `OTEL_EXPORTER_OTLP_HEADERS` to telemetry. omp's `lsp.json` has no place for variables, so none can be given back there.
- `diagnostics` with `file: "*"` runs `cargo check`, `tsc`, `go build` or `pyright`, so it asks for permission like a command. omp treats it as reading. The project's own `tsc` runs only when you have allowed the project's own TypeScript server; otherwise the one on your `PATH`.

**What servers may change.** omp makes every edit that a server sends, anywhere and at any time.
- An edit is made only as the answer to `rename`, `rename_file` or `code_actions`, or while a command of such an action runs. At other times `workspace/applyEdit` is refused.
- Files outside of the session's directory, its checkout, its further directories (`/add-dir`, as they are at the time of the call) and the checkout of the file in the call are refused, also behind links. So are `.git`, `.omp`, all files that hold omb's own rules, and those of git directories with another name, of `core.hooksPath` and of `include.path`. All that is checked before the first change.
- **Restricted folders and `tools.approval.edit` count.** A call that names a file in one of your restricted folders asks, as `read` and `edit` do, and `rename_file` of a link asks about the link as well as what it leads to. A server cannot change a file there that the call did not name, nor make one through a link to nothing, and `rename_file` moves no folder that has a restricted one in it. Lines of such files are left out of `definition` and `references`, and `diagnostics` leaves out those that a pattern finds from outside of the folder. Where you have forbidden `edit`, or want to be asked about it, that holds for actions that change files too.
- `request` asks for permission like a command, because a server can run programs for it (`workspace/executeCommand`). omp treats it as writing.
- In plan mode `request` is refused, also with `apply: false`: nobody knows what a raw question makes a server do.
- What a server wanted to change during a command and was refused is in the tool's answer, with `Not made:`.
- A directory is deleted only when it is empty, and never overwritten by a move. `rename_file` moves at most 1,000 files.
- Each file is replaced only while it still holds what the edit was worked out from. When `rename_file` cannot move the file, the edits made for it are taken back.
- A code action that a server marks as `disabled` is not carried out.
- A place that is not in the text means the end of its line or of the text, as the protocol says. omp makes up empty lines for it, and can cut a character in two.
- Changes are recorded in the session's journal as those of `lsp`.

**Processes.**
- Each server leads a process group, which is killed when the server ends, however it ends, and also when omb is killed. A program that leaves the group is out of reach.
- When a session begins in another directory, the servers of the one before are ended. In omp each has its own process.
- A server that does not take what it is sent is ended when more than 64 MB wait for it.
- A server that is still there a second after `KILL`, because the system cannot end it, does not hold omb up.
- When the first session of a process has `lsp.enabled` off, later ones in it have no servers either until omb starts again.
- Two of the project's checkers run at a time, omp runs all at once.

## Not proven

- Real language servers and linters: only `fixtures/server.py` and small stand-ins for `biome` and `swiftlint` were run. What is special to rust-analyzer, TypeScript, Go and `rustup` was read from upstream and is tested in parts without them, among them the start of rust-analyzer without the proxy of `rustup` and the note about a file that is in no crate.
- Large projects, and a server that sends more than omb can read for minutes.
