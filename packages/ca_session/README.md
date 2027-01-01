# omb_ca_session

One task owns a session: it writes the file, starts the runs, repeats what failed for a passing reason, and ends the session.

```blood
let line = SessionLine.new()
let models = ModelCell.new(model, level)
provide { AgentListener.Session(line.door()), ApprovalReports.Session(line.door()), AgentHost.Session(facts, models.share(), line.door()), SessionModel.Chains(setup, models.share(), line.door()), .. } {
    run_session(line, mut manager, agent, SessionPlan { compaction: facts.compaction }, output) { door =>
        door.prompt([message])?          // returns when the agent has settled, retries included
        let closed = door.close()?       // the file is complete and given up
    }
}
line.release()
```

| File | Holds |
|---|---|
| `mail.blood` | `SessionLine` and `SessionDoor`: how everyone else talks to the session |
| `session_task.blood` | the task itself, and `run_session` |
| `autolearn.blood` | the private capture after a successful interactive run, with its own tool list and request limit |
| `recovery.blood` | what follows a run: nothing, another try, or a word to a model that said nothing |
| `todo_reminder.blood` | open tasks: the reminder when the agent stops, the word during long work, and changes of the user |
| `loop_guard.blood` | what a model hears that makes the same calls turn after turn |
| `reminder.blood` | the date and the directory in front of the user's first message |
| `picture_limits.blood` | how many pictures a provider takes in one request: the oldest give way, always the same ones |
| `head.blood` | the entry that keeps the prompt and the tools as they were sent |
| `compaction.blood` | what happens when the conversation gets too large: one method after the other, until one works |
| `compaction_methods.blood` | `compaction.methodOrder`: which methods can be used now, and what `/compact` and `/handoff` ask for |
| `hand_off.blood` | the method `handoff`: a document in which the model hands its work over |
| `local_handoff.blood` | `/handoff --local`: what a new session needs to go on, from the file alone |
| `archive_drawing.blood` | the method `snapcompact`: old messages as pictures |
| `trimming.blood` | the method `shake`: what seems of little use goes into a file; `/shake` with its three modes |
| `dials.blood` | what the user changes about the requests of a running session: a tool that the next one must call (`/force`), and the sampling values (`/sampling`) |
| `context_window.blood` | the agent's notebook in the place of summaries: a new window, and the word that one is near |
| `checkpoint.blood` | the tools `checkpoint` and `rewind`: the way back with the agent's report; saving the notebook |
| `rules.blood` | what follows when a rule matches what the model writes: the stop, the reminder and the next request |
| `rewind.blood` | going back to an entry of the conversation, with or without a summary of the branch that is left |
| `extension_feed.blood` | what extensions hear of a session, and their word at the end of a run |
| `queue_view.blood` | what waits to be sent, as the user sees it, and the event `queue_update` |
| `exit.blood` | the entry about the end, and the repair of a turn that a dead process left open |
| `side_requests.blood` | requests beside the conversation, for the tools: the key of the model's own provider, no secrets, the limit on cost, and the entry about what was spent |
| `proposal.blood` | the user's next message as the model guesses it after a turn (`composer.predictions`) |
| `side_question.blood` | a question beside the conversation (`/btw`) with its lookups, and what the model reads of it |
| `desk.blood` | a desk: work that a task beside the session does for its layers |
| `desk_layers.blood`, `desk_cursor.blood`, `desk_gates.blood`, `desk_mcp.blood`, `desk_memory.blood` | the desks for keys, other models, the web, the memory, Cursor's tools and the checks of its calls, and logins of MCP servers, and the layers in front of them |
| `fallback.blood` | the model that the session is on, and which one takes over: `retry.fallbackChains`, the reserve of a quota, and the way back |
| `reread.blood` | the conversation for another model that reads a compaction in another form, and what to say when a provider refuses a compacted one |
| `masked_streams.blood` | replies of a model without secrets |
| `concealed_head.blood` | the system prompt and the tools without secrets |
| `host.blood` | the layers for one session, and what the settings say about requests |

## Desks

The compiler copies a layer for every layer that needs it, with all that this one needs. A layer that needs much and is needed low down, such as web search below the tools, makes the build of omb several times larger. `scripts/layers` prints the sizes.

A desk cuts this. A task beside the session has the large layer and answers questions. The rest of the program gets a layer that holds only a door:

```blood
let desk = Desk.new<SideAsk, Result<SideSaid, omb_ai.Error>>()
scope {
    let clerk = fork { serve_side_streams(desk) }                    // needs the large layer
    provide { SideStreams.Asked(desk.door(budget)) } { the_rest() }  // needs only the door
    desk.end()
    clerk.join_ok()
}
desk.release()
```

- Each question gets a task from the `TaskBudget`, so one that waits holds up no other. Without a free task it waits up to a minute and then fails.
- When the signal of whoever asked fires, the one of whoever answers fires too. The answer is still waited for, so its cost is recorded.
- Whoever answers must not ask the same desk: when all tasks are taken, both would wait.
- A question may have several answers, such as the output of a command while it runs: `ask_hearing`.
- A signal behind a desk always says "aborted", also when time ran out. Whoever set the time looks at its own signal.

## Where to attach

For whoever wants to hear of events, or to hold back a call. The order for one response with calls:

1. `AgentHost.before_tool_call` (`AgentHost.Session` in `host.blood`; `search_for_rules` is the example): asked for each call in turn, before the response is in the file and before any of its calls runs. It may wait, block the call with a reason, or change its arguments. Secrets are still placeholders there.
2. The end of the response, and then the beginning of each call, reach `AgentListener.Session`. It waits until `SessionTask.on_event` has dealt with them. That is where the file is written and where events go to `SessionOutput`.
3. `AgentTools.Recorded` holds the call until the file says that it begins. Below it `AgentTools.Gated` (`ca_builder`) asks for approval. A layer between the two holds back a call that is already in the file.
4. `AgentHost.after_tool_call`: may change the result, or add text for the model, before the result is in the file.

- Only listening: read `SessionOutput`. It delays nothing and changes nothing.
- Between requests: `AgentHost.sync_context`, `transform_provider_context` and `before_model_call`. The last one can end the run.
- Never wait in `on_event` or anywhere else in the session's task. Work that waits belongs into the hooks above, which run in the tasks of the agent and ask the session through a `SessionDoor`.
- `SessionDoor.rewind` moves the conversation in `SessionTask.move_leaf` (`rewind.blood`). Nothing outside can hold that back yet.

## Rules

- The session's task never waits for the agent, a tool or a reader. It only takes mail.
- Whoever sends mail always gets an answer. After the end the answer is `SessionEnded`, at once.
- `AgentListener.Session` waits until an event is dealt with. So a response is in the file before its first tool starts, and a result before the next request. Partial responses are not waited for.
- `close` notes the end in the file first, stops the run, and waits at most `wait_ms`. Then it kills what the session's shells left and gives up the claim on the file, whatever still runs. If the answer says `is_idle: false`, exit the process: `run_session` returns only when every tool has.
- A compaction runs in the task of the agent, never in the session's. It asks for the entries, writes the summary and hands it back; until then nothing has changed, so one that fails or is stopped leaves the conversation whole. A stop and `close` reach it.
- `SessionPlan.rules` and `SessionFacts.rules` get the same `RulePlan`: the session watches the text, and `AgentHost.Session` looks at calls before and after they run. A stop for a rule goes on within the same `prompt`; a stop by the user ends it, also when both come together.
- `SessionDoor.rewind` first stops the run and waits for its end. Then it cancels the session's jobs in the background, commands and agents with their own commands: none of them reports anything any more, also when its result was already there. Services go on, and so does what they say. Then the summary is written, if there is to be one, and only then the conversation moves. A summary that fails or is stopped moves nothing, and none is asked for when the target cannot be read.
- At rest `rewind` stops nothing: jobs go on, and their results arrive where the conversation is then.
- An abort before the move calls `rewind` off, also while the run is still stopping.
- `RewindAnswer.returned` has the user's messages that were still waiting to be sent when the run ended or the summary was stopped, from before and after the order. omp drops them; here they belong back into the editor. Messages of other agents are dropped when the run was stopped for the move.
- What is sent while a summary is written, of a branch or by `/compact`, begins a run after it. Results begin one after a second. When the user had stopped the agent before, only his own message begins one.
- A prompt can be stopped before its run begins, while the model is checked or MCP servers connect. `SessionDoor.send` gives its messages back then; after an order to go back they are in `RewindAnswer.returned`. They are in no queue and no file.
- Files that a prompt mentions go with it when it is taken back. They are read again when it is sent again.
- Going back changes no file but the session's. What tools did to files stays, as in omp.
- Without a summary the move alone writes nothing, as in omp: a session that is resumed before anything else was said is where it was. A model or a level of thinking that holds now, and that the file does not have where the conversation goes on, is written at once.
- A compaction that freed too little is not tried again until the cut has moved. When every way failed, or the conversation is still over the threshold afterwards, there is none until the user's next prompt (`compaction_pause`), except one after a request that was refused for its size.
- Every try of a compaction asks `CostGate.check` before it goes out, also the second and third ones inside `remote`.
- `SessionDoor.shrink(focus)` is `/compact`, `hand_off(focus)` is `/handoff`, and `shrink_as(order)` takes what `read_compact_arguments` has read. `Shrinking.Done.method` says what was done in the end. `hand_off_locally(door, cwd)` is `/handoff --local`: it asks no model, changes nothing in the session, and returns what to tell the user.
- Only `remote` sends the conversation somewhere: to the provider of the session's model, or to `compaction.remoteEndpoint` of the user's own settings. A project's settings can put the methods in another order, but not name an endpoint.
- A request beside the conversation (`SideRequests.Session`) needs `SideStreams`; `SideStreams.Providers` makes the provider streams anew for each request, because the key depends on the model. It is refused when the session is ending, since its cost could not be recorded.
- The session's task counts the cost of every answer and every `Spent` with `CostGate.record`, so nobody else records them. `CostGate.check` stands before each prompt, each request of a run, each summary, and again when a request goes out. After a refusal nothing follows by itself.
- Extensions (`omb_ca_contract_api.Extensions`) hear of events in order from a task of their own; only `session_start` is waited for, and `session_stop`, which the task of the agent asks once they have heard all of the run. At the end they have two seconds for what they have not heard yet, then hear of the end, all within `wait_ms` and one second. Without a listener nothing of this happens. `session_event_names()` are the events there are.
- Output goes to an unbounded channel, so a reader that does not read delays nothing.

`PARITY.md` lists what differs from upstream.
