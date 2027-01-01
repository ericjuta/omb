# omb_ca_sessions parity

Slice A1 of upstream `packages/coding-agent` at 19.8.11: `src/session` without the agent session itself. This is the part that print mode needs, with the claims that let omp and omb use the same files.

## Missing

What this version cannot read is refused with an error that says so. It is never dropped silently.

| Upstream | What happens here |
|---|---|
| A prompt that is taken back brings the places of its attached files and its rich text with it (`user-turn-rewind.ts`) | `turn_for_rewind` gives the text and the pictures |
| Going on after a part of a response (`#appendCutCopy`) | not there; only the page for the Tern terminal offers it |
| The archive of `snapcompact` in a session as it is shown | the summary without `blocks` and `images`, and without `providerPayload` when the whole history is shown. The model gets them |
| Pictures of an archive drawn anew, in the shape that the reading model knows best or without reasoning | the model gets them as they were drawn; one that refuses quoted reasoning gets the text without it |
| The text of an archive in place of its pictures is cut to the window by counting tokens | by its length: 4 characters for 1.15 tokens |
| Moving a project while other processes hold its sessions (`project-move`) | omb does not pause for it, so omp's daemon refuses `omp mv` while omb has a session there |
| The list uses the titles in `history.db` | it reads the files; `SessionIndexDb` reads and writes the titles, recaps and predictions |
| Searching and deleting prompts in `history.db`, and saving what is left of a damaged one | `PromptHistoryDb` adds and lists; a damaged database is logged and left alone |
| The cache of the list, and its two passes | each list reads the beginning and end of every file |
| The tree of related sessions | not there; `build_conversation_tree` can join the paths of several sessions |
| Sessions of the other worktrees of a repository | not listed; needs worktrees in `omb_ca_util` |
| `forkFrom` with `resetInheritedCost` and with the repair of an interrupted turn | not there; only `/tan` uses them |
| `getDiagnosticTranscript`, copying to a guest of `/collab` | not there |
| Transfer archives (`session-transfer`) | not there |
| `shake-delta`: edits of one entry that overlap, edits of a message together with those of its texts, and cuts in the text of a tool result or an extension's message | `UnreadableHistory`. omp never writes them; `fixtures/shake.txt` (150 recorded contexts, `oracle/shake.ts`) has every kind that it writes. An edit whose place is inside a surrogate pair is passed over |
| `session-provider-boundary` | needs secrets, internal URLs and `snapcompact` |
| `session-worktree` | needs worktrees |
| `formatToolCallPrimaryArg` and `formatHistoryEventLine`, which `transcript-view` calls | the service `HistoryLines`, with no layer yet: they belong to `session-history-format`. Its layer also takes the reasoning out of summaries (`diagnosticTranscriptMessage`) when it is asked to |
| `isToolArchive`, `task/parallel`, `eval/state`, `status-line/host` | not there yet |
| Storage in Redis or SQL, `MemorySessionStorage` | not there. `SessionManager.in_memory` needs no storage |
| Releasing old entries from memory, reading a file of 8 MB or more in pieces | a session is in memory as a whole |

## Another shape

| Upstream | Here |
|---|---|
| Writes go through a queue, with fences and epochs for calls that overlap | one task owns a `SessionManager`, and each call has written when it returns |
| Callbacks for entries, names, failures and new files | `take_events()` |
| A timer looks for a daemon every 500 ms | `SessionLeases.enroll()`, for the owner to call |
| `Symbol` marks on messages for tool calls without a result | `SessionContext.stripped_tool_calls` |
| `buildSessionUserId` looks up the account | the caller passes it |

## The same as omp, though one may expect more

- `history.db` is opened with a share in the recovery lock, as omp opens it, and a busy one is tried again: writing a prompt never waits for another session, but goes on trying until it works or the session has ended. So two sessions that start in a new home both keep their first prompts. A prompt that is written late does not make a newer one of the same text older; in omp the last write wins. omb never moves it aside, as it would not save the prompts in it.
- `history.db` holds the user's prompts as he typed them, also with a secret in them that omb hides from the model and in the session's file. omp keeps them so too; of a key that is pasted and that it knows by its shape it keeps the name. The agent directory, which both programs set to 0700, keeps others out.
- `--no-session` keeps the session out of the disk, not the prompts: those typed in the interactive mode still go into `history.db`.

## Behaves differently

- `turn_for_rewind`: when the entry before a prompt is missing in a damaged file, or is the prompt itself, the conversation goes back to its start. In omp that move fails.
- Entries survive other writers that ask nobody. Upstream can lose them in each of these cases:
  - A line that another writer adds between the size check and the rename of a rewrite is copied to the new file.
  - When the file was replaced while it was open, or is not as it was left when it is opened for appending, it is read again and written with the entries of both. Upstream goes on in whatever file is there.
  - When an append fails half way, the file is only cut back if nothing but the beginning of that line was added.
  - A line without its end, from a process that was killed, does not take the next one with it.
- A session file called `..jsonl` or `...jsonl` has no directory. In upstream its directory is the folder of all sessions of the project, or the one above it, and deleting the session deletes that.
- A write never creates a session file that is missing: it is written anew from memory as a whole. Upstream opens it for appending first.
- The session of an agent that was deleted with the session above it (the file of that one is gone, and its directory was removed) stays deleted whatever comes next: an entry, a rewrite, a name. It goes on in memory, the user is told once, and a move or a new session is saved again. In omp this holds only while the file is open for appending; the first entry after opening or rewriting it makes the directory and a file without a header.
- Every other session is written again as a whole, with its directory, when that was removed, renamed, or went away with its disk. While the file is open, omp goes on in the removed one, and those entries are lost. When only the directory has another name, both go on in the open file until the next rewrite.
- When a session has moved to another disk and the removal of the old file is reported as failed, the copy is taken back only if the old file is seen to be there still. omp takes it back after every such failure, also when the old file is gone and the copy is the only one.
- The title is written over an existing title slot only, never over other bytes at the start of a file.
- A new `history.db`, with its `-wal` and `-shm`, is for the user only (0600). omp makes it with the permissions of the umask, and one that is there keeps its own.
- Deleting a session deletes its directory only if the path ends in `.jsonl`.
- `delete_saved_session` claims the session first, so one that another process has open stays with everything. omp deletes it.
- The owner of the daemon's socket is checked before the secret is sent to it.
- omb never starts the daemon and never asks it to upgrade. Without a daemon, claims hold among omb processes by a file lock of omb's own (`process_locks`); in omp they hold within one process only.
- A new claim looks for a daemon each time, also right after a look that found none. A claim that omp made without a daemon reaches a new daemon up to half a second later; if omb claims the session in between, omp is the one that is refused.
- Only `/dev/pts/*` and `/dev/tty*` count as a terminal for "the last session of this terminal".
- An exact id is not looked up when the sessions directory cannot be read: this is an error.
- When folders of older versions are taken over, a plain file that has the name of a folder is not deleted.
- The outputs of a session are copied before `fork` returns, not after.

## Upstream's tests

Two recordings carry most of the comparison. `fixtures/upstream_tests.txt` holds the 77 contexts that upstream builds in its own tests, and the port has to build the same or refuse. `fixtures/calls.txt` holds 518 calls on made-up input: names of folders and files, scans of files for the list, stored entries, continuations and contexts. `fixtures/compacted.txt` (`oracle/compacted.ts`) holds 45 made-up sessions that OpenAI, Anthropic or `snapcompact` compacted, each as 6 models of the catalogue and no model at all read it. `fixtures/views.txt`, with the `transcript-view.ts` of 19.9.1, holds 440 renderings of sessions as text, 384 entries read for checkpoints and rewinds, and the reports of the guard of the prompt cache. `upstream-written.jsonl` and `upstream-rewritten.jsonl` are a session as upstream leaves it, which the port reads and writes byte for byte.

These files are compared by the recordings only, not test by test:

| File | Recorded |
|---|---|
| `session-manager/build-context` | 41 contexts |
| `session/session-context` | 23 contexts |
| `compaction` | 11 contexts |
| `session-bare-custom-message`, `custom-message-exclude-from-context` | 1 context each |
| `session-persistence-cursor-records`, `-images`, `-reasoning-dedup` | the 28 stored entries touch the same code |
| `session/session-status`, `session-listing-model` | the 36 scans touch the same code |

These are ported by what they check:

| File | Tests | Ported | Not ported |
|---|---|---|---|
| `artifacts-integrity` | 3 | 2 | Windows |
| `artifacts-concurrency` | 2 | 1 | two processes that take their first number at once |
| `session-manager-branch-order` | 5 | 2 | the role of the last model change; caches that do not exist here |
| `session-bucket-isolation` | 5 | 3 | read errors other than missing rights |
| `session-loader-blob-dedup` | 4 | 2 | how often and how many at once are read |
| `session-manager-cwd-adoption` | 4 | 3 | |
| `session-manager/compaction-count` | 2 | 2 | |
| `session-manager/continue-relocation` | 4 | 1 | explicit session directories; the cases of an old breadcrumb and of a copy |
| `session-manager/tree-position` | 3 | 3 | |
| `session-manager/usage-statistics` | 7 | 4 | premium requests, orchestration, a leaf that is gone |
| `session/peek-session-init` | 4 | 3 | other storages. An entry without a time is not read as a setup |
| `session/session-loader-enotdir`, `session/session-loader-source-size`, `session/symlinked-cwd` | 3 | 3 | |
| `transcript-index` | 1 | 1 | |
| `session/conversation-tree-leaf-counts` | 1 | 1 | also 160 recorded trees (`fixtures/trees.txt`) |
| `session/session-index-quarantine-reopen` | 1 | 1 | |
| `session-manager-immediate-persist` | 10 | 6 | pauses inside a write; what happens to the children of a discarded entry |
| `session-manager-rename-title` | 2 | 2 | |
| `session-manager/create-empty-session-file` | 4 | 4 | |
| `session-manager/draft` | 3 | 3 | |
| `session-manager/file-operations` | 7 | 3 | old folders of temporary directories; rewrites that are asked for |
| `session-manager/labels` | 4 | 4 | |
| `agent-session-tree-landing` | 3 | 3 | they check `landing` and `turn_for_rewind`; the move itself is in `omb_ca_session` |
| `session-manager/migration` | 2 | 2 | |
| `session-manager/move-to` | 27 | 5 | writes during a move, which cannot happen here; pausing other processes. Merging two directories in full (607-743): one test has the case of a taken name |
| `session-manager/new-session-boundary` | 5 | 2 | other terminals and other projects |
| `session-manager-atomic-rewrite-race` | 19 | 6 | writes and groups of entries that overlap, which cannot happen here (12); a writer that races every retry |
| `session-manager/save-entry` | 1 | 1 | |
| `session-manager/session-id` | 3 | 2 | the form of new ids |
| `session-manager/session-on-disk` | 1 | 1 | |
| `session-manager/title-source-persistence` | 3 | 1 | files without a title slot; events |
| `session-manager/tree-traversal` | 8 | 4 | compaction in the tree, long paths, the title of a branch |
| `session-manager/workspace-directories` | 5 | 3 | clearing the list |
| `session-paths` | 13 | 3 | Windows, other storages, startup work in the background |
| `session-pins` | 6 | 4 | writers at the same time |
| `session-symlinked-transcripts` | 5 | 4 | a link to a folder beside it |
| `session/prefix-epoch-guard` | 11 | 7 | the rest needs the agent session; also 400 recorded sequences |
| `session/file-session-storage-delete` | 1 | 1 | |
| `session/off-branch-leaf-replay` | 1 | 1 | |
| `session/resume-follows-continuation` | 10 | 1 | 22 recorded calls cover the choice itself |
| `session/session-manager-fork` | 18 | 3 | cost resets and repairs, see above; copying lines byte for byte |
| `session/session-manager-shared-session-file` | 6 | 3 | |
| `session/session-manager-throw-if-missing` | 2 | 2 | |
| `session/switch-failure-keeps-lease` | 16 | 2 | the rest needs the agent session |

No test is ported from the other files of the slice. Most belong to the agent session, to the interface or to a part listed as missing.

Beyond them the tests make writing, renaming and opening fail and damage files and trees. `crash_tests.blood` kills a process before each step of a write and in the middle of it, lets two processes write one session without a common claim, and puts another writer into each of the moments named above. `OMB_TEST_CRASH_ROUNDS` sets how often the two processes meet (12 times by default). Not tested: what is left after a power failure. Like upstream, omb does not ask the disk to finish writing, except for the copy of a session on another disk, before the old file goes.

One test talks to upstream's real daemon (`oracle/daemon.ts`), but only if `OMB_TEST_DAEMON_DIR` names the directory of such a daemon. Run it after every change of the daemon's messages: the other daemon tests answer from a few lines of omb's own, which can share a mistake with the client.

Two processes without a daemon take turns on one claim 50 times each, and a claim is free again once its process was killed (`crash_tests`).
