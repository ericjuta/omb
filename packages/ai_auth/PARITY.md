# omb_ai_auth parity

Upstream: `packages/ai/src/auth`, `auth-storage.ts`, `auth-retry.ts`, `registry` and `usage` at 6259f67 (19.8.11).

## Left out on purpose

- The Claude subscription. `anthropic` OAuth rows, and stored `anthropic` keys that contain `sk-ant-oat`, appear only in `AuthStorage.list`. Nothing selects, refreshes or probes them, and `set`, `remove` and pruning keep them. `remove_by_id` deletes one when asked. `ANTHROPIC_OAUTH_TOKEN` is not read.

## Another shape

- Subscribers to disabled credentials are one switch, `listen_disabled`. Host events are sent after the state's lock is released.
- `AuthOptions` has no resolvers for ranking strategies and usage providers, and no override of the refresh. Extensions go through `AuthHost`.
- Sources of lent logins are polled only under `AuthStorage.serve`. Removing a source ignores its running listing instead of ending it.

## Differences

- An environment variable that is set but empty counts as missing.
- The lookups of the Google credentials file, AWS profiles and EC2 are not cached.
- LiteLLM and Fireworks Nexus send their two usage requests one after the other.
- A usage answer's body is read before its status is judged, so a 401 whose body breaks off counts as a network error and does not drop the kept report.
- ClinePass skips a window type that is named like a member of a JavaScript object (`toString`); upstream makes a broken row of it.
- A body that is only a byte order mark reads as `null`; Bun gives an error.

## Tests

| Fixture | What it holds | Written by |
|---|---|---|
| `env_keys.txt` | the variables of 115 providers | `oracle/env_keys.ts` |
| `usage_calls.txt` | 1350 calls of 18 functions of `usage-report.ts`, `rank.ts` and `usageCacheIdentity` | `oracle/usage_state.ts` |
| `usage-plans.txt` | the usage calls of 17 of upstream's test files | `oracle/usage-record.ts` |
| `usage-plans-generated.txt` | the same modules with missing members, wrong types, cut JSON, error statuses and network errors | `oracle/usage-generate.ts` |

The text of logged errors is not compared. For ranking, order, reserve, spent and priority are compared.

`devin-usage.test.ts` is dropped here: it counts the tokens of a stream.
