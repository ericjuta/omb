# omb_ca_commit

Tells who wrote which uncommitted line of a file that several agents, programs and people changed.

```blood
let t = LineTable.new()
let (head, work) = (t.lines(text_at_head), t.lines(text_on_disk))
let steps = history_steps(head, [Step { actor: "Main", before, after }], work)
let a = attribute(head, steps, work)?
let (status, reasons) = classify(a, ["Main"])      // .Own, .Other or .Review for each changed line
let content = t.content(a.content([s == .Own for s in status]))
```

| File | Holds |
|---|---|
| `regions.blood` | `LineTable`, which gives each line a number, and the changed places between two contents |
| `attribution.blood` | the writes of a file put after each other, the author of each changed line, and what a commit of some of them holds |
| `patch.blood` | a patch of one file as git takes it |

## Rules

- Lines are compared by their numbers, so all contents of one file must come from one `LineTable`.
- The names of authors that begin with `~` are nobody: what was there before the first write (`PRE`), and what no write explains.
- A line of which the author is in doubt is `.Review`. It is never chosen without asking.

`fixtures/attribution.json` has made-up histories and what upstream makes of them. `oracle/attribution.ts` records it again.
