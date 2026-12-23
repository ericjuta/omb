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

- `replace` and `upsert` take SQLite's write lock at the start, so that another writer cannot make a login fail with `SQLITE_BUSY_SNAPSHOT`.
- `update` and `update_if_matches` leave a row alone when it holds the same credential with its members in another order. Upstream compares bytes.
- Failed writes that upstream swallows (`update`, `disable`, `disable_all`, releasing a lease, usage history) are logged.
- A disabled login that cannot be opened stays when a login without an identity replaces all others; upstream deletes it.
- `delete_cache_prefix` counts the prefix in characters, so a prefix with an emoji works.
- A master key of more than 4096 bytes in the keyring is an error.

## Not proven

- The keyring of a real desktop. The C calls are compared with `Bun.secrets` through a stand-in for libsecret.
- Two processes that make the master key at the same moment.
- Every provider's real service. Usage requests are compared with upstream's by recordings.

## Tests

| Fixture | What it holds | Written by |
|---|---|---|
| `env_keys.txt` | the variables of 115 providers | `oracle/env_keys.ts` |
| `usage_calls.txt` | 1350 calls of 18 functions of `usage-report.ts`, `rank.ts` and `usageCacheIdentity` | `oracle/usage_state.ts` |
| `usage-plans.txt` | the usage calls of 17 of upstream's test files | `oracle/usage-record.ts` |
| `usage-plans-generated.txt` | the same modules with missing members, wrong types, cut JSON, error statuses and network errors | `oracle/usage-generate.ts` |
| `auth_db.json` | databases of every version from 0 to 10 as upstream leaves them, 400 random operations with what upstream's store gives after each, sealed rows under a fixed key | `oracle/auth_db.ts` |

`oracle/auth_db.sh` also lets upstream open the files that omb wrote. `oracle/vault.sh` compares the keyring calls.

The text of logged errors is not compared. For ranking, order, reserve, spent and priority are compared.

`devin-usage.test.ts` is dropped here: it counts the tokens of a stream.

Of `sqlite-busy.test.ts` the three tests that replace `Database.run` and the one of error codes are dropped: `omb_utils` has the retry and its tests.
