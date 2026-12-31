# omb_ca_sessions

Session files: their entries, who may write them, where they are, and what the model reads of them. A user switches between omp and omb on the same files, so both write them alike and respect each other's claims.

## A session

```blood
let m = SessionManager.create(cwd)?                        // or .open(file)?, .continue_recent(cwd)?, .in_memory(cwd)?
let id = m.append_message(message)                          // in memory, and in the file from the first reply on
let context = m.build_session_context()?                    // what the model reads
for event in m.take_events() { .. }                         // entries, new names, failures, a new file
m.close()?
```

One task owns a manager. Every call is done when it returns, and nothing waits for another task.

The entries form a tree. `branch(id)` goes back, and the next entry starts a branch there. `entries_view()` has all entries in file order, `get_branch()` the active path.

There is no file before the first reply, so sessions nobody used leave none; `ensure_on_disk()` writes it at once. After that an entry is in the file when the call that added it returns.

### When writing fails

An append that fails does not fail the call: the entry stays in memory, `persistence_error()` tells why, a `PersistenceError` event is there once, and the next write saves everything again. `flush()?` tries that and fails if it does not work. Use `append_atomically` for entries that must be there together or not at all, and `append_custom_durably` for one that must be on disk before something else happens.

A file is replaced by writing a new one beside it and renaming it, so a crash leaves the old or the new content.

### When someone else writes

Before the first write the manager claims the session. When another live process has it, or the file holds something else by now, the manager goes on in a new file with a new id and leaves the old one alone; the event `PersistenceNotice` tells the user. The new header names the old session in `continuationOf`, so that resuming the old one finds the new one.

Entries that a program without a claim has added are taken into the tree beside the active path. What an append reported as saved is there after the process is killed; a power failure can still take the last lines.

A file that was removed is written again with all entries, and with its directory when that is gone too. Only the session of an agent can be deleted for good while it is open: when the file of the session above it is gone and that one's directory, in which the agent's file was, has been removed. The file then stays away and the manager keeps what follows in memory only. A `PersistenceError` event of the kind `Deleted` is there once, and `persistence_error()`, `flush()?` and `close()?` tell it from then on.

For a switch to another session: `take_session_claim()`, `set_session_file(file)?`, then `commit_session_claim(..)`, or `restore_state(..)` and `restore_session_claim(..)` when something failed.

## Services

| Service | What for | Layers |
|---|---|---|
| `SessionStorage` | the files | `SessionStorage.Files(profile)` |
| `HistoryLines` | the lines that a rendered session shows of calls and events | none here; `session-history-format` is not ported yet |
| `SessionLeases` | who may write a session | `SessionLeases.Daemon(DaemonTarget.current())` asks omp's daemon; `SessionLeases.Local` knows only this process |

A program for users provides `Daemon`. It never starts the daemon: while none runs, claims are kept here, and the next request gives them to a daemon that has started since. Call `SessionLeases.enroll()` now and then in a session that is idle, for the same reason.

Under these claims lies a lock that needs no daemon: every omb process locks a byte of `omb-leases.lock` in the daemon's directory for each claim, and the system drops it when the process ends. So two omb processes never hold one session, whether or not a daemon runs. omp does not know this lock; between omb and omp only the daemon decides. If the file cannot be opened, a warning goes to the log and the claim holds without it. Never delete the file while an omb runs.

`DaemonLink` is the connection itself, for other clients of the daemon: `DaemonLink.open(target, capability)`, then `request` (ends by a time limit or a signal), or `post` with `poll` and `take_answers`. Events wait until `take_events` is called, at most 1000 of them or 8 MB; it says how many older ones were dropped. A line that is no JSON or longer than 64 MB ends the connection with `DaemonError.Lost`. After that, call `close`. `into_tunnel` turns the connection into a stream of bytes.

`profile` is the agent's sessions directory, `omb_utils.get_sessions_dir(.None)`: omp's daemon tells agent directories apart by it.

## Finding sessions

- `list_sessions(dir)`, `list_all_sessions(root)`: newest first, with title, first prompt, last exchange and how it ended. They read the ends of the files.
- `resolve_resume_target(arg, cwd)`: what `--resume` opens for the start of an id. If the conversation went on in another file it gives that one, and `continuation` says so.
- `SessionManager.continue_recent(cwd)`: what `--continue` opens.
- `default_session_dir(cwd)` is the project's directory. The first look moves folders with older names.
- `list_recent_sessions(query)`, `list_recent_projects(limit, root)`: the newest ones only, without reading the rest.
- `m.conversation_tree()`: the branches of a session, where they part and what was said last in each.
- `m.session_tree()`: a copy of all entries as a tree, with their names, for a screen such as `/tree`.
- `m.landing(id)`: where a conversation ends that is to keep the entry `id`. After a call that is behind its results, so no call loses its answer.
- `m.turn_for_rewind(id)`: the text and pictures of a prompt that the user takes back, and the entry before it. Notes that belong to the prompt go with it.

`SessionIndexDb { path }` with `omb_utils.get_history_db_path(.None)` keeps titles, recaps and predictions in the database omp uses. It never fails; it logs. Call `record_titles` after a `NameChanged` event and `forget` after `drop_session`: the manager itself does not open the database.

`PromptHistoryDb { path }` with the same path keeps the prompts of all sessions, each once: `add` notes one, `newest(limit)` lists them. It leaves the conversion of a table from an old omp to omp.

`TranscriptIndexDb { path }` with `omb_utils.get_transcript_index_db_path(.None)` finds sessions by what was said in them. `sync(root)` brings it up to date; the first time takes minutes, so give it a task of its own.

## Beside a session

`<session>/` lies next to `<session>.jsonl`. `ArtifactManager` saves long outputs there as `local/<number>.log`; it never replaces a file. `save_draft` keeps what the user has typed. `fork`, `create_branched_session` and `move_to` take the directory along.

## Contexts

`build_branch_context(path, options)` makes messages of entries: for the model, or with `transcript` for the user. `SessionContextOptions.reader` says which model gets them: a history that OpenAI has sealed goes only to its provider, and another model gets the messages from before it (`SessionContext.passed_over`); an archive of `snapcompact` becomes pictures or text (`compacted.blood`). It fails with `UnreadableHistory` when the history was shortened in a way omb cannot read yet; show its message.

`render_transcript_messages(messages, options)` and `render_transcript_records(records, options)` write a session as text within a number of characters: the most detailed form that fits, or the tersest with its middle dropped.

`completed_rewind_from_entry` and `checkpoint_started_at` tell what an entry says of checkpoints. `PrefixEpochGuard` gets every request before it is sent and logs when its beginning changed for no reason, which makes the provider's cache useless.
