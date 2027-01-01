# omb_ai_auth parity

Upstream: `packages/ai/src/auth`, `auth-storage.ts`, `auth-retry.ts`, `registry` and `usage` at a1f4b25 (19.9.1).

## Left out on purpose

- Borrowing the login of Perplexity's macOS app, and the Windows paths of the Devin CLI.

## Another shape

- Subscribers to disabled credentials are one switch, `listen_disabled`. Host events are sent after the state's lock is released.
- `PI_PROXY` for logins and refreshes is the layer `ProxiedHttp("")`, which `main` puts around the network, where upstream replaces the global `fetch`.
- `AuthOptions` has no resolvers for ranking strategies and usage providers, and no override of the refresh. Extensions go through `AuthHost`.
- A known double: `oauth/antigravity_credentials` and `oauth/antigravity_binary` read agy's login and install it as `agy_credentials` and `agy_binary` of `omb_ai_google` do. Those need the whole logger, which is dear below a login (PORTING.md, layers). A change of one belongs in the other too; `ai_stream/agy_copies_tests` compares the variables and the directory that both give agy.
- The Antigravity CLI installer requests the Darwin manifest on macOS and the Linux manifest on Linux.
- `run_login` does not look at paused providers, ask to accept a risk, or ask for a pasted code by prompt. Those are for `AuthStorage.login`.
- Sources of lent logins are polled only under `AuthStorage.serve`. Removing a source ignores its running listing instead of ending it.

## Differences

- A key from the project's `.env` comes after all of the user's (`get_project_api_key`).
- **Stricter on purpose: a locked login is not replaced by a key that bills differently** (`AuthState.held_login`). When the keyring does not open the login of a subscription, omp goes on with a pasted key, the one of an extension, the environment or any other stored key, and says nothing. omb asks the keyring again, waits up to 3 seconds and then fails with a `SealedCredentialError` that says how to use the other key and how to be rid of the login. Only another login of the provider serves in its place, or the token of one in the environment (`OPENAI_CODEX_OAUTH_TOKEN` and four more). A key from a login prompt counts as a subscription where the provider's rules say so. `--api-key` and `models.yml` go before logins as always. `source` names the login, `held` with it, so the provider's models stay in the lists. Requests for model lists and usage use no other key either. A stored key that is locked and is no subscription gives way to the next key as in omp.
- **The same when a login cannot be renewed for the moment**: omp goes on with any other key, omb tries again and then fails with the `OAuthRefreshUnavailableError`, which then names `/login`, `/logout` and the ways to give a key. Without such a key it is as in omp.
- **The same when the provider has ended a login for good**: omb turns it off and says so with the sentence of omp, at once. omp then goes on with the next key. In omb the request fails with an `EndedLoginError` when there is such a key, also after the next start, because the row stays in the store with its cause. `/logout` of that account, a new login, a key from a login prompt, `--api-key` or `models.yml` ends that. Without such a key it is as in omp. A login that omp has turned off counts too, unless the user has signed out, also with `omp auth-broker logout`, or the row comes from the first database of omp, which kept no reason (`is_ended_cause`).
- **The same when the login does not offer the service tier** ("Fast"): omp sends the request with a key, omb with the login and without the tier, and says so once. Only the key of another subscription, or the token of a login in the environment, goes before.
- A login that is locked or has ended can be taken away: `remove_by_id` and `remove` note in its row that the user has signed out, and a new login of the same account takes its place, by the identity key that the row keeps unsealed. omp stores the new login beside a locked one, and its `remove` with an id finds neither. `CredentialStore.idle` tells what the last reading of the store has met, so a store that cannot be read any more frees no other key.
- Logging out of the Antigravity CLI deletes the directory that requests have made for the account, with agy's copy of the login and its conversations. Signing in anew deletes the old copy. When that fails, omb names the directory. In omp both stay. An agy that another omb or omp runs for the account may write its copy again until it ends.
- An environment variable that is set but empty counts as missing.
- The lookup of the Google credentials file is not cached.
- LiteLLM and Fireworks Nexus send their two usage requests one after the other.
- Fireworks Nexus: when `/verifyApiKey` does not lead to the user of a key, omb looks at the accounts and users that the key may list, and takes the user when there is exactly one; omp gives no report. With several, `/usage` says that Fireworks does not tell whose key it is. The month has its real length where omp takes 30 days, and the report says when overage is off. The log names the address without its query, which has the user's email. A key from `models.yml` has a report too, as long as its requests go to `https://api.fireworks.ai`.
- A usage answer's body is read before its status is judged, so a 401 whose body breaks off counts as a network error and does not drop the kept report.
- ClinePass skips a window type that is named like a member of a JavaScript object (`toString`); upstream makes a broken row of it.
- A body that is only a byte order mark reads as `null`; Bun gives an error.

Signing in:

- Answers quoted in errors have `<redacted>` for the values of members named like a token, secret, key, password, cookie or code, for such fields in a form or address, for `Bearer` tokens, and for the key, code or token that was sent. Upstream quotes them as they are. Whether a login is dead is decided on the whole answer.
- The callback server starts after the login's address is made, so upstream's 503 for `/launch` ("no longer active") cannot occur.
- Links with a scheme of their own (`zcode://`) need `omb_natives_sys`, which `LoginHost.open_scheme` must bring in. Without it the login warns and asks for the pasted code.
- Cancelling works during a request. Upstream ignores the signal in Cursor's and Kilo's polling, and looks at it only after a request for Codex and Copilot.
- Prompts for keys, cookies and pasted codes are `secret`; upstream shows what is typed.
- `check_reserve` is the part of upstream's `turn-recovery.ts` that looks at the quota before a request.
- A member of the wrong type counts as missing. For some providers an answer of `null` gives an `OAuthError` where upstream has a `TypeError`.
- Cursor: an answer without both tokens is a failed attempt. Upstream stores a login without them.
- Kiro: regions are asked one after another. A 200 that is no JSON object is no hit for a key's region.
- Copilot: the account lookup ends after 10 seconds. Billing is kept in the login only.
- Kimi: when the device id cannot be saved, it is made from the boot id and the process id.
- Devin CLI: the detail after "not valid TOML:" is the text of Blood's parser.
- Google AI Ultra: the clock offset is kept for a call, not for the process.
- Antigravity CLI: the background update of `agy` ends with the login.

The store:

- `SqliteCredentialStore` looks before and after each operation whether another process has moved `agent.db` aside, opens the new file then, and repeats an operation that ran meanwhile. omp goes on writing into the old file, which has no name any more, so a login that it renews there is lost. The salvage also copies the refresh leases: without its lease a session that is just renewing a login could not save it.
- After it has followed a new file, a process trusts an id only if it named the same login in both files, or once it has read the logins of the new one. Until then blocks and new leases for such an id do nothing. A login that the user removes, or a duplicate, is then turned off only if the row still holds what was read or is of the same account. One whose token the provider calls dead is turned off only if the row still holds that token, always. omp turns off by id alone, also when another process has written other tokens into the row since the request.
- The salvage works in a store that has logins too: each provider without any row there, on or off, gets its old logins back, under a new id where the old one is taken; providers with a row stay as they are. Old logins and saved secrets are read first and then written in one transaction, all or nothing. When the new store is busy, opening it is tried again with the same copy; after a full disk, a missing folder for temporary files or the like the store opens and the next start tries again. The user reads on stderr or on the screen what could not be restored yet, what is lost, and what was left out because there is something newer or because the only new login of the provider was turned off (but not by the user), with the path of the copy. The command for `.recover` is only in the log and writes a file that only the user can read; the one that omp logs prints every login. omp only logs, leaves the logins in the copy, and its `INSERT OR IGNORE` drops rows whose id is taken.
- The salvage also copies `user_secrets`, the secrets that the user has saved, still sealed: every readable one whose name the new store does not have. Damage in them does not keep the logins, and the other way round. In omp they stay in the copy, and nothing tells the user that they are gone.
- `upsert` of a login that does not say whose it is changes nothing when the same tokens are stored already. omp adds a second row. Taking a refresh lease again as the same owner succeeds; in omp it waits for itself.
- `replace` and `upsert` take SQLite's write lock at the start, so that another writer cannot make a login fail with `SQLITE_BUSY_SNAPSHOT`.
- `update_if_matches` leaves a row alone when it holds the same credential with its members in another order. Upstream compares bytes. There is no `update` by id alone, which nothing called.
- Failed writes that upstream swallows (`update`, `disable`, `disable_all`, releasing a lease, usage history) are logged.
- A disabled login that cannot be opened stays when a login without an identity replaces all others; upstream deletes it.
- `delete_cache_prefix` counts the prefix in characters, so a prefix with an emoji works.
- A master key of more than 4096 bytes in the keyring is an error.
- Changing the master key (`rekey`, for `omb auth key -`): the previous key is on the disk in `agent.db.previous-key`, or `-2` and so on, before the keyring gets the new one, and omb deletes the file only when the key in it is in use again and the keyring has just shown that it has it. A change that was stopped is finished by doing it again, because rows may also open with a key that such a file has. omp has the previous key only in memory. omb refuses while the store of another profile has rows that the new key does not open; omp leaves them unreadable. Stores that only a `PI_CODING_AGENT_DIR` names are not found.
- `take_in` stores nothing when the store has sealed rows and there is no key for them. omp stores the new logins as plain text then.
- A session that is open while another process changes the master key reads the keyring again when a row does not open, and before it seals a row while no other row proves its key. When the keyring gives no key then, nothing is stored. omp goes on with the key that it read at its start, so nobody can read what it stores after the change.

Moving logins (`transfer.blood`, from `commands/auth.ts`):

- An export leaves out the logins of a Claude subscription, and keys that are such a token, and counts them. omp writes them out.
- A document that gives such a token to another provider is refused.
- `take_in` writes everything of a document or nothing, in one transaction, and only where an account or a key is replaced. omp reads the logins of a provider, merges them, and replaces them all, so a token that another process renews meanwhile is lost, and it stops in the middle of the document when a write fails.
- Errors name the place in the document, and never a type of credential of 20 characters or more, which may be a key at the wrong place.

Refreshing and accounts:

- New tokens that the store does not take stay in the memory of this process, serve from there and are offered to the store again, at the latest when it closes. `AuthHost.on_unsaved` hears of it. Upstream gives them up after its last try. When the store refuses them although the row and the lease are unchanged, `refreshed` is true; upstream says false.
- Tokens that the store holds already are not written again when another process keeps it busy; upstream tries without the write lock.
- A lease under which tokens could not be saved ends at once but still names its owner, so that the next process does not take a refusal of the old token for a dead login. Upstream releases it.
- Errors of a refresh by an extension, the host or a broker are quoted without secrets, also in `disabled_cause`. Whether the login is dead is decided on the whole text.
- `refresh_stored` has no `credentialFromRow`: its only caller outside of this package, the MCP login, passes the row on as it is. `canRefresh`, `refresh` and `mergeRefreshedCredential` are `can_renew_row`, `renew_row` and `merge_row` of `AuthHost`.
- After each wait a credential is found again by the id of its row: in a choice, for a stored key, after a refusal and for a spent quota. In some of these upstream uses the place that the row had in the list, so when a row before it goes meanwhile, it takes the neighbour. `moved_rows_tests.blood` has the cases.
- Before a token leaves, it is compared once more with its row and with the accounts that the session may use. A token of another account is an error; upstream has no such check.
- The usage of a login that does not say whose it is belongs to a row only by its token. Upstream takes the first such row.

Usage reports and saved resets:

- `usage_known` never fails: when its signal fires it gives the last report. `usage_report` fails with an `AbortError` then; upstream ignores the signal there.
- A question that is stopped by the end of the program or by its only caller leaves no pause after a failure.
- Questions to a broker about one login are shared between callers.
- Secrets in a quoted error of Copilot and Muse Code are `<redacted>`.
- A Copilot plan, user or model that is no text is left out of a limit's scope.
- `usage/claude_reset.blood` ports `claude-reset.ts`: the `cedar_ember` grants and the `juniper_tide` session reset of `GET /api/oauth/usage`, organization resolution, and the spend at `POST /api/organizations/{org}/reset_rate_limits`. A usage report whose programs are unevaluated (`null`) probes for them, and a failed probe keeps the inventory the previous report carried. `list_resets("anthropic")` probes the session's account first, shares one pass among callers with the same active account, and the pass goes on when a caller leaves. After a spend only the block scopes the reset restored are lifted; a live Fable/Mythos wall the reset did not clear is kept as its own `tier:` block. Unlike upstream, a usage request is sent once: the usage service's own backoff and hold decide when to ask again.
- `ResetCreditTarget.request_id` is the id under which a provider is asked to use a saved reset. A caller that writes it down can ask again after a lost answer, also from another process, without using a second one. omp keeps the id in memory only.

## Missing

- Links with a scheme of their own: see "Signing in" above.

## Not proven

- On macOS the vault uses Keychain. `oracle/keychain.c` tests a private temporary keychain with dialogs disabled, not the login keychain.
- The keyring of a real desktop, with a real prompt for its password: nobody has seen omb ask one yet. The C calls are compared with `Bun.secrets` through a stand-in for libsecret, and a hundred questions at once were played with it, each with a prompt of a second. How GNOME's or KDE's keyring shows several prompts at the same time is not known.
- Two processes that make the master key at the same moment.
- Every provider's real service. Requests of usage, logins and refreshes are compared with upstream's by recordings.
- Logins with a real browser, a real handler of links, and the real `agy`; shell scripts stand in for it.
- A refresh that an MCP login makes through `AuthHost.renew_row`: only a stand-in for the host is tested.
- A disk that is really full, and a store on a network drive. The tests make the store fail.

## Tests

| Fixture | What it holds | Written by |
|---|---|---|
| `env_keys.txt` | the variables of 118 providers | `oracle/env_keys.ts` |
| `usage_calls.txt` | 284 calls of 18 functions of `usage-report.ts`, `rank.ts` and `usageCacheIdentity` | `oracle/usage_state.ts` |
| `usage-plans.txt` | the usage calls of 17 of upstream's test files | `oracle/usage-record.ts` |
| `usage-plans-generated.txt` | the same modules with missing members, wrong types, cut JSON, error statuses and network errors | `oracle/usage-generate.ts` |
| `usage_modules.jsonl` | 425 calls of the other usage modules, the ranking strategies and the header parsers | `oracle/usage-modules-preload.ts`, `oracle/usage-modules-generate.ts` |
| `usage_service.jsonl` | 11 made-up stories played against `AuthStorage`: requests, cache rows, history and blocks after each step | `oracle/usage_service.ts` |
| `select_generated.jsonl`, `select_tests.jsonl` | which credential each step gives, for made-up accounts and for upstream's own tests | `oracle/select-generate.ts`, `oracle/select-record.ts`; in two calls omb means to do otherwise, and they have its answer beside upstream's (`OWN` in `oracle/select-pack.ts`) |
| `sign_in.jsonl` | 411 logins and refreshes of the engines, with prompts, requests and results | `oracle/sign-in.ts` |
| `flows-a-tests.txt` | 80 calls of upstream's tests for Copilot, Cursor, Devin, Kiro, Z.ai and Muse Code | `oracle/flows-a-preload.ts` |
| `flows-a-generated.txt` | 438 calls of the same functions with cut, malformed and refusing answers | `oracle/flows-a-cases.ts` |
| `flows_b.jsonl` | 378 calls of the other providers' functions | `oracle/flows-b.ts` |
| `auth_db.json` | databases of every version from 0 to 10 as upstream leaves them, 150 random operations with what upstream's store gives after each, sealed rows under a fixed key | `oracle/auth_db.ts` |
| `clients.txt` | the SHA-256 of each client id and secret | `oracle/clients.ts` |

Client ids and secrets have placeholders in the fixtures, such as `{google_ai_ultra.client_secret}`. The tests put the constants of the source in, and `clients_tests.blood` compares those with upstream's by their SHA-256.

The generated fixtures are a part of longer recordings, chosen by `oracle/shorten.ts`: some calls for each function or provider that end differently. The whole recordings passed too: 1635 calls in `flows-a-generated.txt`, 1317 in `flows_b.jsonl` (with 44 left out, see below), 948 in `sign_in.jsonl`, 5646 in `select_generated.jsonl`, 1435 in `usage-plans-generated.txt`, 1323 in `usage_calls.txt`, 1744 calls of the usage modules and 60 usage stories. What differs: the address in five lines of Fireworks' log, and a story with an empty answer, which the recorder's made-up `fetch` refuses and a real one reads as `null`.

`oracle/auth_db.sh` also lets upstream open the files that omb wrote. `oracle/vault.sh` compares the keyring calls.

The text of logged errors is not compared. For ranking, order, reserve, spent and priority are compared.

`devin-usage.test.ts` is dropped here: it counts the tokens of a stream.

Of `sqlite-busy.test.ts` the three tests that replace `Database.run` and the one of error codes are dropped: `omb_utils` has the retry and its tests.

Of the logins: `oauth-barrel-import` is dropped (JavaScript modules), as is the test that `/launch` stops answering. 44 recorded Kilo and Perplexity cases with a number or list for a text are left out, and so are odd poll answers of Cursor and a cancel while Kiro lists profiles. Where upstream crashes on `null`, any `OAuthError` passes. Texts of errors are compared after redaction.

Of the usage tests: `claude-usage-retry` is dropped (a usage request is sent once here); the rest of `claude-usage-endpoint`, `claude-usage-headers` and the subscription's payload, profile and fast-mode checks are ported in `usage_claude_tests`. `claude-reset.test.ts` and `auth-storage-claude-reset.test.ts` are not recorded from upstream: their cases are written by hand in `usage_claude_reset_tests` against a scripted HTTP layer, covering discovery, spending, the retained request id, reconciliation by a lower balance, grant choice, the usage report's inventory and partial block healing. `usage-attribution.test.ts` is dropped here: it counts tokens of streams. `auth-storage-usage-cache` uses other providers in place of Claude.

That logins are renewed side by side is shown by a token endpoint that answers nobody before three requests are there.

`auth-retry.test.ts` is ported except the `isAuthError` override, which nothing uses, the table of `isAuthRetryableError`, which `omb_ai` has, and the resolver that works once. The stream retry tests need the driver of `streamSimple`. Of the recorded selections these are left out: tests with a ranking strategy of their own or without the built-in usage module; Claude logins (copies of 12 test files with `kimi-code` check the same rules); calls during which the user pins, another process changes the store or the keyring opens, or the caller leaves, because a recording has only the state before the call; stand-ins for `getOAuthApiKey` or the store; and a refused key that is an older token of the account. Tests by hand cover the last, a caller that has left, and a peer that refreshes first.

`auth-transfer.test.ts` is ported by hand in `transfer_tests`, with the cases where omb is stricter. The runs of the command itself are in `ca_cli/auth_command_tests`.

`sealed_tests.blood` has the cases of `auth-storage-sealed-credentials.test.ts` with a keyring that is locked at first, opens later, or never answers, what serves for a locked login of each kind, and after a login has ended.

`moved_rows_tests.blood` stops a task at one step, removes a row there and lets the task go on. Upstream has no such tests; `oracle/moved_rows.ts` shows what it does in two of the cases.

Refreshing is tested by behaviour, with a made-up provider, a store that fails when told to, and other processes that act during an exchange: `auth-storage-oauth-refresh-race`, `oauth-refresh-budget-keeps-rotated-token`, `oauth-refresh-abort-no-block`, `auth-storage-transient-refresh`, `auth-storage-refresh-skew`, `auth-storage-broker-no-sentinel` and the part of `auth-storage-oauth-account-select` about one account. Cases that choose a key are in `select_tests.jsonl`. The three race tests about JSON with spaces are one test of the store. Dropped: the race test with a `credentialFromRow` that changes the login, as nothing does that.

`refresh_process_tests.blood` lets four omb processes and two of upstream refresh one login at once, and ends a program by SIGTERM during an exchange. It needs `bun`; without `OMB_OMP`, the path of an upstream checkout, it runs without upstream's processes and says so. With it, start the test through `scripts/offline`, which wants to know where `scripts/pkg` finds its things: `BLOOD`, `BLOOD_CACHE_DIR`, `OMB_WS` and `OMB_LLD`.
