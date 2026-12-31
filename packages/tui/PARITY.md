# omb_tui parity

Upstream: `packages/tui` of oh-my-pi at 6259f67. Upstream tests ran with Bun 1.5.0.

## Here

- The tree, its events and focus; every kind of the protocol, with its look and its keys.
- Themes, symbols and key names; text width, cutting, wrapping, sanitizing, links and shimmer.
- Markdown, LaTeX, diffs, highlighting, Mermaid.
- The renderer for plain terminals: history, the dock, the layer, and the fullscreen document with scrolling, search, selection and scrollbar.
- The terminal of the process: raw mode, input, the questions to the terminal, frames, pictures (kitty, SIXEL, iTerm2), notifications, tmux, Zellij, screen, Herdr and cmux.
- The Tern Surface Protocol.
- `Screen` and the test harness.

## Compared with upstream

Fixtures made by upstream's own code, compared byte for byte. The committed files are samples; the larger sets they are from were run once: 8,040 inputs, 5,979 environments, 2,080 frame sessions, 400 sessions with long histories, 900 dialogs, 4,584 texts, 6,677 documents, 59,449 trees of all kinds and 38,465 controls with inputs.

| Fixture | Holds |
|---|---|
| `markdown.jsonl` | Documents of upstream's tests and more, in three themes, with the rows |
| `looks.jsonl` | Random trees of every kind with random props, painted: rows, caret and mouse targets; and controls that get random keys, pastes and clicks: events and rows after them |
| `text.jsonl` | Random diffs and styled texts: rows, hunks and spans |
| `input.jsonl` | Terminal input cut at random places, with pauses, and the events |
| `caps.jsonl` | Random environments, and what they say about the terminal |
| `dialog.jsonl` | Sessions with random answers of the terminal: bytes, capabilities and events |
| `writer.jsonl` | Random frames, histories and resizes: bytes |
| `fill.jsonl` | Long histories written in pieces, with frames, marks and resizes between them, and how long the terminal takes: bytes, long ones as a hash |

The operations sent to Tern are checked against the expectations of upstream's `test/native`, and 150 random changes against a new description.

## Missing

- The debug server (`src/debug`).
- The sampler that names the code behind a slow turn. JavaScriptCore's profiler has no counterpart. `Screen.take_block` still gives the length of the turn.
- Windows, WSL, ConPTY, Windows Terminal and macOS branches: omb runs on Linux.
- Adoption of a surface after a stop (`o` with `adopt`, `x` with `keep`). No caller upstream uses it.

## Different

- An answer of the terminal that comes in the same read as the one before it, and before we asked for it, is a key here (2 of the 900 dialogs). Upstream takes it as the answer.
- A row never gets wider than its room, and a picker not higher than its height (4 of the 59,449 trees). Upstream's numbered code and pickers do in very small rooms. The settings window is not drawn below 12 columns.
- An `editor` with `maxLines` keeps the rows it shows when the first key arrives (11 of the 38,465 controls). Upstream begins at the first row again.
- `diff` with an empty `lang` takes the language from the path. Upstream then colors nothing.
- A click on a tab of the settings during a search sends the action `jump` with the page. Upstream sends `select` from the key `tabs`.
- JSX and signals are replaced by a view function over plain state. `README.md` explains it. `derivedNode`, `Flow` and the reactive library have no counterpart.
- Offsets of edits and carets are bytes, not UTF-16 units. Messages to and from Tern still have UTF-16 units.
- Kinds and roles get their painters from one `Looks` layer instead of registrations.
- The space between blocks is a property of the block (`At.spacing`) instead of a callback.
- A double click divides Chinese and Japanese text into single characters, where upstream uses ICU's dictionary.
- A field can be clicked, and the caret goes to the character under the pointer, also with a prompt or when the text is scrolled. Upstream has code for it, but nothing there takes the click.
- LaTeX nested deeper than 60, Markdown directives deeper than 60 are shown as text, and of blocks deeper than 100 the first line. Upstream overflows its stack.
- CSS color functions such as `rgb()` in SVG and themes are not read, only names and hex.
- Pictures are converted to PNG or SIXEL while painting. A converted picture is sent as data, not as a file.
- `register_blob` takes the path of a picture's file. It is looked for when the picture is first shown, not before each use.
- A crash restores the terminal with a fixed sequence that covers every mode, because the handler cannot look at the program's state.
- A lost terminal is reported as `Input.Lost` and in `Screen.lost`. Upstream sends itself SIGHUP.
- What our own looks paint goes to Tern as `ansi`, with colors only: no links, no other escapes. Upstream sends `rows`, which Tern marks with the word "fallback".
- `Screen.is_shown` is true on Tern only when it has acknowledged the last frame, refused nothing in it, and some window shows the pane. Upstream has no such question. An operation that Tern refuses makes omb describe everything again, at most once a minute; upstream ignores it.
- Markdown goes to Tern without anything that Tern would load or run by itself. Upstream sends it as it is, and Tern then fetches a picture in an answer from the web without a click. An invisible character (U+2060) breaks pictures, HTML with attributes that may load something, and links with other schemes than `http`, `https`, `mailto` and `file`; blocks that Tern draws (`svg`, `mermaid`, `html`) lose their language; `run` is always `false`. A copy of such a place has that character in it, also of code in the middle of a paragraph or a list.
- `Ui.markdown` gives Tern the code blocks between paragraphs as `code` nodes, whole and unchanged. A Mermaid diagram is its source there.
- `Ui.is_native`, `supports` and `has` tell a view who draws. Upstream asks the host.
- `Screen.watch` and `Screen.take_frames` give the frames that the terminal has shown, for a recording. Tern draws from the tree, so there are none then.
- With `spinner_interval: 0` a spinner asks for no timer. What counts seconds then draws twice a second. What the user types is drawn at 30 frames a second at least, however low `frame_interval` puts the rate.
- Style sheets for Tern belong to the `Screen` (`set_stylesheet`), not to the process.
- Who draws is chosen after the terminal has answered the greeting, or has had a second for it. So Tern draws also behind `ssh` and in its tmux, where nothing names it, and again after an editor. Upstream looks at the name first.
- Rows that Tern dropped while a full sheet of ours covered the conversation are described again when the sheet closes. A settled block that moves is settled again. One that was drawn before Tern had answered the greeting is told to be settled with the first change after the answer; upstream never tells it. A wish to scroll survives a node that is made anew.
- The focus on Tern changes only through the view. A click that a modal sheet covers is dropped before it reaches a component, as upstream does.

## Licenses

`driver/glyphs_data.blood` holds outlines from JetBrains Mono with Nerd Fonts icons: `LICENSE-JetBrainsMono-OFL` and `LICENSE-NerdFonts`.
