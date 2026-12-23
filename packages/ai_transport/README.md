# omb_ai_transport

What happens to a provider's request between the provider and `omb_http`: compression of its body, and what every way to GitHub Copilot needs.

```
let response = omb_ai_transport.send_compressed(request, model, policy, signal)?
```

`policy` is `model.catalog_policy()`. The function needs `omb_http.Http`, `RequestEncodings` and a logger. Give the program one `RequestEncodings.Live(enabled)`: it holds what this process has learnt about hosts that refuse an encoding. `enabled` is false when the user sets `PI_REQUEST_COMPRESSION=0`.

Call it last. Whatever changes or signs the body must see it uncompressed.

## The way to the network

`TransportHttp(provider)` is an `omb_http.Http` around the one that is provided. It names omb as the client (`User-Agent`) and takes the proxy of `PI_PROXY_<PROVIDER>` or `PI_PROXY`. `omb_ai_stream` runs every provider in it, so a provider does neither by itself. Whoever sends requests to a model without `omb_ai_stream` provides it too.

## GitHub Copilot

`copilot.blood` has the address that a login names, the headers of a request (`copilot_headers`), the premium requests that it costs, and the bill in a reply (`note_copilot_usage`, `mark_missing_copilot_usage`). `send_to_copilot` sends a request and, when Copilot refuses the client, once more as the other one. `CopilotIdentities.Live()` remembers which client worked for which login; provide one for the whole program.

See [PARITY.md](PARITY.md).
