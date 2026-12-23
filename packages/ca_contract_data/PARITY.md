# omb_ca_contract_data parity

Ports the data that every coding-agent package shares, from upstream `packages/coding-agent` at 19.8.11: session records and their migrations, session events, tool details and transcript data.

## Missing

This first part has the records, events and tool details. The functions on them are still to come: `streaming-output.ts`, `output-meta-format.ts`, `messages.ts`, `transcript/*`, the rendering helpers of `tools/details/*`, `thinking/levels.ts`, `tiny/message-preproc.ts`, `magic-keywords.ts` and the small files beside them.

## Another shape

| pi-coding-agent | omb_ca_contract_data |
|---|---|
| `SessionEntry` | an enum with a case for each kind and `Unknown` for all others |
| `migrateToCurrentVersion` on entries | `migrate_to_current_version` on `JsonRecord`s, because an entry of version 1 has no id |
| `parseSessionContent` with the migrations | `load_session_content` |
| `toWireEvent`, `fromWireEvent` | `to_wire_event`, `from_wire_event` with the type `WireSessionEvent` |

## Damaged records

- A line that is no JSON is skipped and counted, as upstream does.
- An optional member of a wrong type reads as missing, and is written back where it was. Upstream does not check and would use it.
- A record without a member that its kind needs is an `Unknown` entry and is written back as it was.
- A `null` record stays an unknown entry. Upstream throws a `TypeError` for the whole file.
- A lone surrogate reads as U+FFFD and is written back as it was, until its text changes.

## Fixtures

`oracle/sessions.ts` records, with Bun 1.5.0, `fixtures/records.txt` (every kind of record, every tool's details, every event; damaged ones and ones with unknown members too), `fixtures/files.txt` (whole session files of versions 1 to 4, damaged ones too, and what upstream's loader and migrations make of them) and `fixtures/title_slots.txt`.

To record them again, copy `packages/ai/oracle` and `packages/ca_contract_data/oracle` into the same places of an upstream checkout with its dependencies installed, point `HOME` at an empty directory, and run there:

```sh
bun packages/ca_contract_data/oracle/sessions.ts <omb>/packages/ca_contract_data/fixtures
```
