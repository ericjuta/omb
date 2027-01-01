# Parity with upstream `packages/coding-agent/src/mcp`, slice T2

Upstream is oh-my-pi 19.9.1. `config.jsonl` and `http_wire.jsonl` were recorded from it with Bun 1.5.0, the other fixtures from 19.8.11. A path of a test is below upstream's `packages/coding-agent/test/`; an `it.each` counts as one case.

## Sources

| Upstream | Here | State |
|---|---|---|
| `mcp/client.ts`, `protocol.ts`, `progress.ts` | `client`, `protocol` | ported |
| `mcp/link.ts` | `link` | ported; no move to another host (see "Not ported") |
| `mcp/manager.ts`, `loader.ts`, `reload.ts`, `startup-events.ts` | `manager`, `manager_state`, `manager_work`, `tool_views`, `credentials` | ported |
| `mcp/tool-bridge.ts`, `tool-names.ts` | `tool_bridge`, `tool_names` | ported |
| `mcp/errors.ts`, `timeout.ts`, `json-rpc.ts`, `prompt-args.ts`, `namespaces.ts`, `server-scope.ts`, `transforms.ts`, `elicitation.ts` | the same names | ported |
| `mcp/config.ts`, `config-writer.ts`, `settings.ts` | `config`, `config_writer` | ported; `omb_ca_discovery` reads the files |
| `mcp/oauth-*.ts` | the same names, `login_config` | ported |
| `mcp/host/peers.ts`, `endpoint.ts`, `local.ts`, `stdio-upstream.ts`, `http-upstream.ts`, `sse-upstream.ts`, `header-policy.ts`, stores | `peer`, `probe`, `unit`, `host_core`, `hub`, `stdio_wire`, `http_wire`, `sse_wire`, `header_policy`, `store` | ported |
| `mcp/eval-namespaces.ts`, `eval-namespace.py`, `eval-namespace.js`, `prompts/tools/mcp-namespace*.md` | `eval_namespaces`, `eval_values`; the preludes and the bridge are in `omb_ca_eval` | ported, see "Servers as globals in `eval`" |
| `mcp/request-id.ts`, `types.ts` | `omb_ca_contract_api` | there |

## Settings that forbid something

Whoever wires this package into the program must read `mcp.allowedServers` (only these servers may run) and `mcp.enableProjectConfig` (off: no servers from the project's files), and pass them in `LoadMcpConfigsOptions`. This package does not read the settings itself.

A deliberate difference: `load_all_mcp_configs` leaves out every server of a project that the user has not allowed (`project_trust.blood`) and names it in `untrusted`. What may run is a `ProjectMcpServer`, which only the loader makes: filled in once, with its file, and with no login that was made for another address. Whoever starts, tests or signs in to a server of a project takes that and never the entry in the file. An address that still has a `${` in it after that, or a user name before the host, is refused. A sign-in to a server of a project writes no file; the login is found by the address.

With `OMP_UNTRUSTED_PROJECT=1` the project has no servers, and the user's own start in the agent directory and not in the project, as in omp: a program such as `npx` finds files of the project by where it starts.

## Not ported

- Keeping shared servers when a newer program replaces that of the daemon (`restore` in `daemon/modules/mcp.ts`), which omb's daemon does not do.
- **Windows**: the lookup of `.cmd` files and the escaping for `cmd.exe`.

## Missing in omb, by what a user notices

All of this is outside this package, which has what the parts need.

1. **Tools of servers as commands in `bash`**, and `mcp://` addresses as files there. omp's prompt names the tools only as such commands, so its requests are smaller, and the model can pipe results. Needs commands in omb's embedded shell. A new tool then no longer costs the provider's cache once. The text of the setting `mcp.namespaceThreshold` is omp's and speaks of a command `mcp-<server>`, which omb does not have either.
2. **Prompts of servers as slash commands** (`/server:prompt`). omb only lists them with `/mcp prompts`.
3. **`/mcp add` without arguments**: omp's wizard. omb says how to write the command. Also Escape during `/mcp test`, and colors in the lists.
4. **`mcp.renderMarkdownResults`**: nothing reads this setting yet.
5. **A server that goes away or comes back** while omb runs is not told on the screen.
6. **`/mcp reauth <name>` in print mode**, the only `/mcp` that omp carries out there.
7. **`o2ctl mcp`**, by which the agent mounts, removes and restarts servers during a session. The manager has `mount`, `unmount` and `restart`.
8. **Shared servers in `omb ps`**, and sharing of servers with an address; see "Shared servers".
9. **`mcp.acpServers`, `omp token` and the dashboard**: the modes and commands they belong to are not there.
10. **Extensions** that hear every notification of a server.

## Servers as globals in `eval`

With `mcp.evalNamespaces` (off by default) the tools of servers are not in the model's list. Cells of `eval` have a global for each server instead: `mcp__github_create_issue` is `github.create_issue(..)`, and its document is `help://eval/github`. Without `eval`, or with an extension's `eval` in its place, nothing leaves the list.

A server with more tools than `mcp.namespaceThreshold` (12 by default, 0 for never) has such a global whatever that setting says, with its methods in groups by the start of their names.

What differs from omp:

- **The tools of a server above the threshold also stay in the model's list.** omp takes them out because the model still has them as the command `mcp-<server>` in `bash`, which omb does not have. So by default a large server costs a line more in the prompt and nothing goes away. Without the tool `read` the line is not there either: omp puts the whole documents into the description of `eval` then, and omb does so only when the tools are not in the list.
- **A call is one of the tool itself.** The question, the rules, the hooks of extensions, and secrets are those of `tool.<name>()`. When an extension changes the result, the cell gets the changed text and not the data that the server sent.
- **A tool that the session does not have any more cannot be called**, also when a kernel still has the global. That is how it ends when a server goes away or is turned off.
- **The hints beside the names** ("when to use it") are in the same file as omp's and have the same keys, so a hint that omp has paid for is there. They are asked for after a prompt of a session with a screen, one after the other, and only from the model that the user's own settings name for `smol` or `tiny`: never because of a project's settings, for an agent or with `-p`, and no other model follows when that one fails. They count for the limit on cost and stand in the session's file (`mcp-namespace-hint`). omp also asks in the other modes, and shows a line `Optimizing MCP` meanwhile, which omb does not. An answer with a known secret in it is not stored.
- **A line without a hint says what the global is**: ``- `ledger`: MCP server, 14 functions → help://eval/ledger``, also in the notice of a change. omp has the bare name there until the hint is written.
- **`mcp://` and the error for an address that no server has** also name the connected servers whose tools this agent has, and how these are called: as functions of a global, or as tools. omp only lists resources there. Its model finds a server with `o2ctl mcp list`, which omb does not have, and a real model that read `mcp://` in omb took the server for missing. Without such a server, and for a user who runs `read` himself, the texts are omp's.
- **A change during a session** is told in a notice, as in omp, while the provider has the conversation in its cache; the description of `eval` follows when that has gone cold.
- The names `archive`, `browser`, `commit`, `computer`, `dsm`, `media` and `ratchet` are kept free for omp's own globals, also where omb lacks them. `torbox` is not, as in omp.
- No global of omp 19.9.1 that comes from a server can be mentioned with `@` in a message, and none can here.

## What the tests compare

- `live_tests`: `fixtures/server.py` is run by upstream's manager and by omb's, in both forms of the protocol. The messages that the server got are equal (ids masked, order of simultaneous requests ignored), and so are the tools with names, schemas and approval, five results, a resource, a prompt and the instructions. `notifications/cancelled` is left out: at its end upstream sometimes sends it and sometimes closes the pipe first.
- `http_wire_replay_tests`: 124 exchanges over HTTP, every request byte for byte.
- `config_oracle_tests`: 2157 cases; `oauth_flow_replay_tests`: 70 cases.

## Upstream tests: manager, links, calls

"Open" means that the behaviour is written but that case has no test.

| Upstream file | Ported | Not ported |
|---|---|---|
| `client-prompts` | 3 of 3 | |
| `client-resources` | 5 of 5 | in part: that nothing is watched without `subscribe` |
| `mcp-resource-templates-missing` | 3 of 3 | |
| `internal-urls/mcp-protocol` (omb refuses resources over 64 MB, and keeps each address in a list on one line) | 39 of 46 | Those on `read` are in `omb_ca_files`. Dropped: bytes for the file system of `bash`, which omb does not have; 5 about a manager that is missing or loaded later (omb has one from the start); that a server which hangs does not hold up the resources of another, which is not played but follows from the order. |
| `mcp-host/link-client` | 18 of 18 | one of the five malformed questions; the others are in `elicitation_tests` |
| `mcp-host/link-transport` | 10 of 13 | 3 about losing the tunnel to the host: ours is in the same process and has none |
| `mcp-host/link-recovery` | 5 of 8 | open: credentials that arrive after the link was moved, a unit that arrives after it was closed. Overlapping retargets need a tunnel |
| `mcp-host/link-deadline` | 7 of 16 | no counterpart: a request that cannot be serialized, a callback that throws, waiting for a tunnel. Open: an answered request is not cancelled, giving up while credentials are renewed or the era is asked again, the default deadlines (a minute to an hour), a new progress token for the retry |
| `mcp-host/link-manager` | 11 of 18 | moving to another host. Open: 4 about which tools are named as startup tools, a login that another process stored, credentials that cannot be renewed |
| `mcp-host/upstream-stdio` | 8 of 20 | 3 for Windows, 1 for adopting a child. Open, because they need a program that fails at a chosen moment: writing while it ends, a repeated close, an abort before the start or while it does not read |
| `mcp-host/integration-local` | 5 of 5 | sharing and the idle stop are tested on `HostCore` and not with processes |
| `mcp-connection-status-events` | 1 of 1 | in part: the path in a failure is not compared |
| `mcp-startup-no-block`, `mcp-lost-remote-retry` | 3 of 3 | |
| `mcp-dispatched-replay` | 1 of 2 | open: a call that was surely not sent goes out once (the rule itself is tested) |
| `mcp-command-header-refresh` | 1 of 2 | open: commands run again after a reload |
| `mcp-dynamic-mount` | 6 of 8 | open: a mount stays through a change of the project's servers; the configuration takes the name of a mount |
| `mcp-manager-initial-connection-cleanup` | 4 of 11 | open: a late connection after `disconnect_all`, a retry or credentials under way at a disconnect, 2 about a catalog load that is joined. A close cannot hang here |
| `mcp-manager-notification-listeners` | 4 of 6 | listeners are channels: none can throw or unsubscribe. Open: a refresh that waits behind a failed one |
| `mcp-manager-subscription-action` | 0 of 1 | open; the rule is in `McpManager.watch` |
| `mcp-server-tool-ownership` | 1 of 2 | open: removing the tools of a server whose name is cleaned |
| `mcp-reconnect` | 17 of 21 | open: 2 about the provider's name after a reconnect, an abort during a reconnect, a name that cannot be resolved |
| `mcp-session-tool-views` (not in this slice's list) | 6 of 10 | the rest needs sessions or worker threads |
| `mcp-loader-extension-roots` | 0 of 1 | `omb_ca_discovery` |
| `mcp-command-connection-test`, `mcp-command-reauth-acp`, `mcp-command-reload-status`, `mcp-command-toggle`, `o2ctl-mcp`, `mcp-render-status`, `mcp/stuck-mcp-connecting-indicators` | 0 of 36 | commands and the screen |
| `mcp-print-readiness`, `sdk-mcp-defer`, `sdk-mcp-deferred-first-turn`, `sdk-mcp-instructions`, `task-executor-mcp-timeout`, `auth-broker-serve-shutdown` | 0 of 34 | print mode, session, prompt, subagents and broker; they call `wait_for_startup`, `instructions` and `connection` |

`mcp-eval-namespaces` (12): 11 here or in `omb_ca_eval`, with real kernels for the calls. Dropped: the line `Optimizing MCP: fetch`.

Cases of files that are not in this slice's list are ported too: `mcp-tool-args`, `mcp/tool-progress`, `mcp-incremental-connect`, `mcp-exa-filter`, `mcp-json-rpc`, `mcp/elicitation`.

## Upstream tests: configuration, names, forms, framing, host

Paths are below upstream's `packages/coding-agent/test/`. An `it.each` table counts as one case. Several cases may share one test here. "In part" means that the named check of a ported case is missing.

| Upstream file | Ported | Dropped, or ported in part |
|---|---|---|
| `mcp/config-request-id-format` | 3 of 4 | Dropped: boolean `instructions` and one warning for each invalid option; `omb_ca_discovery` reads those files. In part: servers are given directly, not through `.omp/mcp.json` and `.mcp.json`. |
| `mcp/config-writer` | 4 of 4 | |
| `mcp/server-scope` | 4 of 4 | In part: tested on plain lists, not on a manager with its resources and prompts. |
| `mcp/elicitation` | 10 of 10 | |
| `mcp/request-id` | 0 of 2 | Already in `omb_ca_contract_api` (`mcp_wire_tests`). |
| `mcp-builtin-transforms` | 5 of 5 | |
| `mcp-config-scope-dedup` | 2 of 3 | Dropped: extension roots survive rediscovery; belongs to `omb_ca_discovery`. |
| `mcp-discovery-scope` | 3 of 3 | In part: a misspelled platform name is handled where the files are read, in `omb_ca_discovery`. |
| `mcp-env-policy` | 2 of 2 | |
| `mcp-exa-filter` | 10 of 11 | Dropped: a project server's key is handed over when the project's configuration is turned on live (`reconcileProjectConfig`); belongs to the manager. |
| `mcp-namespaces` | 9 of 9 | |
| `mcp-prompt-args` | 7 of 7 | |
| `mcp-tool-name-canonicalization` | 9 of 10 | Dropped: `resolveMountedToolCommandExecutable`; belongs to the tool commands. |
| `mcp-tool-ordering` | 1 of 1 | |
| `mcp-timeout` | 4 of 4 | |
| `message-framing` | 8 of 8 | |
| `mcp-json-rpc` | 7 of 8 | Dropped: `fetchExaTools`; belongs to the web package. In part: that `fetch` gets the very same signal object is JavaScript identity. |
| `mcp-host/endpoint-lifecycle` | 20 of 21 | Dropped: "snapshots what a rebuilt unit needs"; omb does not re-exec yet. In part: close reasons are counted, not compared; no `changed` callback; `is_over()` stands for `exited`. |
| `mcp-host/endpoint-requests` | 15 of 15 | |
| `mcp-host/endpoint-subscriptions` | 15 of 15 | In part: that the host's own subscription at a server with a handshake drops a kept read on `resources/updated`. Upstream shows this with a fake peer; its real peer filters that notification, as ours does. |
| `mcp-host/local-host` | 11 of 12 | Dropped: "waits for a released unit to finish its work"; releasing a link here also cancels its requests. Upstream's link closes the tunnel just before it releases. |
| `mcp-host/upstream-legacy-peer` | 14 of 15 | Dropped: an acknowledged subscription survives the abort of its signal; a `Peer` gets no signal. |
| `mcp-host/upstream-modern-peer` | 8 of 10 | Dropped for the same reason: nothing is written for a signal that was already aborted, and an acknowledged subscription survives the abort. |
| `mcp-host/upstream-probe` | 7 of 7 | |
| `mcp-host/integration-reexec` | 0 of 2 | omb does not re-exec yet. |
| `mcp-host/integration-daemon` | 3 of 4 | Dropped: servers as units on the daemon's board; ours are none. The others are in `shared_tests` with a small daemon, and with two real omb in `packages/omb/oracle/shared_servers.py`. A server ends with its last session at once, and not after an idle time. |

The peer, probe and endpoint tests use scripted servers in place of upstream's programs, so real processes, pipes and exit codes are not covered by them.

`oracle/config.ts` recorded 2157 cases from upstream in `fixtures/config.jsonl`, which the tests replay: tool names and their aliases (330), duplicate names (40), trees (80), prompt arguments (80), requests for a form (306), forms and what becomes of their answers (390), names and entries of servers (31), built-in drops (78), the Exa and browser filters (220), changes to configuration files (260), framing (150), responses over HTTP (192). One recorded value is compared differently: a number in a list of server names, see below.

### Differences and limits

- **Writing `mcp.json`**: refused when the file is not an object, or when `mcpServers` or a list of names that is to be changed has the wrong type. Upstream writes over it, and the content is lost.
- Configuration files larger than 32 MiB, and paths that are no regular file, are refused.
- A changed file is also synced to disk. Errors of the file system read `CODE: reason, write 'path'`.
- **Reading `mcp.json`**: entries of `disabledServers` and `enabledServers` that are no text are ignored but stay in the file. An entry with a member of the wrong type becomes `McpServerConfig.Other`.
- **JSON-RPC over HTTP** (`call_mcp`): a response may have at most 256 MiB. The request's id is random, but not built from `Math.random`. Instead of callbacks for errors there are the typed `CallMcpError` and the option `own_http_errors`.
- **Forms**: Markdown nested deeper than 100 levels is shown as plain text. A reference to a lone surrogate becomes U+FFFD.
- **Host**: a close carries no reason. A `timeout` that is infinite or 9e15 ms and more counts as none: listing tools for a call and probing then have 30 s, and a start has no limit.
- Schemas of tools are searched for `x-mcp-header` down to 100 levels. A tool with an annotation nested deeper in `properties` is left out.

## Connections to remote servers

`http_wire.blood`, `sse_wire.blood` and `header_policy.blood` port `mcp/host/http-upstream.ts`, `sse-upstream.ts` and `header-policy.ts`. `oracle/http_wire.ts` plays the 124 exchanges of `oracle/http_cases.ts` to upstream; `http_wire_replay_tests.blood` plays them to omb and compares every request byte for byte (port masked), and the events.

### Upstream tests

Counted as declared; an `it.each` counts once.

`upstream-http.test.ts` (48): 26 here, 21 belong to other parts, 1 dropped.

| Group | Here | Elsewhere or dropped |
|---|---|---|
| Header value encoding (1) | 1 | |
| Modern binding (5) | 5, as exchanges | Peer: `listen`, filtering of progress. Login: reading the challenge of a 401 |
| `x-mcp-header` (6) | | 6: `Peer` |
| Era probe (9) | | 9: probe |
| Era cache (3) | | 3: host and store |
| Session (5) | 2: protocol version, progress around a result | 3: order of the handshake (`Handshake`), aborted start without a bound, progress on the GET stream while a POST waits |
| Failures (4) | 4 | |
| Waits (6) | 5 | Dropped, 1: "observes the rejection of an aborted request its caller abandoned". Blood has no unhandled rejections |
| Resumption (5) | 5 | |
| GET listener (4) | 4 | |

`upstream-sse.test.ts` (9): 9. The caller's abort while the endpoint is awaited is tested as `Close`, which is how the host gives up a start. The `isRetriableConnectionError` checks belong to the tool bridge, the filtering of progress to `Peer`.

`upstream-header-policy.test.ts` (6): 5. Not ported: "trusts a CA loaded after startup". `omb_http` reads `NODE_EXTRA_CA_CERTS` for each request, but no test here uses TLS.

### Differences

- Progress reaches the host as an ordinary notification, also after the answer. `Peer` filters it.
- When the stream of the old transport ends, its open requests are answered before the end is reported. Upstream reports the end first.
- `Close` while the old transport is still opening gives only the end, without a failure to open.
- Upstream's `onError` reports are debug log records.
- Log records about a broken stream have the server's address without its password and keys. Upstream logs it as it is.

### Limits that upstream does not have

- 32 tasks at work for each connection. Further requests and notifications fail with "Too many requests to this MCP server at once (at most 32)". Cancelled requests that are still ending do not count, up to 64 tasks in all.
- Answers to the server have room for 4 more tasks. 256 may wait; more are dropped.
- 64 MiB for a body, and for what is read up to the next event of a stream.
- JSON nested more than 1,000 levels deep is refused; lists of messages within lists are followed 32 levels deep.
- A delay that the server asks for is at most a year.

`Close` answers all requests at once. The end may come later: the DELETE of a session may take the server's time limit, or 5 seconds without one.

On purpose: a message to a server, and a login's code, refresh token and client secret, go to the origin of the address in the settings only. A redirect to another one ends the request with an error that names the new origin; omp sends the request along with 307 and 308. Once the new address is in the entry, a login has to be made anew, because logins are stored by address. The GET stream follows, without a stored login, the id of the session and the headers of the entry, whoever named the server, also when it is redirected back. omp does so only for servers of agent plugins, and gives the headers again on the way back. From `http` to `https` on the same host, both at the usual port, counts as the same origin.

### Not proven

- TLS, proxies and compressed bodies through this connection.
- Order between answers and other events: the replay compares the two groups apart, because upstream tells of answers later.
- The delay before a stream is resumed: exchanges check that it is resumed, not that the time was kept.
- `Close` while the GET stream of a session is still being opened without a bound.
- Dropping the 257th waiting answer, and `StartListener` when all tasks are taken.
- A redirect of an origin-locked server whose `Location` is not ASCII.
- Several connections at their limit at once: the thread pool is shared (about 254 usable threads), and the limit is for each connection.

## Upstream tests: logins

| Upstream file | Ported | Not ported |
|---|---|---|
| `oauth-discovery` | all 27 | |
| `oauth-flow` | all 26 | port 80 is checked in the options, not by binding it |
| `mcp/oauth-reauth-client-auth` | 6 of 7 | open: a superseded reconnect is awaited (`update_config` does it) |
| `mcp-insufficient-scope` | 3 of 3 | the calls are in `tool_bridge_tests` |
| `mcp-profile-auth-binding` | 5 of 5 | against `mcp_access_token`, without the headers of a request |
| `token-mcp-oauth-refresh` | 2 of 4 | two run `omp token` |
| `mcp-manager-oauth-refresh` | in part | the parts about credentials are ported, two stores that refresh at once included; that the manager uses them is tested with a scripted login only |
| `mcp-broker-oauth-refresh` | 0 of 2 | needs a broker; tested is that a broker's row never goes to the token endpoint from here |
| `mcp-discovered-server-reauth` | 0 of 2 | open |
| `mcp/oauth-reauth-abort-race` | 0 of 1 | about unhandled promise rejections |

### Differences

- Quoted answers of a token endpoint hide tokens and anything that was sent. Whether a login is dead is decided on the full text.
- A refresh answered with 200 but no access token is an error; upstream stores a broken login.
- Answers are limited to 4 MiB, and a search asks at most 64 servers.
- JSON members of the wrong type count as missing. An `expires_in` that is not a number counts as not given.
- Only http and https documents are fetched; Bun's `fetch` also reads `file:` and `data:`.
- Ids of logins are logged without the address's query, which can hold a key.

## What a server's program gets of the environment

**Everything omb has, keys included**, as in omp. A program gets omb's whole environment, with what the user's own `.env` files add (`workerEnvFromParent` in `subprocess/worker-client.ts`, `omb_ca_util.worker_env`). Left out are only six variables that name a Git repository, such as `GIT_DIR`, and for a server that the daemon runs the three marks by which a shell, a kernel of `eval` or a session around omb ends what it has left (`OMP_BASH_SESSION`, `OMB_SHELL_PROCESS`, `OMB_EVAL_KERNEL`), for which it gets `OMPCODE` if omb has none. The `env` of the server's entry is laid over it and wins. So a server that is a program can read `ANTHROPIC_API_KEY` and any other key in the environment, also a server that a project's own file names.

This was compared by running omp 19.8.11 with `mcp.shared` on and off, and omb without it, with one server that writes down its environment: the same 20 variables with the same values, among them the provider's key. With `mcp.shared` it is the environment of the session that starts the program, not that of the daemon. Another session gets the same program only if all its variables with a name like that of a key are equal; "Shared servers" says which names these are, and what follows for the others.

Commands of `bash` get nothing from the project's `.env` files.

An Exa server whose key comes from the project's `.env`, or does not look like an Exa key, stays, and web search does not use its key.

## Shared servers

As in omp `mcp.shared` is on by default: the first session that has a server which is a program starts omb's daemon, and the daemon runs one process of it for all sessions. If no daemon can be started, or it is lost, a session runs its servers itself and says nothing but a line in the debug log. Turning the setting off counts for servers that are connected from then on.

Two sessions share a server only when these are equal: command, arguments, directory, every variable that its configuration sets, the form of its request ids, and every inherited variable whose name looks like a key, an account or a configuration (`mcp_identity`; the pattern for the names is omp's word for word). The rest of the environment is that of the session that started the process, as in omp.

**The consequence, in omp and in omb:** a variable whose name does not match counts for nothing, whatever it holds. `DATABASE_URL`, `PGHOST` or `ANTHROPIC_BASE_URL` do not match. Two sessions in the same directory that inherit different ones share one program, and it works with those of the session that came first. Whoever needs them apart names the variable in the `env` of the server's entry, for example `"DATABASE_URL": "${DATABASE_URL}"`, because declared variables always count, or turns `mcp.shared` off.

What is different from omp:

- **Servers with an address are not shared.** Each session connects to them itself. In omp the daemon does it for those that speak 2026-07-28. So no session hands its credentials for a remote server to the daemon.
- **A shared server ends with the last session that uses it.** omp keeps one that speaks 2026-07-28 for `mcp.idleStopMinutes`. That setting still stops a server that is not used while a session is attached.
- **`omb ps` does not list shared servers**, and there is nothing to stop or restart them from outside. In omp they are units of the kind `mcp`. `/mcp` shows them in each session.
- One tunnel carries all servers of a session, and not one for each. A session names a server by the number of its own question, so it reaches only what it described itself, with all keys that belong to it.
- Limits: 64 sessions, 64 servers and 256 links for each, 256 servers for all sessions together, and 64 MB for a message, at which the pipe from the server stops keeping it. The rest is read only to find out whom the message answers: that request fails, by the `id` of the message itself. If it has none, no request fails before its own deadline. For one more server, or one more session, omb runs it in the session. omp has none of these limits.
- When a daemon cannot be started, or was lost twice in a row within 10 seconds, a session leaves it alone for a minute, then for two, up to about an hour. All sessions together start at most five daemons in a minute that do not end as they should.
- The daemon logs nothing of what servers print, and keeps what it knows of them in `mcp/store.db` in its own directory: how a server speaks, and its lists, under a hash. Keys are in no file, not in the list of `omb ps`, and not in what is logged when a tunnel does not keep to the rules.
- When the daemon is killed, its successor ends the servers that it left. For this it notes process number, start time and boot of each in the file `mcp/running`, and of what runs in its process group: each second while a server is new, later every 30 seconds. So a server is found also when the `npx` or shell that started it has gone first. Not found is one that nobody had seen yet when its starter went: a group number alone proves nothing, as it can have been given anew. The successor writes down all it has found before it sends the first signal, and ends what the normal end of a server ends: its process group, and nothing else. Left running on purpose is what a server has put into a group or session of its own, such as a browser, an editor, tmux or a build daemon, and a container behind `docker run`, which belongs to Docker. A server is spared as a whole, noted for the next daemon and named in `daemon.log` when an omb or omp session is part of it or runs below it. Sessions are known by name and by program file; a daemon that cannot read its own name or file ends nothing. **Unlike omp**, the daemon also ends what is left when the first process of a server, such as a wrapper, ends by itself while others of its group go on: the pipes to the server are closed then, and nobody can use it any more. omp lets them run. Every session that loses its daemon calls for the successor at once, also when it will not use it; if none can be started, again after each pause. A successor that nobody uses ends by itself after 3 seconds. When no session is left either, it happens when the next one comes.

## Differences: manager, links, calls

- What happens comes as ordered events on a channel. Upstream has callbacks for tools and prompts and lists of listeners. A notification that changes the tools is told after the new list is there, as upstream does it.
- `tools(scope)` already leaves out all but one of several tools with one name. Upstream does that where it builds the session's list.
- An entry of a tool list without a name, or that is no object, is skipped. Upstream fails there with a `TypeError`, and the server has no tools.
- **A server needs threads that agents may have.** omb runs on a fixed number of threads. When a server is added, tried, turned on or allowed while many agents work, `/mcp` waits until there are enough, says so, and ⎋ ends the wait before anything is written or connected. No agent that works is stopped; an idle one is parked, and a message wakes it. Servers that come another way, as with `/mcp reload`, are listed as not connected with the reason, and `/mcp reconnect` tries again. omp has no such limit.
- Who waits for a connection looks every 3 to 20 ms.
- A line of a program may have 256 MiB; a longer one is dropped with a warning.
- omb's own era and list store is the file of omp, with the same tables.

## Not proven

- Real MCP servers, over a network, with TLS or with a login at a real authorization server.
- Several omb processes on one era store at the same time, except when one finds it damaged. omb then replaces it under the lock of `omb_utils.open_sqlite_database`, and another omb that starts meanwhile caches in memory. omp deletes the file without a lock, and so can delete the log of the file that another process has just made.
- Many hundred servers or connections at once: each connection over HTTP takes threads of the pool.
