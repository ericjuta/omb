# omb_ca_charts parity

Ports from upstream `packages/coding-agent/src` at 19.8.11: `auto-graph/` (`table-data.ts`, `chart-plan.ts`, `chart-svg.ts`, `planner.ts`, its two prompts) and `session/transcript/table-chart.ts`.

| Upstream | Here |
| --- | --- |
| `table-data.ts` | `table_data.blood` |
| `chart-plan.ts` | `chart_plan.blood` (types) and `chart_plan/` |
| `chart-svg.ts` | `chart_svg.blood` and `chart_svg/` |
| `planner.ts` | `planner.blood`, `questions.blood` (the prompt texts), `judgment.blood` (questions and answers) |
| `table-chart.ts` | `table_chart.blood` |
| what `figure-markdown.tsx` cuts a finished reply into | `finished.blood`, with limits, and with a check that a drawing has only shapes and letters in it |

The patterns of all modules are in `patterns.blood`. Upstream draws charts as SVG only; there is no terminal-cell output.

## Differences

- **Planner.** `pick_table_chart` asks one judge through a closure. Trying several judges, and stopping after `PICK_TIMEOUT_MS` over all of them, is up to the caller; upstream does both through `ChainJudge`.
- **State of the transcript's charts.** Upstream keeps it in the module, lexes Markdown itself and awaits the planner. Here the host owns a `TableCharts`. It lexes the text (for a streaming reply, what `unsettled` returns) and passes the document in; `lookup` returns the request for the planner, and the host reports the answer with `settle`. The host also writes upstream's debug line, "Smart table chart failed; drawing the local guess".
- **Answers that come late.** An answer to a request made before `set` or before its table left the cache is dropped, as upstream's reaches an entry nobody reads.
- **Half characters.** Where upstream cuts a text inside a surrogate pair, it keeps half of the pair; here that half is U+FFFD.

## Not here yet

- The judge types belong to `omb_ai`. `judgment.blood` has only what the planner uses: yes/no and choice questions, no scales or image boxes.
- omp's Markdown dialect belongs to `omb_tui`. The tests lex plain GFM with `omb_utils.marked`. The two differ in blocks such as math, alerts and folds, which hold no top-level table of their own.

## Checks against upstream

`fixtures/record.ts` runs upstream under Bun 1.5.0 and keeps a hash of each answer in `fixtures/cases.jsonl`, for 95 tables of upstream's tests and 640 generated ones. `cases_tests.blood` compares all of them, byte for byte:

| Answer | Compared |
| --- | --- |
| the table as read | 731 tables |
| the plan, and the facts a title could state | 731 tables |
| the SVG of the plan | 731 tables |
| the SVG of every chart kind over every measure | 26 kinds for each table |
| the judge's questions, the candidate charts and their SVG, both second-round forms, and three choices under made-up answers | 731 tables |

To record again:

```sh
scripts/offline TZ=UTC bun packages/ca_charts/fixtures/record.ts <oh-my-pi checkout> [<directory for the full texts>]
```

Upstream's 83 tests are all ported: `table_data_tests` (26), `planner_tests` (28), `chart_svg_tests` (27) and `table_chart_tests` (2). Some `it.each` rows share one test here.
