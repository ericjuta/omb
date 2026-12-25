# omb_ca_mcp

MCP servers for the agent: finds them, runs them or connects to them over HTTP, and gives their tools, resources and prompts to a session. Port of `packages/coding-agent/src/mcp`. `PARITY.md` lists what is ported and what differs.

## Parts

```
session's tasks ── McpManager ── McpConnection ── McpLink ══ McpHost ══ hub ── McpUnit ── Peer ── StdioWire (a program's pipes)
                   (per session)   (client.ts)     (link.ts)  (service)  (one task)              └ run_remote_wire (HTTP, SSE)
```

- **Manager** (`manager.blood`, `manager_state.blood`, `manager_work.blood`): which servers there are, connecting, reconnecting, reloading, the list of tools, and what the session hears.
- **Connection** (`client.blood`): what a session asks one server.
- **Link** (`link.blood`): deadlines, cancelling, new credentials, a change of the protocol's version.
- **Hub** (`hub.blood`, `host_core.blood`, `unit.blood`): one task that runs all servers of the process. Sessions that use the same server share its program. `host_core` and `unit` are state machines without input or output: they get messages and the time, and say what to do.
- **Shared servers** (`shared_near.blood`, `shared_far.blood`, `shared_lines.blood`): `McpShare` stands between the links and the hub of a session. It sends what concerns a program through a tunnel to the hub of omb's daemon, and everything else to the own hub. `McpTunnels` is the other end, in the daemon.
- **Peer** (`peer.blood`, `probe.blood`): the two forms of the protocol, 2026-07-28 and the older one with a handshake.
- **Store** (`store.blood`): remembers how a server speaks and what it listed, in the same file as omp.
- **Calls** (`tool_bridge.blood`, `tool_names.blood`, `tool_views.blood`): a tool of a server as a tool of the agent.
- **Configuration** (`config.blood`, `config_writer.blood`, `transforms.blood`), **logins** (`credentials.blood`, `oauth_*.blood`), **questions to the user** (`elicitation.blood`).

## Wiring

A program makes one hub and one manager, provides their layers, and forks their tasks inside:

```blood
let hub = McpHub.open()?
let (manager, desk) = open_mcp_manager(cwd, idle_ms)
provide {
    McpStore.File(mcp_store_path()), McpHost.At(hub.door()),
    McpCredentials.Stored(auth),              // or .Plain without stored logins
    McpStepUp.None,                           // or a layer that asks the user for more rights
    McpConfigSource.Files,
    McpServerLogin.Managed(manager.share()), McpServers.Of(manager.share()),
} {
    scope {
        let hosting = fork { serve_mcp_hub(hub) }
        let serving = fork { serve_mcp_manager(manager, desk) }
        // the session; at its end:
        manager.end()
        serving.join_ok()
        hub.end()
        hosting.join_ok()
    }
}
McpManager.release(move manager); McpManagerDesk.release(move desk); McpHub.release(move hub)
```

`serve_mcp_hub` also needs `McpPrograms`: `None`, or in the daemon a layer that notes which processes run.

To share servers, open `McpShare.open(hub)` as well, give `share.door()` to `McpHost.At` in place of `hub.door()`, provide `McpDaemon`, and fork `serve_mcp_share(share)`. Its end, `share.end()`, comes after that of the manager and before that of the hub. `ca_cli/shared_servers.blood` has the layer and the daemon's side.

The order at the end matters: the manager gives its servers back before the hub stops them. When `hosting` has joined, no process of a server is left.

### In the builder

- **List of tools:** `manager.tools(scope)` gives finished `omb_agent.AgentTool`s, sorted by name. Their approval is `Always(Write)` and their schema plain JSON.
- **Running one:** for a tool whose name starts with `mcp__`, call `run_mcp_tool(env, origin, tool, args, call, batch)`. `tool.handle` says which it is.
- **Approval:** `mcp_approval_details(args)`. Rules written for the names of older versions: `create_legacy_mcp_tool_name`.
- **A name that the model spelled another way:** `resolve_mcp_tool_alias`.

### In a session

- `manager.discover_and_connect(options)` loads the configuration and waits for up to 250 ms. Slower servers go on in the background.
- `manager.listen(sink)` tells of new tools, states, prompts and notifications.
- `manager.instructions()` is for the system prompt.
- `manager.wait_for_startup(ms)` waits before the first prompt of a run without a user.
- A subagent opens a view with `open_scope(id)` and closes it at its end. `track_call(id, call)` says whose a call is.

### Logins

- `McpCredentials.Stored(auth)` puts stored logins into requests. `McpRefreshes` around the program's `omb_ai_auth.AuthHost` renews them; without it an expired login stays expired.
- To sign in again: `find_mcp_server_for_auth`, then `reauthorize_mcp_server`, then `reconnect_mcp_manager_server`. They need `McpLoginConfig.Managed(manager.share())`, one `McpOAuthFlows.Live()` for the whole program, and `omb_ai_auth.LoginHost` for the screen.

## Tasks

The hub takes two tasks, and two for each connection over HTTP with more for its requests. The manager takes three, and one for each piece of work under way. No piece of work waits for another, so they cannot block each other.

## Tests

`fake_host_tests.blood` has a host that answers from a script, for links and managers. `live_tests.blood` runs `fixtures/server.py` with Python 3. The oracles are in `oracle/`; each says how to run it.
