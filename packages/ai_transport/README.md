# omb_ai_transport

What happens to a provider's request between the provider and `omb_http`: for now, compression of its body.

```
let response = omb_ai_transport.send_compressed(request, model, policy, signal)?
```

`policy` is `model.catalog_policy()`. The function needs `omb_http.Http`, `RequestEncodings` and a logger. Give the program one `RequestEncodings.Live(enabled)`: it holds what this process has learnt about hosts that refuse an encoding. `enabled` is false when the user sets `PI_REQUEST_COMPRESSION=0`.

Call it last. Whatever changes or signs the body must see it uncompressed.

See [PARITY.md](PARITY.md).
