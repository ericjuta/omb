# omb_ca_git_view

The screen of `/git`: the changed files, their changes, and the message of a commit. It has two halves that know nothing of each other's work:

- `GitView` draws and takes keys and clicks. It touches no file. What the user wants comes back as a `GitWish`.
- `look_at`, `load_file`, `published_in` and `do_deed` work on the repository, through `omb_vcs`.

```blood
let view = GitView.new(look_at(cwd, "", signal)?)
match view.key(event, height) {                                   // or `hear(what)` for a click in Tern
    .Taken => {},                                                 // draw again: `rows(width, height, theme)`, in Tern `tell(on, ui)`
    .Closed => {},                                                // keep `view.draft()` for `set_draft` of the next one
    .Wish(.Read(file)) => view.take(.File(load_file(cwd, file, "")?)),
    .Wish(.Look) => view.take(.Picture(look_at(cwd, "", signal)?)),
    .Wish(.AskPublished(head)) => view.take(.Published { head, branches: published_in(cwd, head)? }),
    .Wish(.Stop) => {},                                           // fire the `signal` of the commit that is under way
    .Wish(.Do(deed)) => view.take(.End { text: do_deed(cwd, deed, signal)?, failed: false }),
}
```

- `take` may answer with another wish. After every `Do`, also a failed one, give it a new picture.
- When a file cannot be read, give it `.File(LoadedFile.unreadable(..))`, and for anything else `.Trouble`; `.End` means that a deed is over.
- A `GitDeed` carries what the user has seen. `do_deed` looks again first and refuses when that has changed.
- What cannot be brought back, and an amended commit that a server already has, is asked about in the view before the wish is made.
- `do_deed` with `Commit` runs the hooks of the repository, which may take minutes or hang: call it in a task of its own, with a `signal` that
  `Stop` and the end of the program fire. Nothing is committed then. The other deeds need none.
- A look runs no program that only the repository names, such as a filter in its `.git/config`. A file under such a filter is shown as it is on the disk
  and can only be staged whole, which does run the filter, as `git add` does.
- `outside_stamp` is cheap. Call it every few seconds and look again when it answers something else.

Both sides of a file are kept as git stores them: with the line ends and filters of the repository applied. A chosen line is staged by putting the
wanted text together (`Document.with_only`) and making a patch from it (`omb_ca_commit.text_patch`), so the index gets exactly what `git add -p`
would put there. `repo_tests.blood` compares the two.

| File | Holds |
|---|---|
| `state.blood` | the repository at one moment, a file with both sides, wishes and news |
| `document.blood` | lines, changes, and the text when some of them are taken |
| `repo.blood` | looks and acts |
| `view.blood` | where the user is, what he has chosen, and the keys |
| `look.blood` | the rows of a terminal |
| `tern.blood` | the page of Tern, and clicks on it |
