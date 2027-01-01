# omb_ca_tree_view

The screens of `/tree`, `/rewind` (also `/branch`) and `/copy`. They draw rows and take keys; they change nothing.
What the user wants comes back as a `TreeWish`, and the program does it.

```blood
let tree = manager.session_tree()
let view = TreeView.new(tree, .Default, asks_summary, home, theme, TreeKeys {})
let rows = view.rows(width, height, theme)
match view.key(event, height) {
    .Taken => {},                                   // draw again
    .Closed => {},                                  // close the screen
    .Wish(.Go { id, summary }) => {},               // go back to `id`
    .Wish(.Label { id, label }) => {},              // write the name into the session
}
```

`RewindView.new(tree, asks_summary, home, start)` works the same way. So does `CopyView.new(tree, home)`, whose `CopyDid` carries the text for the
clipboard, or a link that the user wants to open.

- `is_empty()` says that there is nothing to choose. Say so instead of opening the screen.
- `asks_summary` puts the question "Summarize branch?" before `Go`. It is omp's setting `branchSummary.enabled`.
- `rows` gives at most `height` rows of at most `width` columns, at any size.
- Enter counts only when it was pressed: not held, and not pasted.
- Text from the session has its escape codes removed.

To carry out `Go`, use `SessionDoor.rewind` of `omb_ca_session`. Without a running session, call `turn_for_rewind(id)` of
`omb_ca_sessions` first: a prompt of the user is taken back, and the conversation goes to the `parent` it gives. For
any other entry go to `landing(id)`. Never go to `id` itself: a call would lose its results.

Going back moves the end of the conversation. The files in the working directory stay as they are, as in omp.

| File | Holds |
|---|---|
| `tree_view.blood`, `tree_look.blood` | `/tree`: rows, search, filter modes, folding, names; how it looks |
| `rewind_view.blood` | `/rewind`: prompts and answers, branches beside each other, the filter |
| `copy_view.blood` | `/copy`: turns and their parts |
| `turn_filter.blood` | the filter of `/rewind` and `/copy`, and where the marker goes |
| `written_parts.blood` | code, quotes, tables and links in a text |
| `entry_text.blood` | an entry as one row, and what a search finds in it |
| `fork_graph.blood` | the lines on the left of the tree |
| `choice.blood`, `line_edit.blood` | the question about a summary; a field of one line |

`fixtures/tree.txt` holds 160 random sessions with 14 keys each, recorded from upstream with
`scripts/offline` and `oracle/tree.ts`.
