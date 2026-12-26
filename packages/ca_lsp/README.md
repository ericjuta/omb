# omb_ca_lsp

Language servers: finding and running them, the tool `lsp`, and what servers say about files that `write` and `edit` have changed. Port of `packages/coding-agent/src/lsp`. `PARITY.md` lists what is missing and what differs.

## Which servers may start

A language server runs code of the project it works in: build scripts, plugins, the project's own compiler. So omb asks once for each project, unlike omp, and once more for another checkout before a file of it is opened in a server (`client_with` in `project.blood`). `may_start` in `may_start.blood` is the only place that decides, and everything here that starts a program has asked it:

| Started | By |
|---|---|
| a server | `open_client` in `client.blood`, which orders it from the hub; `server_process.blood` starts it |
| `biome` and `swiftlint`, anew for each file | `run_linter` in `linters.blood` |
| `tsc --version` | `typescript_major` in `may_start.blood` |
| `rust-analyzer --version`, for one of `rustup` | `failed_rustup_proxy` in `tool.blood`, for servers that may start |
| the checkers of `diagnostics` with `file: "*"` | `workspace_checks.blood` |

The answers are in the user's `project-trust.json`, of the kind `lspServers`. The user's setting `lsp.projectServers` is `ask`, or `own`: then servers that omb or the user defines and whose program is not in the project start unasked. A project cannot set it.

Every program gets its variables from `StartRules.env`: none of the project's `.env` files, no keys of model providers.

## Parts

```
tool lsp ───────────┐                                    ┌ ServerState (what a server said and was asked; no input or output)
write, edit ─ jobs ─┤ LspDoor ══ LspState ══ LspHub ─────┤
screen ─ questions ─┘ (shared, behind one lock)  (a task)└ ServerProcess (pipes, end of the process)
```

| File | Holds |
|---|---|
| `config.blood`, `defaults.blood` | which servers there are, and who defined each |
| `lookup.blood` | which of them a file has, and where their programs are |
| `may_start.blood`, `questions.blood` | which may start; asking the user |
| `project.blood` | a directory with its servers |
| `hub.blood`, `server_state.blood`, `server_process.blood` | the task that runs all servers of the process, and one server |
| `client.blood` | getting a server, asking it, waiting until it has read the project |
| `documents.blood` | what servers know of files, kept as on disk |
| `diagnostics.blood`, `completeness.blood` | reports, and whether one is the answer to what was asked |
| `observer.blood` | what happens after `write` and `edit` |
| `linters.blood` | the linters that omb runs as commands |
| `edits.blood`, `file_edits.blood` | edits that a server proposes, and where they may be made |
| `tool*.blood`, `reload.blood`, `workspace_checks.blood` | the tool `lsp` |
| `text.blood`, `places.blood`, `uri.blood`, `disk_text.blood`, `language_id.blood`, `json_values.blood` | words and values |

## Wiring

One hub serves a whole process: its sessions and agents share the servers of a directory.

```blood
let hub = LspHub.open(names_of_variables_with_keys)?
let door = hub.door()
scope {
    let hosting = fork { serve_language_servers(hub) }
    let clerk = fork { serve_lsp_writes(door) }
    provide { LspHost.At(hub.door()) } {
        // a session: the tool, and what `write` and `edit` tell
        provide { FileObserver.Servers(LspHost.door(), cwd, settings) } { .. }
    }
    hub.end()
    clerk.join_ok()
    hosting.join_ok()
}
door.release()
hub.release()
```

A session that begins calls `end_elsewhere`, so that servers of the directory before end. After `hosting` no process is left that a server has started, unless it made a session of its own. A small shell beside each server kills the server when omb itself is killed.

Who has a screen calls `set_asker(true)` and answers what `next_question` gives. Without that, a server that was not allowed stays out, and the tool says so.

## Tests

`story_tests.blood` tells sessions as steps, with real files and `fixtures/server.py`, a server that treats each word as a symbol. Its first lines say how to make it crash, hang or want what it must not have. `oracle/words.ts` recorded `fixtures/words.jsonl` from upstream; `oracle/generate_data.py` makes `defaults.blood`, `capabilities.blood` and `prompts.blood`.
