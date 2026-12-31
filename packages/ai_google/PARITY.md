# omb_ai_google parity

Ports the Google family of upstream `packages/ai` (`@oh-my-pi/pi-ai`) at 19.8.11: `providers/google.ts`, `google-shared.ts`, `google-types.ts`, `google-partial-args.ts`, `google-vertex.ts`, `google-auth.ts`, `google-interactions.ts`, `ollama.ts`, `antigravity-cli.ts` with its helpers, `dialect/thinking-fence-strip.ts`, and the parts of `streamSimple` for these APIs.

A request has the same address, headers and JSON text as upstream's for the same call. Events, messages, retries and error texts are the same too.

Newer than 19.8.11 on purpose: a call of Ollama gets an id of its own, as in omp 19.9.x (`fc0296d02`, #23520). 19.8.11 named it after its place in the reply, so replies shared ids. Ollama is never sent the id, so requests stay the same.

## Another shape

| pi-ai | omb_ai_google |
|---|---|
| callbacks in the options | service `omb_ai.StreamHost` |
| the token cache of `google-auth.ts` | service `VertexTokens` |
| WebCrypto's RS256 | service `JwtSigner`; a key that cannot be read gives OpenSSL's reason, not WebCrypto's |
| the counter behind made-up call ids | service `CallIds` |
| `requestGoogleAiUltraReconsent` | service `UltraConsent` |
| `config.abortSignal` in the payload that hooks see | left out: a signal is not JSON |
| a credentials file that is there but cannot be read | `Cannot read <path>`, without the system's reason |

For agy:

- Two installs at once in one program wait for each other by the file lock; upstream shares one promise.
- Updates in the background stop when the program ends.
- Closing ends agy with all its children. What agy writes to stderr is read and dropped.
- A damaged entry of the ledger means that the conversation is not taken up again.
- A broken release archive gives the error text of `omb_utils.ar`.
- The log line about a missing checkpoint also has the error.
- The account's address is lowered by the simple Unicode mapping.
- Cancelling is noticed within 20 ms.
- `spawnAgyAcp` is `with_agy_acp`, which takes the body that uses the process.

## Missing

- The limit on silence between two events (`register-builtins.ts`): it is shared by all providers. The limit on the wait for the headers is here.
- `%APPDATA%\gcloud` and everything else for Windows.
- A model without the catalogue's `compat`, such as a stale row of a model cache.

## Tests

`oracle/record-preload.ts` wraps upstream's providers and writes down every call that upstream's tests make: model, context, options, each request with its answer, and the events and message. `calls_tests.blood` makes the same calls and compares all of it, bodies as text. Header names are compared without their case, because upstream's recorder sees them after `Headers` has lowered them. Ids that hold the time are compared by their form.

| Fixture | What | Made by |
|---|---|---|
| `calls.txt` | the calls of upstream's tests | `record-preload.ts`, `calls.ts` |
| `generated.txt` | 260 random calls to the Gemini API and Vertex AI: replies in segments, streamed arguments, damaged chunks, refusals | `generate.ts`, `calls.ts` |
| `generated_ollama.txt` | 300 random calls to Ollama, with calls and reasoning written into the text | `generate.ts`, `calls.ts`; see below |
| `agy_pure.txt` | functions of the agy provider | `agy_pure.ts` |
| `functions.txt` | the calls of single functions in upstream's tests | `record-preload.ts`, `functions.ts` |
| `simple.txt` | 3927 sets of general options | `simple.ts` |

In `calls.txt` and `generated_ollama.txt` the ids that 19.8.11 gave to Ollama's calls were replaced by `call_R`, which `calls.ts` writes for the ids of 19.9.x.

`oracle/upstream.ts` prepares a copy of upstream that runs without its native addon; the head of each script has its command. To replay a longer recording, put it in the place of a fixture; 1200 random calls to Gemini and Vertex AI and 1200 to Ollama came out equal that way.

`auth_tests` ports `providers/google-auth.test.ts` with made-up credentials, and adds the failure texts, the metadata server and the shared exchange. `stream_tests` ports `google-pre-response-timeout.test.ts` and `google-provider-response.test.ts`, and adds cancelling and replies cut at any byte.

The `agy_*_tests` port upstream's tests of the agy provider against a scripted agy, and add runs against a small program that speaks its protocol. Upstream fires its timers by hand; here the limits are short. The two "keeps steering alive past" tests are one.

Every `google-*.test.ts` and `ollama-*.test.ts` that is not in this table is in the recordings:

| Dropped test | Reason |
|---|---|
| `google-ai-ultra-oauth.test.ts`, except its one request; `google-ai-ultra-usage.test.ts` | the sign-in and its usage are in `omb_ai_auth` |
| `google-tool-schema.test.ts`: the cases of `normalizeSchemaForGoogle` | the function is in `omb_ai`; `convertTools` is recorded |
| `google-thinking-signature.test.ts` | two one-line functions that are not separate here; signed and unsigned parts of both kinds are in `generated.txt` |
| `google-pre-response-timeout.test.ts`: Bun's own limit is off | there is no such limit in `omb_http` |
| `google-cached-content.test.ts`: `parseRequest` of the auth gateway | another package |
| `providers/google-auth.test.ts`: the credentials path on Windows | Linux only |
| `ollama-usage.test.ts`, `ollama-cloud-login.test.ts` | the sign-in and its usage are in `omb_ai_auth` |
| agy: "reads shared tool arguments once" | it counts calls of a JavaScript getter |
| recordings that end by a time limit or by cancelling | `stream_tests` makes such calls itself |

Not proven: nothing here has talked to a real agy, Google's list of its releases or a real sign-in. No `.tar.gz` release was unpacked in a test. agy's databases follow the schema in upstream's tests.

## Known double

`agy_credentials` and `agy_binary` do what `oauth/antigravity_credentials` and `oauth/antigravity_binary` of `omb_ai_auth` do. A change of one belongs in the other too.
