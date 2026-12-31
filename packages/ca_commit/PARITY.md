# Parity of omb_ca_commit

Port of `commit/selective/` in `packages/coding-agent`: `attribution.ts`, `patch.ts`, `draft.ts`, `apply.ts` and `prelude-definition.ts`. The journal is in `omb_ca_journal`; the preludes and the approval are in `omb_ca_eval`.

## Differs

| What | omp | omb |
|---|---|---|
| A path with blanks at its ends, or in quotes | loses them, and the file is left out | is taken as it is |
| After a commit, when what remains cannot be read | the call fails, though the commit stands | the answer says that it is committed, and why the rest is not known |
| "has no changes against HEAD" | names the directory with `~` | names it in full |
| Wrong arguments | the words of omptype | words of omb's own |

Ahead of the pin, from 19.9.x (`2db98d39`, `64d8eac6`, `9a0c6243`): when a cell has gone into another repository, a draft without an absolute `repo` is refused and names both. A bare `/` for `repo` is the session's directory, as in omp.

A commit whose question was asked needs that answer: see "What a call may do" in `omb_ca_eval`.

## As in omp, and worth knowing

A file that somebody has staged differently keeps its entry in the shared index. That entry does not have the lines that were committed, so `git diff --cached` shows them as taken out, and a plain `git commit` of the user would take them out. The answer of `commit()` warns of it, and omb tells the user too.

The journal has a hash of the content after each write, not of the change itself. When a line of the journal is lost and the next write replaced just the lines of the lost one, the replay goes on without a sign, and those lines count as the work of the next agent.

`/commit` (`slash-commands/builtin-commit.ts`) is in `omb_ca_cli`, with `look_at_changes` from here. Without any change it says so, where omp pays for a turn that finds that out.

## Missing

- `preview.ts`: `diff()` prints a long line that was edited in place as two lines, not as one with marks.
- What `bash` and programs started by a cell write is unrecorded: `omb_ca_journal` says why.

## Tests

`drafts_tests.blood` plays 75 stories with the `git` of the machine and compares each answer with `fixtures/drafts.json`: summaries, hunks, patches, refusals, the outcome of commits, and what git then says about the tree, the index and the status. 45 of them are made up by dice: several agents and a user who also stages and commits. `attribution_tests.blood` compares 1200 made-up histories: the steps, the author of each line and what it replaced, the hunks, the status with its reason, and the content of two choices; and 192 patches.

Of `commit-selective-flow.test.ts` these are not among the stories: a shared index that somebody has locked, sparse checkouts and linked worktrees. That a checkout shared with Jujutsu is refused has a test of its own.
