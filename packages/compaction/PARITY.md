# omb_compaction parity

Ports of upstream `packages/agent` (`@oh-my-pi/pi-agent-core`) at 19.8.11: `tokenizer.ts`, `output-budget.ts` and, of `compaction/`, `compaction.ts` with its local method, `branch-summarization.ts`, `entries.ts`, `transcript-tokens.ts`, `utils.ts`, `tool-protection.ts`, `pruning.ts`, `shake.ts` and the prompts. The message types and `convertToLlm` are in `omb_agent` and `omb_ca_contract_data`.

It is a package of its own because it needs the session entries of `omb_ca_contract_data`, which stand on `omb_agent`.

## Another shape

| pi-agent-core | omb_compaction |
|---|---|
| `Tokenizer`, `TranscriptTokens` | `ConversationCounter` |
| a count is remembered for each message object | long texts are remembered; a message has no identity |
| `completeSimple`, `convertToLlm` and hooks as options | service `SummaryRequests` |
| `compact` tells nothing about the size of what stays | `CompactionResult.tokens_after` and `fits` |
| protection by a function | `ProtectedTool`; `ReadOf` is for the plan file |
| `thinkingSavings` in the configuration | an argument of `plan_shake` |
| places in a text in UTF-16 units | in bytes |
| an empty answer becomes an empty summary | the compaction fails, because the history would be lost |

## Missing

- Compaction by the provider: OpenAI's both ways, and `remoteEndpoint`. With `remote_endpoint` set, `compact` fails. A session that has such a compaction already is read as if it had none, so its older messages come back and are summarized.
- Snapcompact. A session with such an archive is refused with an error, because its summary has only part of the history.
- Compaction by Claude's own service with a subscription is not ported on purpose.
- `pruneToolOutputs` and `collectShakeRegions`: nothing in upstream's `coding-agent` calls them.
- Storing a shake in a session file and reading it back (`coding-agent`'s `shake-delta.ts`), and scores from a model (`spotlight.ts`). `ShakeOptions.scores` takes them.
- Spans for summary requests. `SummaryKind.name` has the names.

## Tests

`fixtures/counter.txt` is recorded with Bun 1.5.0 by `oracle/counter.ts`, and `upstream_tests.blood` compares with it:

- 167 messages, each counted in three ways, for 212 models: one for each combination of the settings that decide a count. The replies have every kind of reasoning, with every way to stop, made by the same model and by another one.
- 200 generated sessions with resets, earlier compactions, branch summaries and calls that were cut off: the threshold, the cut point and all of the preparation. 143 of them have something to summarize, and in 125 the cut is inside a turn.
- One conversation as text, in all 11 dialects, with and without its reasoning.

`fixtures/trim.txt` is recorded the same way by `oracle/trim.ts`, for `trim_tests.blood`: 90 generated sessions, each pruned with 4 settings and shaken with 5, with and without a target and scores. It compares every region, decision, replacement and total, and the entries after the change, and checks that no call or result is lost. Whole texts are compared by hash.

Upstream takes four bytes for a token there, as in its own tests. `packages/utok` compares the vocabularies.

To record it again, follow `packages/agent/oracle/scratch_home.ts`, with `NODE_ENV=test`. The script expects `scratch_home.ts` beside it.

The other tests have scripted answers in place of a model. They port upstream's cases of thresholds, cut points, resets, file lists, oversized input, failures, handoffs, branch summaries and output budgets, though not one by one, and check beside them what must hold for every compaction: no call without its results, nothing lost or doubled, and no result after a failure or a stop.

Not proven: a summary from a real model, and the counts against what a provider reports.
