# omb_vcs

Git and Jujutsu for the coding agent: finding a repository, reading it, and changing it. It is a port of omp's `crates/vcs`.

Git repositories are read and written directly. The `git` program does what is listed under [When `git` runs](#when-git-runs). Jujutsu workspaces never need the `jj` program.

## Use it

```blood
// package.blood
ffi: Ffi {}
deps: [Dep { name: "omb_vcs", caps: [.Env, .Fs, .Clock, .Process, .Random], allow_ffi: true }]
```

The package that provides the layers also needs `omb_iso` and `omb_vfs` with `allow_ffi: true`.

```blood
fn summary(dir: str) -> str needs { omb_vcs.Vcs, std.sys.Clock } fails { omb_vcs.VcsError } {
    let found = omb_vcs.detect(dir)?
    let .Some(repo) = found else { return "no repository" }
    let s = repo.status_summary()?
    "${repo.label()? ?? "detached"}: ${s.staged} staged, ${s.unstaged} changed, ${s.untracked} new"
}

pub fn main() needs { std.sys.Host } fails { omb_vcs.VcsError } {
    provide { omb_vcs.Machine, std.tasks.PoolTasks } { std.sys.println(summary(".")?) }
}
```

Functions that read or change a repository declare `needs { omb_vcs.Vcs }`, some also `std.sys.Clock`. Discovery needs only `omb_vfs.Host`. Programs and tests provide `std.sys.Host`, `omb_vcs.Machine` and a `std.tasks` layer.

## Which type to use

| You have | Use |
|---|---|
| any directory | `detect(dir)`, or `detect_for_display(dir)` for a status line. Both answer an `Option<Repo>` |
| a directory that must be git | `GitRepo.require(dir)`, or `GitRepo.discover(dir)` |
| a directory that must be jj | `JjWorkspace.require(dir)`, or `JjWorkspace.discover(dir)` |

The repository with the deeper root wins. Where git and jj share a root, `detect` answers git, so that automation may use git on it, and `detect_for_display` answers jj. `is_pure_jj(dir)` says that nothing may run git there.

`Repo` offers what both can do: `label`, `head_id`, `status_summary`, `status_porcelain`, `diff_text`, `changed_files`, `numstat`, `uncommitted_diff`, `log_subjects`, `log_onelines`, `commit_details`, `ls_files` and `watch_target`. Ask `supports(feature)` before a staged diff or one of revisions; `as_git` and `as_jj` give the full handle.

## GitRepo

| Area | Calls |
|---|---|
| Place | `root`, `primary_root`, `info`, `linked_worktree`, `prefix_of`, `submodule_paths`, `lfs_media_dir` |
| Refs | `head`, `head_sha`, `current_branch`, `default_branch`, `resolve_ref`, `list_branches`, `list_refs`, `tags_at`, `create_branch`, `delete_branch`, `delete_branch_at`, `take_branch`, `checkout_new_branch`, `record_ref` |
| History | `log_subjects`, `log_onelines`, `log_commits`, `commit_details`, `merge_base`, `rev_list_range`, `rev_list_touching` |
| Trees | `ls_files`, `ls_tree`, `read_tree_dir`, `read_tree_blob`, `tree_entry_info`, `show_blob`, `write_blob`, `read_tree`, `write_tree` |
| Diffs | `diff_text`, `changed_files`, `numstat`, `has_diff`, `diff_tree`, `diff_blobs`, `diff_no_index`, `show_commit` |
| Status | `status_porcelain`, `status_summary`, `is_dirty`, `operation_kind`, `checked_out`; `uncommitted` compares two checkouts, and `give_up` takes one back to its commit |
| Staging | `stage_files`, `stage_exactly`, `unstage`, `look_at_index`, `stage_hunks`, `apply_patch` |
| Commits | `commit_create`, `commit_reconciled`, `commit_tree`, `cherry_pick` |
| Worktree | `checkout`, `reset`, `restore`, `clean`, `stash_push`, `stash_try_pop`, `worktree_add`, `run_post_checkout`, `worktree_remove`, `worktrees`, `worktree_prune` |
| Settings | `config_get`, `config_has_local`, `config_set`, `remote_list`, `remote_url`, `remote_add` |
| Network | `fetch`, `push`; `clone_repository` makes a new one |

`blood show omb_vcs.GitRepo.<name>` prints a signature with its doc comment.

### Clones

`clone_repository(url, dir, CloneOptions { ref_name, sha }, cancel)` is for repositories that nobody has looked at yet, such as plugins.

- Addresses: `https://`, `ssh://` and `git@host:path`, without a password, a token or a query. `local_for_tests` also allows repositories of this machine; only tests set it.
- `sha` is a full commit id of 40 digits, or 64 in a SHA-256 repository. The clone fails unless HEAD is that commit, whatever branches and tags the server has.
- Submodules stay empty, and files of Git LFS stay pointers. No hook runs, the user's own included.
- git gets no `GIT_*` variable from outside. The user's settings files, credential helper and ssh agent work as usual.
- A failed clone leaves nothing behind.

## JjWorkspace

Each call loads the repository anew. `diff_text` and `changed_files` take a `snapshot` flag, and `numstat` always takes a snapshot: it puts the files on disk into the working-copy commit first, as every `jj` command does. The other calls answer what was recorded last.

A snapshot writes commits, a view and an operation that `jj` 0.47 reads as its own; `jj undo` takes it back. It takes the locks `jj` takes.

## Errors

Every call fails with `VcsError`. `e.kind()` is the name TypeScript matches on, `e.message()` the text for people.

| Kind | What to do |
|---|---|
| `NotARepository`, `RefNotFound`, `ObjectNotFound` | The name is wrong, or nothing is there |
| `HeadMoved` | Someone else committed. Read HEAD again and decide anew |
| `EmptyCherryPick` | Skip the commit and go on |
| `Conflict { paths }`, `PatchFailed` | Nothing was changed; resolve and try again |
| `OutputTooLarge` | Raise the limit, or ask for less. Nothing was cut short |
| `Unsupported` | jj has no such operation |
| `Cli`, `CliTimeout` | `git` failed, or ran past its deadline |
| `Backend`, `Io` | Show the message |

Two messages about jj say what the user must do: run any `jj` command when the operation log has several heads, and `jj workspace update-stale` when the working copy is stale.

## When `git` runs

- For the network, commit signing, hooks and filters.
- For status and lists of untracked files, whose resource failures must stay outside this process.
- On repositories with reftables, for refs.
- For merging trees (`cherry_pick`, `stash_try_pop`, `apply_patch` with `three_way`): git 2.40 or later.
- For the rarer forms of revisions, such as `HEAD@{1}` and `:/text`.

It runs without prompts, editors or pagers, and with a deadline. In a repository of another user, reads allow just that directory and pin the settings that name programs; writes fail with git's own message.

## Tests

`scripts/pkg test vcs`. All repositories are made below `TMPDIR`, with no configuration but their own.

The tests of reftables skip when `git` is older than 2.45, and two that compare with `jj` skip when it is not installed. Put a newer `git` and a `jj` 0.47 on `PATH` to run them.
