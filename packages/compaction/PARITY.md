# omb_compaction parity

Ports of upstream `packages/agent` (`@oh-my-pi/pi-agent-core`) at 19.8.11: `tokenizer.ts`, `output-budget.ts` and, of `compaction/`, `compaction.ts` with its local method, `branch-summarization.ts`, `entries.ts`, `transcript-tokens.ts`, `utils.ts`, `tool-protection.ts`, `pruning.ts`, `shake.ts` and the prompts. The message types and `convertToLlm` are in `omb_agent` and `omb_ca_contract_data`.

It is a package of its own because it needs the session entries of `omb_ca_contract_data`, which stand on `omb_agent`.

## Another shape

| pi-agent-core | omb_compaction |
|---|---|
| `Tokenizer`, `TranscriptTokens` | `ConversationCounter` |
| a count is remembered for each message object | long texts are remembered; a message has no identity |
| `completeSimple`, `convertToLlm` and hooks as options | service `SummaryRequests` |
| `compact` tells nothing about the size of what stays | `CompactionResult.tokens_after` |
| protection by a function | `ProtectedTool`; `ReadOf` is for the plan file |
| 19.8.11 spares loaded skills only | answers to `ask` too, in every kind of trimming, as in omp since `5c3086f4e`: they are the user's own words, and a model that loses one asks again |
| `thinkingSavings` in the configuration | an argument of `plan_shake`. For a reply that the provider keeps in its own form omp gives `undefined`; here it is 0, and `plan_shake` sees `provider_payload` itself |
| 19.8.11 leaves reasoning that saves nothing, such as a signature without text | it goes with any change of its reply, a deliberate pick from omp 19.9.x (`47aec2ed5`, #23979): some hosts answer HTTP 500 to a signature whose reply has changed |
| places in a text in UTF-16 units | in bytes |
| failures of a native compaction: class `NativeCompactionError` with `transportRetried` | `is_native_compaction_error` and `was_retried` |
| `prepareCompaction` without a model can go on from any compaction | only from one in words |
| an empty answer becomes an empty summary | the compaction fails, because the history would be lost |

## Missing

- The requests of OpenAI's own compaction and of `remoteEndpoint`: they belong to `omb_compaction_remote`, and `SummaryRequests` is the way there. Here are the choice of the way, the input, the answer and the stored form.
- Making a snapcompact archive is a method of its own in `omb_snapcompact`; the session chooses between the two. `compact` can go on from such an archive. One without its text, as only old versions wrote, goes on with its summary alone, as in upstream.
- Compaction by Claude's own service with a subscription is not ported on purpose.
- `pruneToolOutputs` and `collectShakeRegions`: nothing in upstream's `coding-agent` calls them.
- Storing a shake of `plan_shake` in a session file (`shakePlanDelta`): `omb_ca_sessions` reads such entries and `omb_ca_session` writes those of `plan_pruning`. Also scores from a model (`spotlight.ts`); `ShakeOptions.scores` takes them.
- Spans for summary requests. `SummaryKind.name` has the names.

## Tests

`fixtures/earlier.txt` (`oracle/earlier.ts`, `earlier_tests.blood`) has 300 generated compactions for 3 models that go on from an earlier one, 236 of them different and 164 with a snapcompact archive: every prompt, or the input of OpenAI's own compaction, and the data that is kept. Claude's own compaction is switched off there.

`fixtures/remote.txt` (`oracle/remote.ts`, `remote_tests.blood`) has 400 generated answers of OpenAI's own compaction, 392 of them different, with what upstream keeps, stores, reports as an error and tries again.

`fixtures/native.txt` (`oracle/native.ts`, `native_tests.blood`) has 250 generated conversations for 4 models, with calls of every kind, stored items, lost pictures and an earlier history: the items that upstream makes of them, their tokens, and what 7 windows leave of them.

`fixtures/counter.txt` is recorded with Bun 1.5.0 by `oracle/counter.ts`, and `upstream_tests.blood` compares with it:

- 167 messages, each counted in three ways, for 210 models (of 212; 2 are no longer in the catalogue): one for each combination of the settings that decide a count. The replies have every kind of reasoning, with every way to stop, made by the same model and by another one.
- 200 generated sessions with resets, earlier compactions, branch summaries and calls that were cut off: the threshold, the cut point and all of the preparation. 150 of them have something to summarize, and in 132 the cut is inside a turn.
- One conversation as text, in all 11 dialects, with and without its reasoning.

`fixtures/trim.txt` is recorded the same way by `oracle/trim.ts`, for `trim_tests.blood`: 90 generated sessions, each pruned with 4 settings and shaken with 5, with and without a target and scores. It compares every region, decision, replacement and total, and the entries after the change, and checks that no call or result is lost. Whole texts are compared by hash.

Upstream takes four bytes for a token there, as in its own tests, but for the windows in `native.txt`. `packages/utok` compares the vocabularies.

To record it again, follow `packages/agent/oracle/scratch_home.ts`, with `NODE_ENV=test`. The script expects `scratch_home.ts` beside it.

The other tests have scripted answers in place of a model. They port upstream's cases of thresholds, cut points, resets, file lists, oversized input, failures, handoffs, branch summaries and output budgets, and the order of the ways in a native compaction, though not one by one, and check beside them what must hold for every compaction: no call without its results, nothing lost or doubled, and no result after a failure or a stop.

Not proven: a summary from a real model, and the counts against what a provider reports.
