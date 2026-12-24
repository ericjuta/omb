# omb_ca_vim parity

Upstream: `packages/coding-agent/src/ui/composer/vim.ts` and `vim-editor.ts`. The oracles ran with Bun 1.5.0.

| Upstream | Here |
|---|---|
| `VimState`, its commands, `visualRange` | `vim.blood` |
| graphemes, positions, `diffInsertSession` | `vim/graphemes.blood` |
| word motions | `vim/words.blood` |
| text objects, `%`, `{`, `}`, `f` | `vim/objects.blood` |
| `rowOf`, `columnOf`, `offsetAt` of `packages/tui`'s editor painter | `vim/screen.blood` |
| `VimEditor`: keys, sessions, buffer | `vim_editor.blood` |
| `VimEditor`: commands, Replace mode, clipboard | `vim_editor/commands.blood` |
| registers | `vim_editor/registers.blood` |
| `UndoHistory` | `undo_history.blood` |

## Differences

- **The host is a value.** `VimEditorHost`'s callbacks became `VimRequest`, `VimEffect`, `VimOptions` and the trait `VimDocument`. `README.md` explains them.
- **Half characters.** Upstream counts UTF-16 units and can stop inside an emoji: `x` then `P` on `😀` leaves the cursor between its two halves, and the next `x` leaves a broken character. Here the cursor stays on the character. The same goes for `j` onto the middle of an emoji in plain text, and for an Insert session that replaces one emoji by another with the same first half.
- **Repeats in one edit.** `3ofoo<Esc>` and `3.` insert their copies at once. The undo stack ends up as upstream's, older steps lost to its limit of 200 included.
- **One `u` after more than 200 copies.** `250ofoo<Esc>` then `u` takes back all of it, which is what upstream's comments promise. Upstream lets go of the session's first step too early, and `u` leaves some of the copies.
- **A digit with a combining mark**, such as the emoji `5️⃣`, is an unknown key. Upstream reads it as a count and shows `NaN`.
- **A text changed under a selection.** The anchor keeps its line and column, but never lies past the end of the new text.
- **`"+p` and an edit that leaves the text the same.** Upstream drops a waiting put when the document object changed; here only when the text did.

Graphemes come from `std.text.next_grapheme`, which `omb_utils` compares with `Intl.Segmenter`, and not from `omb_xutf`: that follows Unicode 17 and Bun 1.5 follows 18. Cells and character categories come from `omb_xutf`; characters newer than its categories, and emoji, are asked of `omb_js_regex`.

## Tests

- `fixtures/upstream_cases.jsonl` holds the 150 table rows of upstream's `test/ui/composer/vim.test.ts`, written by `oracle/cases.ts`. All run.
- `fixtures/random.jsonl` holds random keys on random texts, written by `oracle/record.ts`. After each step a hash covers the text, caret, atoms, mode, pending command, selection, all registers, clipboard writes and requests. A case ends where upstream would cut a character in half, or where its selection would start past the end of a line that changed.
- The other tests of that file are in `vim_tests.blood`, except these, which need the composer and belong to `ca_ui_composer`:

| Upstream test | Why |
|---|---|
| is off by default | without Vim there is no editor |
| drops back to insert mode on every toggle | the composer's switch |
| spends the first Escape dismissing the autocomplete popup | completion menu |
| moves the reopened completion menu, honors remapped j/k selector bindings | completion menu |
| draws each field's caret from its own mode | painting; the selection it draws is tested |
| turns a recalled prompt into a draft once replace mode overwrites it | prompt history |
| the five tests of prompts recalled with `k` and `j` | prompt history; that the editor asks for the steps is tested |
| keeps the live draft's attachments | attachments |

`hook-dialogs-vim.test.tsx` and `segments-vim.test.ts` test the dialogs and the status line, not this package.

To record again, use a checkout with its dependencies installed and the `pi-natives` addon in `packages/natives/native`, and `scripts/offline` with a home of its own, because upstream opens files under the home directory as it loads:

```sh
S=<scratch directory>
run() { scripts/offline ORACLE_SCRATCH=$S HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/h bun "$@"; }
run packages/ca_vim/oracle/cases.ts <checkout> > packages/ca_vim/fixtures/upstream_cases.jsonl
run packages/ca_vim/oracle/record.ts <checkout> 1 1500 > packages/ca_vim/fixtures/random.jsonl
run packages/ca_vim/oracle/record.ts <checkout> --show packages/ca_vim/fixtures/random.jsonl <case>
```
