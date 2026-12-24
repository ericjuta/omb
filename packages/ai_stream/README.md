# omb_ai_stream

Sends a request to the provider that serves its model: upstream's `streamSimple`, which every turn of the agent goes through.

```blood
provide { omb_ai_stream.ProviderStreams() } {
    omb_ai.Streams.stream(model, context, options, signals, out)
}
```

`model` is a model of `omb_catalog`, `options` are the general ones of `omb_ai`. The call returns when the reply has ended; read `out` in another task to follow it. It never raises. A failure is the last event of `out`, or its error when there was no reply yet.

`complete_simple(model, context, options)` waits for the reply and gives the message.

## What happens to a request

1. It gets a random `session_id` if it has none.
2. Options that the model refuses are left out.
3. The key is `options.api_key`, or what `ProviderKeys` has. With `ApiKey.Host`, the host is asked (`omb_ai.StreamHost.api_key`).
4. The effort and the other general options become those of the provider. Some providers also change the address, the key or the headers; `PARITY.md` lists them.
5. It waits for its turn if the plan or the user allows only so many requests at once (`max_in_flight_requests`). Its place is free again before the reply ends.
6. `omb_ai.StreamHost.before_dispatch` may still stop it. Then it is sent. If the provider falls silent for too long, the reply ends with an error and the connection is closed.
7. A refused key is replaced by another one of the host, as long as it has any and none has been answered.
8. On the way, markup of tool calls and reasoning in what the model reads is broken, so that it cannot pass for the model's own, and private-use characters become marks for models that cannot tell them apart. The reply has them whole again.
9. Reasoning that a host leaves in the text becomes a thinking block. Anthropic, OpenAI and Codex themselves never do that and are left alone.
10. A reply that repeats itself is cut, and the model gets one more try with its reasoning up to there. If that repeats too, the reply ends with an error that may be retried. `options.loop_guard` controls it, and `PI_NO_THINKING_LOOP_GUARD=1` turns it off.
11. `PI_PROXY_<PROVIDER>` and `PI_PROXY` name a proxy for the provider's requests over HTTP.

A model that nothing here can serve yet fails with an error that names what is missing.

## Services of this package

| Service | In omb | In tests |
|---|---|---|
| `ProviderKeys` | the stored logins and the environment, and which providers are turned off; `ProviderKeys.None` until that is bound | `ProviderKeys.None` |
| `RequestSlots` | `RequestSlots.Live()`, one for the whole program | the same |
| `SlotBroker` | the user's limits, and the requests of other processes; `SlotBroker.None` until that is written | a layer that writes down what it is asked |
| `ExtensionApis` | the APIs that extensions bring; `ExtensionApis.None` without any | `ExtensionApis.Mock`, which answers from `omb_ai.MockModel` |

The provider packages need services too; the bundle `StreamServices` names all of them. `ProviderLayers` gives the layers of those that need no setting, for the whole program:

```blood
provide { omb_ai_stream.ProviderLayers, omb_ai_transport.RequestEncodings.Live(enabled), omb_ai_aws.AwsLogins.Live(omb_ai_aws.MetadataAddresses.of_aws()), .. } { .. }
```

`ProviderStates` names their services, for the `needs` of functions inside. The rest depends on settings or on the user, and the program gives it: `live.blood` lists it. `GatewayApis` is the layer for `omb_ai_agents.gitlab_duo.MakerApis` and is in the bundle. Models of Google's program agy work only inside `omb_ai_google.with_agy_hosts`.

## To add a provider

Add its package to `package.blood`, a case to `Route` in `stream_simple.blood`, and the call in `stream_simple`. What it needs goes into the bundle `StreamServices`, and its layers into `ProviderLayers` and `ProviderStates`, so that no program has to change. If GitLab's gateway speaks its API, add it to `GatewayApis` too.

`PARITY.md` compares this package with upstream.
