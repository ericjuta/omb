# omb_ai_agents parity

Ports from upstream `packages/ai` (`@oh-my-pi/pi-ai`) at 19.8.11: `providers/cursor.ts` and `providers/cursor/`, `cursor-pi-args.ts`, `connect-frame.ts`, `connect-error-detail.ts`, `devin.ts`, `gitlab-duo.ts`, `gitlab-duo-workflow.ts`, `pi-native-client.ts`, the option keys of `auth-gateway/caller-options.ts`, and the client's side of the delta tunnel (`providers/delta-tunnel-frame.ts`, `delta-tunnel-session.ts`, `utils/tunnel-fetch.ts`).

Requests, their order, the messages on open connections, events and final messages are the same as upstream's, but for what this page names.

## Another shape

| pi-ai | omb_ai_agents |
|---|---|
| module-wide maps and `providerSessionState` | the services in `README.md` |
| `onPayload` for Cursor and Devin, whose requests are not JSON | services `CursorRequests` and `DevinRequests` |
| `execHandlers`, `onToolResult` | `omb_ai.CursorExec` |
| `streamGitLabDuo` calls the providers of other APIs | service `MakerApis` |
| `ProviderSessionState.close` of a GitLab workflow | `close_gitlab_duo_workflows` |
| the retry of Cursor calls itself | a loop |
| `fetch` functions that go through the tunnel | the layer `TunneledHttp` over `omb_http.Http` |

## Differences

- When the user stops a Cursor turn, the `error` event comes after the local tools that run have stopped. Upstream does not wait for them. A tool that ignores its signal holds the event up.
- An API key that the host supplies is asked for once for each request.
- A GitLab socket that closes while the tool runs is seen as soon as the next turn starts. Upstream misses it and waits 90 seconds.
- GitLab Duo's models that Anthropic makes: upstream sends the gateway's token the way Claude Code does. Here it is only a bearer token. This has not been tried against GitLab.
- For `pi-native` and Devin, a header of the model or the caller replaces the one that is set here, whatever its letter case. Upstream sends both values when the case differs.
- The tunnel has no timers in the background. A socket that was idle too long is closed when the next request looks at it, and no pings go out. The time after which upstream closes an idle socket is the same.
- A body that is compressed already goes over plain HTTP, not through the tunnel.
- Blood's zstd packs less tightly than Bun's. In a trial, a whole request of random letters took 3,040 bytes instead of 1,864; what only sends a change was at most 2 bytes larger. Upstream's `decodeTunnelDelta` read all six samples.
- When the reader of a tunneled response leaves early, the server is told at once, and the next request takes what is still on its way, for at most 3 seconds.
- The host name that goes to omp's gateway comes from `/proc/sys/kernel/hostname`.

## Missing

- **Relayed runs of Cursor** (`CursorParkedRun`): a run that stays open while the gateway's client runs a tool. Only the auth gateway uses it, which is not ported. `external_tool_executor` works without it: the turn ends with the call, and the next request brings the result.
- Files for debugging: `DEBUG_CURSOR`, the dumps of `request-debug`, and `GITLAB_DUO_WORKFLOW_TRACE`.

## Tests

The recorders in `oracle/` run upstream's own code against a server, a `fetch` or a socket that plays a script, and write down what it sent and what it made of the answers. The tests give omb the same script and compare all of it.

| Fixture | What | Made by |
|---|---|---|
| `cursor_turns.jsonl` | 267 scenarios over HTTP/2, some with several turns | `turns.ts` |
| `devin_turns.jsonl` | 37 turns | `devin.ts` |
| `gitlab_duo_turns.jsonl` | 97 scenarios on the agent platform | `gitlab_duo.ts` |
| `pi_native_turns.jsonl` | 26 turns, and the option keys | `pi_native.ts` |
| `tunnel_vectors/` | frames and bodies of the tunnel | upstream, copied from its tests |

The head of each recorder has its command. It must run inside a copy of upstream, with a home directory of its own.

Most of upstream's tests are scenarios there. These files have a test of their own name or are named at the head of one: `connect-frame`, `connect-error-detail`, `cursor-http1-transport`, `cursor-h2-unavailable`, `cursor-h2-transport-error`, `cursor-pi-args`, `gitlab-duo-cache-key`, `delta-tunnel` (the client), `delta-tunnel-vectors`.

`cursor/loopback_tests.blood` runs turns over real sockets with `Http2.Live`: whole, broken off, silent, stopped by the caller, and stopped while a local tool runs. The other providers were only tried against played connections.

Nothing here was tried against the real services.

Not ported:

| Test | Reason |
|---|---|
| the resumed runs in `cursor-external-tool-executor.test.ts` | relayed runs are missing |
| "does not hold the abort hostage" in `cursor-terminal-error.test.ts` | see Differences |
| the lazy idle budget in `cursor-exec-handlers.test.ts` | the watch over silent streams is in the package that chooses the provider |
| `omitUndefinedArgs`, `__proto__`, prototype members | JavaScript only |
| the proxied HTTP/2 case in `cursor-h2-unavailable.test.ts`, `cursor-proxy-env`, `cursor-transport-error` | `omb_http` tests proxies and resets |
| the throttled parsing in `cursor-streaming-args`, `devin-streaming-args` | `omb_ai` does it for every provider |
| the parts of `cursor-mcp-tool-catalog` about single schemas | `omb_ai` has them |
| the account blocks in `devin-model-rate-limit` | `omb_ai_auth` |
| `cursor-login`, `cursor-usage`, `devin-*-login`, `devin-usage`, `devin-account-usage`, `gitlab-duo-workflow-oauth` | logins and usage are other packages |
| trace files in `gitlab-duo-workflow-provider` | missing |
| `streamSimple` cases in `pi-native-client` | that package maps the options |
| the server's half of `delta-tunnel`, and `auth-gateway-pi-native` | the gateway's side, which is not ported |
