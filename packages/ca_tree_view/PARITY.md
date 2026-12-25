# Parity with upstream

Sources: `ui/overlays/pickers/tree-selector.tsx` and `rewind-selector.tsx`.

Same as upstream, checked against its recording: the rows of `/tree`, their order, graph, filter modes, search,
folding, names, help text, and what each key asks for.

Written after the source, with tests of its own but without a recording: `/rewind`.

Different on purpose:

- `/rewind` draws prompts and answers as plain text of at most four rows, Ctrl+O shows all of it. Upstream draws
  them as the transcript does, with Markdown and tool boxes.
- Enter that is held down or pasted chooses nothing.

Missing:

- The look of both screens inside a Tern page, and the mouse.
- Keeping a part of an answer (`keepPart`), and answering a question of the `ask` tool again.
- Drafts keep only text and images, not the marks of pasted text and files.
- `/fork pane`, `/fork window` and `/fork tab`.
