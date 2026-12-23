# omb_ai_aws

The providers on AWS: Amazon Bedrock's Converse API and Kiro. It also has what they are built on, for other packages that talk to AWS: request signing, event-stream framing, and the search for credentials.

```blood
provide { AwsLogins.Live(MetadataAddresses.of_aws()) } {
    stream_bedrock(model, context, simple_bedrock_options(model, options)?, omb_ai.StreamSignals.of(signal), out)
}
```

| To | Use |
|---|---|
| call a model | `stream_bedrock`, `stream_kiro` |
| turn general options into a provider's | `simple_bedrock_options`, `simple_kiro_options` |
| get credentials | service `AwsLogins`: `resolve`, and `forget` after AWS has refused them |
| know whether there are any | service `AwsLoginSource`, `aws_registry_api_key` |
| sign another request | `send_aws_request`, or `sign_request` for the headers alone |
| list a region's models | `bedrock_listing` and layer `SignedFetch`, a `Fetch` for `omb_catalog` |
| read an event stream | `EventStreamReader`, or `decode_message` for one frame |

Bedrock compacts a conversation through `omb_ai_anthropic`, so `stream_bedrock` also needs that package's services `Memory` and `ImageFit`, `omb_ai_transport.CopilotIdentities`, and what they need.

A provider writes to an `omb_ai.AssistantMessageEventStream` and never fails: a failure is the last event. The host sees and changes requests through `omb_ai.StreamHost`.

## Credentials

`AwsLogins.Live` looks in the same places and order as the AWS tools: the environment, a web identity, the profile (keys, SSO, `credential_process`, a role), the container, the EC2 instance. What it finds is kept until a minute before it expires. It runs the program that `credential_process` names, and refreshes an SSO login in `~/.aws/sso/cache`.

On an EC2 machine `MetadataAddresses.of_aws()` answers with real keys, so a test gives other addresses or uses `AwsLogins.Static`.

## Tests

```
nice scripts/pkg test ai_aws
```

The fixtures hold what upstream does for the same calls. [PARITY.md](PARITY.md) says how they are made and what differs.
