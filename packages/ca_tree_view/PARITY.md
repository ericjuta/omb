# Parity with upstream

Sources: `ui/overlays/pickers/tree-selector.tsx`, `rewind-selector.tsx` and `copy-selector.tsx`.

Same as upstream, checked against its recording: the rows of `/tree`, their order, graph, filter modes, search,
folding, names, help text, and what each key asks for.

Written after the source, with tests of its own but without a recording: `/rewind` and `/copy`.

Different on purpose:

- `/rewind` draws a prompt as plain text, and an answer as its texts, its error, a short line for each call and the word
  `thinking` for reasoning. Each of these parts has at most four rows. Ctrl+O opens the texts of prompts, answers and
  errors. Reasoning, whole arguments and results are never shown, although the filter finds words in arguments and
  results. Upstream draws all of it as the transcript does, and Ctrl+O opens output and reasoning.
- In `/rewind` a result that comes after a prompt in a damaged file does not take the place of the prompt. Upstream then
  goes to the result, and the prompt does not come back.
- Of entries with the same id only the last is shown. That is the one that the id means.
- Enter that is held down or pasted chooses nothing.
- Enter on the entry that was the end when the screen was opened is `Here` and not `Wish`, unless it is a prompt of the user.
  Upstream stops the run before it says that this is the end.
- A bare line feed in `/tree` is Enter. Upstream takes it for Shift+Enter and has a summary made, which costs money.

- `/copy` draws its turns as `/rewind` does, in short. Upstream shows them as the transcript does. Context that omb or an extension adds for the model
  is no turn there.
- `o` opens a marked link of `/copy` in the browser. Nothing is opened without that key or a click.
- Each letter in the filter of `/rewind` looks through the whole text again. With 30 MB of tool output that took 0.4 to 1.3 s.

Missing:

- After Esc Esc has opened `/rewind`, upstream ignores a third Esc for a moment. Here it closes the screen. Whoever opens
  the screen can drop that key.
- Keeping a part of an answer (`keepPart`), and answering a question of the `ask` tool again.
- Drafts keep only text and images, not the marks of pasted text and files.
- `/fork pane`, `/fork window` and `/fork tab`.
