# omb_ai_agents

Requests to services that run an agent of their own: Cursor, Devin and GitLab's Duo platform. GitLab Duo's plain models and omp's own gateway are here too.

| Function | Namespace | `model.api` |
|---|---|---|
| `stream_cursor` | `omb_ai_agents.cursor` | `cursor-agent` |
| `stream_devin` | `omb_ai_agents.devin` | `devin-agent` |
| `stream_gitlab_duo_workflow` | `omb_ai_agents.gitlab_duo` | `gitlab-duo-agent` |
| `stream_gitlab_duo` | `omb_ai_agents.gitlab_duo` | any, with the provider `gitlab-duo` |
| `stream_pi_native` | `omb_ai_agents.pi_native` | any, with the transport `pi-native` |

All take the same arguments:

```blood
let out = omb_ai.AssistantMessageEventStream.new()
omb_ai_agents.cursor.stream_cursor(model, context, options, omb_ai.StreamSignals.of(signal), out)
```

The call returns when the response has ended. Read `out` in another task meanwhile. Failures go to `out`, never to the caller.

`cursor.with_wire_model` and `devin.with_wire_model` put the wire id for the chosen effort into the options. Call them first, as `streamSimple` does upstream.

## Services

Provide the `Live` layers once for the whole program: they hold what one request leaves for the next.

| Service | Holds |
|---|---|
| `cursor.CursorMemory` | the state and blocks of Cursor's conversations, and hosts that HTTP/2 does not reach |
| `gitlab_duo.Workflows` | workflows that wait for a tool result, with their sockets, and what is known of an account |
| `gitlab_duo.DirectAccessCache` | tokens for GitLab's gateway, good for 25 minutes |
| `cursor.CursorRequests`, `devin.DevinRequests` | nothing; they let a host change a request that is not JSON. `Unchanged` leaves it alone |
| `tunnel.TunnelSessions` | sockets of the tunnel, with the last request on each |
| `gitlab_duo.MakerApis` | nothing; the program binds it to the packages for Anthropic's and OpenAI's APIs |

`MakerApis.stream` gets a model whose provider is still `gitlab-duo`. Choose the API by `model.api`, and map the options as for any other model. Going by the provider would lead back to `stream_gitlab_duo` for ever.

When a provider session ends, call `gitlab_duo.close_gitlab_duo_workflows(session)`. Otherwise a workflow that waits goes on at GitLab.

## The tunnel

A gateway of omp's kind can take a session's requests over one WebSocket, each as what changed since the one before. `TunneledHttp` is an `omb_http.Http` that does so and falls back to the `Http` below it:

```blood
if omb_ai_agents.tunnel.tunnel_target(model, options) is .Some(target) {
    provide { omb_ai_agents.tunnel.TunneledHttp(target) } { ... }
}
```

Requests need an `x-session-id`, or `session_id` in the target. When a provider session ends, call `tunnel.close_tunnels(session)`.

## Local tools

Cursor's server runs tools on this machine through `omb_ai.CursorExec`.

## Where things are

| Files | What |
|---|---|
| `connect.blood` | frames of the Connect protocol, and the errors in its trailer |
| `message.blood`, `json.blood` | small parts that all share |
| `cursor/stream`, `transport` | a turn: attempts, retries, HTTP/2 and what replaces it |
| `cursor/request`, `history`, `memory` | what is sent, and what is kept for the next request |
| `cursor/blocks`, `exec`, `exec_order`, `queries`, `replies`, `pi_args` | the server's updates, its tool calls and the answers to them |
| `devin/request`, `stream`, `errors` | a turn with Devin |
| `gitlab_duo/workflow`, `sessions`, `rest`, `flow`, `events` | a turn on the agent platform |
| `gitlab_duo/direct` | the plain models |
| `pi_native/client`, `options` | omp's gateway |
| `tunnel/frame`, `sessions`, `http` | the tunnel's messages, its sockets, and the `Http` over them |

`PARITY.md` compares the package with upstream and lists what is missing.
