# omb_ca_ttsr

Watches what the model writes and says which rules it breaks. A rule with a `condition` or an `astCondition` stops the model while it writes, or is told with the next message. The package only decides: it has no tasks, reads no files and touches neither the agent nor the session.

```blood
let matcher = RuleMatcher.new(WatchSettings.of(settings))
for rule in context.watched_rules { let _ = matcher.add(rule) }
matcher.restore(manager.get_injected_ttsr_rules())
let watcher = RuleWatcher.new(move matcher, cwd, home)

watcher.on_response_start()
watcher.on_piece(.Text, piece, message.timestamp)
let todo = watcher.take_outbox()     // stop the agent, show an event, queue a message, note names in the file
```

`omb_ca_session` does this for every session whose `SessionPlan` has `rules`. Everything else is in its `rules.blood`. `omb ttsr` tries rules on a whole text with `RuleMatcher.check_whole`, without a watcher.

| File | Holds |
|---|---|
| `matcher.blood` | `RuleMatcher`: which rules match, whether they interrupt, and when a rule may be said again. `AstCheck` is a search for syntax |
| `stream_buffer.blood`, `traits.blood` | a text that still grows, read once by each condition |
| `scope.blood` | the tools and files that a rule is about |
| `outputs.blood` | the files of a call, and the text it writes |
| `watcher.blood` | `RuleWatcher`: the rules of one session |
| `prompts.blood` | what the model is told |

## Rules

- Tell the watcher of every event in order, and look at its outbox after each.
- No tool may start before the watcher has seen the whole response. Otherwise a call runs that a rule forbids.
- `AstCheck.run` can take long. Run it in the task of the agent, then hand what it found to `on_ast_found`.
- A rule counts as said once its message is in the conversation (`on_injection`), not when it matches.
- A tool shows rules what it writes with `matcher_digest`, `matcher_paths` and `matcher_entries` of `AgentTools`. Without them they see its arguments as JSON.

## Fixtures

`fixtures/matcher.json` has the answers of upstream's `TtsrManager` and `TtsrToolInspector`. `oracle/matcher.ts` records it again. `oracle/replies.py` lets omp and an omb program answer to the same scripted model, and compares the requests, the events and the session files. Both need an installed omp 19.8.11 and start through `scripts/offline`; the first lines of each have the command.

`PARITY.md` lists what differs from upstream.
