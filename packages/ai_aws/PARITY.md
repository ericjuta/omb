# omb_ai_aws parity

Ports the AWS part of upstream `packages/ai` (`@oh-my-pi/pi-ai`) at 19.8.11: `providers/aws-sigv4.ts`, `aws-eventstream.ts`, `aws-credentials.ts`, `aws-fetch.ts`, `amazon-bedrock.ts`, `bedrock-request-metadata.ts`, `providers/kiro/`, `utils/aws-profile.ts`, `registry/aws.ts`, `registry/amazon-bedrock.ts`, and the cases for Bedrock and Kiro in `mapOptionsForApi` of `stream.ts`.

A request has the same address, headers and JSON text as upstream's for the same call, and an answer becomes the same events and message.

## Another shape

| pi-ai | omb_ai_aws |
|---|---|
| `resolveAwsCredentials` and its cache in the module | service `AwsLogins` |
| `hasAwsCredentialSource` | service `AwsLoginSource` |
| `createAwsAuthenticatedFetch` | `send_aws_request`, and layer `SignedFetch` for the catalogue |
| callbacks in the options | service `omb_ai.StreamHost` |

## Differences

- When the caller that searches for credentials gives up, another one that waits for them starts the search again. Upstream lets the abandoned search go on.
- An answer of a credentials service is read up to 1 MiB. Upstream has no limit.
- An SSO login is written to a file that only the user can read, in one step.
- A `credential_process` that prints no JSON fails without the parser's message, which could quote a key.
- Text can't hold half a surrogate pair, so upstream's replacement of one has no counterpart.
- `.aws` paths and quoting are Linux's; the rules for Windows commands are not ported.

## Missing

- **Compaction on Bedrock** (`anthropicCompaction` for Claude over `InvokeModel`). It needs the Messages API of `omb_ai_anthropic`. A request for it fails and says so. Compaction that the model doesn't support is ignored, as upstream does.
- The guard that ends a stream which falls silent (`register-builtins.ts`): it is the same for all providers and belongs to `omb_ai`. `stream_bedrock` itself waits as long as the caller does, as upstream's does; `stream_kiro` has its own limits.
- Dropping sampling parameters that a model does not take (`withSupportedSamplingParams`): `streamSimple` does it for all providers, before `simple_bedrock_options`.
- Bedrock Mantle (`bedrock-mantle-*`), which speaks OpenAI's protocol. `send_aws_request` is ready for it.
- Kiro's login and usage report, which are other packages.
- `time_limits.blood`, `anthropic_parts.blood` and `shows_content` are small copies of what `omb_ai` and `omb_ai_anthropic` will export, and go then.

## Tests

`oracle/record-preload.ts` wraps upstream's functions while its own tests run, and writes down each call: what was given, the requests, the bytes of the answers, the events, the message, and the files that a search for credentials read and left. The Blood tests make the same calls against the recorded answers, cut in small pieces.

| Fixture | What | Made by |
|---|---|---|
| `bedrock.txt`, `kiro.txt` | the calls of upstream's `*bedrock*` and `kiro-*` tests | `record-preload.ts`, `calls.ts` |
| `credentials.txt` | the searches of `aws-credentials.test.ts` and others | the same |
| `functions.txt` | the calls of single functions, and the bodies that conversations become for Kiro | the same |
| `generated-bedrock.txt`, `generated-functions.txt` | random calls, many with damaged answers, and general options | `generate.ts`, `calls.ts` |

The head of each script has its command. Upstream needs its dependencies and the released `pi_natives` addon for this.

Written by hand, because a recording can't show it: `limits_tests` (time limits, callers that stop, every way to cut the bytes of frames, whether there are credentials) and the second half of `credentials_tests` (programs, kept and shared credentials).

Not ported:

| Test | Reason |
|---|---|
| the `win32` cases of the command splitter | Windows |
| `bedrock-system-prompt.test.ts` | the old form of a prompt, one text instead of a list, which omb's types rule out |
| hooks that throw `undefined`, a `BigInt` or a circular object, in `bedrock-on-payload.test.ts` | JavaScript only |
| `bedrock-server-compaction.test.ts`, but for its calls to Converse | missing, see above |
| `bedrock-mantle-auth.test.ts`, `bedrock-anthropic-routes.test.ts` | Bedrock Mantle |
| `kiro-auth.test.ts`, `kiro-usage.test.ts` | other packages |
