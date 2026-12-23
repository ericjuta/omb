# omb_ai_google

Requests to Google's models and their replies: the Gemini API with a key, Vertex AI with a key or a Google account, and the Interactions API of a Google AI Ultra plan.

```blood
let out = omb_ai.AssistantMessageEventStream.new()
omb_ai_google.stream_google(model, context, options, omb_ai.StreamSignals.of(signal), out)
```

| `api` of the model | Function | General options |
|---|---|---|
| `google-generative-ai` | `stream_google` | `simple_options` |
| `google-vertex` | `stream_google_vertex` | `simple_options` |
| `google-interactions` | `stream_google_interactions` | `simple_interactions_options` |

A call returns when the reply is complete or has failed; read `out` in another task to follow it. A failure is the last event of `out`, as `error_message` and `stop_reason` of the message. Only a missing key for the Gemini API ends the stream before there is a message.

The functions in the last column turn the general options of a turn, such as `reasoning`, into those of the API. The stream functions expect that they were called. The model has to come from the catalogue, which says what each endpoint accepts.

## Credentials

- Gemini API: `options.api_key`, else `GEMINI_API_KEY`.
- Vertex AI: a real key in `options.api_key` or `GOOGLE_CLOUD_API_KEY`; else `GOOGLE_CLOUD_ACCESS_TOKEN` or `CLOUDSDK_AUTH_ACCESS_TOKEN`; else Google's Application Default Credentials (`google_auth.blood`). Project and location come from `options.google` or the environment.
- Interactions API: `options.api_key` holds the token of the sign-in. This package does not sign in.

## Services

| Service | In omb | In tests |
|---|---|---|
| `CallIds` | `CallIds.Live()`: numbers for calls that Google sends without an id | the same |
| `VertexTokens` | `VertexTokens.Live()`: access tokens until they end. Provide one for the whole program, so that requests share an exchange | the same |
| `JwtSigner` | `JwtSigner.OpenSsl`: signs for service accounts | a stand-in |
| `UltraConsent` | what makes the next sign-in ask for consent again (`omb_ai_auth`) | `UltraConsent.None` |
| `omb_http.Http`, `omb_ai.StreamHost`, `omb_ai.RequestDumps` and the others | see their packages | layers that answer from a list |

## Where things are

| Files | What |
|---|---|
| `stream`, `transport`, `timeouts`, `errors` | a call from its first request to the end: attempts, replies in segments, empty replies |
| `fold`, `partial_args`, `thinking_fence`, `usage` | what the chunks of a reply become |
| `params`, `convert` | the body |
| `google`, `vertex`, `google_auth` | address, key and headers |
| `interactions`, `interaction_errors` | the Interactions API |
| `simple` | the general options |

`PARITY.md` compares it with upstream and lists what is missing.
