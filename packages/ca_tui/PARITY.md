# Parity of omb_ca_tui

Port of the parts of `packages/coding-agent/src/modes` and `src/ui` that a conversation needs. Compared with screens of omp 19.8.11 (`oracle/`).

## Here

- Prompt, answer and reasoning as they arrive, calls of tools with their output, the time, tokens and cost of a turn.
- Messages during a run (Enter), and taking them back (Alt+Up, or Escape, which also stops the run).
- Questions before a call runs.
- Errors, retries, compaction, and trouble with saving.
- Going on with a session (`-c`, `--resume <id>`), and leaving (Ctrl+C twice, Ctrl+D, `/exit`, `/quit`, a signal, a closed terminal).
- Ctrl+O unfolds calls. The transcript is in the terminal's own scrollback.

## Different on purpose

| What | omp | omb |
|---|---|---|
| Text of a question | a summary that is cut; Ctrl+O shows the call, up to a limit; invisible characters and changes of direction are drawn as they are | the whole call at once, invisible characters as signs, the real path of files and the directory of a command |
| Name in the banner and the title | omp, π | omb; the version line says which omp it follows |
| Answer chosen at first | Approve | none, and the question says so; Enter does nothing until the user has moved |
| When approving works | 500 ms after the question appears | 500 ms after its last row was on the screen |
| Text of a call in its card | as it is | invisible characters and long runs of blanks in a command as signs |
| `/command` that is not there, `!` and `$` | run, or a prompt | refused with a message, so that it never reaches the model |

## Missing

In the order in which a user is likely to miss it.

1. Commands: all but `/exit` and `/quit`, among them `/model`, `/new`, `/compact`, `/login` and `/resume`. omb says so and sends nothing.
2. Changing the model (Ctrl+P, Alt+P) or the thinking level (Shift+Tab) during a session.
3. `@file` completion and completion of commands. `@file` in a prompt that is typed stays as it is typed.
4. Prompt history (Up), and the external editor.
5. Choosing a session from a list: `--resume` without an id.
6. "Approve for this session", remembered answers, and typing a message that denies a call. A draft can be typed while a question is open, but not sent.
7. `!` and `$` runs, pasted pictures, and chips for long pasted text.
8. The estimate of the context before the first answer, git and the session's name in the status line, and a title of the terminal that names the subject.
9. Own looks for tools other than `bash`, `read`, `write`, `edit`, `grep`, `ast_grep` and `glob`; arguments while they arrive; groups of reads; upstream's reading of a shell command (`display.shellVisualization`): omb shows the command itself.
10. A prompt that the cost limit stops is not put back into the field; the screen says why it was not sent.
11. Other questions of tools and extensions (lists, forms, texts). They are cancelled.
12. F5 to retry, and Ctrl+Z to suspend.
13. Key bindings of the user, `tui.screen: fullscreen`, and the other `tui.*` and `statusLine.*` settings except theme, symbols, color blindness and motion.
14. The proposal for the next prompt in the empty field, the tip under the logo and its animation, magic words, step summaries, notifications, vim keys, spelling.
15. Native drawing in Tern. omb paints rows there.
