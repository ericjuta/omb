# omb_git

Reads git's object files: loose objects, packs and their indexes, and the parsers for trees, commits and tags. `omb_vcs` is its only user, and everything that omb does with git is there.

The code is Blood's own library `pkg/git`, at 0.0.25 (`427981f4d5a5`), under its MIT licence (`LICENSE-blood`). Blood's version would do the same, but it depends on Blood's `pkg/diff`, which offers its functions to C under ten names. Blood compiles the tests of packages with such names apart from all others, one group for each different set of packages with C code. That was 29 groups in omb, one for each package that uses `omb_vcs`, and each group took the time to look at all that it shares with the others again.

| File | From | Left out |
|---|---|---|
| `object.blood`, `pack.blood` | the same names | nothing |
| `oid.blood` | the same name | `Error.Index` |
| `repo.blood` | the same name | finding and opening a repository, which `omb_vcs` does itself |
| `refs.blood` | the same name | all but `is_safe_ref_name` and `is_worktree_ref` |

`diff`, `index`, `rev` and `status` are left out altogether. The namespace is `omb_git` in place of `git`; besides that only the comments at the top of `repo.blood` and `refs.blood` are changed.

With a new Blood, compare the five files with its `pkg/git` and take over what was mended there. When `pkg/diff` no longer has names for C, or Blood no longer keeps such tests apart, use Blood's library again.
