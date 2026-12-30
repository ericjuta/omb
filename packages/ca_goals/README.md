# omb_ca_goals

The parts of goals and loops that need neither a session nor a screen.

| File | Holds |
|---|---|
| `keeper.blood` | what a session knows of its goal: how much it has used, whether it goes on, and when it stops |
| `goal_args.blood` | the arguments of `/goal`, and what `/goal show` says |
| `loop_args.blood` | the arguments of `/loop`, how far a loop goes, and what its condition says |
| `prompts.blood`, `texts.blood` | upstream's prompts, and the texts made from them |

The keeper changes nothing outside itself. It notes in `GoalNews` what is to be written into the session's file, shown, and told to the
agent; `omb_ca_session` does that.

Who does what else: `omb_ca_session` keeps the goal of a session and counts for it, `omb_ca_builder` has the tool `goal`, `omb_ca_tui` begins
the turns that nobody asks for, and `omb_ca_cli` carries out what the user wants.
