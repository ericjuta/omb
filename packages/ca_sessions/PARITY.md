# omb_ca_sessions parity

Slice A1 of upstream `packages/coding-agent` at 19.8.11: `src/session` without the agent session itself. This is the part that print mode needs, with the claims that let omp and omb use the same files.

## Missing

What this version cannot read is refused with an error that says so. It is never dropped silently.

| Upstream | What happens here |
|---|---|
| Model context of a session compacted by `snapcompact`, by `shake`, or by the provider (OpenAI, Anthropic) | `UnreadableHistory`. The session can still be listed, opened, shown and appended to; what is shown lacks the archive (`blocks`, `images`, `providerPayload`) |
| Context windows (`context-rollover`) in the model context | `UnreadableHistory` |
| Moving a project while other processes hold its sessions (`project-move`) | omb does not pause for it, so omp's daemon refuses `omp mv` while omb has a session there |
| `history.db`: indexed titles, recaps, prediction | the list reads the files |
| The cache of the list, and its two passes | each list reads the beginning and end of every file |
| `listRecentSessions`, `listRecentProjects`, the tree of related sessions | not there |
| Sessions of the other worktrees of a repository | not listed; needs worktrees in `omb_ca_util` |
| `forkFrom` with `resetInheritedCost` and with the repair of an interrupted turn | not there; only `/tan` uses them |
| `getDiagnosticTranscript`, copying to a guest of `/collab` | not there |
| Transfer archives (`session-transfer`) | not there |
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

## Behaves differently

- A write never creates a session file that is missing: it is written anew from memory as a whole. Upstream opens it for appending first.
- The title is written over an existing title slot only, never over other bytes at the start of a file.
- Deleting a session deletes its directory only if the path ends in `.jsonl`.
- The owner of the daemon's socket is checked before the secret is sent to it.
- omb never starts the daemon and never asks it to upgrade. Without a daemon, claims hold within this process only, as in omp.
- Only `/dev/pts/*` and `/dev/tty*` count as a terminal for "the last session of this terminal".
- An exact id is not looked up when the sessions directory cannot be read: this is an error.
- When folders of older versions are taken over, a plain file that has the name of a folder is not deleted.
- The outputs of a session are copied before `fork` returns, not after.

## Upstream's tests

Two recordings carry most of the comparison. `fixtures/upstream_tests.txt` holds the 77 contexts that upstream builds in its own tests, and the port has to build the same or refuse. `fixtures/calls.txt` holds 518 calls on made-up input: names of folders and files, scans of files for the list, stored entries, continuations and contexts. `upstream-written.jsonl` and `upstream-rewritten.jsonl` are a session as upstream leaves it, which the port reads and writes byte for byte.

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
| `artifacts-concurrency` | 2 | 1 | two processes that take their first number at once |
| `session-manager-branch-order` | 5 | 2 | the role of the last model change; caches that do not exist here |
| `session-manager-immediate-persist` | 10 | 6 | pauses inside a write; what happens to the children of a discarded entry |
| `session-manager-rename-title` | 2 | 2 | |
| `session-manager/create-empty-session-file` | 4 | 4 | |
| `session-manager/draft` | 3 | 3 | |
| `session-manager/file-operations` | 7 | 3 | old folders of temporary directories; rewrites that are asked for |
| `session-manager/labels` | 4 | 1 | clearing a label, labels in the tree, a label on nothing |
| `session-manager/migration` | 2 | 2 | |
| `session-manager/move-to` | 27 | 3 | moves across devices and during a write; pausing other processes |
| `session-manager/new-session-boundary` | 5 | 2 | other terminals and other projects |
| `session-manager/save-entry` | 1 | 1 | |
| `session-manager/session-id` | 3 | 2 | the form of new ids |
| `session-manager/session-on-disk` | 1 | 1 | |
| `session-manager/title-source-persistence` | 3 | 1 | files without a title slot; events |
| `session-manager/tree-traversal` | 8 | 4 | compaction in the tree, long paths, the title of a branch |
| `session-manager/workspace-directories` | 5 | 3 | clearing the list |
| `session-paths` | 13 | 3 | Windows, other storages, startup work in the background |
| `session-pins` | 6 | 4 | writers at the same time |
| `session-symlinked-transcripts` | 5 | 3 | linked folders |
| `session/file-session-storage-delete` | 1 | 1 | |
| `session/off-branch-leaf-replay` | 1 | 1 | |
| `session/resume-follows-continuation` | 10 | 1 | 22 recorded calls cover the choice itself |
| `session/session-manager-fork` | 18 | 3 | cost resets and repairs, see above; copying lines byte for byte |
| `session/session-manager-shared-session-file` | 6 | 3 | |
| `session/session-manager-throw-if-missing` | 2 | 2 | |
| `session/switch-failure-keeps-lease` | 16 | 2 | the rest needs the agent session |

No test is ported from the other files of the slice. Most belong to the agent session, to the interface or to a part listed as missing. Some do test what is here and are still to come: `artifacts-integrity`, `session-bucket-isolation`, `session-loader-blob-dedup`, `session-manager-cwd-adoption`, `session-manager/compaction-count`, `/continue-relocation`, `/tree-position`, `/usage-statistics`, `session/peek-session-init`, `/session-loader-*`, `/symlinked-cwd`.

Beyond them the tests make writing, renaming and opening fail, damage files and trees, and talk to upstream's real daemon (`oracle/daemon.ts`). That last test does so only if `OMB_TEST_DAEMON_DIR` names the directory of such a daemon.
