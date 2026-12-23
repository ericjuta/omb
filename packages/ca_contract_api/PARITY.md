# omb_ca_contract_api parity

Ports the interfaces that the packages of the coding agent share, from upstream `packages/coding-agent` at 19.8.11. The second part is under way; what is missing is listed below.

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
| `internal-urls/{types,parse,context,completion,url-scheme}.ts` | `urls.blood` |
| `session/agent-session-handle.ts` | `sessions.blood` |
| `utils/fuzzy.ts` | `fuzzy.blood` |
| `session/client-bridge.ts`, `lsp/batch.ts` | `client_bridge.blood` |
| `session/context-usage.ts` | `context_usage.blood` |
| `tools/{builtin-names,essential-tools,special-tools}.ts`, names in `mcp/tool-names.ts` | `tool_names.blood` |
| `tools/{context,index,tool-errors}.ts` and `ToolSession` of `tools/registry.ts` | `tool_env.blood`, `tool_dispatch.blood`, `session_state.blood`, `session_queue.blood` |
| `tools/tool-timeouts.ts` | `tool_timeouts.blood` |
| `utils/event-bus.ts` | `event_bus.blood` |
| `Shell` of `pi-natives`, as the bash tool uses it | `shell_engine.blood`: the interface only |

## Missing, second part

- `autocomplete/`, `utils/token-rate.ts`, `session/cache-warmer.ts`, `session/tool-choice-queue.ts`, `debug/raw-sse-buffer.ts`.
- `mcp/{types,startup-events,request-id}.ts`, `lsp/{types,startup-events,mux/protocol}.ts`, `daemon/{daemon-types,protocol}.ts`.
- `internal-urls/{local-protocol,local-root,cfg-url}.ts`.
- `tools/{eval-format,jtd-*,shell-steps,earlier-calls,cursor-appearance,doc-topics,hashline-format,list-limit,match-line-format,mcp-progress,racy-stamp,report-issue-command,session-id,tool-state,approval-scope}.ts`.
- `autoresearch/tool-details.ts`, `job-widgets/types.ts`, `registry/agent-hub-types.ts`, `extensibility/{custom-commands,custom-tools,extensions/render-types,extensions/flags,extensions/link-clicks,extensions/load-errors,extensions/user-wait,inventory/display-text,session-handler-types}.ts`.

`extensibility/skill-tokens.ts` is in `omb_ca_util`.

## Calls that another tool makes

Upstream has three such ways: `tool-command-host.ts` (bash), `eval/js/tool-bridge.ts` and `extensions/wrapper.ts`. All of them here are `ToolDispatch`, and pass `ToolGates` in upstream's order:

1. Lookup; eval refuses tools that it may not call.
2. eval drops the intent field `i`.
3. The arguments are checked against the schema.
4. A policy that denies the original arguments refuses the call, before any extension hears of it.
5. The extensions' `tool_call` may block, change the arguments or add instructions.
6. The stream rules look at the changed arguments.
7. The approval mode decides on the changed arguments and asks the user when it must; without anyone to ask, the call fails.
8. The tool runs.
9. Secrets are replaced, then the stream rules look at the result, then secrets again, then the extensions' `tool_result`.

Upstream skips these for such calls, and so does omb: the order of calls in a batch, steering, `tool_execution_*` events, the providers' safety checks, arguments that an ACP client approved, `coerceToolResult`, and what the session and the loop do before and after a call of their own.

This package has the order's frame and the queue. The gates themselves are `ca_builder`'s, which does not exist yet.

## Differences

- **Sum of agents:** upstream sets no limit on tasks that wait. Here `TaskBudget` refuses the call or the agent for which no thread is left, with a message. On up to 16 CPUs that allows 56 agents at once. `task.maxConcurrency` can be set to 64 or to no limit, which such a host cannot reach.
- **Discovery:** providers load one after the other; upstream loads them in parallel. The results have the same order.
- **`context_usage`:** counts of tool schemas are given by the caller, because `toolWireSchema`, `renderToolExamples` and `stripSchemaDescriptions` are not in `omb_ai` yet. So are the limits of the compaction settings. `TokenCounter` has no layer until a tokenizer is wired to it.
- **JSON kept as JSON:** the request and result of `openTerminal`, and `CompactionPreparation`.
- **`ExtensionUIContext`:** views that an extension draws itself stay in the extension host.
- **A changed list:** two tasks can change the todo list at the same time. `change_todo` repeats the change on the newer list.
- **`fuzzy`:** nothing is cached between calls. Keep the `FuzzyText`s of a list that is searched again. `fuzzy_hits` gives byte ranges in the label, upstream gives UTF-16 offsets in its lower-case form.
- **`exec_command`:** a program that is missing is an error here too, but with the text of `omb_utils`.

## Tests

`oracle/`: none yet. No output here was compared with a run of upstream's code. The cases below were carried over by hand.

- Ported: `exec-command`, `fuzzy`, `builtin-names`, `tool-timeouts`, `capability/rule-buckets`, `capability/fs-special-files`, `marketplace/parse-internal-url`, `builtin-defaults`. The tests of the output notifier are new.
- The other files that the plan lists for this package either belong to the second part, or start a whole session, an interface or a server and test packages that do not exist yet. The second part lists each with its reason.

## Not proven

- `Sessions` was tested with sessions that only echo; no agent has run behind it yet.
- No real layer exists for `ToolGates`, `Ui`, `UrlHandlers`, `Extensions`, `ShellEngine`, `ClientBridge` and `CapabilityProviders`. They were used only with layers of the tests or not at all.
