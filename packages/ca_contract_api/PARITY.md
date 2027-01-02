# omb_ca_contract_api parity

Ports the interfaces that the packages of the coding agent share, from upstream `packages/coding-agent` at 19.9.1.

## Ported

| Upstream | Here |
|---|---|
| `async/notify.ts` | `output_notifier.blood` |
| `capability/{types,index}.ts` | `capability.blood` |
| `capability/{context-file,extension-module,hook,instruction,mcp,model-instruction,prompt,settings,skill,slash-command,ssh,system-prompt,tool}.ts` | `capability_records.blood` |
| `capability/fs.ts` | `discovery_files.blood` |
| `capability/{rule,rule-buckets}.ts` | `rule.blood` |
| `exec/exec.ts` | `exec_command.blood`, over `omb_utils`' process code |
| `extensibility/{shared-events,extensions/types,hooks/types}.ts`, the events and their replies | `extension_events.blood` |
| `extensibility/extensions/{types,search-select}.ts`, the interface context | `ui.blood` |
| `internal-urls/{types,parse,context}.ts` | `urls.blood` |
| `session/agent-session-handle.ts` | `sessions.blood` |
| `utils/fuzzy.ts` | `fuzzy.blood` |
| `session/client-bridge.ts`, `lsp/batch.ts` | `client_bridge.blood` |
| `session/context-usage.ts` | `context_usage.blood`, `tool_schema_tokens.blood` |
| `tools/{builtin-names,essential-tools,special-tools}.ts`, names in `mcp/tool-names.ts` | `tool_names.blood` |
| `tools/{context,index,tool-errors}.ts` and `ToolSession` of `tools/registry.ts` | `tool_env.blood`, `tool_dispatch.blood`, `session_state.blood`, `session_queue.blood` |
| `tools/tool-timeouts.ts` | `tool_timeouts.blood` |
| `utils/event-bus.ts` | `event_bus.blood` |
| `autocomplete/{autocomplete,tokens,os-junk}.ts` | `autocomplete.blood`, `autocomplete_tokens.blood` |
| `internal-urls/completion.ts` | `autocomplete.blood`, with `urls.blood` for the handlers |
| `internal-urls/{cfg-url,url-scheme}.ts`, `tools/{doc-topics,hashline-format,list-limit,match-line-format,mcp-progress,racy-stamp,report-issue-command,earlier-calls,cursor-appearance}.ts` | `small_tools.blood` |
| `internal-urls/{local-root,local-protocol}.ts`: paths, listing, copying | `local_files.blood` |
| `utils/token-rate.ts` | `token_rate.blood` |
| `session/tool-choice-queue.ts` | `tool_choice_queue.blood` |
| `session/cache-warmer.ts` | `cache_warmer.blood` |
| `debug/raw-sse-buffer.ts` | `raw_sse.blood` |
| `tools/shell-steps.ts` | `shell_steps.blood` |
| `tools/{jtd-to-json-schema,jtd-to-typescript,jtd-utils}.ts` | `jtd.blood` |
| `tools/eval-format/*.ts` | `eval_format.blood`, `eval_format_js.blood`, `eval_format_py.blood` |
| `mcp/{types,startup-events,request-id}.ts` | `mcp_wire.blood`, `foreign_json.blood` |
| `lsp/{types,startup-events}.ts`, `lsp/mux/protocol.ts` | `lsp_wire.blood`, `lsp_mux.blood` |
| `daemon/{daemon-types,protocol}.ts` | `daemon_wire.blood` |
| `registry/agent-hub-types.ts` | `agent_hub.blood` |
| `job-widgets/types.ts` | `job_widgets.blood` |
| `autoresearch/tool-details.ts` | `autoresearch.blood` |
| `extensibility/{custom-commands/types,custom-tools/types,extensions/render-types,inventory/display-text,session-handler-types}.ts` | `extension_data.blood`: the data; code and views are in the extension host |
| `custom-commands/bundled/annotate/annotation-types.ts` | `annotations.blood` |
| `extensions/{user-wait,link-clicks}.ts` | `Ui.Tracked` in `ui.blood`; a `UiFeature` |
| `Shell` of `pi-natives`, as the bash tool uses it | `shell_engine.blood`: the interface only |

## Missing

- **The handler of `local://`** (`resolve`, `locate`, `complete`): it goes to `ca_urls`, with `internal-urls/filesystem-resource.ts`. `buildEvalUrlRoots` is `local_root_path`.
- **The limits of the compaction settings:** the caller gives them to `context_usage.blood` until `omb_agent` has them.
- **`extensions/load-errors.ts`:** it cuts paths with functions of `utils/render-utils.ts`, whose package has it too.
- **`extensions/flags.ts`:** six lines over the extensions that are loaded; the extension host has them.
- **`tools/tool-state.ts`:** a bag of objects of five packages. Each package keeps its own.
- **`autocomplete/`, the rest** (mentions, emoji, models, prompt actions): not part of this slice.
- **New in 19.9.1, for the packages that will use it:** of `AgentSessionHandle` `inheritableContext`, `renderTranscript`, `withdrawQueuedInput`, `preferredModel` and the answer of `reloadContext`; `getOwnerKey` of `ToolSession`; tool specs of a pinned head in `context-usage.ts` (omb counts the tools as they are now); `types.ts`' new events are in `extension_events.blood`, which the extension host's package owns.
- **`fuzzyFind`:** `FileSearch` has no layer that searches yet.

`tools/session-id.ts` is `ToolEnv.session_id`. `tools/approval-scope.ts` does nothing upstream. `extensibility/skill-tokens.ts` is in `omb_ca_util`.

## Calls that another tool makes

Upstream has three such ways: `tool-command-host.ts` (bash), `eval/js/tool-bridge.ts` and `extensions/wrapper.ts`. All of them here are `ToolDispatch`, and pass `ToolGates` in upstream's order:

1. Lookup; eval refuses tools that it may not call.
2. eval drops the intent field `i`.
3. The arguments are checked against the schema.
4. A policy that denies the original arguments refuses the call, before any extension hears of it.
5. The extensions' `tool_call` may block, change the arguments or add instructions.
6. The stream rules look at the changed arguments.
7. The approval mode decides on the changed arguments and asks the user when it must; without anyone to ask, the call fails.
8. The extensions' `tool_call_final` may refuse the call, and do nothing else with it.
9. The tool runs.
10. Secrets are replaced, then the stream rules look at the result, then secrets again, then the extensions' `tool_result`.

Upstream skips these for such calls, and so does omb: the order of calls in a batch, steering, `tool_execution_*` events, the providers' safety checks, arguments that an ACP client approved, `coerceToolResult`, and what the session and the loop do before and after a call of their own.

This package has the order's frame and the queue. The gates themselves are `ca_builder`'s, which does not exist yet.

## Differences

- **`FileObserver`:** upstream's tools hand their write itself to `lsp/writethrough.ts`. Here the tool writes, and tells the observer afterwards what it has written.
- **Sum of agents:** upstream sets no limit on tasks that wait. Here `TaskBudget` refuses the call or the agent for which no thread is left, with a message. On up to 16 CPUs that allows 9 agents at once, and fewer with MCP servers: "The task budget" in the README counts them. `task.maxConcurrency` can be set higher or to no limit, which such a host cannot reach.
- **Discovery:** providers load one after the other; upstream loads them in parallel. The results have the same order.
- **Tokens of tool schemas:** nothing is cached. The caller keeps the count until its tools change.
- **Tokens per second:** when the clock of the computer is set back while an answer comes, no time has passed for the rate. Upstream raises the number then.
- **JSON kept as JSON:** the request and result of `openTerminal`, and `CompactionPreparation`.
- **`ExtensionUIContext`:** views that an extension draws itself stay in the extension host.
- **A changed list:** two tasks can change the todo list at the same time. `change_todo` repeats the change on the newer list.
- **`fuzzy`:** nothing is cached between calls. Keep the `FuzzyText`s of a list that is searched again. `fuzzy_hits` gives byte ranges in the label, upstream gives UTF-16 offsets in its lower-case form.
- **Completion:** a command inside a draft is not a function to run but an `InlineAction` with the command's name and argument. `CommandCompletions` answers for all commands.
- **Forced tools:** what becomes of a choice that did not run is data, given with the choice. `resolve` and `reject` return what upstream tells its callbacks.
- **`cache_warmer`:** a plain struct without a timer. The price of a service tier is worked out here once more, as `omb_ai` has no function for it. The case with a real stream of Anthropic's fast mode is not ported: a refresh whose price is known keeps it, whoever worked it out. Upstream's keepalive of an entry (`keptAliveUntil`) is left out; it exists only for a Claude subscription's prompt-cache keepalive, whose touch loop has no host here yet.
- **`raw_sse`:** a text cut inside an emoji ends in U+FFFD, where JavaScript keeps half of the character. A shortened tool schema can therefore differ by a few characters.
- **`eval_format`:** output over 256 MiB leaves the source as it is. Object literals nested deeper than about 570 levels keep their layout.
- **`jtd`, `mcp_wire`, `lsp_wire`:** a server's list keeps its entries as JSON. `read()` gives the good ones and counts the bad ones, where upstream believes the declared type. `tools: true` as a capability counts as no tools. An LSP request with `id: null` is read as a notification.
- **Addresses that Bun reads oddly:** `ssh://user@host?x` has the path `/` there and none here. After `scheme:/`, a path that begins with a dot loses characters there (`local:/. a` becomes `20a`); here it is read by the standard.
- **`cursor-appearance`:** several orders of the pointers are often equally near, and then the last digit of a cosine decides. The choice is as good as upstream's, but can be another one.
- **Highlighting:** `fuzzy_hits` marks a whole emoji; upstream can mark its first half.
- **`exec_command`:** a program that is missing is an error here too, but with the text of `omb_utils`.

## Tests

`oracle/` runs upstream's own functions and records calls with their results in `fixtures/`; the tests in `*upstream_tests.blood`, `wire_calls_tests.blood`, `cache_warmer_tests.blood` and `raw_sse_tests.blood` repeat them. To record again, start the scripts with Bun 1.5.0 from an upstream checkout whose packages resolve, with `scripts/offline`, a `HOME` below `ORACLE_SCRATCH`, and `packages/ca_contract_api/fixtures` as the argument. `scratch_only.ts` stops a script that could reach the user's own files.

Before the fixtures were cut to their size, this many calls agreed:

| Functions | Calls |
|---|---|
| addresses | 11,996 |
| rules, capabilities, context usage | 6,522, 1,500, 3,600 |
| names, order and timeouts of tools | 2,042 |
| JTD | 8,000 |
| fuzzy search | 12,527 |
| completion: 2,227 tables of commands with four steps each, scores, addresses | 6,727 |
| small tools | 29,211 |
| token rate and forced tools | 500 and 1,500 sequences |
| layout of `eval` cells | 143,492 |
| wire types | 44,779 |
| cache warmer | 5,385 |
| raw SSE | 2,260 |

`ORACLE_TIMES=8` makes the first two scripts record about as many again.

The oracle does not cover the interfaces, `tool_schema_tokens`, `annotations`, `extension_data`, `autoresearch`, the listing and copying of local files, and the search for files behind `@`, which is native.

Ported: `builtin-names`, `cache-warmer`, `capability/fs-special-files`, `capability/rule-buckets`, `daemon` types in `wire`, `debug/raw-sse-buffer`, `discovery/builtin-defaults`, `exec-command`, `fuzzy`, `lsp/mux-server-key`, `marketplace/parse-internal-url`, `mcp-roots-list`, `mcp-startup-events`, `mcp/request-id`, `slash-commands/incremental-autocomplete`, `tools/cursor-appearance`, `tools/jtd-to-json-schema`, `tools/tool-timeouts`, `utils/token-rate-meter`, and the calculation in `status-line-token-rate`. In parts: `modes/internal-url-autocomplete` (not the cases of the real handlers), `session/prompt-cache-status` (four of 13; the others start a session).

Left out of these: the case of `cache-warmer` about the subscription's keepalive, and the case of `raw-sse-buffer` about how JavaScript strings share memory.

Not ported, because they test code of another package that this slice only gives types to:

| Tests | They need |
|---|---|
| `advisor-context-maintenance`, `agent-session-*` (7 files), `experimental-context-management`, `extension-prepared-rebind`, `sdk-agent-dir-rules`, `sdk-computer-user-wait`, `sdk-generate-image-tool-gating`, `sdk-job-widgets-headless`, `skill-url-plugin-upgrade` | a whole session (`ca_session`, `ca_builder`) |
| `cache-warmer-providers`, `session/wire-prefix-boundaries` | the providers' request bodies (`ai_stream`, `ai_openai`) |
| `daemon/{lsp-module,proc-adopt,proc-units}`, `tools/proc-service`, `tools/bash-cd-root` | the daemon |
| `discovery/{builtin-home-walkup,claude-plugins-mcp-timeout,context-file-dedup,profile-isolation}` | `ca_discovery` |
| `extensibility/custom-commands/ci-green`, `extensibility/extension-load-notifications` | the extension host and `render-utils` |
| `interactive-mode-mcp-connecting`, `modes/controllers/{omfg,tan-command}-controller`, `tools/bash-interactive`, `tray`, `task/session-observer-registry-release`, the row in `status-line-token-rate` | the terminal interface |
| `internal-urls/{rule-protocol,ssh-edit-hooks,ssh-home-paths,ssh-protocol}`, `tools/{json-selector-ssh,ssh-url-localhost-e2e}` | the handlers and SSH |
| `internal-urls/docs-tool-coverage` | upstream's documentation of its tools, which omb does not have |
| `mcp-command-acp-config`, `mcp-exa-filter`, `mcp-reload-fs-cache`, `mcp/tool-bridge-structured-content`, `mcp/tool-progress`, `subagent-mcp-follow`, `task-executor-mcp-parity`, `task/executor-pass-through` | the MCP client and subagents |
| `tools/{builtin-defaults,schema-validation,search-url-paths,browser-react-vitals}`, `write-read-projection` | the tools themselves |

## Not proven

- `Sessions` was tested with sessions that only echo; no agent has run behind it yet.
- No real layer exists for `ToolGates`, `Ui`, `UrlHandlers`, `Extensions`, `ShellEngine`, `ClientBridge` and `CapabilityProviders`. They were used only with layers of the tests or not at all.
- No session drives `cache_warmer` or `raw_sse` yet, and no refresh went through a provider.
- The wire types of MCP, LSP and the daemon were compared with upstream's JSON, not with a running server.
