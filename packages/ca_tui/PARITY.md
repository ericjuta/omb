# Parity of omb_ca_tui

Port of the parts of `packages/coding-agent/src/modes` and `src/ui` that a conversation needs. Compared with screens of omp 19.8.11 (`oracle/`).

## Here

- For `auto` of Fireworks Nexus the status line also names the model that answered last, and a line in the conversation tells of a change. omp does not show it; its plugin omp-fireworks-nexus does.
- Prompt, answer and reasoning as they arrive, calls of tools with their output, the time, tokens and cost of a turn.
- Messages during a run (Enter), and taking them back (Alt+Up, or Escape, which also stops the run).
- Messages for the end of the turn (Ctrl+Q or Ctrl+Enter).
- Shift+Tab for the next thinking level, Ctrl+P for the model of the next role of `cycleOrder`, Alt+P for the list of models.
- Search in the prompts of all sessions (Ctrl+R): the newest 5000, by letters in order, not by whole words as in omp.
- Questions before a call runs.
- Cells of `eval`: code, output with values and Markdown drawn, and what the helpers did. Not the progress of agents, work pools and MCP servers, which cells of omb do not have.
- Results of jobs in the background and messages of agents, as one line each. They start a run when the agent rests, as in omp.
- Notices for the desktop when the agent has finished (`completion.notify`), has failed (`error.notify`) or waits for an answer (`ask.notify`).
- Programs that the user drives (`bash` with `pty: true`), with a notice when one waits for keys (`pty.notify`).
- Errors, retries, compaction, and trouble with saving.
- Prompts of earlier sessions (Up and Down), from the `history.db` that omp uses. A task of its own writes them, so nothing waits for a locked database; when it is still locked 2 seconds after the end, the prompts that are left are not kept, and the log says how many.
- Completion of commands, of files behind `@`, and of paths with Tab.
- `/rename <title>`; without a title omp makes one up, and omb says that it cannot.
- Forms of MCP servers (elicitation).
- The form of the tool `ask`: all kinds of fields, an answer of one's own, cards as yes, no and skip, and `ask.timeout`. The time counts only while the form can be seen, the prompt is empty and no key is pressed; the form says how much is left. Unlike in omp, a form that is taller than its room does not send itself before the user has scrolled through all of it.
- Of extensions: `ui.select`, `ui.confirm`, `ui.input` and `ui.editor` as forms, `ui.notify`, `ui.setStatus` in a line above the status, both with the extension's name in front, and the name of an extension above what it says to the agent. Widgets, the title, the text of the prompt and forms of their own HTML (`formDialog`) are missing.
- The list of the tool `todo` above the prompt, also after `/resume` and `/rewind`, and `/todo` with all its verbs. When the agent stops with open tasks, a note says that it was reminded.
- `/settings`, with the screen of `omb_ca_settings_view`. A theme shows while it is chosen and counts at once; what else a running screen has read already (motion, hidden thinking, console notices) counts from the next session on.
- `/pin`, `/unpin` and `/fork` (here, not in another pane or window).
- `/hotkeys`, `/new`, `/clear`, `/resume`, `/login`, `/logout`, `/exit` and `/quit`.
- `/model` (also `/models` and `/switch`) and `/effort`, with a name or a list, for this session; a name may end in `:fast`, a level may be `auto`. Tab in the list of models keeps one as the default or for another role, as the screen of `/roles` does. `/fast` and `/ultrafast` change how fast the provider answers, for more money; the status line has a mark while that is so. The status line follows when the session goes over to another model by itself, and a line says why.
- A prompt that the cost limit stops comes back into the field.
- The box about rules that stopped an answer.
- Going on with a session (`-c`, `--resume <id>`, or `--resume` and `/resume` with a list), and leaving (Ctrl+C twice, Ctrl+D, `/exit`, `/quit`, a signal, a closed terminal).
- Ctrl+O unfolds calls. The transcript is in the terminal's own scrollback.
- `tui.resizeScrollback`, also when it changes in `/settings`. As in omp, another width with `rebuild`, the default, erases the terminal's whole scrollback, also what the shell printed before omb and the conversations before `/new`, `/resume` or `/clear`, and writes the present one anew. Many widths in a row, each within 100 ms of the last, do that once. Another height alone erases nothing, except inside a multiplexer when the window gets lower, and in tmux also when a full window gets higher. With `preserve` nothing is erased; there a terminal that cuts long rows instead of wrapping them again can lose one row above the live ones when it gets narrower (scenario `scroll_preserve`).

## Different on purpose

| What | omp | omb |
|---|---|---|
| Text of a question | a summary that is cut; Ctrl+O shows the call, up to a limit; invisible characters and changes of direction are drawn as they are | the whole call at once, invisible characters as signs, the real path of files and the directory of a command |
| Name in the banner and the title | omp, π | omb; the version line says which omp it follows |
| Answer chosen at first | Approve | none, and the question says so; Enter does nothing until the user has moved |
| When approving works | 500 ms after the question appears | 500 ms after its last row was on the screen |
| A cell of `eval` that runs | its time is not shown | in the head, once it has run for a second |
| Output of a cell that does not fit | a line below the tail says how many are missing | a line above it |
| A call of `eval` that was denied or failed before it began | the reason alone | the reason below the code |
| Paths in what the helpers of a cell did | from `~` on | whole |
| Text of a call in its card | as it is | invisible characters and long runs of blanks in a command as signs |
| `/clear` | keeps what was approved for the session | omb asks again, on purpose: the model that was trusted with it has lost its context |
| The form of `ask` | takes the keyboard when it comes | stands beside the prompt until Tab, or the down arrow from an empty prompt, goes into it, so that nothing typed before answers it |
| Cards of a `<booldeck>` | one after the other, moved to a side, with notes | below each other, each with yes, no and skip |
| The list of tasks when all is done | goes after `tasks.todoClearDelay` | goes when the agent rests |
| Another session (`/new`, `/resume`), and `/clear` | opens in the same screen | the screen closes and opens again below; the old conversation stays in the scrollback until another width erases it (`tui.resizeScrollback: rebuild`) |
| What a login types and says | in a sheet | the form shows only how long a secret is; addresses go into the conversation, where they can be copied |
| A model chosen during a run | answers from the next request on | answers from the next prompt on, and a message says so |
| Keys before the console of a call with `pty` is on the screen | go to the prompt | come to nothing, so that no password stands there; those of somebody who is writing a message without having just approved the call go on into it until the program waits for keys. omb learns that only with the console, so a password typed into such a message before that stands there. Enter sends nothing in that time. All this holds for 3 s from the start of the call: a call that waits behind others can open its console later, and what is typed just before that goes to the prompt |
| Keyboard after a console has ended | goes to the field at once | goes nowhere until no key came for half a second |
| Keyboard after a login or a form went away by itself | goes to the prompt at once | goes nowhere until no key came for half a second |
| Files that a prompt names with `@path` | all, whoever wrote the words: also those of an `@file`, of stdin and of the file of a command | those in the user's own words. A paste that is folded in the field has the rule of a command's text. For the text of a command, whoever has made it, only those in the folder of the project, wherever links lead, those the user has typed after the command with `@`, and a path that is all they have typed there; a line names the others. The same holds for a text that an extension has made, and for a prompt that comes back when nobody knows any more what was typed for it. None for a message to an agent that works |
| A command that is taken back | the text of its file | the command as it was typed |
| `/skill:..` in a paste | called when the paste is short | called only when the paste is all there is, on one line |
| A message that begins with `!` because it was pasted or taken back, also after blanks or an empty line | can run in the shell when it is sent again | stays a message, and the history does not have it |
| Agents at work | `/hub`, also with keys, and the prompt can move into an agent's session | `/hub` (`/subagents`): the list, `⏎` for the transcript of an agent with a line to write to it, `x` to stop, `r` to revive. `x` and `r` work only in the list |
| Models of the roles | in the hub of `/model` | `/roles`, a command of its own |
| `/tree` and `/rewind` | a double Escape opens `/rewind` too; the answer to a question of a tool can be given anew | only the commands |
| Choosing the end of the conversation in `/tree` or `/rewind` | stops the run, then says that it is the end | says so, and nothing stops |
| Prompts while the conversation goes back | wait for the move | stay in the field, with a message |
| Completions while a question about a call is open | listed below the field | none, because they would push rows of the call off the screen |
| A question about a call while a list, the settings, a login or a form is open | comes in front | waits until that is done, and a line above the status line says so |
| Keys and pastes between `/login` and its first question | go to the prompt until the dialog is there, then come to nothing | come to nothing; Escape gives the login up. For a login that `/mcp` starts this holds only from the opened form on: keys before that still go to the prompt |
| Several consoles at once | one over the other | one after the other; the head says how many wait |
| Ctrl+C twice within half a second | goes to the list, the question or the login that is open | the first does, the second ends omb. In a console both go to the program, as in omp, from its first frame on |
| A list or a login that opens after the user went on typing | takes the keys | does not open, and a line says so; a question or a console gets no key from before it was visible |
| A long paste (more than 10 lines or 1000 characters) | a colored chip that opens on a click; from 100 lines on a menu asks whether to wrap it, to save it as a file or to insert it; more than 2000 lines go to a file | always `[Paste #1, 24 lines]` in the field, without color, menu or file. It goes to the agent whole, as omp's chip does; Ctrl+G opens the message with its text |
| Alt+Y after Ctrl+Y brought a long paste back | goes on to an older cut | does nothing |
| Pasted pictures | `$$IMG1$$` for the model, a chip that shows the picture | `[Image #1, 800x600]` in the field, for the model and in the conversation; one of the command line (`omb @picture.png`) has its piece behind the first prompt. Enter waits until the picture is read; Escape or Ctrl+C gives it up. As in omp a picture without a file of the user is kept as `local://pasted-image-…` with the session, here readable for the user alone, and a hidden note tells the model the path. A message to the working agent has the picture without that note. Behind `!` a path stays text |
| The context before the first answer | counted with the model's vocabulary | guessed at four bytes for a token, so that the start does not wait; `/context` counts |
| `/restart` | goes on with the turn and the agents that were at work | waits until the agent rests, and what works in the background ends: the second `/restart` goes ahead. A conversation that no file has is lost only by a second `/restart` too. The model of the session counts, not that of the command line |
| `!` with a long paste | runs what the chip stands for | **stricter on purpose:** nothing runs in the shell that you cannot see. Behind `!` or `!!` a paste goes in as it is; when the sign comes before a chip, the first Enter shows the text and the next one runs it |
| Which shell runs `!` | the user's own, zsh and fish on a terminal in memory | the shell of the bash tool. Neither asks for an approval, because the user typed the command |
| A `!` command that runs when omb ends | is kept | is stopped, and its output is lost |
| Questions about calls | Approve Once is chosen when the question opens, and lasting answers are one row and a check box | nothing is chosen, and each answer has a row; a small terminal shows only yes and no |
| `tools.approvalKeys: strict` | the lasting answers stay in the list, for a click | a terminal without Tern lists only yes and no, since no key gives the others. A project can ask for strict keys, but not undo the user's. A change in `/settings` counts at once, also for a question that is open, which must then be read again; a file that asks for `default` is held until the next start, and one that asks for `strict` counts with the next change in `/settings` or the next start |
| A message sent instead of an answer | goes before older messages that wait | goes behind them |
| Ctrl+Z without a shell to go back to | omp stays stopped for ever | omb says so and goes on |
| A form of an MCP server | has the keyboard at once, and Enter sends | Tab goes into it, until then text goes to the prompt; only Send or Ctrl+Enter sends, and what the server says stands behind a bar. What the user types is drawn in clear, as in omp, since a server cannot mark a field as a password; it goes only into the answer. More than 20 kB of a message is cut, and the form says so |
| Keys in a console | F5 to F12 and Ctrl with an arrow do not arrive, nor Ctrl+\ from terminals with a newer keyboard protocol | they do; a line break in a paste arrives as Enter |
| The session's name | dim beside "Working…", only while the agent works | at the end of the status line, always; it goes first when there is no room |
| Status line in `/settings` | a preview | none |
| Questions of a program about its terminal | no answer | the terminal in memory answers where the cursor is and what it can do |
| A second event about broken rules | joins the box before it | a box of its own |
| Tern draws the interface | always, unless the user turns it off in Tern | only with `tui.native: true` in the user's own settings, not in a project's. Without it omb does not even ask whether the terminal is Tern |
| Pictures and pages in an answer in Tern | fetched from the web without a click | never fetched; see `omb_tui` |
| Run on shell code in Tern | there | not there, because it would run what the model wrote without a question |
| A message that Tern submits (its assistant, for example) | runs as if typed, also `!` and `/` | a message and nothing else. It takes no file along, also when it comes back into the field and the user sends it, and a line says so then. It is not in the history, and is refused while anything waits for the user |
| Edits that Tern makes in the field by itself | as typed | several signs at once count as a paste, so a `!` or `/` at the front runs nothing. While a login, a list, a form or a console has the keys, there are none |
| A question about a call in Tern | the whole text at once, and a click on Approve answers after half a second | at most 12 rows at a time, with buttons to read on. The half second begins when Tern has acknowledged the last row and a window shows it, and begins anew after the pane was hidden or Tern lost it. A lasting answer needs two clicks, and Enter works only when Tern has drawn the mark. If Tern says nothing, nothing can be approved |
| A card of a call in Tern | gets all of a long output, and Tern folds it | gets only the rows that it shows; a click on the card, or on "Show all", sends the rest. Ctrl+O folds or unfolds all of them again. The command of `bash` stands there as code, and Tern has all of it for the button that copies it |
| A form in Tern | fields and choices of Tern's own (HTML) | the rows of the plain form, at most 12 at a time, with buttons to read on. A click on a choice is the space bar, and one on a field goes there. What is typed is drawn by omb, a secret as dots. Two quick clicks on Send do not send an answer that does not fit |
| `/tree` and `/rewind` in Tern | the whole list | of a long list 400 rows around the chosen one, or where the user has scrolled to |
| Removing all fallbacks of a model in `/roles` in Tern | the same button twice | a button that Tern puts on the row. A double click on Remove or Clear counts once |
| The agents above the message box in Tern | cards with what each call does, the number of tools and the context | the facts of `/hub`: what it does now, model, cost, requests and time, read once a second while somebody works. Kill is the user's own stop, so nothing but the user brings the agent back; Revive brings back only the agent on the card, which then waits for a message. A click on a card's Open or Result opens `/hub` at its transcript. While a question or a form is open there are no cards, because Tern draws them below it and could push its first rows away. Orders to agents run one after the other, so a Kill waits for a Revive or a message that is under way. During a login the list is not read: the card of an agent that was killed says "Stopped by you", but keeps the mark for running until the login ends |
| Notices for the desktop | always, also for somebody who looks at the terminal; for questions only of the tool `ask`; the title is the session's name | none while the terminal says that it has the focus, or for 10 seconds after a key when it says nothing about that; also for questions about calls; none when the next message follows by itself. The name of the session stands there without secrets. A change in `/settings` counts at once |
| Status for the terminal (OSC 7501, `terminal.programStatus`) | with the command, the question or the error, and `app=omp` | only the state (idle, working, waits, done, failed) and `app=omb`. Tern then tells of it by itself and does not show the notices. So in Tern `completion.notify`, `error.notify` and `ask.notify` do not turn that off; `terminal.programStatus` or Tern's own settings do. omp says done or idle as soon as its own run is over; omb goes on saying that it works while something would be lost with it: a job or an agent in the background, a result on its way, a command behind `!`, a program in a console, `/compact`, a queued message, the text in an editor. Tern closes the pane of a program that is done without a question. So with a job of an hour Tern tells of the end of a run only after that hour. A service with a `name` does not count, or a server that runs all day would hide each end of a run. Unless `launch.persist` is on, it ends about 15 seconds after omb, also when the pane is closed without a question; the agent can start it again. After an editor or the shell the end of the last run is not told again |
| Undo in the message box | a paste comes back as if typed; the steps stay while a question, a login or a console is open | a step also keeps that the text was pasted or came from somebody else, so it runs nothing afterwards either. All steps are gone once something was sent, or a login, a question, a form or a console was open. 200 steps, at most 16 MB |
| Mermaid diagrams (`tui.renderMermaid`) | every one is drawn, and the terminal waits for it | drawn when that is quick: up to 8 KB, 150 nodes, 120 edges, 20 subgraphs, 200 lines of other kinds, and a bound for the search for ways and for the size of the drawing. A larger one stays its source, as code. In Tern each is its source. The setting counts at once for the screen, and for the words to the model from the next session on |
| Charts under tables (`tui.autoGraph`) | drawn as SVG by Tern, in rows as a picture; `smart` asks the judge model | always omb's own guess, as a picture, also in Tern; `smart` does the same until omb has it, and says so in `/settings`. A project cannot turn them on. An answer waits at most 1.5 s for its charts, and 1.5 s more for each answer that is drawn before it, as when a conversation is opened again; one that comes later, or cannot be drawn, is left out, and the table stands there in any case. At most 8 for one answer, of tables up to 200 rows, 2000 cells and 64 KB; no picture above 2048 pixels a side or 4 MB; 32 MB for all, then the oldest go. Outside of Tern the terminal shows the newest 8 pictures, as in omp: a further one takes the oldest away, also from the scrollback, where its rows stay blank. Of a conversation that is opened again the newest 8 answers with tables get charts. When the theme changes, Tern gets the newest 8 anew; one in the scrollback of another terminal keeps the colors it was drawn with. The answers of agents in `/hub` have none |
| Pictures of tools in Tern | kept as long as the session is open | the last 64 MB; older ones that Tern has lost say `[Image]`. None are kept before a Tern has answered. SVG is not sent |
| `/command` that is not there, and `$` | run, or a prompt | refused with a message, so that it never reaches the model |

## Missing

In the order in which a user is likely to miss it.

1. `/slow` for Claude subscriptions, which go on at low priority after their limit in omp; for OpenAI and Google it is there. The words `orchestrate`, `workflowz` and `jevify` in a prompt, and the glow of such words in the field. `ultrathink` and `chillax` count in a prompt, but not in a message to the working agent.
2. Most commands. omb names one that it lacks and sends nothing. Commands of the user with `side`, and those written in TypeScript.
3. The choice of single blocks in the list of `/copy`. Of commands that users ask for first: `/skills search`, `install` and `update` (the registry of skills), `/git` (its own screen), and `/fork pane` and `/fork window`. `/jobs` lists the jobs of agents with the agent's name instead of a tree, and `full` has no captions. `/jobs kill` says "Stopping" for an agent that is at work, and "Cancelled" only of what does not go on. The status line names the branch with a gray `?` in place of counts when `git status` takes longer than 3 seconds.
4. `/usage reset`, the models and the account in use in `/usage`, and `/context` as a view to browse. Instruction files and skills count as system context there.
5. `$` runs (Python), `!cd` (omp moves the session there), keys for a program behind `!`, and pasted videos and recordings.
6. The pull request of the branch, linked worktrees, Jujutsu and pins in the status line. The title of the terminal has the name of the session only when the user gave it one, since omb makes up none. A secret in it stands there as its placeholder, because tmux, the window manager and a terminal over SSH keep titles.
7. Own looks for tools other than `bash`, `read`, `write`, `edit`, `grep`, `ast_grep` and `glob`; arguments while they arrive; groups of reads; upstream's reading of a shell command (`display.shellVisualization`): omb shows the command itself.
8. Other questions of tools and extensions (lists, texts). They are cancelled. In a form of an MCP server: a caret within a text, bold and links in its message.
9. F5 while a request is under way (omp sends it again), and running the calls of a batch that failed whole again without asking the model.
10. Key bindings of the user, `tui.screen: fullscreen`, and the other `tui.*` and `statusLine.*` settings except theme, symbols, color blindness and motion.
11. The proposal for the next prompt in the empty field, the tip under the logo and its animation, magic words, step summaries, vim keys, spelling.
12. In Tern: own forms of the cards of rules, of the list of agents, logins and consoles, which come as painted rows; drawn Mermaid diagrams, the list of files that a command has changed; of the tray: background jobs, the Tape, messages waiting for an agent, "Stop turn", switching the model of an agent and `tray.batch`; the signed command that opens the session again after a restart of Tern. PageUp and PageDown move the pane there, as in omp, so a long question has buttons to read on.
13. Of the screen of agents (`/hub`): the tab "Activity", the filter, the view without the tree, the details beside the list and context sizes; a transcript is the text of `history://` instead of the live view with its tool boxes; time and cost of agents of earlier omb processes, and of turns that the user began by writing to an agent. Messages between other agents are not shown. omp's agents run without most of the questions that omb's ask; `packages/ca_task/PARITY.md` says which calls that are. Such a question names the agent, comes after those of the session's own calls, and a message to the session does not answer it. While one is written, Ctrl+Enter and Ctrl+Q send it and do not approve. For half a second after it has gone, Escape, Enter and the arrow keys do nothing, so that none of them reaches the next question or stops the session.
14. Of consoles: putting one away while its program runs on (omp has this in Tern only).
