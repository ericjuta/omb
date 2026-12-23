# omb_ca_contract_data

What the packages of the coding agent share: session records, session events, the details of tool results and the data of a transcript.

## Session files

`load_session_content(text)` reads a session file of any version and gives its entries in the current one. If `migrated` is set or `malformed_records` is not 0, write the whole file anew before you append to it. `session_lines(entries)` is the text of a file, and `SessionEntry.line()` that of one entry.

A user switches between omp and omb on the same file, so nothing is lost: unknown kinds are `SessionEntry.Unknown`, unknown members are in `rest`, and an entry that was not changed is written back byte for byte.

`e.id()`, `e.parent_id()`, `e.timestamp()` and `e.leaf_id()` work for every entry. `resolve_session_leaf_id(entries)` finds the leaf.

The first line of a file may be the title slot, which has a fixed size so that a new title can be written in place. `parse_title_slot_from_content` and `serialize_title_slot` read and write it.

## Events

`SessionEvent` has the events of the agent loop and those of the session. In JSON there is only `WireSessionEvent`; use `to_wire_event` and `from_wire_event`.

## Tool details

`AgentMessage` keeps the details of a tool result as JSON. Decode them with the type of the tool, for example `omb_wire.decode<BashToolDetails>`.
