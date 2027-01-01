# Parity with upstream `crates/vcs`

Compared with omp 19.9.1. Every public operation is ported, for git and for Jujutsu.

On macOS, staging honours `core.precomposeUnicode` for aliases of indexed files and directories. APFS rejects non-UTF-8 paths and cannot store composition aliases as distinct files. Windows branches are left out.

## API

| Upstream | Here |
|---|---|
| `omp_vcs::git::GitRepo`, `jj::JjWorkspace`, `Repo`, `detect` | the same names in `omb_vcs` |
| `GitRepo::clone`, `git::relative_prefix`, `CliOutput::into_checked` | `clone_repository`, `Repo.prefix_of`, internal |
| `TreeEntry` | `TreeListing` |
| `Error` | `VcsError`; `kind()` and `message()` answer the same texts |
| timeouts as `Duration`, paths as `Path` | milliseconds (`timeout_ms`), and `str` |
| `CancellationToken` | `Cancel`, from a `std.tasks.CancelToken` |
| gix and jj-lib handles | none; nothing outside the crate used them |

Paths of repositories are UTF-8 text. Names in an index or a tree may be any bytes: such entries are read, shown and kept, but cannot be staged or stashed.

## Needs `git` where upstream does not

- **Merging trees** (`cherry_pick`, `stash_try_pop`, `apply_patch` with `three_way`) goes through `git merge-tree`, from git 2.40. In rare cases one of git and gitoxide sees a conflict where the other merges: edits right beside each other, or a mode change beside a binary change. Renamed directories are not followed, as upstream.
- **Untracked and ignored files** for `clean`, `stash_push` and `worktree_add`.
- **Revisions** with `@{..}`, `:/text`, `^{/text}` or `^!`.
- There is no second way without the `git` program for `status_porcelain`, `ls_files` with `others`, and `log_commits`.

## Git: different on purpose

Upstream loses work in these cases, or fails.

- **`checkout`** refuses what it would lose: staged changes and changed modes, which upstream overwrites. It leaves alone an edited file that both commits have alike. A checkout cut short can be done again.
- **`reset` with `Hard`** works where a symlink is in the way.
- **`stash_push`** leaves submodules and files outside a sparse checkout alone.
- **`cherry_pick`** refuses when any untracked file is in the way, an ignored one too.
- **Patches** that touch a `.git` directory are refused, as git does.
- **`worktree_remove`** removes only what is registered at that path in this repository, with `force` too. It refuses the main worktree, directories inside a worktree, copied and moved worktrees, worktrees of other repositories, submodules and symbolic links, in git's words where git has any. Upstream deletes them, and with a copy also the registration of the original. git itself follows a link. A failed `worktree_add` cleans up after itself.
- **`clone_repository`** that fails leaves a target alone that held files before. Upstream deletes it.
- **Worktrees that are not cloned** give the reason as in 19.9.1: none when the disk cannot clone and nobody asked for it, so that every new worktree on such a disk does not come with a warning.
- **Pinned clones** are those of 19.9.x, ahead of the pin: upstream `c520410e` takes a full commit id only and compares HEAD with it, because `git checkout <id>` prefers a branch of that name. Here the files of the tip are not written first either.
- **What may be cloned** is narrower than upstream, which gives git any address and all variables:
  - Only `https`, `ssh` and `git@host:path` count, also after a redirect or an `insteadOf` of the user's settings. An address with a password, a token or a query is refused.
  - `GIT_*` variables from outside are left out, because a project can set them in the shell that starts omb. That includes harmless ones: what `GIT_SSH_COMMAND` or `GIT_SSL_CAINFO` said belongs in git's settings (`core.sshCommand`, `http.sslCAInfo`).
  - No hook runs, submodules stay empty, and LFS files stay pointers.
- **`detach_git_dir`** builds the new directory beside the old one and then swaps them.
- **Signing** a commit in another user's repository fails as in git. Upstream turns that check off.
- Every change of the index holds `index.lock` from the start.

Only here: **`CheckoutRules`** (`view.blood`) look at the files of a checkout whose `.git` somebody else could write. The settings, attributes and ignore rules are those of a trusted repository, read earlier, and the git directory of the look is a new one. No filter, hook or included file of the checkout itself counts.

Only here too: **`run_post_checkout`** does what upstream does in `packages/natives/native/vcs.js`, without `git hook run` where a file is the hook, and **`uncommitted`** with **`give_up`** stand for the `reset --hard` and `clean` of `worktree.cleanSource`. `give_up` removes only untracked files that it was given and that have not changed; it looks at each again right before. `git clean` also removes a file that an edited `.gitignore` left out until the reset took that edit back. **`unseen_work`** names what a clean status passes over: edits hidden by `--assume-unchanged` or `--skip-worktree`, and submodules with something in them. **`look_at_index`** answers a hash of what is staged and the entries of some paths. **`stage_exactly`** stages the named paths and nothing below them. Staging and unstaging take out what cannot be beside a path: the file `a` when `a/x` comes in, and the other way round, also where git 2.43 keeps both names and then cannot commit. The sides of a conflict stay, as with git. A patch for the index leaves conflicts in other files as they are. **`worktree_to_git_passively`** and `DiffOptions.passive` run no filter that only the repository names. `CommitOptions.like_git` runs the hooks as `git commit -m` without the marks of an agent's session, and `CommitOptions.cancel` ends them with all that they have started in their process group. **`take_branch`** fetches a branch from a copy on the same machine and runs no hook of either repository, and **`delete_branch_at`** deletes a branch only while it is at the commit that the caller has seen.

## Git: other differences

- `ident` writes `$Id: <id> $` and `working-tree-encoding` converts as git does. gitoxide leaves out a space, and writes UTF-16 files as UTF-8. An unknown encoding is an error.
- A filter process is started for each file instead of being kept.
- Diffs of the worktree do not write objects. A file that turned into a submodule shows as deleted and added; upstream fails.
- A diff of a commit against the worktree shows a file that only left the index as git does.
- A file staged with `add -N` comes back from a stash untracked.
- A binary patch holds the same data as git's, but zlib packs it into other bytes.
- `core.fileMode = false` keeps the mode in the index.
- Not looked at: `refs/replace`, `core.sharedRepository`, `diff.renames = copies` beyond renames, and `:(attr:)` in pathspecs.

## Jujutsu

The formats are those of jj-lib 0.47. Another kind of store or working copy is refused with its name.

- **Several operation heads.** Upstream merges them. Here every call fails, changes nothing, and says to run any `jj` command, which merges them. A leftover head that another one builds on is no obstacle.
- **A snapshot that meets another process** looks at the files again on top of what that one did, up to five times. Upstream leaves two heads.
- **Locks** are waited for up to two minutes; upstream waits forever.
- **No index.** jj's index is a cache that it makes again when an operation has none, so it is neither read nor written. Ancestry is found by walking commits from the newest back. For reading, a commit that claims to be more than a week older than its own parent can be missed. Where several merge bases or bookmarks are equally near, the last committed comes first; jj takes the order of its index.
- **Commits jj has not imported yet** are read as they are, without recording that.
- **Settings** come from the user's files only, as upstream. `debug.*` and the file watcher are ignored; a watcher's clock is kept.

## Known upstream behaviour, kept

- A filter with `required` but no command is ignored.
- jj leaves a new file larger than 1 MiB out of a snapshot and does not say so.
- A directory with a `.git` or `.jj` of its own is not part of a jj workspace. Files that were tracked below it count as deleted.

## Tests

All 167 upstream tests are ported, the three of `c520410e` about pinned clones, and the two of 19.9.1 about the reason for a worktree that is not cloned. `stage_all_does_not_add_nfd_duplicate_of_nfc_index_path` is “staging a decomposed name keeps the composed index spelling” in `mutate_tests.blood` on macOS.

The rest cover what upstream leaves to its libraries: the formats of index, objects, operation log and views, interrupted operations, repositories of other users, and conflicts.

- `fixtures/dates.txt` is from `gix-date` 0.18.1, `fixtures/xdiff.txt` from `gix-imara-diff` 0.3.4, and `fixtures/jj_text.txt` from jj-lib 0.47.1. `fixtures/jj_store.txt` has files that `jj` 0.47.1 wrote.
- Tests of reftables skip when `git` is older than 2.45. Two tests skip without `jj`, as upstream. Clone tests require a filesystem that supports cloning.
- Reads, diffs, staging, stashes, picks, checkouts and patches were compared with the Rust original on random git repositories. Only the differences above showed.
- 450 random jj repositories, with conflicts, merges, sparse patterns, several workspaces, and settings for merging, line ends and markers, gave the same answers as the Rust original. `jj` 0.47.1 then found the same commits, trees, conflicts and operations after a snapshot by either. Commits signed with an ssh key verify in `jj`.
