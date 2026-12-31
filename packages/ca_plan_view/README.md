# omb_ca_plan_view

The screen on which the user reads a plan, writes notes on it, takes sections out, and approves it. It draws rows and takes keys; it
changes no file and approves nothing. What the user wants comes back as a `PlanWish`, and the program does it.

```blood
let review = PlanReview.new(PlanFacts { path: "local://auth-plan.md", title: "auth", content, tiers, save_as: "AUTH_PLAN.md" })
let rows = review.rows(width, height, theme)
review.note_shown(now)                                             // these rows are on the screen; `now` in milliseconds
match review.key(event, height, now) {
    .Taken => {},                                                  // draw again
    .Closed => {},                                                 // close the screen; the session goes on planning
    .Wish(.Approve { way, tier, content }) => {},                  // the only way to an approval
    .Wish(.Refine { feedback, content }) => {},                    // send `feedback` as a prompt
    .Wish(.Edited(content)) => {},                                 // write the plan
    .Wish(.Save { path, content }) => {},                          // the review stays open
    .Wish(.Copy(content)) | .Wish(.Editor) => {},
}
```

- In a native Tern window use `tell(on, ui)` and `hear(what, now)` in place of `rows` and `key`; keys still go to `key`.
- Enter counts only when it was pressed: not held, and not pasted.
- Nothing is approved or refined before the review has been seen for `APPROVE_ARM_MS`. Without `note_shown` that never happens. Call `note_covered` when
  something else stands in front of it.
- `set_plan` puts in a text that was changed elsewhere, and `take_notes` the notes of an earlier look at the same plan.

| File | Holds |
|---|---|
| `sections.blood` | Markdown as sections |
| `review.blood` | the plan with its notes, the choices, and the keys |
| `look.blood` | the rows of a terminal |
| `tern.blood` | the sheet of Tern, and clicks, edits and comments in it |
