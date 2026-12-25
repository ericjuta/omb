# Parity with upstream `packages/coding-agent/src/mcp`, slice T2

Upstream is oh-my-pi 19.8.11 at 6259f67. Fixtures were recorded from it with Bun 1.5.0. A path of a test is below upstream's `packages/coding-agent/test/`; an `it.each` counts as one case.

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
| `mcp/request-id.ts`, `types.ts` | `omb_ca_contract_api` | there |

## Settings that forbid something

Whoever wires this package into the program must read `mcp.allowedServers` (only these servers may run) and `mcp.enableProjectConfig` (off: no servers from the project's files), and pass them in `LoadMcpConfigsOptions`. This package does not read the settings itself.

## Not ported

- **Servers shared by several omb processes**: the parts of `mcp/host` for the daemon, the choice between the two hosts (`mcp.shared`), and keeping servers over a re-exec. They need the daemon package. The hub serves the sessions of one process, as upstream's local host does, so a server with `mcp.shared` on is started once for each omb.
- **`mcp/eval-namespaces.ts`** with its Python and JavaScript parts: they belong to the eval package. `namespaces.blood` has the grouping that they and the prompt use.
- **`/mcp`, `o2ctl mcp`, `omp token`, the dashboard and the wizard**: the packages of the commands and the screen. What they call is here: `mount`, `unmount`, `restart`, `list_servers`, `describe`, `set_mcp_server_enabled`, `find_mcp_server_for_auth`, `reauthorize_mcp_server`, `probe_mcp_connection`.
- **Windows**: the lookup of `.cmd` files and the escaping for `cmd.exe`.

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
| `mcp-prompt-args` | 3 of 3 | |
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
| `mcp-host/integration-daemon` | 0 of 4 | Needs the daemon. |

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

## Differences: manager, links, calls

- What happens comes as ordered events on a channel. Upstream has callbacks for tools and prompts and lists of listeners. A notification that changes the tools is told after the new list is there, as upstream does it.
- `tools(scope)` already leaves out all but one of several tools with one name. Upstream does that where it builds the session's list.
- An entry of a tool list without a name, or that is no object, is skipped. Upstream fails there with a `TypeError`, and the server has no tools.
- Who waits for a connection looks every 3 to 20 ms.
- A line of a program may have 256 MiB; a longer one is dropped with a warning.
- omb's own era and list store is the file of omp, with the same tables.

## Not proven

- Real MCP servers, over a network, with TLS or with a login at a real authorization server.
- Several omb processes on one era store at the same time.
- Many hundred servers or connections at once: each connection over HTTP takes threads of the pool.
