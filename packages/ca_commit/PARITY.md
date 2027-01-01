# Parity of omb_ca_commit

Port of `commit/selective/` in `packages/coding-agent` of omp 19.9.1: `attribution.ts`, `patch.ts`, `draft.ts`, `apply.ts` and `prelude-definition.ts`. The journal is in `omb_ca_journal`; the preludes and the approval are in `omb_ca_eval`.

## Differs

| What | omp | omb |
|---|---|---|
| A path with blanks at its ends, or in quotes | loses them, and the file is left out | is taken as it is |
| After a commit, when what remains cannot be read | the call fails, though the commit stands | the answer says that it is committed, and why the rest is not known |
| "has no changes against HEAD" | names the directory with `~` | names it in full |
| Wrong arguments | the words of omptype | words of omb's own |

Ahead of the pin, from 19.9.x (`2db98d39`, `64d8eac6`, `9a0c6243`): when a cell has gone into another repository, a draft without an absolute `repo` is refused and names both. A bare `/` for `repo` is the session's directory, as in omp.

And from 19.9.1:

- `amend` without anything chosen changes only the message, and the answer says `message only, no changes added`. The user is asked for `git commit --amend -m .. --only`. It is refused while something awaits review, unless `allow_empty` says that this is meant.

  Stricter than omp:
  - Changes that nobody has recorded count too, also single lines, a mode, and what a formatter did to a file that the agent has just committed: omb does not record what commands write. The refusal names the files. omp counts them only without a journal.
  - What a `pre-commit` hook stages in a commit for which nothing was chosen goes into the shared index too. omp leaves the index as it was, and the next commit takes the hook's change out again. The answer names what the hook has changed; `message only` and `messageOnly` are there only when the files are the same.
- The writes that HEAD has already are not replayed, so a draft keeps its authors when older contents of the journal are gone. When git would store what a write left in another form than HEAD has it (an attribute that came later, CRLF that stays), all are replayed.
- After a choice or a commit the draft shows its summary alone, without what the last call said.

A commit whose question was asked needs that answer: see "What a call may do" in `omb_ca_eval`.

## As in omp, and worth knowing

A file that somebody has staged differently keeps its entry in the shared index. That entry does not have the lines that were committed, so `git diff --cached` shows them as taken out, and a plain `git commit` of the user would take them out. The answer of `commit()` warns of it, and omb tells the user too.

The journal has a hash of the content after each write, not of the change itself. When a line of the journal is lost and the next write replaced just the lines of the lost one, the replay goes on without a sign, and those lines count as the work of the next agent.

`/commit` (`slash-commands/builtin-commit.ts`) is in `omb_ca_cli`, with `look_at_changes` from here. Without any change it says so, where omp pays for a turn that finds that out.

## Missing

- `preview.ts`: `diff()` prints a long line that was edited in place as two lines, not as one with marks.
- What programs started by a cell write is unrecorded, and what those of `bash` write where omb does not watch them: `omb_ca_journal` says when.

## Tests

`drafts_tests.blood` plays 75 stories with the `git` of the machine and compares each answer with `fixtures/drafts.json`: summaries, hunks, patches, refusals, the outcome of commits, and what git then says about the tree, the index and the status. 45 of them are made up by dice: several agents and a user who also stages and commits. `attribution_tests.blood` compares 1200 made-up histories: the steps, the author of each line and what it replaced, the hunks, the status with its reason, and the content of two choices; and 192 patches.

`amend_tests.blood` has what `commit-selective-flow.test.ts` has got in 19.9.1: amending the message alone, also beside work that others have staged or changed, and the two tests about line ends. Changes that nobody has recorded, and a hook that stages something, are omb's own. It also has commits that fail halfway, at a hook or because another git holds the shared index: HEAD, the index, the files and the git directory are then as before. The refusals after a conflict and during a merge in a linked worktree are there too.

Of upstream's tests these are missing here:

| Tests | Why |
|---|---|
| `commit-selective-preview` | there is no `preview.ts` yet |
| `commit-selective-shell` | what commands write is not recorded: `omb_ca_journal` |
| `commit-selective-flow`: hooks in a sparse checkout, a lock that is let go in time | not played as a story; the first is a test of `omb_vcs`, the second is that of its index lock |
| `commit-selective-flow`: `core.fileMode` and `core.symlinks` on Windows | the same settings are among the stories on this system |

That a checkout shared with Jujutsu is refused has a test of its own.
