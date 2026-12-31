# Parity of omb_ca_find

Port of `packages/coding-agent/src/tools/jfind` of omp 19.8.11. The fixture was recorded with Bun 1.5.0.

| Upstream | Here | Compared by |
|---|---|---|
| `index.ts` | `find_tool` | `recorded_tests`, `calls_tests` |
| `cascade.ts` | `cascade`, `wave`, `find_judges` | `recorded_tests`, `calls_tests` |
| `questions.ts`, `prompts/tools/find.md` | `questions` | `recorded_tests` |
| `tree.ts` | `scope`, `eligible` | `recorded_tests`, `calls_tests` |
| `lexical.ts`, `keywords.ts`, `passages.ts`, `text.ts` | files of the same name | `recorded_tests` |

The recorder runs offline in a scratch home, with the published packages in `node_modules` (`packages/ca_models/oracle/README.md`). `S` is an empty directory outside the repository, with `packages/ca_find/oracle/find.ts` and `packages/ca_contract_data/oracle/scratch_only.ts` at the same places in it:

```sh
<omb>/scripts/offline ORACLE_SCRATCH=$S HOME=$S/home TMPDIR=$S PATH=/usr/bin:/bin:<bun> XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d \
	XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h TZ=UTC bun --no-install packages/ca_find/oracle/find.ts <omb>/packages/ca_find/fixtures/find.jsonl
```

## Missing

- Spotlight as the one that ranks the names (`spotlight.ts`), and its entry in the session's file. The judge ranks them, as in omp without Spotlight.
- Telemetry spans.
- A card of its own on the screen. The call shows its description and path, the result its text.
- `omp://`: omb has no such documents. Every other scheme whose handler can list its documents is searched like them.

## Different on purpose

- **`find.verifyModel` of a project's settings is passed over**, and the user's own is used instead: a project does not add another place that gets its text. The role `judge` is still taken from the project too (`modelRoles.judge`, `retry.fallbackChains.judge`), as for every judgment.
- **A link in a folder that leads out of it is not read**, and none to a file with the name of a credential. omp reads both: the question about the call named only the folder. In a skill, links may lead to other places of that skill.
- **A place that may hold logins is refused when it is named** or is the working directory, by its given and its real path: `.ssh`, `.aws`, `.kube`, `.env`, those of `gh` and `gcloud` below `.config`, files such as `~/.codex/auth.json` or those that `NETRC` and other variables name, and omb's own state (`file_change_privacy` in `omb_ca_exec`). Below a root such files are passed over. omp goes by the names of files alone, and says of such a file that nothing is eligible. Folders above and below a root may have names like `credentials`. What an address of the session such as `local://` shows is searched.
- **A named file that cannot be read is an error** (omp since `b96834c4b2`, in 19.9.1). 19.8.11 answers that nothing was found. In a folder such a file is listed under `failures:`, as in omp.
- `omb find` (`find_for_user`, printed by `omb_ca_cli`) takes the settings of the folder where it runs, not those of the folder that is searched: a folder that somebody names does not choose the judge.
- When the judge refuses the account, the tool stays in the session and answers that it is disabled. omp takes it away.
- Requests share places with the cells of `eval`: 8 for the process, 4 with a limit on cost, and always one for each call. omp has 16 for each session.
- When a `find.verifyModel` fits no judge, each request warns in the log. omp warns once for each call.

## Different, and hardly to be seen

- Files are listed first and their words counted after that; omp does both at once.
- Files are read one after the other. omp reads eight at a time.
- How far the names are is told when all batches are back.
- Equal scores are put in order by the characters of the paths, in omp by their UTF-16 units. That differs only for characters above U+FFFF.

## Upstream's tests

| Tests | Here |
|---|---|
| `jfind.test.ts` | the calls and pieces in `fixtures/find.jsonl`, and `calls_tests` for time, stopping, addresses and files that cannot be read. Those about Spotlight and about a scan that ignores its end are left out |
| `jfind-linked-files.test.ts` | the calls "links" and "a link as the path" in the fixture, "addresses are searched in place" and "a link hands over nothing from outside of the root, and no credentials" in `calls_tests` |
