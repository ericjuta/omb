# omb_ca_commit

Commits of what one agent has changed, in a checkout that other agents and the user change too. It is behind the namespace `commit` of `eval`.

```blood
let d = create_draft(DraftSource { cwd, artifacts_dir, caller: "Main" })?   // chooses the lines of Main and of its agents
print(d.summary()?)
let _ = d.take(ChoiceTarget { path: .Some("CHANGELOG.md"), units: ["2a"] })?
let outcome = commit_draft(d, CommitWish { subject: "fix: a" }, .None, signal)?
```

A session provides `CommitDrafts.Of`, which keeps its drafts and takes the calls of the helper. `CommitDrafts.question` says what the user has to allow before a commit; whoever calls `act` has to ask. `look_at_changes` is what `/commit` gives the agent to begin with; it keeps no draft.

| File | Holds |
|---|---|
| `service.blood` | `CommitDrafts`: the drafts of a session, and the calls of the helper |
| `load.blood` | `create_draft`: what is changed against HEAD, and who has changed it |
| `choose.blood` | `take`, `drop`, `only` |
| `summary.blood` | what a draft says about itself |
| `apply.blood` | `commit_draft` |
| `attribution.blood` | the writes of a file put after each other, the author of each changed line, and what a commit of some of them holds |
| `regions.blood` | `LineTable`, which gives each line a number, and the changed places between two contents |
| `patch.blood` | a patch of one file as git takes it |

## Rules

- Nothing here writes to the files of the checkout, stages, resets or checks out. A commit is made in an index of its own in the git directory, which is removed afterwards. HEAD moves only if it is where the commit began. Then the committed lines go into the shared index; a file that somebody has staged differently keeps what he staged, and `index_notes` says so.
- `create_draft` stores the content of binary files, large ones, links and changed modes as objects of the repository, so that a commit has them as they were.
- Only what the journal of the session has is ever chosen by itself (`omb_ca_journal`). A line of which the author is in doubt is `.Review`.
- Lines are compared by their numbers, so all contents of one file must come from one `LineTable`. The names of authors that begin with `~` are nobody.

`fixtures/attribution.json` has made-up histories of files, `fixtures/drafts.json` stories in repositories, both with what upstream makes of them. `oracle/` records them again.
