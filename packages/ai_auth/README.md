# omb_ai_auth

Credentials: where they are kept, which one serves a request, how logins are refreshed, how to sign in, and what an account has left. Port of `auth-storage.ts`, `auth/`, `auth-retry.ts`, `env-api-key.ts`, `registry/`, `usage.ts` and `usage/` of upstream `packages/ai`.

```blood
let auth = omb_ai_auth.AuthStorage.new(omb_ai_auth.AuthOptions {})?
auth.reload()?
let key = auth.resolve_key("openai-codex", .Some(session), omb_ai_auth.KeyOptions { model_id: .Some(model.id.clone()) }, signal)?
```

A Claude subscription signs in like any other login: `login("anthropic")` and `login("anthropic-long-lived")`, and `ANTHROPIC_OAUTH_TOKEN` holds its token. A login that omp has stored in `agent.db` is used as it is. Its usage comes from `/api/oauth/usage` and `/profile`, and its saved resets (the Cedar grants and the Juniper session reset) are listed and spent from here.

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

Tokens that the store refuses (busy, disk full, lease lost) stay in this process, serve from there and are saved later; `AuthHost.on_unsaved` hears of it. A program that is ended by a signal has to save them too, so `main` registers a clean-up around `serve`:

```blood
postmortem.with_cleanup("oauth-refresh", refresh_cleanup(), { _ => auth.finish_refreshes() }) { auth.serve() { run(auth) } }
```

`refresh_process_tests.blood` ends such a program by SIGTERM in the middle of an exchange. Put `Logger.Live` into an inner `provide`, below the one with the store: together the compiler does not get done with them (PORTING.md).

## Signing in

`omb_catalog.auth_login` describes each login as data. Four engines follow it: a pasted key, a browser with a callback on this machine, a code to type in elsewhere, and a function of `oauth/` for providers that need more. The screen is the service `LoginHost`.

```blood
let who = auth.login("openrouter", signal)?
```

- `LoginHost` shows the address and the progress, and asks. A prompt with `secret` must not show what is typed. `on_key_check` says whether the provider has accepted a pasted key. What it cannot do it says in `abilities()`; a login that needs a prompt then fails with an error that says so.
- The callback server listens on this machine only, on the port that the provider has registered. `portEnv` in the rule names a variable for another port, and `OMP_AUTH_BROKER_CALLBACK_PORT` sets the port of a tunnel. A browser on another machine works too: the user pastes the address it ends on.
- Functions for single providers are named in the tables of `registry/hooks.blood`. To add one, name it in the rules of `omb_catalog`, write it in `oauth/`, and add a line there. A test fails for a name without a function.
- Quote an answer only through `quoting` or `redacted_body`, and take out what was sent with `without_sent`. `quoting` also keeps the decision whether the login is dead or the request may be repeated, which can depend on a part that is not shown.
- `sign_out_login` tells the provider, where the rules know how.

`get_env_api_key` and the state need the service `AwsLoginSource` of `omb_ai_aws`. Provide `omb_ai_aws.AwsLoginSource.Live` once for the whole program, because it remembers what it found.

`main` provides `ProxiedHttp("")` around `omb_http.Http.Live`, so that logins and refreshes use `PI_PROXY`. Usage requests take `PI_PROXY_<PROVIDER>` by themselves.

## Usage

`usage_reports` gives a `UsageReport` for each account. Each module in `usage/` knows one provider: it asks for the report, and may say which limits matter for a model. Reports are kept in the store's cache and asked for again after 5 minutes. Under `AuthStorage.serve` a request never waits for one; without it, `usage_known` asks in the caller and can take up to the usage timeout.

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
| `redacted_body` | quoting a server without its secrets |
| `usage_report`, `usage_cache`, `usage_service`, `usage_rounds`, `resets`, `health`, `usage/` | limits |

`PARITY.md` compares it with upstream.
