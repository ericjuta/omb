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
    let result = compact(p, model, SummaryOptions {}, signal)?
    // Store the result, then load the messages again.
}
```

Nothing here changes a session. `compact` gives back the whole result or fails, so a failed or stopped compaction leaves the conversation as it was: store the result only when you have it.

A cut never separates a tool call from its results. It may fall inside a turn; then the start of the turn gets a summary of its own.

`CompactionResult.fits` is `false` when what stays is still too large, for example because the last message alone is. The caller must then stop with an error. If it compacted again, it would do so without end.

## Trimming without a model

`plan_pruning` names stale tool results after each turn, but only where the change costs little of the provider's cache. `plan_shake` goes further: stale results, then reasoning, then what seems least relevant. Both only plan. The session stores the plan and keeps the originals; `apply_shake` changes a copy of the entries for the next request.

A call never loses its result, or a result its call: when an exchange goes, a call without arguments and a one-line result stay.

The places in a `ShakeRegion` are in bytes. Upstream's session files have them in UTF-16 units, so the code that stores a plan must convert them.

## Counting

Keep one `ConversationCounter` as long as its session and model: it remembers the counts of long texts. Close it at the end.

What a turn costs depends on who reads it. A provider gets the signatures and encrypted reasoning of its own turns back, and another one doesn't. `floor: true` leaves out what only the provider can weigh; use it to decide about compaction.

Tests use `ConversationCounter.estimating`, which takes four bytes for a token, so that their numbers don't change with a vocabulary.
