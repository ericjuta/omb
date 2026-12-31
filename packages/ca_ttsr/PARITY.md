# Parity of omb_ca_ttsr

Port of `export/ttsr.ts`, `export/ttsr-scope.ts`, `session/ttsr-coordinator.ts`, `session/ttsr-outputs.ts` and `prompts/system/ttsr-*.md` of `packages/coding-agent`. What the coordinator does to the agent and the file is in `rules.blood` of `omb_ca_session`.

## Differs

| What | omp | omb |
|---|---|---|
| Time between an interruption and the next request | 50 ms | none |
| Stop within a text | mostly after the whole piece of the network that has the match, sometimes with two `ttsr_triggered` | can come a few words earlier, so the stopped answer in the file is shorter. The next request is the same |
| Settings `ttsr.*` | a change counts at once | read when the session starts |
| Limit of 4096 for the match that is kept as an excerpt | UTF-16 units | bytes |
| Cut of an excerpt | can halve a surrogate pair | between characters |

## Missing

- Rules with a `question`: they need the judge. The user gets a warning with their names. A `condition` next to it only decides in omp whether to ask, so such a rule does nothing at all here. `omb ttsr` shows these rules and says that they need the judge (`can_register` takes them, `RuleMatcher.add` does not).
- Calls that `eval` or Cursor's server make (`beforeBridgedToolCall`).
- `/omfg`, which writes a rule. `omp ttsr` is in `omb_ca_cli` (`ttsr_command.blood`, `ttsr_scan.blood`), with the matcher of this package.
- `/reload` of rules in a session.

## Tests

`matcher_tests.blood` compares 400 made-up sets of rules with 9600 steps, and what rules see of 39 calls, with `fixtures/matcher.json`.

| Upstream | Here |
|---|---|
| `ttsr-incremental-match.test.ts` | `matcher_tests.blood`, without the two about reused inspections: nothing is kept between two looks at a call |
| `ttsr-inline-flags-scope.test.ts`, `ttsr-repeat-mode.test.ts` | `matcher_tests.blood`, `watcher_tests.blood` |
| `ttsr-coordinator-buffer.test.ts` | `watcher_tests.blood`; the last two, about the conversation after an interruption, in `rules_tests.blood` of `omb_ca_session`; not the one about a bridged call |
| `ttsr-abort-latch.test.ts` | `watcher_tests.blood` and `rules_tests.blood` |
| `ttsr-judged-rules.test.ts` (4) | not ported: no judge |
| `ttsr-live-settings.test.ts` (2) | not ported: settings are read once |
| `ttsr-bridged-passive-context.test.ts`, `ttsr-eval-bridge.test.ts` | not ported: no bridged calls |
| `cli/ttsr-cli.test.ts` (10) | `ttsr_command_tests.blood` of `omb_ca_cli` |
