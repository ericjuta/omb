# Parity with upstream

Sources: `ui/apps/git/*` and `cli/git-tui/{state.ts,model/*}`.

Same as upstream: the lists of conflicts, unstaged and staged files, by path or by folder; the four views, their keys `1` to `4` and `v`; wrapping; moving by file
and by change; staging and unstaging a file, a change, chosen lines or everything; throwing changes away; the message with summary and description;
committing, "Stage all & commit" and amending; the last commit when nothing is changed, and `/git <commit>` for another one.

Different on purpose:

- What throws work away is confirmed with `y`. In upstream the same key a second time does it, so a key that is held or pressed twice can. A file that git
  does not know is said to be gone for good.
- An act is refused when the file, the index or the last commit is no longer what was on the screen, and the screen shows what is there now. "Stage all"
  looks at every file of the list again for that. A deleted file that is there again is not overwritten.
- When somebody else commits while Amend is on, Amend goes off and the message stays.
- "Stage all & commit" names the files that are new to git, up to eight, before it does anything.
- What somebody stages between the key and the commit is not amended: the screen says that something has changed, and the key works again.
- Esc and Ctrl+C stop a commit whose hooks take too long, and so does the end of omb. The programs that a hook has started end too. Nothing is committed then. The screen closes the next time.
- Looking runs no filter that only the repository names (`filter.*.clean` in its `.git/config`). The file is shown as it is on the disk and is staged whole.
- A single file is staged by exactly its name. When `a` became a folder, staging the deleted `a` does not stage what is in the folder.
- Staging a file that still has the marks of a conflict asks, and so does amending a commit that a remote branch has.
- Nothing is committed while a merge, a rebase or a cherry-pick is under way: `omb_vcs` would write a commit without the other parent. The screen says
  so and names the shell.
- Links, renamed, deleted, new and submodule files are staged whole, and so are files that are no text in UTF-8 or larger than 4 MB. `git add -p` asks about a
  change of the mode as a part of its own; here it goes with the whole file, and lines are staged with the mode that the index has.
- The message is one field. Its first line is the summary.
- Above 5,120 added and removed lines the changes of a file are found quickly and not in the fewest lines, as in upstream.
- A terminal has no view with both sides beside each other: `Split` shows the changes inline there. Tern has it.
- In a terminal lines are chosen with Space or Shift and an arrow. In Tern each change has a button that turns its lines into a list to tick.
- The repository is looked at again when `HEAD`, the index, the top folder or a listed file changes. A new file in another folder shows up with `r`.

Missing:

- Staging by a model ("AI stage") and a message written by a model. Both are requests that `/commit` makes with the agent.
- Pictures beside each other, a view without changes of formatting alone, pictures of authors, the mouse in a terminal.
- Jujutsu workspaces, and `omb git` as a program of its own.
- Submodules can be staged but not looked into.
- The hook `post-rewrite`, which git runs after an amended commit.
