# omb_ca_journal

Writes down which agent changed which file: one line for each write in `<artifacts>/changes.jsonl`, larger contents in `<artifacts>/blobs/`. omp reads the same files when it commits only the lines of one agent.

```blood
let journal = JournalCell.new(manager.get_artifacts_dir())
provide { omb_ca_contract_api.SessionQueue.Journal(journal.share(), omb_ca_contract_api.ReportingAgent { agent: "Main" }) } {
    // `edit`, `write` and `ast_edit` post `.FileChanged` by themselves
}
journal.release()
```

| File | Holds |
|---|---|
| `journal.blood` | `JournalCell`, the lines, and the layer for `SessionQueue` |
| `delta.blood` | the changed lines between two contents, and the names of stored ones |

## Rules

- A session and its agents write into the directory of the session at the top, and share one `JournalCell`. Two cells for one directory write lines that do not fit together.
- The line is in the file when the tool goes on. A write that fails is logged and stops nothing.
- The layer takes `.FileChanged` and nothing else. Whoever provides a queue for other notices passes `.FileChanged` on to a `Journal` layer.

`fixtures/journal.json` has made-up writes and what upstream makes of them. `oracle/journal.ts` records it again, and lets upstream read a journal that omb wrote; its first lines have the commands.
