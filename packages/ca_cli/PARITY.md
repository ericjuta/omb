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

- When the project's `.env` has variables that omb does not use, one line on stderr says so at the start: at most eight names, and no values. The rule stands at `project_env` in `packages/utils/env.blood`.
- `--version` prints `omb/<version>`; `--help` lists only what works.
- Without `-p` and with a terminal, omb opens its interactive mode. `packages/ca_tui/PARITY.md` says what that lacks.
- `login` and `ps` are the only subcommands. Other subcommands of omp, such as `omp models`, are prompts for omb.
- The name in hints is `omb`.
- While omb runs, a settings file can make the rules for the agent stricter, but not looser; `packages/ca_settings/PARITY.md` has the list.


## /settings

`settings_host.blood` reads the values for the screen of `omb_ca_settings_view` and saves its changes in the user's file. Secrets are asked for in the form of a login.

- A new theme is drawn at once. Everything that omb reads anew for each call or each command, such as the approval mode, counts at once too. What a session reads when it starts, such as the default thinking level, retries, compaction and hidden thinking, counts from the next session on. omp applies more of it to the running session.
- Missing: the preview of the status line, the user's own key bindings on this screen, and the choices that omp learns while it runs (`composer.shape`, `todo.backend`, `live.inputDevice`, `live.outputDevice`).
- `/fork` closes the session, copies it and opens the copy, as `/resume` opens another session. omp goes on in the same process state. If the copy cannot be made, the session before is opened again. Jobs and agents in the background end with the closed session; in omp they go on. So `/fork` names their number, and only a second `/fork` right after it goes ahead.
- `/tree` and `/rewind` have a package for their screens (`omb_ca_tree_view`), but nothing opens them yet: omb cannot move the end of a running session.

## MCP servers

`mcp_servers.blood` connects the user's servers. With `-p` the run waits for them (`OMP_MCP_TIMEOUT_MS`, `OMP_MCP_REQUIRE_READY`), with omp's warnings. The interactive mode opens at once and connects them in the background; the first prompt waits up to 1.5 seconds for them. Later changes are taken over before the next prompt. `/new` and `/resume` keep the servers, unless the session is in another directory. An agent that `task` starts uses the servers of the session at the top.

As in omp, and easy to miss:

- `--tools read` leaves the tools of MCP servers on. A run that may only read is `--no-tools --tools read`.
- `--tools` does not know the names of servers' tools, not even of those that are there.
- Servers that the project's own files name (`.omp/mcp.json`, `.mcp.json`, `mcp.json`) are started without a question, whoever wrote them.
- The project's settings win over the user's, also for `mcp.enableProjectConfig` and `mcp.allowedServers`. So a project can turn its servers on when the user has them off. Only `--only-mcp` stands above both; an empty list allows all.
- An agent has the tools of all servers that the session has, also when its definition has a list of tools. `mcp:` in the definition chooses servers, and the setting `task.agentMcp` replaces that choice. In a list, `*` is a name like others. A chosen name that no server has is a warning in the log.
- An agent reads the instructions of its own servers only.

`oracle/project_servers.py` of `packages/omb` compares all this with what omp did.

Differences:

- The tools of servers are given to the model as tools. omp only names them in the prompt, as commands for `bash`, and accepts a direct call too. omb's shell has no such commands yet, so the request has more tools and the prompt no list.
- When servers change while a conversation runs, omb keeps the prompt and the list of tools as they were sent, so that the provider's cache stays good, and tells the model in the notices that omp uses. As in omp they are renewed before the first request, after a compaction, when the cache has gone cold and with `context.applyToolChangesImmediately`. A tool that is new changes the list at once in omb and costs the cache once, because a server that can be used goes before one miss: omp's model can run the tool as a command without being given it. This ends when omb's embedded shell has tool commands. When a reply does not say how long its cache lasts, omb goes by the last one that did and else by the model's short time; omp goes by the kind of login.
- Changes are taken over between prompts, not during a run. An agent keeps the tools it started with, and Cursor's models those of the session's start.
- The prompts of servers are not offered, only listed by `/mcp prompts`.
- `/mcp` has omp's subcommands, except that `/mcp add` without an address or a command says how to use it: omb has no form for it. It works in the interactive mode only. With `-p`, omb refuses every prompt that begins with `/mcp` (status 2). omp carries out `/mcp reauth <name>` there and sends all others, such as `/mcp add ..`, to the model as text. A test cannot be stopped with Escape, and lists have no colors.
- omp shows one line about connecting servers and changes it. omb writes a line when it begins and one when all are done. It does not say when a server goes away or comes back later.
- The resources of servers are read as in omp: with `mcp://`, under the servers' own schemes, and for a `skill://` name that no skill has. Only `read` knows them: in omp `bash` can also use `mcp://` addresses as files.
- With `mcp.notifications` the agent hears of changed resources as in omp, in the interactive mode only. While it works, omp puts all changes of a step into one message; omb sends one for each time that `mcp.notificationDebounceMs` ends. At most 100 resources wait at once. Extensions, which hear of every notification in omp, are not there yet.
- Servers can ask the user with a form, while a tool runs and while a resource is read, in the interactive mode. A message that the user sends instead closes the form of a tool, but not that of a resource.
- `mcp.shared` is on by default, as in omp: the first session with a server that is a program starts omb's daemon, which runs it for all sessions. What differs is in `ca_mcp/PARITY.md`, "Shared servers".
