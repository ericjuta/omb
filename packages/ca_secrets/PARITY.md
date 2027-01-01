# omb_ca_secrets parity

Slice B7 of upstream `packages/coding-agent` at 19.9.1: `src/secrets/`, `src/skillshare/` and `src/session/cost-gate.ts`. The recordings are of 19.8.11. Since 19.9.1 (`7cadcc89`) thinking with a signature keeps it, and its text as it came, when it only cites a short name such as `$$SEC1$$`; a secret in it still costs the signature.

## Stricter than upstream

- A `secrets.yml` that cannot be read, is no valid YAML, is not a list, or has a wrong entry is an error, and the session does not start. Upstream logs a warning and sends the secrets. An empty file is fine, and an unusable `friendlyName` is only left out with a warning.
- A pattern with `mode: replace` that matches every text of one or two characters is such an error, because its replacement would never end.
- `mask_error` hides secrets whenever there are any. Upstream does it only while hiding is switched on.
- The system prompt, the tools and the requests for summaries have no known secrets either. Upstream hides them only in messages. In a session that upstream goes on with, a placeholder for a secret that only its shape gives away can be resolved once upstream has met the secret itself; those of listed secrets, variables and names can be at once.
- `DIRENV_DIFF` counts as a secret when omb was started from a shell with direnv: all values of the `.envrc` can be read from it. Commands, cells and language servers do not get it in the first place (`filter_child_shell_env`). Upstream passes it on and shows it.
- With `secrets.enabled: on` the key file is made at the start, upstream makes it with the first placeholder. It is the same file, `secret-placeholder.key` in the agent's directory, readable by the user only.
- A placeholder that stands in the system prompt gets no short name (`$$SEC1$$`) in that request. Upstream has no placeholders in the prompt.
- `FormerProject` keeps the secrets of a project hidden that a conversation has left with `/move`. A `secrets.yml` there that cannot be used is a warning and no error, since the session belongs to another project now. The user's own secrets, from his variables and from the `secrets.yml` in the agent's directory, stay hidden with those of a project that had `secrets.enabled: on`; if that `secrets.yml` cannot be used, the session does not start, as with `on`. Upstream hides what it has read at its start.
- A session in which the user has saved a secret with `/secrets` notes its name (`SAVED_SECRET_ENTRY`) and hides the value when it goes on too.
- An archive of a skill may have at most 5 MB, and its unpacked size is limited while it is read.
- An invalid pattern in `.skillignore` is an error.
- With `OMP_UNTRUSTED_PROJECT=1` the `secrets.yml` of the project is not read, as in omp: it could give a secret of the user another replacement. That of a project that the conversation has left counts only when it was known there before, and only hides: its `mode: replace` and its replacements do not count.

## Differences

- Offsets are bytes. Where upstream can cut between the two halves of a UTF-16 pair, omb takes the whole character.
- JSON that is nested deeper than 256 levels becomes `null`. If an object has a key twice, both values are hidden.
- The key for placeholders is resolved before a batch of matches and not in the middle of one.
- There are no caches for each text, and so none of what 19.9.1 changed to make them faster.
- The path of the key file is an argument, so there is no cache of keys for each profile.
- `CostGate.record` returns the warning. There is no callback for a changed cap: `check` reads the setting every time.
- Opening saved secrets never moves a damaged `agent.db` aside. omp does it here too, without saving the logins or the secrets in it. omb leaves that to the openers that copy both into the new file.
- `Secrets.known_values` gives all values that are hidden or were found, for a recording of the screen. Upstream's redactor of streams knows only `secrets.yml`, the environment and `.env`.
- `SessionSecrets` opens the store for each use, and its caller calls one method at a time.
- A directory `@scope/name` that has become empty stays after a skill was removed.

## Missing

- `SkillLogin` with the credential of a Stencil account: the service is here, and only `SkillLogin.None` exists.
- The commands `omp skill ..` with their questions and exit codes belong to `ca_cli`.
- The legacy boolean `secrets.enabled` is read by `ca_settings`.

## Upstream's tests

`oracle/record_tests.ts` runs upstream's own tests and records each call of the obfuscator with its answer. `replay_tests` repeats 210 recorded cases. Three steps are skipped, because the test replaces `RegExp.exec`. `oracle/random.ts` makes up secrets, texts and pieces of replies and records what upstream answers.

| File | Tests | Ported | Left out |
|---|---|---|---|
| `secrets-obfuscator`, `secrets-fast-paths`, `secrets-prefilter`, `secrets-provider-stream` | 105 | 105 | recorded, or by hand in `patterns_tests` and `session_tests` where a test does not call the obfuscator |
| `secrets-detect`, `secrets-store` | 13 | 13 | |
| `skillshare/tar`, `skillshare/pack`, `skillshare/installer` | 24 | 24 | |
| `advisor/advisor` | 127 | 0 | tests the advisor, which belongs to `ca_advisor` |
| `session/messages` | 24 | 0 | tests message conversion, in `ca_contract_data` |
| `agent-session-image-description-model-switch`, `agent-session-silent-abort` | 7 | 0 | test the session, in `ca_session` |

Beyond them, every cut of a secret and of a placeholder into two and three pieces is tried, archives that want to leave their directory are unpacked, and `fixtures/semver.tsv` compares version ranges with Bun.
