# Parity with upstream

Sources: `ui/overlays/panels/plan-review-model.ts`, `plan-review-frame.ts`, `plan-review.tsx`, `plan-sections.ts`, `plan-save.tsx`, and
`stripInlineMarkdown` of `plan-mode/plan-toc.ts`.

Same as upstream: how a plan falls into sections, what is taken out with a section, the choices with their words and their order, that Refine is
there and chosen once there is a note, the text that the model gets for notes and for sections that are gone, and the keys, but for those below.

Different on purpose:

- A terminal shows the lines of the plan as they are written, with headings, lists, quotes and code in colour. Upstream renders the Markdown, so
  a note quotes a drawn row there and a written line here. Tern draws the plan as a document in both.
- A note, and the place for a copy, is one line. Notes made in Tern can have several.
- With several notes on a line `e` opens one after the other. Upstream opens a list.
- `e` and `ctrl+g`: upstream takes the key for the editor from the key bindings; here it is always `ctrl+g`. It opens the plan, not a note.
- Enter that is held down or pasted chooses nothing.
- In the first 500 ms nothing is approved, neither with Enter nor with a button of Tern (cherry-picked from 19.9.x, upstream `633ebb4c`). Upstream
  counts from the opening and lets "Refine plan" through at once. Here the time begins when the review is seen, and again when something else has
  stood in front of it, and it holds for "Refine plan" too, which also ends the review and begins a turn. The line that says so stays until the next
  key, and not for three seconds.
- Shift+Up and Shift+Down go five lines, Page Up and Page Down a third of the screen.
- The name offered for a copy comes from the plan's title. Upstream also asks a small model for one.
- In Tern the ways to approve are buttons beside each other instead of a button with a menu, and the models are buttons too.
- The review closes when the user has chosen. Upstream keeps it, locked, until the work begins.

Missing: the mouse in a terminal, and the review for guests of a shared session. So the part of the test `plan-review-arm-delay` about a choice from
outside, which upstream takes at once, is not ported.
