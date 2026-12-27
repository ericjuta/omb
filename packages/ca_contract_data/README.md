# omb_ca_contract_data

What the packages of the coding agent share: session records, session events, the details of tool results, the data of a transcript, and the functions on them that need no session, no interface and no provider.

## Session files

`load_session_content(text)` reads a session file of any version and gives its entries in the current one. If `migrated` is set or `malformed_records` is not 0, write the whole file anew before you append to it. `session_lines(entries)` is the text of a file, and `SessionEntry.line()` that of one entry.

A user switches between omp and omb on the same file, so nothing is lost: unknown kinds are `SessionEntry.Unknown`, unknown members are in `rest`, and an entry that was not changed is written back byte for byte.

`e.id()`, `e.parent_id()`, `e.timestamp()` and `e.leaf_id()` work for every entry. `resolve_session_leaf_id(entries)` finds the leaf.

The first line of a file may be the title slot, which has a fixed size so that a new title can be written in place. `parse_title_slot_from_content` and `serialize_title_slot` read and write it.

## Events

`SessionEvent` has the events of the agent loop and those of the session. In JSON there is only `WireSessionEvent`; use `to_wire_event` and `from_wire_event`.

## Messages for the model

`convert_to_llm(wrap_steering_for_model(messages), reader)` gives the messages that a provider is sent. `LlmReader` says what the model may see. The service `MessageProjection` turns a structured prompt into text without the user's secrets; the package that knows the secrets provides it.

The functions that make titles from messages (`build_replan_title_context`, `build_title_drift_turns`, `operator_title_text`) are beside it, and `message_preproc.blood` cleans text for small models.

## Output of tools

`OutputSink` keeps the start and the end of an output that arrives in pieces, and saves the whole in a file when it grows too long:

```blood
let sink = OutputSink.new(OutputSinkOptions { save: true })
let shown = sink.push(chunk)        // what to show now
let summary = sink.dump()           // what the model gets, and what was left out
```

It needs the service `OutputHost`, which names the file and knows the secrets. Set `redact` whenever the session could learn a secret: then they are hidden before anything is cut or saved. Ask `owes_look()` now and then while nothing comes: `preview` shows more then. Shown text can be held back to limit how often the screen changes: ask `due_at()` when it is due, and take it with `take_due()`.

`truncate_head`, `truncate_tail` and `truncate_middle` cut a text that is already there. `format_output_notice` writes the sentence below a cut output.

## Tool details

`AgentMessage` keeps the details of a tool result as JSON. Decode them with the type of the tool, for example `omb_wire.decode<BashToolDetails>`. The functions of a tool's details are in the file `details_<tool>.blood`.

## Subagents

- `get_task_schema(options)` is the schema of the `task` tool; `json()` gives what the model reads and `check(args)` the arguments with defaults.
- `assemble_yield_result` puts the yields of an agent together, and `format_task_result_summary` writes the message about its end.
- `SessionObserverRegistry` keeps how all agents are doing. Pass each event in once and tell your listeners what it returns.

## Time and place

Nothing here reads the clock, the environment or the directory of the process by itself: functions take `now`, `cwd` or `HomePaths` as arguments, or say in their type what they need.
