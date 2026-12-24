# omb_compaction_remote

Sends the requests for a compaction that omb's own prompts don't make: OpenAI's own compaction, and an endpoint of the user's that writes summaries. `omb_compaction` decides when and what; this package puts it on the wire. It is a package of its own because `omb_compaction` needs neither logins nor HTTP.

| File | Holds |
|---|---|
| `send.blood` | `compact_natively`: sending, tries, reading the answer |
| `body.blood` | the bodies, which repeat the session's last turn |
| `targets.blood` | addresses, models and headers |
| `endpoint.blood` | `ask_endpoint`: `compaction.remoteEndpoint` |

## Using it

A layer of `omb_compaction.SummaryRequests` passes two calls on:

```blood
fn sends_native_compactions() -> bool { true }
fn compact_natively(model: omb_catalog.Model, ask: omb_compaction.NativeAsk, signal: omb_utils.Signal) -> omb_compaction.RemoteCompaction fails { omb_ai.Error } {
    omb_compaction_remote.compact_natively(model, ask, signal)?
}
fn ask_endpoint(ask: omb_compaction.EndpointAsk, signal: omb_utils.Signal) -> str fails { omb_ai.Error } { omb_compaction_remote.ask_endpoint(ask, signal)? }
```

`CompactionNeeds` names the services. They must be the same ones that the session's turns use: `CodexMemory`, `ResponsesMemory` and `SocketPool` know what the last turn began with, and a compaction that begins the same way finds it in the server's prompt cache. For the same reason `StreamOptions.provider_session` and `session_id` must be those of the session.

Set `SummaryOptions.isolated` when turns go on meanwhile. The requests then keep off the session's connection.

A streamed request is tried three times in all. One that broke after it was sent over a WebSocket goes out again over HTTP, but not with pictures or files in it: they have another form there, and the server may still be at work on the first.
