# omb_compaction

Counts what a conversation costs a model, decides when it is too large, and makes it smaller with a summary. `PARITY.md` lists what is missing.

| File | Holds |
|---|---|
| `limits.blood` | `CompactionSettings`; when to compact, and how much room a request needs |
| `usage.blood` | the token reports in a conversation |
| `counter.blood` | `ConversationCounter`: the tokens of messages, texts and pictures for one model |
| `output_budget.blood` | how much output a request may ask for |
| `entries.blood` | the messages of session entries, and `find_cut_point` |
| `prepare.blood` | `prepare_compaction`: what to summarize and what to keep |
| `file_ops.blood` | the files that were read and changed, and their list in a summary |
| `conversation_text.blood` | a conversation as text for the summarizing model |
| `summarize.blood` | `compact` and the service `SummaryRequests` |
| `summary_streams.blood` | `SummaryRequests` over `omb_ai.Streams` |
| `earlier.blood` | what an earlier compaction left, also as an archive of pictures |
| `remote_rules.blood` | which models have the provider's own compaction, and which can read its result |
| `remote_compact.blood` | that compaction as a step of `compact` |
| `native_history.blood`, `remote_input.blood` | a conversation as items for it, cut to the model's window |
| `remote_history.blood` | its answer, and how a session entry holds it |
| `branch_summary.blood` | the summary of a branch that is left |
| `handoff.blood` | the document for a fresh agent |
| `tool_protection.blood` | `ProtectedTool`: the results that no trimming touches |
| `pruning.blood` | `plan_pruning`: results that a later one has made useless |
| `shake.blood`, `shake_plan.blood` | `plan_shake`: what to trim without a model, until a target is reached |
| `shake_apply.blood` | `apply_shake`: writes such a plan into entries |
| `prompts/`, `prompts.blood` | upstream's prompts, byte for byte |

## Compacting a session

```blood
let counter = ConversationCounter.new(.Some(model.clone()))?
defer close_counter(move counter)  // your own function that calls `close`
let prepared = prepare_compaction(entries, settings, .Some(model.clone()), counter)?
if prepared is .Some(p) {
    let result = compact(p, model, SummaryOptions {}, counter, signal)?
    // Store the result, then load the messages again.
}
```

Nothing here changes a session. `compact` gives back the whole result or fails, so a failed or stopped compaction leaves the conversation as it was: store the result only when you have it.

A cut never separates a tool call from its results. It may fall inside a turn; then the start of the turn gets a summary of its own.

`tokens_after` can still be above the threshold, for example because the last message alone is. The caller must not compact again then, or it would do so without end. After a request that was refused for its size, it can go out again when it has at most `prompt_budget_tokens`.

## The provider's own compaction

OpenAI's servers can compact a conversation into a sealed item that only they can read. `compact` uses that when the model has it, the settings allow it and the layer of `SummaryRequests` can send it: `sends_native_compactions` and `compact_natively`. The package `omb_compaction_remote` sends such requests. A layer without these two methods gets summaries in words, as before.

- `CompactionResult.native` is `true` then. `preserve_data` holds the history that takes the place of the old messages, and `summary` only says so. Store `provider_replay_through_entry_id` too: messages after that entry are not in the history.
- Only the same provider can go on from there. `can_replay_native_history` says whether a model can. For any other one, `prepare_compaction` takes the original messages again.
- When it fails, `compact` fails with a `NativeCompactionError` and writes no summary in words. The user chose the method, so the caller decides what is next; `was_retried` says whether the request was already repeated.
- Return the session's real next request from `live_context`. The server then finds most of it in its prompt cache.

## Trimming without a model

`plan_pruning` names stale tool results after each turn, but only where the change costs little of the provider's cache. `plan_shake` goes further: stale results, then reasoning, then what seems least relevant. Both only plan. The session stores the plan and keeps the originals; `apply_shake` changes a copy of the entries for the next request.

A call never loses its result, or a result its call: when an exchange goes, a call without arguments and a one-line result stay.

The places in a `ShakeRegion` are in bytes. Upstream's session files have them in UTF-16 units, so the code that stores a plan must convert them.

## Counting

Keep one `ConversationCounter` as long as its session and model: it remembers the counts of long texts. Close it at the end.

What a turn costs depends on who reads it. A provider gets the signatures and encrypted reasoning of its own turns back, and another one doesn't. `floor: true` leaves out what only the provider can weigh; use it to decide about compaction.

Tests use `ConversationCounter.estimating`, which takes four bytes for a token, so that their numbers don't change with a vocabulary.
