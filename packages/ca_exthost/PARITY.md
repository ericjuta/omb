# Parity: extension host

Upstream: oh-my-pi 19.8.11 (`6259f679`), Bun 1.5.0. `host/dist/host.js` runs upstream's extension loader, runner, tool wrappers,
JavaScript evaluator and page driver; the parts below differ. The Blood side of the protocol is not part of this directory yet.

## Not offered

**Modules.** Upstream lets an extension import any file of `@oh-my-pi/pi-coding-agent`. The host offers those that upstream's documents,
examples, bundled extensions, `legacy-pi-compat` and extension tests import and that work without omp's engine
(`DOCUMENTED_SUBPATHS` in `host/build/rules.ts`), and every module of the other packages that upstream offers. An import of another
module fails that extension only, with an error that names the module. `missing` in `host/dist/exports.json` lists all of them.

| Modules left out | Reason |
|---|---|
| `cli/*`, `cli-commands`, `commands/*`, `main`, `commit/*`, `slash-commands/*`, `plan-mode/*` | omb's own command line and commands |
| `modes/*` | omb's own interface; in this process there is no terminal to draw on |
| `session/*`, `registry/*`, `task/*`, `system-prompt`, `irc/*`, `goals/*`, `advisor/*` beyond the offered ones | omp's engine: its state lives in omb, a second copy here would be empty |
| `exec/*`, `tools/*`, `edit/*`, `lsp/*`, `dap/*`, `debug/*`, `ssh/*`, `mcp/*`, `web/*`, `exa/*`, `eval/*` | tool implementations that omb runs; the tool classes themselves are offered as proxies |
| `capability/*`, `config/*`, `discovery/*`, `extensibility/*`, `secrets/*`, `internal-urls/*` beyond the offered ones | internals nobody documents or imports |
| `memories/*`, `memory-backend/*`, `hindsight/*`, `judgment` | omb's memory; `ctx.memory` works |
| `stt/*`, `export/*`, `markit/*`, `autoresearch/*`, `utils/*` | internals nobody documents or imports |
| `atoms`, `binja/*`, `disasm/*`, `ghidra/*`, `ida/*`, `if-bench/*`, `size-bench/*`, `wm-bench/*` | binary analysis and benchmarks, not for extensions |

Upstream's tests import some of these to build their fixtures: `cli/plugin-cli`, `commands/plugin`, `commands/update`,
`eval/js/context-manager`, `eval/js/worker-entry` (starts a worker when it loads), `eval/py/executor`, `exec/bash-executor`, `irc/bus`,
`irc/messaging`, `modes/interactive-mode`, `modes/rpc/rpc-mode`, `modes/rpc/rpc-subagents`, `modes/runtime-init`, `registry/agent-chat`,
`registry/agent-lifecycle`, `session/agent-storage`, `session/async-job-delivery`, `session/context-usage-runtime`,
`session/session-advisors`, `system-prompt`, `task/eval-tools`. All run the engine.

**Exports.** Some offered modules contain functions that start omp's engine (`buildSystemPrompt`, `discoverMCPServers`,
`createTools`, `runSubprocess` and others; `engine` in `exports.json`). They can be imported and throw when used, naming themselves.

**Provider implementations.** omb sends every request to a provider, so the bundle has none of upstream's implementations. Messages,
converters, parsers, schemas and types of `@oh-my-pi/pi-ai` stay. `host/build/provider-rules.ts` has the rules; `exports.json` lists the names.

| Exports of `@oh-my-pi/pi-ai` and `@oh-my-pi/pi-catalog` | In the host |
|---|---|
| `stream`, `streamSimple`, `complete`, `completeSimple`, the stream function of every API (`streamAnthropic`, `streamOpenAIResponses` and others), `embed`, `generateImage`, `rerank`, `synthesizeSpeech`, `transcribeAudio`, the video functions, `NativeJudge` (`forwarded`) | omb does the request |
| clients, sessions, transports, request setup, credentials of cloud providers (`provider`) | refused when used, by name |
| logins, token refreshes, sign-outs, usage requests and discovery of built-in providers | refused when used; `ctx.modelRegistry` and its `authStorage` do these in omb |
| what passes for Claude Code (`disguise`): its user agent and headers, version, identity text, billing header, attestation, device id, tool prefix and TLS fingerprint | left out on purpose, finally, and refused when used. The build fails when one of the strings of `DISGUISE_STRINGS` is in its output |
| `@oh-my-pi/pi-catalog/discovery/cursor-proto`, `discovery/devin-proto`, `wire/devin-proto` | cannot be imported: only those implementations read them |

**Client identities.** Towards every other service omb behaves as omp does, so constants, header helpers and version helpers come unchanged
from upstream's modules. As in omp, `getCodexClientVersion()` may ask npm for the newest version in the
background, and `getKimiCommonHeaders()` keeps a device id in the agent directory. Clients, transports, discovery and logins are omb's, as above.

An extension's own provider runs in the host as before, also when it builds on `streamAnthropic` or another of the forwarded functions.

## Decided

- The browser driver keeps upstream's stealth scripts (`tools/puppeteer/*stealth*`), identical to omp: they hide from websites that a
  program drives the browser.

## Different

- A forwarded request follows omb's rules for credentials, retries and refusals, not upstream's. A callback in its options is a call
  between two processes.
- `compact()` from `@oh-my-pi/pi-agent-core` always summarises with a model request; the providers' own compaction endpoints are not used.
- An extension runs in another process than omb. Reading `ctx` or a live object is a blocking call, so a loop of thousands of such reads is
  slower than in omp. Reads of session entries and models use a copy that is refreshed with one call.
- `process.stdout` is a pipe, not the terminal. An extension that writes escape sequences to it draws nothing; `ctx.ui` works.
- Built-in tool classes (`new BashTool(...)`) keep constructor, schema and `execute`; private members and subclass hooks into their
  implementation do not exist.
- `CreateAgentSessionResult.setToolUIContext` does nothing: omb chooses the interface of a session.
- Changes that a handler makes in place to the event objects of `message_update`, `message_end`, `tool_execution_update`,
  `assistant_message`, `input` and `resources_discover` do not reach omb; returned values do.
- Objects of the native addon live in omb. Classes that omb has not ported fail when they are constructed, with the class name.
- An error outside every handler is reported and the host goes on; omp would end.
- `node:sqlite`, `bun:sqlite`, `fetch` and files work as in omp, because they are Bun's.

## Tests

`host/test/upstream/expected.json` is the exact list. "Ported" means: upstream's unchanged test file runs on the modules that the
bundle is built from, with the native addon and built-in tools in another process behind the protocol.

- 57 upstream files, 566 tests pass. 3 tests in them are not ported. Model requests in them cross the protocol to upstream's own
  providers in the other process, with a `fetch` the test supplies.
- 22 upstream examples (extensions, hooks, the custom tool) load in the bundle.
- One test runs the same probe in the bundle and on upstream's modules and compares the client identities.
- 69 tests of omb's own drive the bundle through the protocol, 13 of them about model requests and providers.

Two files of extension features are not run, because they measure omp's session or interactive mode in the same process:
`extension-session-modes.test.ts` and `extension-context-breakdown.test.ts`. Two tests of `extensions-runner.test.ts` run
omp's own eval and bash tools and are left out. The Blood side has to test these. One test of
`legacy-pi-bundled-subpath-overrides.test.ts` calls `anthropicModelManagerOptions`, which the host refuses (Claude Code's headers).

No test drives a real browser (upstream skips `tools/browser-run-listeners.test.ts` without Chrome, 10 tests): the page driver is tested up to its connection, and upstream's `browser-run` tests cover running code
against a page object.
