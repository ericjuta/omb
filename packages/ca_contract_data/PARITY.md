# omb_ca_contract_data parity

Ports the data that every coding-agent package shares, from upstream `packages/coding-agent` at 19.9.1, and the functions on it: session records and migrations, session events, tool details, `session/messages.ts`, `session/transcript/*`, `tools/streaming-output.ts`, `tools/output-meta-format.ts`, `utils/render-utils.ts`, `thinking/levels.ts`, `tiny/message-preproc.ts`, `modes/magic-keywords.ts`, `task/{task-details,types,steps,yield-sections,result-summary,session-observer-registry,workpool-yield}.ts` and the small files beside them. The functions of `packages/agent/src/compaction/messages.ts` that make and convert messages are here too.

## Left to other packages

| Upstream | Goes to | Why |
|---|---|---|
| `AgentSessionConfig` and the other types that hold live objects in `agent-session-types.ts` | the session | they need the classes |
| `TranscriptReplayPrefix` | the session store | it needs `SessionContext` |
| `link-targets.ts`, `transcript-presentation.ts`, types of renderers | the transcript of the interface | they draw |
| `displayInputFileEntries`, `getPatchInputMode` and `getEditInputPaths` for other inputs than hashline in `tools/details/edit.ts` | the edit tool | they need its parsers |
| `sendStepReport`, `recordStepsSent` in `task/steps.ts` | the session and its message bus | they send and store |
| the client and scorer types of `spotlight/types.ts` | the judge | they need a model |
| `formatCompactQuota` in `advisor-config-types.ts` | the advisor | it needs usage reports of `ai`, not ported yet |
| `CompactionOverride`, `CompactionMethodDef`, `ParsedCompactArgs` | compaction | nobody else uses them |
| `streamTailUpdates` | the tools | it only joins `TailBuffer` with a tool's progress |

Of 19.9.1 these have no reader in omb yet, and come with what uses them:

- `shakeRewriteAt` on entries and messages, and its way through `convertToLlm`, with the shake of `omb_compaction` that sets it. An entry of omp keeps the member as it is.
- `errorRequiresCompaction`: `message_from_entry` of `omb_compaction` is to pass over such a turn.
- `threadId` of a session's header (ACP), `doses` of the sampling settings (`/dose`), `compactionBoundaries` of a subagent's progress (RPC). The first two stay in a session file that has them.
- `LlmReader.takes_video` is for a model that reads videos (`takesVideoReferences`); no session sets it, because omb has no `video_read`.

## Another shape

| pi-coding-agent | omb_ca_contract_data |
|---|---|
| `SessionEntry` | an enum with a case for each kind and `Unknown` for all others |
| `migrateToCurrentVersion` on entries | `migrate_to_current_version` on `JsonRecord`s, because an entry of version 1 has no id |
| `parseSessionContent` with the migrations | `load_session_content` |
| `toWireEvent`, `fromWireEvent` | `to_wire_event`, `from_wire_event` with the type `WireSessionEvent` |
| `convertToLlm(messages, model, obfuscator)` | `convert_to_llm(messages, reader)` and the service `MessageProjection`; nothing is cached |
| `convertMessagesForContextView` | `convert_with_sources`; the caller applies `omb_agent.to_provider_replay_message` |
| `OutputSink` with callbacks, timers and asynchronous writes | `push` returns what to show, `due_at` and `take_due` replace the timer, and the file is written at once. It is opened for each write, so there is no descriptor to release. An error is `open`, `write` or `flush`, never `end` |
| `findColumnCapped`, `WordQuery.locate` | give positions in bytes, not in UTF-16 units |
| `SessionObserverRegistry` with listeners and event buses | each event is a call that returns the kind of change |
| `isResumable` in `formatTaskResultSummary`, the scheme lookup of read groups, the working directory, the home directory, the clock, the variables for sixel and task limits | arguments |
| `getTaskSchema` with its cache | `get_task_schema` makes a new `TaskSchema`; keep it |
| `withJudgmentAttributes` | `judgment_identity_attributes` and `judgment_usage_attributes`; the telemetry host sets them |

## Behaves differently

- A line that is no JSON is skipped and counted, as upstream does. A `null` record stays an unknown entry; upstream throws a `TypeError` for the whole file.
- An optional member of a wrong type reads as missing, and is written back where it was. Upstream does not check and would use it.
- A record without a member that its kind needs is an `Unknown` entry and is written back as it was.
- A lone surrogate reads as U+FFFD and is written back as it was, until its text changes. A cut inside a surrogate pair shows U+FFFD.
- `truncateMiddle`: when it cuts by bytes, `elidedBytes` comes earlier among the members.
- Line numbers above 2^53 - 1 in a selector become the highest number.
- A yield with two labels gives each its own copy of the data. Upstream puts the same list under both, so a later part is added twice, and a list yielded for the same label twice contains itself.
- A match report of a job without a command shows an empty command. Upstream's template throws.
- `normalizeCustomMessagePayload` drops content whose blocks are damaged; upstream passes them on.
- `labelEchoesHandle` compares after NFKC, lower case and NFD instead of with `Intl.Collator`.
- `goalFromModeData` refuses a goal with an unknown status; upstream passes it on.
- `ssh://:raw` is the list of hosts with a selector, as in omp 19.9.1. The functions on selectors are in `packages/utils/src/read-selector.ts` there, and `read-selector.test.ts` is ported.
- `todo` refuses `append` with a `list` that has something in it, and no error of `append` tells the model to use one (omp since `e8f70cc80`, after 19.8.11, which drops those tasks without a word).
- Home paths of Windows are not recognised; omb runs on Linux only.
- **`OutputSink` with `redact` hides secrets first and cuts afterwards.** Upstream cuts first, so a part of a secret stays when it lies across a cut: the longest line, the start and the end that are kept, and the same two in the saved file. omb keeps the text as it came with 64 KB more beyond each cut, or as much as the longest known secret has. In an output with secrets the cuts therefore fall elsewhere, and the numbers of bytes left out are about right. Without a secret everything is the same. Of a line that was cut, the last 64 KB are only looked through, never shown. A secret that only its form gives away and that is longer than 64 KB can show its end. An output that ends with eight or more characters of a known secret, as when its command is stopped, ends with `…` in their place.
- With `redact` and a secret that is known, nothing is in the saved file until the output ends. While none is known the file grows as upstream's does. When one becomes known, the file is emptied with the next output and made anew at the end; if that fails, it is removed. So a secret can stand in it for as long as nobody knows it, and only the user can read it. It stays there when omb is killed in that time, and in a copy of the session's directory or one that was moved while the command ran. A tool that reads the file hides it from the model. A file without a limit (`tools.artifactMaxBytes: 0`) grows all the time: once a secret is known, by 4 MB at a time that have been looked through, and what is in it already is made anew without the secret. An escape sequence that two pieces share is taken out whole; upstream leaves its second half as text.
- With `redact` a look at a running output (`preview`) leaves out an end that may become a secret: for 300 ms when it could be one of a known form, and as long as it is the beginning of a known one. When a look takes long, as with many lines of 100 KB, ten times as long lies between two, at most a second; upstream looks up to every 50 ms.

## Tests

`fixtures/*.txt` hold calls of upstream's functions with their results, one on a line, recorded with Bun 1.5.0 from the published packages. The Blood tests repeat them.

| Fixture | Script | Calls |
|---|---|---|
| `records.txt`, `files.txt`, `title_slots.txt` | `sessions.ts` | 771 records, 44 files, 30 slots |
| `output.txt` | `output.ts` | 2974 |
| `details.txt` | `details.ts` | 6848 |
| `conversation.txt` | `conversation.ts` | 3981 |
| `facts.txt` | `facts.ts` | 8010 |
| `tasks.txt` | `tasks.ts` | 2915 |
| `upstream_tests.txt` | `record_tests.ts` | 332 |
| `ask_todo.json` | `ask_todo.ts` | 42 forms, 7 fields with 10 answers each, 53 calls of `todo` |

`record_tests.ts` runs upstream's own tests with a recorder around the functions of this package, so their inputs are repeated here.

Upstream has 66 test files with 566 tests that touch these files:

| Files | Tests | Here |
|---|---|---|
| `session-messages`, `session/empty-error-turn`, `session/interrupted-thinking-demote`, `session/skill-title-input`, `strip-images-from-message`, `streaming-output`, `truncate-to-width`, `task/yield-sections` | 83 | the calls are recorded. Tests of `OutputSink` and `TailBuffer` are covered by the runs in `output.txt` |
| `render-utils-home-paths`, `session/thinking-speed`, `telemetry-judgment`, `modes/magic-keywords`, `task/session-observer-registry`, `session/loop-end-wire` | 26 | ported by hand or covered by `facts.txt`, `tasks.txt` and `records.txt` |
| `session-loader-stream`, `session-manager/runtime-identity`, `session/session-aiu-credits`, `task/wire-schema`, `idle-compaction-marker`, `goals/goal-runtime`, `output-sink-fd-lifecycle`, `tools/output-caps`, `edit-input-paths` | 75 | the functions of this package are covered; the rest tests the session store, the session, the tools or the interface |
| the other 43 | 382 | dropped here: they run a session, a tool or the interface and only use types of this package. They belong to the packages that own those classes |

## Record again

The scripts refuse to start unless the environment is clean. `S` is an empty scratch directory and `R` a copy of the directories `packages/ai/oracle` and `packages/ca_contract_data/oracle` in their places, with upstream's published packages in `node_modules` (`packages/ca_models/oracle/README.md` says how to install them). `<omb>/scripts/offline` lets nothing be fetched later.

```sh
cd "$R" && <omb>/scripts/offline ORACLE_SCRATCH="$S" HOME="$S/home" TMPDIR="$S/tmp" \
  XDG_CONFIG_HOME="$S/c" XDG_DATA_HOME="$S/d" XDG_STATE_HOME="$S/s" XDG_CACHE_HOME="$S/h" PI_CODING_AGENT_DIR="$S/agent" \
  bun --no-install packages/ca_contract_data/oracle/facts.ts <omb>/packages/ca_contract_data/fixtures
bun --no-install packages/ca_contract_data/oracle/record_tests.ts <upstream checkout> "$S" <omb>/packages/ca_contract_data/fixtures  # with the same environment
```

`details.txt` was recorded with a home directory of ten characters, as `/home/user` has. With a longer one some lines are cut elsewhere, and 44 calls differ.
