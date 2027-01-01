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
| `mentions.blood` | the list behind `@` and `^`: agents, models, changed files and pull requests beside the files |
| `address.blood` | messages that begin with an agent's name and go to it |
| `words.blood`, `words_task.blood` | the ends of words, the marks of spelling, `/words`; and the task that has the words, learns and forgets |
| `emoji.blood`, `emoji_data.blood` | emoji by name and by signs |
| `proposal.blood` | the next message as the model guesses it |
| `glow.blood` | what stands out in the text of the box |
| `box_look.blood` | the settings of all these |
| `picker.blood` | lists to choose from |
| `hub_view.blood`, `hub_view_tern.blood` | the hub of `/model`, `/context` and `/agents` |
| `login.blood` | the form of a login |
| `form.blood` | forms of `ask`, of MCP servers and of extensions: keys, drawing, and what is read of a server's |
| `ask_form.blood` | the form of the tool `ask`: made from the model's HTML, and its answers |
| `form_edit.blood` | the texts that somebody types into a form, with their carets, and notes |
| `form_deck.blood` | the cards of a `<booldeck>` |
| `form_pictures.blood` | pictures in a form: where they come from, and how they are drawn |
| `form_tern.blood`, `deck_tern.blood` | the same forms and cards in Tern, and what a click in them does |
| `dialog_time.blood` | the time after which a question of an extension closes by itself |
| `widgets.blood` | the lines of extensions above and below the message box |
| `aside.blood`, `aside_tern.blood` | the cards of side questions (`/btw`), and what the user does with them |
| `agents.blood`, `fleet_side.blood` | `/hub`: the list of agents with its filter, details and sums, and the opened agent |
| `fleet_feed.blood` | what the program sends to an open `/hub` by itself |
| `fleet_activity.blood` | the tab "Activity", and the Tape in Tern |
| `fleet_back.blood` | how `/hub` makes way for the question of an agent or a list of models, and comes back |
| `relays.blood` | notes about messages between agents |
| `todo.blood` | the list of the tool `todo` above the prompt, and `/todo` |
| `settings.blood` | the frame of `/settings`, whose screen is `omb_ca_settings_view` |
| `console.blood` | programs that the user drives (`bash` with `pty: true`): the terminal in memory, its picture, its keys |
| `console_dock.blood` | consoles that are put away, and going from one to the next |
| `host.blood` | `HostAsk`: what the screen asks of the program, and the `Desk` methods that answer |
| `git_screen.blood` | `/git`: the frame of `omb_ca_git_view`, and what goes between it and the program |
| `view.blood` | the screen as nodes, and the look of each role |
| `composer.blood` | for Tern: the working line, the messages that wait, the message box with its bar, and what comes back from them |
| `question_tern.blood` | the question about a call for Tern, and what a click on it does |
| `turn.blood` | thoughts that fold, tries that failed, summaries, small rows, and the way back to a prompt |
| `turn_tern.blood` | the same for Tern, with the buttons of prompts, answers and errors |
| `request_line.blood` | the line about a request that is slow or silent, and asking again |
| `steps.blood` | how much of the calls shows (`display.toolActivity`), and the line below a step (`display.stepSummaries`) |
| `card.blood` | calls of tools |
| `coming.blood` | calls that the model still writes: their cards grow with what has come |
| `media_tern.blood` | files in the cards of `read` that Tern has a viewer for |
| `eval_card.blood` | calls of `eval` |
| `approval.blood` | the question whether a call may run |
| `plugins.blood` | the question before a plugin is changed, and the words behind `/plugins` and `/marketplace` |
| `charts.blood` | charts under the tables of an answer: the task that draws them, and their colors |
| `figures.blood`, `answer_pictures.blood` | drawings in an answer, and the pictures that it names |
| `figures_tern.blood` | Mermaid diagrams in Tern |
| `rich_copy.blood` | an answer or a table on the clipboard with its formatting |
| `visible.blood` | the text of a call with every hidden character made visible |
| `secret_labels.blood` | the name of a secret where a text has its placeholder, for drawing only |
| `paste_menu.blood` | the question what becomes of a very long paste |

## Rules

- The task of the screen never waits for the session. `App` puts what it wants into `wishes`; other tasks carry it out and answer by mail.
- `UserCommands.hear_input` hears first of everything that would go to the agent. An extension may take it over, change it or refuse it.
- `UserCommands.extension_commands` names the commands of extensions. One goes to the program at once as `HostAsk.RunExtension`, also while the agent works, and never to the agent. omb's own names and the user's files come first.
- Models, accounts and other sessions are the program's: the screen puts a `HostAsk` into `wishes`, and `ca_cli/screen_host.blood` answers in a task of its own. So this package needs none of their services.
- What a user types into a login goes to whoever asked and nowhere else: not into the history of prompts, a wish or a frame.
- A login that has asked something keeps the keyboard and its place, whatever comes meanwhile. When it goes away by itself, keys and pastes come to nothing until the user pauses (`Hush`).
- `App` is a plain value without services, so tests need no terminal and no session.
- The transcript shows the texts that the session sends out, in which secrets are already replaced. Nothing here puts them back.
- Charts are drawn by a task of their own (`charts.blood`) from the text that the transcript shows. Neither the session, nor a file, nor the model hears of them.
- Text from a model, a tool or a file goes through `shown_text` before it is drawn, and the text of a call in a question through `visible_rows`.

## Questions

A call may only run after an answer that is the user's own:

- The question shows all `facts` of the call: each argument uncut, the directory of a command, and files at their real place. Characters that a terminal hides stand there as `\x1b` or `\u{202e}`, long runs of blanks as their number.
- What does not fit scrolls. Approving works only once every row was on the screen, and half a second after that. Another width starts this again.
- No answer is chosen at first. Enter does nothing until the user has moved to one.
- Escape, Ctrl+C, a stopped call and the end of the screen deny.

## In Tern

With `tui.native` the same `App` is described to Tern instead of being painted. Each view has both forms next to each other: `ui.is_native()` chooses. What has no form for Tern yet is made with `painted(..)`, and Tern gets its rows.

- **Seen** is what Tern has acknowledged while a window shows the pane (`Screen.is_shown`). When no window does, or Tern has lost something, `App.lost_sight` begins the half second of a question anew. Tern can still have the pane behind another window; omb cannot know that.
- **A click is no key**, so the rules for keys do not cover it. Every handler of one asks for itself whether that part has the user's attention: `App.takes_send`, `App.field_has_keys`, `App.is_for_question`.
- **An answer that lets a call run** needs that the look of the question, with its mark, is the one Tern has drawn last (`Question.takes_yes`).
- **What Tern submits** (`send`) becomes a `Said` that is `plain`, `foreign` and has `no_files`.
- **The field has the focus only while it gets the keys.** Tern draws at once what is typed into a focused field, and that could be the password for a login.
- Markdown of others goes through `ui.markdown`, output of programs through `omb_tui.only_colors`.

## Consoles

`Ui.console` shows a program on a terminal of its own, which exists in memory only (`omb_utils.vterm`), in the task of the call.

- The screen gets rows of text with colors, always only the newest picture. So the program cannot set the title, the clipboard, mouse or paste modes or the alternate screen of the real terminal, and there is nothing to give back after it.
- Keys and pastes go to the program through the desk and nowhere else: not into a wish, the history of prompts, the session or the log.
- The console in front has the whole keyboard; Escape ends the program. A question that comes meanwhile waits, and a program that starts while a question about a call of the session, a list, a login or a form has the keyboard waits for that. The question of an agent goes behind it.
- A console that is put away (`ConsoleKeys.away`) gets no key and does not come to the front by itself. Its program runs on.
- After the end the console stays until no key came for half a second, so that the rest of a password does not land in the field.


## Who has the keyboard

- Whoever has it keeps it, and its place: a console, a login that has asked something, a form that the user has gone into, and an open list or the settings. A question about a call that comes meanwhile waits, and a line above the status line says so (`App.call_waits`); it is opened anew when they are done (`App.open_waiting`), so its time begins then.
- A question that stops nobody (`Desk.ask_trust`: may the programs that a project names start?) stands behind questions about calls, forms, logins and consoles, and each of them makes it be read anew. With anything written in the prompt no key answers it, and a yes is given only by marking it and Enter, never by Ctrl+Enter. The question before a plugin is changed (`Desk.ask_plugin`) is of the same kind; there "no" is marked from the start.
- A form of an MCP server stands beside the prompt until Tab goes into it. Escape gives the keyboard back and keeps what is filled in; Escape at the prompt closes the form.
- What goes away by itself while the user types into it leaves a pause, in which keys and pastes come to nothing (`Hush`).
- omb does not leave for another session while the user types.
- After an ask that brings a login (`/login`, a secret in `/settings`) no key and no paste counts until its first question has been seen, because the secret may be in them already (`LoginWanted`). A login that waits for the browser drops what is typed, but lets a question about a call come in front. Escape gives it up; a program that is done without a login ends it (`HostDone`).

## Screens of other packages

A big screen, such as `/settings` or `/tree` (`overlay.blood`), is a package of its own below this one: it depends on `omb_tui` and not on `omb_ca_tui`. It is a plain value with two methods, and it needs no services:

```blood
pub struct TreeView { nodes: Vec<Node>, at: u64 = 0 }
pub enum TreeWish { Open(str), Rename { id: str, name: str } }
pub enum TreeDid { Taken, Closed, Wish(TreeWish) }

pub fn TreeView.key(mut v: TreeView, key: omb_tui.KeyEvent, page: u64) -> TreeDid {
    if key.kind == .Release { return .Taken }
    match key.id {
        "escape" | "ctrl+c" => return .Closed,
        "up" => v.at = v.at.saturating_sub(1),
        "pageUp" => v.at = v.at.saturating_sub(page),
        "down" => v.at = std.num.min(v.at + 1, v.nodes.len().saturating_sub(1)),
        "enter" => if key.kind == .Press && !key.after_paste && v.at < v.nodes.len() { return .Wish(.Open(v.nodes[v.at].id.clone())) },
        _ => {},
    }
    .Taken
}
pub fn TreeView.rows(v: TreeView, width: u64, height: u64, theme: omb_tui.Theme) -> Vec<str> {
    let first = (v.at + 1).saturating_sub(height)
    [omb_tui.truncate("${omb_tui.row_pointer(theme, i == v.at)}${theme.fg(.Accent, clean(v.nodes[i].name))}", width) for i in first..std.num.min(first + height, v.nodes.len())]
}
priv fn clean(text: str) -> str { omb_tui.single_line(omb_tui.replace_tabs(omb_utils.sanitize_text(text))) }
```

- `omb_ca_tui` draws the box with the title around the rows, passes every key on, and carries out the wish: `App` hands it to the program as a `HostAsk`. A wish does not close the screen.
- `rows` gives at most `height` rows of at most `width` columns, whatever the size, down to 20 by 3. It scrolls so that the selected row is among them, since `height` can change between two calls. `page` is the `height` of the last picture.
- An answer, or data that comes later, goes in through a method of its own, such as `TreeView.renamed(mut v, id, name)`. Say in the screen when it waits for one.
- A paste arrives as a key with an empty `id`, its text in `text`, on one line. Enter counts only with `kind == .Press` and without `after_paste`.
- Text from a file, a model or a tool goes through `omb_tui.replace_tabs(omb_utils.sanitize_text(text))` and `omb_tui.single_line` before it gets colors.
- A secret that the user types never leaves a screen as a wish. Ask for it with the form of a login (`Desk.with_login`, `Desk.ask_login`).
- Tests call `key` and `rows` with a theme from `omb_tui.plain_theme()`.

## Tests

`screen_tests.blood` runs the app on a terminal in memory.

`oracle/screens.py` starts omp or omb on a pseudo-terminal against a scripted model, does what a user would do, and writes the screens to files. It also says what the program left behind: modes of the terminal, line settings, processes. Run it for both programs and compare the two directories:

```sh
python3 packages/ca_tui/oracle/screens.py omp <scratch directory> <directory of the installed omp>
python3 packages/ca_tui/oracle/screens.py omb <scratch directory> <omb program>
diff -r <scratch directory>/omp <scratch directory>/omb
```

It needs `bun`, and starts itself under `scripts/offline`.

`native_tests.blood` and `question_tern_tests.blood` run the app against a Tern in memory. `oracle/tern_record.py` does it with the whole program on a pseudo-terminal: it answers as Tern does, or not at all, clicks, submits, hides the pane, and writes the tree and every message to files. No Tern is needed, and none is touched:

```sh
python3 packages/ca_tui/oracle/tern_record.py omp <scratch directory> <directory of the installed omp>
python3 packages/ca_tui/oracle/tern_record.py omb <scratch directory> <omb program>
```
