# omb_ca_vim

Vim editing over a text field, for the composer and the text boxes of dialogs. It knows no terminal and calls nothing of its owner.

- `VimEditor` takes keys and edits a `VimField`: a document, a caret and an undo history.
- `VimState` is the machine behind it. It takes one key and a look at the text, and answers with commands. Use it alone only to test motions.
- `UndoHistory` is the field's undo stack. The field uses it without Vim too.

Offsets are bytes on character boundaries, as in `omb_tui`.

## Using it

```blood
let field = omb_ca_vim.VimField.new(omb_ca_vim.PlainText { text: "" }, 0)
let vim = omb_ca_vim.VimEditor.new(omb_ca_vim.VimOptions { slash_commands: true })
vim.begin(mut field)

// A key press. `key` is an `omb_tui.KeyEvent`; do not pass releases.
let taken = vim.handle(mut field, key.id, key.text, { text => rows_of(text) })
while vim.take_request() is .Some(request) {
    act_on(request, mut field)
    vim.resume(mut field, { text => rows_of(text) })
}
for effect in vim.take_effects() { .. }
if !taken { edit_the_field(..) }
```

What the owner must do:

1. **Requests come first.** History steps, the history search and `:` change the field in the middle of a key. Answer each one, then call `resume`, also when there is nothing to do.
2. **Report the field's own edits.** After typing, a paste, a deletion or a caret move, call `edited` with the snapshot from before it. `.` and the undo steps of Insert mode depend on it. With `records_undo` the field pushes its own undo steps; otherwise `edited` does.
3. **Call `begin`** when Vim is turned on and for every new prompt.
4. **Write yanks to the clipboard.** Add a line break when `linewise` is set.
5. **Answer `ReadClipboard`** with `clipboard_read`, now or later. A `"+p` that came first is made then.

`rows` returns the wrapped rows for `gj` and `gk`; it is called only for those. Return `.None` for a field without a layout, and `gj` moves by lines.

## Documents with chips

A document implements `VimDocument`. `PlainText` is text alone. The composer's draft adds atoms: ranges that stand for an image or a paste and that no edit cuts. `atom_text_tests.blood` has a small one.

- `slice` makes what a register holds; `prepared` turns that into what is put, with new numbers for its chips; `place` puts it.
- `settle` runs once after a key that changed the document, and `restored` after undo or redo. Both may change labels and move the caret with them.
