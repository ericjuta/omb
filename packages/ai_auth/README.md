# omb_ai_auth

Credentials: where they are kept, which one serves a request, how logins are refreshed, how to sign in, and what an account has left. Port of `auth-storage.ts`, `auth/`, `auth-retry.ts`, `env-api-key.ts`, `registry/`, `usage.ts` and `usage/` of upstream `packages/ai`.

Not there yet, though described below: `resolve_key`, `rotate` and the rest of the choice of a key, refresh, `login` and everything under "Signing in", `usage_reports`, and some modules of `usage/`. What works today: the types, the store with its layers, the state behind `AuthStorage`, and `get_env_api_key`.

```blood
let auth = omb_ai_auth.AuthStorage.new(omb_ai_auth.AuthOptions {})?
auth.reload()?
let key = auth.resolve_key("openai-codex", .Some(session), omb_ai_auth.KeyOptions { model_id: .Some(model.id.clone()) }, signal)?
```

A Claude subscription does not sign in here. `login("anthropic")` and `login("anthropic-long-lived")` fail before anything is sent and name what works instead. Such a login that omp has stored stays in `agent.db` as it is, and is not used.

## The store

`CredentialStore` is a service with the operations of upstream's `AuthCredentialStore`.

| Layer | |
|---|---|
| `CredentialStore.Sqlite(path, encryption)` | `agent.db`, the same file as omp's: tables, triggers, migrations and sealed rows. Both programs can have it open at once |
| `CredentialStore.Empty` | nothing is stored |
| `CredentialStore.Memory(store)` | a `MemoryStore`, with the rules of `agent.db`; for tests |
| a broker's | comes with the broker's package |

`StoreParts` says which optional parts a store has. Rows are sealed with a key from the desktop's keyring (`CredentialVault`), or are plain text in a file that only its owner can read, as in omp.

## The state

`AuthStorage` is a handle that tasks share. Behind it is one `AuthState` with a lock. What upstream does between two `await`s is one block under that lock:

```blood
auth.with { mut s => s.replace_credentials(provider, rows, true) }
```

- A function on `mut AuthState` never waits for a network, a task or a person. It may use the store.
- A function on `AuthStorage` may wait, and never does so inside `with`.
- Work that goes on after its caller has left (a refresh that must save its new token, a report fetched in the background) is a job. `AuthStorage.serve` runs jobs until its body ends, then waits for those that still have a token to save. Without it a job runs in the caller.

## Which key serves

`resolve_key` looks in this order: the key given at the start, the configured key, logins, a key from a login prompt, the configured fallback, the environment, any other stored key. Among several accounts it takes, in this order: the one the session is bound to, one that may serve the model and the tier, then the one whose quota would run out unused. `rotate` blocks an account that failed and says whether another one is free. Blocks are kept in the store, so other processes see them.

## Refresh

One process at a time refreshes a login: it holds the row's lease in `agent.db` and renews it while it waits for the provider. The new tokens are written only if the row still has the old ones. A process that finds the lease taken waits for the result instead of spending the refresh token again. A caller stops waiting after 10 seconds, while the exchange goes on.

## Signing in

`omb_catalog.auth_login` describes each login as data. Four engines follow it: a pasted key, a browser with a callback on this machine, a code to type in elsewhere, and a function of `oauth/` for providers that need more. The screen is the service `LoginHost`.

```blood
let who = auth.login("openrouter", signal)?
```

## Usage

`usage_reports` gives a `UsageReport` for each account. Each module in `usage/` knows one provider: it asks for the report, and may say which limits matter for a model. Reports are kept in the store's cache and asked for again after 5 minutes. A request never waits for one.

## Secrets

Types that hold a secret print without it. Errors and log lines have no tokens; where upstream logs a token, it is the first 8 digits of its SHA-256. `secrets_tests.blood` checks this.

## Files

| Files | Hold |
|---|---|
| `types`, `usage_types`, `store`, `host` | the shapes and the services |
| `identity` | which account a credential is of, and which row a login replaces |
| `sqlite_store`, `sqlite_rows`, `sqlite_schema`, `salvage`, `cipher`, `vault` | `agent.db` |
| `storage`, `pool`, `policy`, `affinity`, `blocks`, `sources`, `key_overrides`, `pause` | the state |
| `jobs`, `flight` | work beside the caller, and one result for several tasks |
| `memory_store` | the store of tests |
| `strategy`, `rank`, `select`, `cascade`, `rotation`, `env_api_key`, `auth_retry` | the choice of a key |
| `refresh`, `accounts` | logins in use |
| `registry/`, `oauth/` | signing in: engines, and one file for each provider that needs one |
| `usage_report`, `usage_cache`, `usage_service`, `resets`, `health`, `usage/` | limits |

`PARITY.md` compares it with upstream.
