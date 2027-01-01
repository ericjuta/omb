# Parity with upstream

Compared with omp 19.9.1, which changed nothing in these files since 19.8.11.

Sources: `goals/runtime.ts`, `goals/guided-interview.ts`, `goals/tools/goal-tool.ts` (its texts), `slash-commands/helpers/goal.ts`,
`modes/loop-limit.ts`, the texts of `modes/loop-condition.ts`, `prompts/goals/*.md` and `prompts/tools/goal.md`.

The prompts are upstream's, byte for byte; a test compares their hashes.

Stricter on purpose, because a goal costs money without the user:

- A goal that the user has paused, that Escape has paused, or that was found in a session which is opened again goes on only when the user
  says so with `/goal resume`. Upstream's model may resume it itself. A goal that the model has paused it may still resume.
- The model sets a goal only after `/guided-goal`, and one goal for each. Upstream's model may do it whenever it has the tool. The right ends
  with Escape and `/goal drop`, with an answer that asks nothing or fails, with a call of any tool but `ask` and `goal`, with a file or a skill
  in the user's next prompt, and with a run or a message of anybody else, such as the result of a job or a line of a service. So nothing that
  others write during the interview can make the model set one. What was read before `/guided-goal` is still in the conversation, so a page
  among it that asks for a goal can mislead the model. The screen names a goal as soon as it is set.
- A goal whose last turn failed, was stopped, could not be paid or did nothing new rests until the user says something or gives it more to
  spend. Upstream remembers the last activity only, so the next run of a job sets the goal going again.
- A number for a loop or a budget must be a whole one that JavaScript can count exactly, as upstream; one that is too large for a clock lasts
  as long as the clock.

Elsewhere: `goals/settings.ts` is in `omb_ca_settings`, the tool in `omb_ca_builder`, the turns between which nobody says anything in
`omb_ca_tui`, and the commands in `omb_ca_cli`. The goals and loops of `--mode rpc` are missing with that mode.

Upstream's tests that are not here: the ones of `goal-runtime.test.ts` in which the session changes while a change is being written. Here one
task owns the session and nothing can come in between.
