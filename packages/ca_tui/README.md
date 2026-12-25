# omb_ca_tui

omb's interactive mode: a conversation in the terminal, on top of `omb_tui` and `omb_ca_session`.

| File | Holds |
|---|---|
| `screen.blood` | `run_screen`: the task that owns the terminal, and those that wait for the session in its place |
| `desk.blood` | `ScreenLine` and `Desk`, the inbox of that task, and the layer `Ui.Desk`, through which tools ask the user |
| `app.blood` | `App`: everything the screen knows. `hear` takes mail, `on` takes keys |
| `hotkeys.blood` | the list of keys |
| `commands.blood` | the commands behind `/`, and the names of those that omb lacks |
| `field.blood` | the text field: earlier prompts, and the list of completions |
| `complete.blood` | the task that finds files |
| `picker.blood` | lists to choose from |
| `login.blood` | the form of a login |
| `console.blood` | programs that the user drives (`bash` with `pty: true`): the terminal in memory, its picture, its keys |
| `host.blood` | `HostAsk`: what the screen asks of the program, and the `Desk` methods that answer |
| `view.blood` | the screen as nodes, and the look of each role |
| `card.blood` | calls of tools |
| `approval.blood` | the question whether a call may run |
| `visible.blood` | the text of a call with every hidden character made visible |

## Rules

- The task of the screen never waits for the session. `App` puts what it wants into `wishes`; other tasks carry it out and answer by mail.
- Models, accounts and other sessions are the program's: the screen puts a `HostAsk` into `wishes`, and `ca_cli/screen_host.blood` answers in a task of its own. So this package needs none of their services.
- What a user types into a login goes to whoever asked and nowhere else: not into the history of prompts, a wish or a frame.
- A login that has asked something keeps the keyboard and its place, whatever comes meanwhile. When it goes away by itself, keys and pastes come to nothing until the user pauses (`Hush`).
- `App` is a plain value without services, so tests need no terminal and no session.
- The transcript shows the texts that the session sends out, in which secrets are already replaced. Nothing here puts them back.
- Text from a model, a tool or a file goes through `shown_text` before it is drawn, and the text of a call in a question through `visible_rows`.

## Questions

A call may only run after an answer that is the user's own:

- The question shows all `facts` of the call: each argument uncut, the directory of a command, and files at their real place. Characters that a terminal hides stand there as `\x1b` or `\u{202e}`, long runs of blanks as their number.
- What does not fit scrolls. Approving works only once every row was on the screen, and half a second after that. Another width starts this again.
- No answer is chosen at first. Enter does nothing until the user has moved to one.
- Escape, Ctrl+C, a stopped call and the end of the screen deny.

## Consoles

`Ui.console` shows a program on a terminal of its own, which exists in memory only (`omb_utils.vterm`), in the task of the call.

- The screen gets rows of text with colors, always only the newest picture. So the program cannot set the title, the clipboard, mouse or paste modes or the alternate screen of the real terminal, and there is nothing to give back after it.
- Keys and pastes go to the program through the desk and nowhere else: not into a wish, the history of prompts, the session or the log.
- The console in front has the whole keyboard; Escape ends the program. A question that comes meanwhile waits, and a program that starts while a question, a list or a login is open waits for that.
- After the end the console stays until no key came for half a second, so that the rest of a password does not land in the field.

## Tests

`screen_tests.blood` runs the app on a terminal in memory.

`oracle/screens.py` starts omp or omb on a pseudo-terminal against a scripted model, does what a user would do, and writes the screens to files. It also says what the program left behind: modes of the terminal, line settings, processes. Run it for both programs and compare the two directories:

```sh
python3 packages/ca_tui/oracle/screens.py omp <scratch directory> <directory of the installed omp>
python3 packages/ca_tui/oracle/screens.py omb <scratch directory> <omb program>
diff -r <scratch directory>/omp <scratch directory>/omb
```

It needs `bun`, and starts itself under `scripts/offline`.
