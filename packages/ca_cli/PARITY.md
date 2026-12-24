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
- The jobs of a session end with it, whatever their command does. omp can hand some to its daemon.
- Approvals that the user has stored for good in omp count in `always-ask-cached`. omb asks nobody and stores none.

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
- `login` is the only subcommand. Other subcommands of omp, such as `omp models`, are prompts for omb.
- The name in hints is `omb`.
