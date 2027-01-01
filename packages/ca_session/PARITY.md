# Parity of omb_ca_session

Port of the parts of `packages/coding-agent/src/session` that a print run and a plain conversation in the terminal need: `agent-session.ts` (events, saving, `prompt`, `dispose`), `turn-recovery.ts`, `exit-diagnostics.ts`, `date-cwd-reminder.ts`, `settings-stream-fn.ts` and the committed head of `session-tools.ts`.

## Differs

| What | omp | omb |
|---|---|---|
| Place of the first `date-cwd-reminder` entry | before the user's message | after it |
| A session that another process holds | omp always starts its daemon, which knows the owner of every session; `-c` then starts a new file | omb asks a daemon that runs and never starts one. In the first half second of a new daemon omb does not hear of omp's claim, and two omb processes without a daemon do not see each other: both write into one file, as two branches |
| `spotlight` and `smolscan` in `compaction.methodOrder` | a service of omp's makers; the model of the role `smol` | passed over. When no method of the list can be used, the conversation is not compacted, and a notice says so |
| `compaction.remoteEndpoint` of a project's settings | used: the project says where the conversation is sent | not used; only the user's own settings can name an endpoint |
| `remote`, when the provider's own compaction would get more tokens than its model's window has and another method follows | tried when omp's estimate allows it | passed over |
| A handoff on the provider's side of the conversation (`handoffSession: "live"`), where a host keeps that | between turns | always in a session of its own, so such a model counts as one whose cache is cold, and the next method is taken |
| The speed of a handoff's request | that of the conversation (`/fast`) | the normal one |
| When `shake` finds nothing and no other method follows | an error before each request | told once |
| When every method has failed, or what a compaction leaves is still over the threshold | is tried again as soon as the place of the cut has moved, in a run at nearly every request | automatic compaction waits for the user's next prompt, for another model or for other settings, and says so once: "Every way to compact failed. .." or "The conversation is still over the compaction threshold. ..". omp has neither notice. A request that is refused for its size still gets one try, and `/compact` always |
| A large result at the kept end of a compaction goes into a file | after the compaction; not when `shake` has run before | before the compaction is written, so that its entry has the right size; also after `shake`, which spares the newest results |
| After a failed method: `/compact` without a method | tries the next one of the list | the same, and `soft` last, also when the list does not have it |
| A compaction before the first request of a prompt | before `agent_start` | after it |
| A message for the model that is in no file, such as the reminder after an empty answer | | kept over a compaction |
| Order of `committed-head` and the first reminder | reminder first | head first |
| `committed-head` | lists tools on standby, such as `goal`; a resumed session keeps sending the old head while the provider has it cached | no tools on standby; every process commits its own |
| `queue_update` | one for every change | changes that follow each other at once can become one; no event when only the structure of a message differs, not its text |
| Messages that wait when the user goes back | dropped | given back with the answer |
| A known secret in the system prompt, in a tool's description or schema, or in the request for a summary | sent as it is | hidden like one in a message; see "What is hidden" in the README of `omb_ca_secrets` |
| A provider refuses a request that begins with its own compaction | its error | its error, and a line that the compacted part may be the reason and what `/model` does then |
| A secret in `/rename` or in the name of an entry | saved as it is | the file has a placeholder, the user sees what he typed |
| An agent that stops at a checkpoint | is told each time that it must `rewind` | at most five times in a row, then its answer stands |
| What the user has said himself between `checkpoint` and `rewind`, also into the run | leaves the context with the way that is left | stands behind the report, word for word and in his order. Files that he named with `@` are not read again |
| The user stops a call beside `rewind`, or the program ends there | the next request runs on the old way, and after its first turn the conversation goes back without it | the conversation goes back at once, or when the session is opened again. If it has gone on there already, by his words, a summary or an answer that was not stopped, it stays |
| `/tree` to a place behind a `rewind`, on the way that was left | after the next turn the conversation goes back to the checkpoint | it stays where the user went |
| Model and thinking level that were changed between `checkpoint` and `rewind` | are the old ones when the session is opened again | stay |
| A checkpoint is open and the session has no tool `rewind` | the model is told to call it | it is not |
| A change that `ast_edit` has prepared, at a `rewind` | stays | is dropped; what `read` has shown must be read again before an edit in omp too |
| `compactionEpoch` of an answer after a `rewind` to before a compaction | how many compactions the process has made | how many are on the branch, so the answer has the same number as those before that compaction |
| The notebook of `context_notes` with a known secret | saved as it is | the file has the placeholder, which counts for the limit |
| The warning after a compaction that leaves little room, when the system prompt and the tools alone are over the recovery band | that no headroom can be made | the same while the conversation is over the threshold. Below it, as after a new window, that too little was freed: the first text pauses goals and loops |
| A line that `notify` has found with a known secret | cut at 400 characters, then looked through, so that a part of the secret stays | looked through first, up to 4096 characters of it. The lines of a service come one by one, so a secret of several lines is not found in them; that of a job is |
| `/fresh` while a summary is written | the summary goes on and the state is renewed | refused, as while the model answers |
| Requests beside the conversation (titles, judges, summaries by other models) after `/fresh` | take their account by the new id | keep the account that the old id had, when they have one; the conversation itself goes over |
| The guess of the next message (`proposal.blood`) | thinks at the lowest effort where that costs no cache, and its output has a cap where that starves no answer | thinks as the conversation does, and has the cap only for a model that does not think. A guess that begins with `!`, `/` or `$$` and a blank is dropped, as is one with a placeholder of a secret |
| `/btw` (`side_question.blood`) | the model may look things up until it answers; it also sees the answer that the agent is just writing; a lookup may ask the user | at most 30 rounds in 15 minutes, then it must answer. It sees the conversation up to the last whole message. A lookup that would need a question is refused, also in a folder of `tools.restrictedFolders`. What comes from the web or from another block of Tern is marked as words of others. What it reads does not count as read by the agent |
| A model writes a call as text, or has no other way to make one, and `tools.textToolCalls` is not set | 19.8.11 runs the call; since `7d1befff3` it asks once for each model | the call does not run, and a notice says so once for each model in a session, with the setting that lets it run. For a model that has made a regular call before, the notice says instead that it does not need the setting. No notice when the user has turned the setting off |
| The output limit cuts a response inside its calls four times in a row, and the run ends (since `bf774d23a`) | the user sees only that the calls did not run | a notice says why the run ended and that the task is not finished |
| `/context` (`context_parts.blood`, from `context-view.ts`): where a kind of content weighs more or less than the provider has charged | the kinds are scaled so that they add up to what the provider has reported | the same for the kinds and their bar; an entry has the weight that omb counts for it |
| The same: reasoning while `hideThinkingBlock` is on | shown | "[Hidden by your settings]", with its weight |
| The same: the reasoning of a reply with several thoughts | an entry for each, one weight for all | one entry. When the provider keeps the reasoning sealed, it says so and has its weight |
| The same: your own commands (`!`) and Python | among the output of tools | among your messages |
| The same: known secrets | shown | hidden, in the beginning of an entry and in its whole text |
| The same: an entry that is opened after the conversation has moved on | the text from when the view was opened | read again when it is opened; when another entry has taken its place, omb says so instead of showing that one |
| Structure of a session | many tasks change it in one JavaScript thread | one task, reached by mail |
| A message loses pictures to the limit on their number and to the one on their size | two notes, and in the next request one with both numbers, so that the provider reads everything anew from there | one note with both numbers from the start |
| `images.evictionStep` in requests that repeat the conversation (`/btw`, a handoff, private capture) | the setting | always 25 %. With another value of the setting the provider can read less of them from its cache |

- Pictures for a provider (`picture_limits.blood`): what gives way is chosen for the conversation's requests and for those that repeat it. The provider's own compaction (`remote`) gets all pictures, and what an extension sends goes out as it is.
- **Extensions are not asked whether a run may end that failed** (`session_stop`). omp also asks after an error that no retry follows. They hear of it with `agent_end`.

- The end of a job that the user has stopped himself starts no run of a session that he sits in front of. It stands in the conversation at once, and the model reads it with his next prompt. When something else has ended too, both start a run, as always.
- Plan mode (`plan_watch.blood`). While a session plans, a message of another agent or the end of a job starts no run once the agent has stopped or has proposed a plan, so nothing happens between the user's prompts; omp lets them start one. An agent that ends its turn while its own jobs still run waits for them, as always, unless it has proposed a plan. The model is asked for its next request only after the session has looked for a proposed plan, where omp stops the request that is under way. The rules of planning never get into the session's file, and are gone from the conversation when planning ends.
- Processes that commands left running (`SessionModel.leftovers`). The agent hears of them where omp tells it: after open tasks, before an extension is asked whether the run may end, and only in a session with a user. When the user stops it while it is looked for them, what was found comes with his next prompt; in omp too it is in the conversation then. A secret in such a command is hidden.
- Goals (`goal_watch.blood`). The session keeps the goal, counts what it uses and writes both into its file as omp does, so that either program goes on with it. As in omp, a session that is opened again has its goal paused, and nothing is sent for it until the user says `/goal resume`; after `/clear`, `/fork` and `/move` it goes on. Going back in the conversation pauses it, which omp does not do. While the user's own pause holds, the model does not have the tool `goal`; in omp it keeps the tool and may resume the goal itself. A pause and the end of a goal take its messages out of both queues, so that they do not go out with the next prompt. The budget is looked at after each answer: what goes over it is that answer.

- After four answers in a row that say nothing the run ends with the error of omp, and nothing of them is kept. `auto_retry_end` comes only when a retry was announced; omp sends it here always.
- While automatic compaction is paused because it failed, nothing follows a run by itself: no reminder of a checkpoint, a plan, open tasks or processes, no `session_stop`, and no private request of auto-learn. omp looks only at the attempt after the run; here one that failed during the run counts too, because it is not made again. The same holds when the look after the run finds nothing to cut or to take out, the same cut as last time, or no method that can be used, also when the user has heard of that before. It ends with the next prompt, with `/compact`, with another model, and as soon as something could go out.
- A usage limit in the middle of an answer, without a word about its end, is asked again after the usual short wait: only then the other accounts are tried.

## Tests of omp

What follows a run, and what an interrupted session leaves, is decided by functions of the last response or of the branch (`recovery.blood`, `exit.blood`). The numbers are the `it` and `it.each` blocks of omp's files. A case counts as covered when a test here has its input and its outcome, not when it goes through the same wire.

| Tests of omp | Cases | Here | Left out, and why |
|---|---|---|---|
| `agent-session-empty-stop-guard` | 10 | `recovery_tests` | a stalled `message_end` hook, which has no part in saving here; the wake by a job after the cap (`job_post_tests` have the wake); signed thinking alone, which upstream leaves to `features.unexpectedStopDetection`; two answers of the same time (entries go by their id here) |
| `agent-session-out-of-credit` | 2 | `recovery_tests` | `/retry` after it (`choice_tests`) |
| `agent-session-retry-cap` | 36 | `recovery_tests`: the waits, the cap, the budget, fewer tries; `session_tests`: the events | accounts that take turns, their blocks and siblings, which `omb_ai_auth` does within the request; `retry.waitForUsageReset`, reasonless aborts and OpenCode Go, all missing below; the transports themselves |
| `agent-session-retry-recovery` | 15 | `session_tests` | the marks of a retry that worked (`retryErrors`, missing below); cancels between two steps of a retry, which are one step of the session's task here |
| `agent-session-text-stall-continue` | 2 | `recovery_tests` | the wire of Google AI Ultra |
| `agent-session-thinking-loop-retry` | 2 | `recovery_tests` | how the provider finds the loop (`omb_ai`) |
| `turn-recovery-replay-unsafe` | 29 | `recovery_tests` | calls that provably never ran, malformed calls and steering, missing below; model changes that race with a stop, which one task decides here |
| `session-exit-diagnostics` | 14 | `exit_tests`; `session_tests` for the marks in the file | `--restore` and jobs of the process before, which omb does not have; the owner of a session that is only read (`omb_ca_sessions`) |
| `agent-session-leftover-processes` | 13 | `leftovers_tests`; `job_results_tests` and `embedded_engine_tests` of `omb_ca_exec` | process tables that change while they are read: what is younger than the oldest running job waits for its end in any case |
| `session/provider-image-budget` | 27 | `picture_limits_tests` | pictures that cannot be read, which omb does not decode here; the addresses of pictures in a decorated request; the turns of Antigravity; the bytes of Anthropic's body; hosts other than Opus and a proxy |

## Missing

- A second try after a call that provably never ran (its only result says so), or after a malformed call of Gemini with a text that the user has seen. The run ends with the error.
- `providerRetries` of an answer, the list of attempts that failed before it (`request-trace.ts`).
- Waits for a usage limit to reset (`retry.waitForUsageReset`, saved resets), and the error notes of retries (`retryErrors`).
- Of changing the model (`fallback.blood`): a model that the user chooses during a run holds from the end of the run, in omp from the next request on; the way back to the session's own model in the middle of a run (omb goes back before the next prompt); the look at the quota before each request of a run (omb looks before each prompt); the question of `retry.usageReservePolicy: confirm` (nobody can be asked yet, and then omp goes on like `auto` too); a second try with the same model after a refusal over reasoning, and Anthropic's credit for refused requests; the way around in a chain after a long usage limit of OpenCode Go; the step from a `-fast` model of Fireworks to its normal one without a chain; the chain of a role that the session was started with, when two roles have the same model; the count of used models for the list of `/model`; and a system prompt, tools and pictures that depend on the model, which stay those of the first one.
- Repeating a run that ended as aborted without anyone having asked for it.
- Of compaction: the methods `spotlight` and `smolscan`; the new drawing of an archive that has become too large, or that another model reads in another shape; the hook `context` of extensions for the requests of `remote` and `handoff`, which get the conversation as the session has it; a summary made ahead of time (`compaction.asyncEnabled`) and while idle (`compaction.idle*`); a change to a larger model instead; compaction after an answer that hit the output limit; another model for the summary; and descriptions of pictures for a model that sees none.
- Advisors and titles.
- Of `todo`: the reminder with the next prompt that a call of the tool has failed; its result says so already. Reminders count anew when a prompt begins a run, not when results of jobs do, so that jobs cannot renew them without end. What the user changes with `/todo` during a run reaches the agent with its next request, and never makes a run longer. `/retry` looks past that notice; omp says that there is nothing to retry. The list keeps the placeholders of secrets, so `/todo copy`, `/todo edit` and `/todo export` give them out as well; omp keeps the values that the tool got, until the session is resumed. `/settings` changes `todo.*` for the next session.
- The entry `job_result`, which keeps what a call that went to the background came to in the end, and the events that show it on the card of the call. The result itself reaches the conversation and the file.
- Of taking out old tool results (`compaction.supersedeReads`, `compaction.dropUseless`): it follows only a run that ended with an answer, not one that failed or hit the output limit, where omp does it too. The next run that ends well makes up for it. Reads of the plan are kept, as in omp.
- Descriptions of pictures for a model that takes none (`images.describeForTextModels`). The model gets the note that a picture was left out.
- `model.toolCallLoopGuard.exemptTools` for tools that run as commands through `bash`, which omb does not have yet.
- Of `/context`: the size of signatures and sealed data, the tools that a provider runs itself, and output of tools in groups by tool with the largest first. omp's tests of it (13 in `context-view.test.ts`) are not ported; `context_parts_tests` has the sums, the sources and the secrets.
- Of new context windows (`context_window.blood`): the event `session.compacting` for extensions, as for every other compaction. The warning that the branch changed meanwhile cannot come up here.
- Auto-learn (`autolearn/controller.ts`, `sdk.ts`): omb waits for private capture before ending the run. New input or a delivery cancels capture and resumes the primary queue, unless the user stopped or closed the session. Hidden `/plan` rules alone stay queued until a prompt arrives. Capture does not overlap or queue another capture. Only typed interactive prompts qualify. Automatic `/loop` repeats still count for memory but cannot start capture.
  Both switches must come from user settings. Project or session overrides of either limit disable capture. The rule guard blocks file edits that enable capture, change the tool threshold or raise the request limit during a session. Capture skips agents, restricted tools, sessions with extensions, goals and planning. As in omp, rules that watch the model's text do not watch the capture. It offers only native `learn` and `manage_skill`, not a copy of every tool for prompt caching. It stops on the first repeated call, unknown tool or refusal.
  The file records usage and tool starts, not the private conversation. Detached starts do not count as pending primary calls. Each notice names the skill mutation or lesson on one line with secrets masked. If `learn` stores or queues a lesson but cannot write its skill, the notice names only the lesson. Batched notices and provider-specific cache transforms, including the snapcompact test of `sdk-autolearn-capture-provider-context.test.ts`, are missing.
- Of going back (`rewind.blood`): keeping a part of an answer, answering a question of `ask` again, and hooks of extensions.
- Telemetry spans of requests beside the conversation.
- Slow mode, server-side fallback models and live steering.
- Fitting the output limit to the window for a long conversation (`fitOutputTokensToContextWindow`).
- Moving a reminder when hooks change the start of the conversation.
- `tool_stream_update` while an `edit` call is written, and `text_end` for a text that a broken connection cut off (JSON output).
- The tool `goal`, which omp declares as deferred to models that take tool changes.
- Short names for placeholders (`$$SEC1$$`, `secrets/wire-aliases.ts`) in requests that are not part of the conversation, such as summaries. omb sends the long placeholders there. Should an agent ever have two requests out at once, both keep the long form too.
- Hiding the output of a call that got a secret back while `secrets.enabled` is `off`, which happens in a session that had secrets with a name before.
- Of the thinking level `auto` (`auto_level.blood`): the words `ultrathink` and `chillax` in a prompt; an agent of its own `auto` (it keeps the level that it starts with). When no judge answers within four seconds the last level stays, as in omp.
- Of the service tiers (`speed.blood`): the notice when a provider withholds a tier, and the way back from Anthropic's fast mode when it is refused; the requests that write summaries ask for no tier.
