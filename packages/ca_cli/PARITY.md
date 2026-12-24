# Parity of omb_ca_cli

Port of `cli/args.ts`, `cli/flag-tables.ts`, `cli/initial-message.ts`, `cli/startup-cwd.ts` and the parts of `main.ts` and `cli/file-processor.ts` that print mode needs.

## Refused by name, status 2

- Every flag in `MISSING_FLAGS`, the modes `rpc`, `rpc-ui` and `acp`, `--resume` without an id in a print run, and every tool in `omb_ca_builder.MISSING_TOOL_NAMES`.
- The prompts `/compact`, `/handoff`, `/retry`, `/mcp` and `/skill:..`.
- Pictures, sound and films as `@file` (status 1).
- The login of a Claude subscription, also when omp has stored one: only Anthropic's own programs may use it. No request carries it, and it stays in `agent.db`. Every other login that omp has stored works.
- An auth broker (`auth.broker.url`).
- Extensions and hooks, with status 1 and the names of their files. `--no-extensions` starts without them; omp would run them.


## Jobs in the background

- `async.maxJobs` limits the jobs of the session at the top and its agents together, as in omp. A command without a place is waited for.
- The jobs of a session end with it, whatever their command does. omp can hand some to its daemon; in omb `o2ctl services add` does that, by request.
- Approvals that the user has stored for good in omp count in `always-ask-cached`. omb asks nobody and stores none.

## Services

`services.blood` starts omb's daemon (`packages/ca_daemon`) when a session first needs it and keeps one connection to it.

`omb ps` takes the actions and flags of `omp ps`, with these differences:

- On a terminal omp opens a monitor that keeps itself current. omb prints the list, as omp does with `--plain`.
- A list starts no daemon. Without one it shows what the store says, and services that a daemon left behind when it was killed as exited.
- It sees omb's services only. omp's own daemon keeps a list of its own.

## Logins and lists of models

`logins.blood` opens `agent.db`, the same file as omp's, once the settings are read, as `main.ts` does. Tokens are renewed in a task beside the session. When a signal ends omb, that task still stores a token it has asked for. Those requests go through `PI_PROXY`.

omb asks providers for their models when omp does: beside the session, if the list in `models.db` is missing or a day old, and before it when the model of the command line, of the settings or of the session is not known. The end of the session does not wait for the answers.

What omb does with the settings about accounts:

| Setting | In omb |
|---|---|
| `auth.accountPolicies`, `retry.usageReservePct` | as in omp: they order the accounts. No policy forbids one: an account in its reserve is still used when there is no better one, and a request does not wait for a report that is not there yet |
| `retry.usageAwareFallback` with `retry.usageReservePolicy: fail-closed` | as in omp: no request once all accounts are in their reserve or spent |
| the same with `confirm` or `auto` | before each prompt omb goes on with the next model of `retry.fallbackChains` that has a key and quota. omp asks first with `confirm` when it has an interface |
| `retry.fallbackChains`, `modelFallback`, `fallbackOn`, `fallbackRevertPolicy`, `rateLimitWalksChain` | as in omp, but for what `packages/ca_session/PARITY.md` names |
| `auth.encrypt: true` without a usable keyring | omp stores logins as plain text; omb stops |
| `auth.broker.url` | refused; omb does not use the logins of this machine instead |

`omb login [provider]` offers every login of omp but the two of Claude subscriptions. Differences from `omp login`:

- It says first which program the provider will take it for (`PROGRAMS` in `login_command.blood`), and asks whether to go on. omb uses the client ids of omp, some of which belong to programs of the vendors.
- What the user types as a key or a code is not shown. No error repeats what was typed.
- After a pasted key it says whether the provider has accepted it, could not be asked, or was not asked. omp says "Logged in" each time.
- The list shows the ids beside the names.
- A page is opened only at a terminal, and not over SSH. There omb takes the address that the browser ended at.
- For providers whose models omb cannot use yet it says that the login is good for omp.

Not here: `/login` and `/logout`, and the logins of extensions.

## Differs

- `--version` prints `omb/<version>`; `--help` lists only what works.
- Without `-p` and with a terminal, omb opens its interactive mode. `packages/ca_tui/PARITY.md` says what that lacks.
- `login` and `ps` are the only subcommands. Other subcommands of omp, such as `omp models`, are prompts for omb.
- The name in hints is `omb`.
- A changed setting is saved when omb ends, by its own command or by a signal. omp saves about 100 ms after the change, and notices when others edit the files while it runs; omb reads them only at the start.


## MCP servers

`mcp_servers.blood` connects the user's servers before the session starts and waits for them as omp's print mode does (`OMP_MCP_TIMEOUT_MS`, `OMP_MCP_REQUIRE_READY`), with the same warnings. An agent that `task` starts uses the servers of the session at the top.

As in omp, and easy to miss:

- `--tools read` leaves the tools of MCP servers on. A run that may only read is `--no-tools --tools read`.
- Servers that the project's own files name (`.omp/mcp.json`, `.mcp.json`, `mcp.json`) are started without a question, whoever wrote them. `mcp.enableProjectConfig: false` keeps them off.

Different on purpose:

- What the user's own settings or the command line say about `mcp.enableProjectConfig: false` and `mcp.allowedServers` holds. A project's settings can turn its servers off and make the list shorter, never the other way. In omp the project's settings win. `oracle/project_servers.py` of `packages/omb` checks it.
- An agent whose definition has a list of tools gets a server's tool only if the list has its whole name (`mcp__demo_echo`), or if `mcp:` in the definition or the setting `task.agentMcp` names the server. In omp a list of tools never takes away tools of servers. `mcp:` and `task.agentMcp` themselves work as in omp, but a name without a server is not reported, and `mcp: "*"` in a definition counts as nothing said. An agent reads the instructions of its own servers only.
- The question whether a call may run has a line `Server: <name>`, with the name from the configuration.

Differences:

- The tools of servers are given to the model as tools. omp only names them in the prompt, as commands for `bash`, and accepts a direct call too. omb's shell has no such commands yet, so the request has more tools and the prompt no list.
- A tool that a server adds later is not offered, and neither are its prompts. A call of a tool that is gone fails.
- `mcp://` addresses, notifications (`mcp.notifications`) and questions of servers to the user.
- Another session in the interactive mode (`/new`, `/resume`) starts its servers anew.
- omb runs its servers itself. With `mcp.shared` omp lets its daemon run them for all sessions.
- Exa's own server stays although omb can search with Exa.
- An approval rule for the name that a tool had in older versions, when digits were left out of names, does not count.
