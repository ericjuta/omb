# omb_ca_judge

Small decisions about a state, with probabilities: is it so, which of these, how much, where in the picture. Models made for that answer them, or a chat model that is asked for keywords. Port of upstream's `packages/ai/src/judgment` and `packages/coding-agent/src/judgment`. `PARITY.md` lists what is missing and what differs.

| File | Holds |
|---|---|
| `judges.blood` | `Judges`, the door: who asks, what is asked, why there is no answer |
| `chain.blood` | `Judges.Live`: which model answers, what happens when one fails, secrets, pictures that fit, what is noted |
| `native.blood` | one request to a model made for judging: limits, key, repeats, price, a gateway's other model |
| `wires.blood` | the ten APIs: body, address and answer of each |
| `questions.blood` | reading questions; the prompt and the reading of a reply in words |
| `chat.blood` | the same judgment by a chat model |
| `answer_store.blood` | the answers of earlier judgments, in omp's `judgment-cache.db` |
| `prompts.blood` | upstream's texts |

## A judgment

```blood
let seat = JudgeSeat { settings, session_id, session_model: .Some(model) }
let answer = Judges.judge(seat, JudgeRequest { purpose: "find", state, questions }, signal)?
```

`answer` is upstream's `JudgmentResult` as JSON. A program has one `JudgeMemory.Live` for all sessions, and one `Judges.Live` for each session with its `JudgeLedger.Session` (`ca_session`), `SideRequests` and `CostGate`.

A caller may name a judge of its own in `lead`: it is tried first and has the role's limits. `Judges.standing(seat)` tells a tool that needs probabilities whether a model made for judging answers.

## Rules

- No key leaves this package, and none is in an answer or an error.
- Before every exchange with a judge it is asked whether omb or the session is ending and whether the limit on cost is reached. Every request is noted before the next one goes out, also a failed one and each part of a long one. An answer from the store costs nothing and is not noted.
- State and questions are hidden by `Secrets` before the store and the provider see them, names as well as texts. Only the answers are translated back.
- A chat model never stands in for a judge that failed: it has no probabilities.
- Never ask from the session's own task: the note of what it cost goes there.
- Only what a provider really said is kept. An answer that a gateway got from another model is not.

## Tests

`replay_tests` compares requests, answers and errors of every API, and the prompts and replies in words, with omp: `fixtures/judge.jsonl`, written by `oracle/judge.ts`. `chain_tests` plays the providers and looks at who is asked, what is kept and what ends a judgment. No test sends anything.
