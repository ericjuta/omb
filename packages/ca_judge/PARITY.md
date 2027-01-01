# Parity with upstream `packages/ai` and `packages/coding-agent`, judgments

Upstream is omp 19.8.11. The fixtures were recorded with Bun 1.5.0.

| Upstream | Here | Compared by |
|---|---|---|
| `ai/src/judgment/{native,wire,systemone,openai-decisions,google-decisions}.ts` | `native`, `wires` | `replay_tests` |
| `ai/src/judgment/{text,chat,types}.ts` and its three prompts | `questions`, `chat`, `prompts` | `replay_tests` |
| `coding-agent/src/judgment/index.ts` | `chain` | `chain_tests` |
| `coding-agent/src/judgment/cache.ts`, `cache-schema.ts` | `answer_store` | `chain_tests` |

The recorder runs offline in a scratch home, with the published packages in `node_modules` (`packages/ca_models/oracle/README.md`). `S` is an empty directory outside the repository, with `packages/ca_judge/oracle/judge.ts` and `packages/ca_contract_data/oracle/scratch_only.ts` at the same places in it:

```sh
<omb>/scripts/offline ORACLE_SCRATCH=$S HOME=$S/home TMPDIR=$S PATH=/usr/bin:/bin:<bun> XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d \
	XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h TZ=UTC bun --no-install packages/ca_judge/oracle/judge.ts <omb>/packages/ca_judge/fixtures/judge.jsonl
```

## Missing

- Models that run on this machine (`local-inference`). They are passed over.
- `question-file.ts`. Nothing in omb asks for it yet.
- Telemetry spans.
- The process that prunes `judgment-cache.db`, and the one that moves the rows of its first version into the tables of the second. Until omp runs they stay where they are, and those answers are asked for anew.

## Different on purpose

- Secrets are placeholders in the state and in the questions, also in names, and answers are translated back. omp sends them as they are.
- A request in parts is noted part by part, so that the limit on cost counts each before the next one goes out. omp sends four parts at a time and notes them together.
- Credentials that omp's redaction finds are gone before the store sees the state, not only before the request.
- A request without questions fails. omp sends it.
- Requests with more questions than an API takes go out one after the other; omp has four on their way at once.
- `JudgeRequest.lead` is omp's `leadModel`. One that names no judge is warned about at each request; omp keeps the judge for a whole call and warns once.
- `Judges.standing` is `hasNativeJudge` and `nativeJudgeRejection` in one look.
- After a judge whose login the keyring does not open, or whose provider has ended it while there is another key, come only judges that the user named after it: neither the rest of the built-in list nor the model of the conversation. Without such a one the judge is not there, `standing` says `Other`, and omb tells the user once. Each judgment still tries the login, which asks the keyring again. omp asks the next model that has a key.
- The role's models are read anew for every judgment. omp keeps them for a second.
- `JudgeRequest.model` names one judge that answers alone: no other one after it, nothing from the store and nothing kept. omp's callers make such a judge themselves.
- An answer counts also in a call that the chat model writes as text, whatever `tools.textToolCalls` says: nothing runs, and the answer counts as plain text too. omp at 19.9.0 refuses such a call, and the judgment fails.
- A time limit for pictures that are made to fit: with a judge after this one it counts, in omp it does not.

## Upstream's tests

| Tests | Here |
|---|---|
| `ai/test/judgment.test.ts`, `judgment-decisions-proto.test.ts` | recorded requests and answers take their place |
| `judgment-chain.test.ts` | `chain_tests` where they are about order, failures, time, the store, pictures and what is noted |
| `judgment-question-file`, `judgment-cache-migration`, `telemetry-judgment`, `ttsr-judged-rules` | come with what they test |
