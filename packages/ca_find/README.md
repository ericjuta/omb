# omb_ca_find

The tool `find`: the model describes what code does and gets files and lines with a probability. Port of upstream's `src/tools/jfind`. `PARITY.md` lists what is missing and what differs.

| File | Holds |
|---|---|
| `find_tool.blood` | `find_tool()`, `is_find_enabled(env)`, `run_find(run, turn, args)`: what the model gives and reads. `find_for_user(run, turn, search)`: the same search for `omb find`, without a limit of time |
| `cascade.blood` | the search: rank by words, by names, by some lines, then judge whole passages |
| `find_judges.blood` | `FindJudges`, the door to the judge: many questions at once. omb has it behind the desk of the tools (`omb_ca_session`) |
| `wave.blood` | one round of questions, and what became of each |
| `questions.blood` | the three requests that a judge gets, and the text about the tool |
| `scope.blood` | the root, the files below it, and reading them |
| `lexical.blood`, `keywords.blood` | how often the words of the description are in each file, and what each is worth |
| `passages.blood`, `eligible.blood`, `text.blood` | cutting files, which files count, lines and clips |

## What is sent to whom

The judge gets the description, names and sizes of up to 128 files, up to 384 bytes of each passage of 20 files, and up to 40 passages whole. It is the model of the role `judge` (`omb_ca_judge`), or the one that the user names in `find.verifyModel` for the whole passages. A project cannot name that one. Files that git ignores, and names and folders that belong to logins are never sent, also not through a link, and a link that leads out of the folder is not followed. A hidden file is sent only when the call names it or a folder in which it is not hidden; secrets that omb knows are placeholders.

With `find.enabled: auto` the tool is there only when a model made for judging answers first.

## Time and cost

One call ends after `find.timeoutMs`. The words may take a quarter of what is left (30 s at most), the names a third and the sketches half of it, so that whole passages are always judged. The requests of all calls and cells of a process share `omb_ca_eval.RequestPlaces`; each is noted and counted by `omb_ca_judge`.

## Tests

`recorded_tests` plays 45 whole calls and the pieces of a search against `fixtures/find.jsonl`, which `oracle/find.ts` writes with omp. `calls_tests` has what no recording shows: time that runs out, a call that is stopped, addresses, links, and who is asked. `packages/omb/oracle/find_judged.py` runs the built program with a judge on 127.0.0.1. No test sends anything elsewhere.
