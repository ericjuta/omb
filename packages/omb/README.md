# omb

oh-my-pi in Blood. So far it answers prompts with `-p`, as text or as JSON lines, with the tools `read`, `write`, `edit`, `grep`, `ast_grep` (when `astGrep.enabled` is on), `ast_edit`, `glob`, `bash`, `web_search`, `task` and `wait`. `read` also opens web addresses, and `@path` in a prompt adds the file.

`task` starts agents, which work beside the session and have no more rights than it. A command of `bash` that takes longer than a minute goes on in the background. `-p` waits for agents and for such commands; `async.printWake: false` turns that off. When omb ends, all of them end; what a command itself has left running with `&` goes on.

Keys come from the command line, `models.yml`, the environment, or the logins that omp has stored in `agent.db`. `omb login` signs in to a provider and stores the login there. A Claude subscription signs in the same way and is used in Claude Code's request shape.

## Build

Follow the [build instructions](../../README.md#build-and-test) for Linux x86_64 or the [experimental macOS arm64 guide](../../docs/macos.md). With Blood 0.0.28 on `PATH`, run this at the root of the repository:

```sh
export BLOOD_CACHE_MAX_GB=0 SOURCE_DATE_EPOCH=0
blood pkg fetch
mkdir -p out
blood build omb.main -o out/omb --dev --opt=1
./out/omb --version
```

This is how the program for users is built. It keeps every runtime check. Without `--opt=1` it is 1.6 times as large and a print run takes about 1.8 times the CPU time.

## Try it without touching your own data

omb uses the same files as omp: `~/.omp`, its sessions and its settings. Give omb a home of its own for the trial. On macOS this separates the files, not the Keychain. `--no-extensions` keeps extensions off, so you can try it without Bun. Replace `/path/to/omb` with the absolute path of `out/omb`:

```sh
dir=$(mktemp -d); mkdir -p "$dir/work" && cd "$dir/work"
env -i PATH="$PATH" HOME="$dir" XDG_CONFIG_HOME="$dir/c" XDG_DATA_HOME="$dir/d" XDG_STATE_HOME="$dir/s" XDG_CACHE_HOME="$dir/x" \
    ANTHROPIC_API_KEY="$ANTHROPIC_API_KEY" /path/to/omb --no-extensions -p --model anthropic/claude-sonnet-4-5 "Say hello"
```

With a server of your own, write its provider into `models.yml` first. `apiKey` is the name of the variable that holds the key:

```sh
dir=$(mktemp -d); mkdir -p "$dir/work" "$dir/.omp/agent" && cd "$dir/work"
cat > "$dir/.omp/agent/models.yml" <<'END'
providers:
  mine:
    baseUrl: http://127.0.0.1:2455/v1
    api: openai-responses
    apiKey: MY_KEY
    models:
      - id: gpt-5
        name: gpt-5
        reasoning: true
        contextWindow: 200000
        maxTokens: 32000
END
env -i PATH="$PATH" HOME="$dir" XDG_CONFIG_HOME="$dir/c" XDG_DATA_HOME="$dir/d" XDG_STATE_HOME="$dir/s" XDG_CACHE_HOME="$dir/x" \
    MY_KEY="$MY_KEY" /path/to/omb --no-extensions -p --model mine/gpt-5 "Say hello"
```

`-c` goes on with the last session of the directory, in omp too. Tools run without asking unless you pass `--approval-mode always-ask`, which refuses them because there is nobody to ask. Without `-p`, on a terminal, omb opens its interactive mode, where that flag makes it ask you.

## What is missing

- Rules with a `question` do nothing; omb warns about yours. Rules with a `condition` or an `astCondition` interrupt the model as in omp.
- A long conversation is made smaller in the ways of `compaction.methodOrder`, one after the other until one works: `remote`, `snapcompact`, `handoff`, `shake` and `soft`. omb passes over `spotlight`, a service of omp's makers, and `smolscan`. `compaction.remoteEndpoint` counts only in your own settings, never in a project's.
- Your extensions run in Bun (1.5.0 or newer), in a process of their own for each session. omb does not have all that they can use yet (`packages/ca_exthost/PARITY.md`). When one registers something that is missing, omb names it and does not start, because the extension may be there to forbid something. `--no-extension <name or path>` starts without that one, `--no-extensions` without any. `disabledExtensions` in your settings leaves one out for good, in omp too, which reads the same file. Extensions of a project do not run before you have allowed them. omb asks on the screen, and a yes counts from the next session on (`/new`), until one of their files changes. With `-p` it only names them.
- omb has the provider `fireworks-nexus` itself: sign in with `/login fireworks-nexus`, or set `FIREWORKS_NEXUS_API_KEY`. Leave the extension omp-fireworks-nexus out with `--no-extension omp-fireworks-nexus`; an extension cannot replace a provider that omb has.
- A provider that omb has gets its key from your `~/.omp/agent/models.yml` too, also from a command, which has 10 seconds. A project cannot set it:

  ```yaml
  providers:
    fireworks-nexus:
      apiKey: "!op read 'op://<vault>/<item>/<field>'"
  ```
- The default `bash.engine: embedded-process` runs omb's shell in a separate process. The shell keeps its state between commands. Use `embedded` to run it inside omb, or `bash` to use the installed bash. `OMB_SHELL_ENGINE` overrides the setting for one start. If a worker dies, omb reports the loss and starts a fresh worker for the next command. It does not retry the interrupted command. See `packages/ca_exec/PARITY.md`.
- Commands get the variables of a project's `.envrc` when you have `direnv` installed, have run `direnv allow`, and have allowed omb to load the file. omb asks on the screen and shows what is in it. `bash.direnv: off` turns it off.
- The output of some commands, such as `make` or `git log`, is shortened before the model reads it, as in omp. The whole of it is in a file that the model can read. `shellMinimizer.enabled: false` turns that off.
- omb reads and checks all settings of omp, but a setting of a part that omb does not have does nothing. Of the parts that it has, these among others do nothing yet: `compaction.asyncEnabled`, `compaction.idle*`, `images.describeForTextModels`, `retry.waitForUsageReset` and `ttsr.judge`. The other settings `ttsr.*` count from the start of a session.
- The interactive mode holds a conversation, with questions before calls, but omp has many commands that omb lacks; omb names them when you type one. `packages/ca_tui/PARITY.md` lists the rest.

`packages/ca_cli/README.md` says which flags work, and `PARITY.md` what is missing.

## Compare with omp

`oracle/replay.py` runs both programs against a scripted model on 127.0.0.1 and prints every difference in the output, the requests and the session file. Its first lines say how to use it.

`oracle/logins.py` gives omb made-up logins and servers on this machine. It checks which requests carry a login, that two processes renew one only once, that settings about accounts hold, and that `omb login` keeps keys to itself:

```sh
python3 packages/omb/oracle/logins.py <empty scratch directory> <omb program>
```

`oracle/shell_room.py` checks the `embedded-process` engine and the default worker startup and recovery: a variable that stays, a git command, a shell process that is killed during a command and what it leaves, a server after a shell that ended well, and the time and memory against `embedded`. With the default engine it also looks that `kill` of a job leaves no program running, that `>(tee log)` gets every line, and that the model hears once of a program behind `&` and never of a named service.

```
python3 packages/omb/oracle/shell_room.py <empty scratch directory> <omb program>
```

`oracle/project_servers.py` compares what the two do with MCP servers: which ones start under which settings, which of their tools the session and its agents can call, and what the model hears when a call is refused. `project_servers.json` has what omp did; `record` with the directory of the installed omp writes it again. `compare` also runs omb with a server that dies during a call:

```sh
python3 packages/omb/oracle/project_servers.py compare <empty scratch directory> <omb program>
```

`oracle/checkpoint.py <empty scratch directory> <omb program> [<directory of an installed omp>]` lets one program go on with a session of the other: the notebook, a new context window, a checkpoint that is still open, and a skill that the agent wrote.

`oracle/services.py <empty scratch directory> <omb program>` starts named services with a scripted model. It checks what `omb ps` does with them, what they get from their session, when the daemon starts and ends, and what is left when it is killed. `omb ps stop` must send one `TERM` and wait for an `EXIT` trap of two seconds, on pipes and on a terminal.

`oracle/settings_end.py <empty scratch directory> <omb program>` changes a setting while somebody else holds the lock of `config.yml`, and ends omb by Ctrl+C, `/exit`, SIGTERM, SIGHUP or by closing the terminal. omb must wait for the save, and the screen must not call the change saved before.

`oracle/history_locked.py <empty scratch directory> <omb program>` holds `history.db` locked while the user sends a prompt, presses Escape and leaves. No key may wait for the lock, and a prompt must reach the file or the log must say that it is missing.

`oracle/signal_in_command.py <empty scratch directory> <omb program>` has a command of the model end omb with SIGTERM and finish at once. Its result must not go to the model.

`oracle/hub.py <empty scratch directory> <omb program>` plays `/hub`: the list of agents, the transcript of one, a message to it, stopping and reviving one, and beside it the branch in the status line, `/jobs` and `/tools`.

`oracle/plan_mode.py <empty scratch directory> <omb program>` plays `/plan`: what the agent may write, the review with a note, an approval that goes on here and one that begins a new session, and planning that goes on after a restart. An Enter at the moment the plan comes up must approve nothing. `oracle/plan_agents.py`, called the same way, wakes an agent while the session plans and again after the approval, begins with planning, and goes on planning after `/move` and `/clear`.

`oracle/going_on.py <empty scratch directory> <omb program>` plays the work that goes on by itself: `/queue`, `/pause`, `/goal` and `/loop`. Above all it looks what stops each of them and that no request follows. `oracle/launch_choices.py`, called the same way, looks with `-p` what `--plan-yolo`, `--fork`, `--models` and `--skills` send.

`oracle/isolated.py <empty scratch directory> <omb program>` lets agents work in a copy of the repository, once with cloned files and once with `git worktree add`. The user allows the changes of one, refuses those of the next, and stops the third in `/hub`. It checks the files, the saved patches, and that no copy, commit, branch, worktree or program is left. The scratch directory must be on a filesystem that clones files, such as XFS or Btrfs.

`oracle/agent_asks.py <empty scratch directory> <omb program>` plays agents whose commands need an approval: two that ask at once, one that is stopped while its question waits, an answer for one agent, a no, the refusal with `-p`, and a call that is longer than the screen.

`oracle/crowd.py <empty scratch directory> <omb program>` starts twelve agents, more than can run at once, and looks that none is refused and all end well. How they meet differs from run to run, so play it several times.

`oracle/one_tool.py <empty scratch directory> <omb program>` runs `omb read`, `find`, `search` and `render-system` without a login and with a judge that is played on 127.0.0.1: what they print, their status, when MCP servers start, that secrets stay hidden, and that no session is left.

`oracle/autonomy.py <empty scratch directory> <omb program>` plays a session in the mode `yolo` with `bash.gitGuard` on, in which nobody presses a key after `/goal set`: programs in heredocs that only speak of git, git in every plain way of writing it, and a project whose question stays open. No call may wait, the goal must be reached, and what git would throw away must still be there. It does so with omb's own shell and with bash.

`oracle/search_cap.py <empty scratch directory> <omb program>` looks that a web search with a key is refused at the cost limit, and that one without a key is sent all the same.

`oracle/project_rules.py <empty scratch directory> <omb program>` plays a project whose settings loosen the user's rules: the question at 80 columns, a no, a yes, a changed value, and the line that a run with `-p` writes.

`oracle/linked_home.py <empty scratch directory> <omb program>` starts omb with an extension where `~/.bun` and other parts of the home are links to another disk, with and without a `.git` beside them, and looks which Bun runs.

`oracle/agent_keys.py <empty scratch directory> <omb program>` runs agents with the models of four providers and two accounts of one of them at the same time, and reads from each request whose key it brought. Play it when something changes in how requests get their keys.

`oracle/envrc.py <empty scratch directory> <omb program>` plays a project with an `.envrc` and a `direnv` of its own. With `secrets.enabled: on` no request may hold the password that the file sets, though each command has it. On a small screen the question takes no yes before the end of the file was seen, and a file that is too long is refused.

`oracle/agent_threads.py <empty scratch directory> <omb program>` counts the threads that an agent really holds, while it waits for its model and while it runs a command, and compares them with `SESSION_TASKS`. It prints who holds them. Play it when a stage of a session gets or loses a task. The program needs its symbols.

`oracle/mcp_room.py <empty scratch directory> <omb program>` adds MCP servers while as many agents work as fit: the one without threads waits, Escape ends the wait with nothing written, and it goes on when agents are done. It does that also with an extension and a memory, ends omb by a signal meanwhile, and without any server.

`oracle/command_words.py <empty scratch directory> <omb program>` gives omb the words that omp takes as commands. At one that omb lacks it must end with status 2 before it writes a file or sends a request, and behind `--` the same word must reach the model. A slash command after `-p` must end the same way, and a path that looks like one must be sent.

`oracle/many_commands.py <empty scratch directory> <omb program>` works on the screen while agents run more commands than the host has processors: a command of the user, an answer of the model and Escape must each come within a second, `/exit` and SIGTERM must end omb within five. Then beside eight agents with one command each, which take the last tasks: a prompt is answered, and a tool asks another model about a picture.

`oracle/plugins.py <empty scratch directory> <omb program>` plays `omb plugin` and `omb install` at a real terminal, with a folder and with Git repositories of this machine: the question, a no, a yes, `doctor` with a changed file, `disable`, `enable` and `uninstall`, that an extension on trial has no terminal and may not change its own files, and the refusals without a terminal and in the shell of an agent. It needs Bun.

`oracle/worktree.py <empty scratch directory> <omb program>` plays agents with a copy of the repository: the question about a patch with a link, and `omb worktree` with a copy in use and one left by an omb that was killed.

`oracle/pictures.py <empty scratch directory> <omb program>` pastes pictures on a terminal of its own: by path, as a terminal sends them (OSC 5522), and broken ones; then `-c` must still have them. It also gives pictures as `@file`, on the screen and with `-p`, and one on stdin, which is refused.

`oracle/folders.py <empty scratch directory> <omb program>` plays `--add-dir`, `/add-dir`, `/remove-dir`, `/dirs` and `/move`: what the model gets of further folders, that nothing of another project starts or loosens a rule before a yes, and that the password of the first project and the user's own stay hidden after a move, from an agent and in a new process.

`oracle/restart.py <empty scratch directory> <omb program>` enters `/restart` on a terminal of its own: the same process must go on as a new run with the same session.

`oracle/handoff.py <empty scratch directory> <omb program>` makes the conversation smaller with `/handoff`, `/handoff --local` and `/compact <method>` on a terminal of its own, and looks at what the model gets afterwards.

`oracle/typed_ahead.py <empty scratch directory> <omb program>` types a second message at many moments while a program of `bash` with `pty: true` opens and ends. Each must reach the model, or the screen must say that keys were not taken. A password that is typed beyond the end of its program, or only after it, may be nowhere.
`oracle/search_cap.py <empty scratch directory> <omb program>` looks that a web search with a key is refused at the cost limit, and that one without a key is sent all the same.

`oracle/project_rules.py <empty scratch directory> <omb program>` plays a project whose settings loosen the user's rules: the question at 80 columns, a no, a yes, a changed value, and the line that a run with `-p` writes.

`oracle/linked_home.py <empty scratch directory> <omb program>` starts omb with an extension where `~/.bun` and other parts of the home are links to another disk, with and without a `.git` beside them, and looks which Bun runs.

`oracle/agent_keys.py <empty scratch directory> <omb program>` runs agents with the models of four providers and two accounts of one of them at the same time, and reads from each request whose key it brought. Play it when something changes in how requests get their keys.

`oracle/envrc.py <empty scratch directory> <omb program>` plays a project with an `.envrc` and a `direnv` of its own. With `secrets.enabled: on` no request may hold the password that the file sets, though each command has it. On a small screen the question takes no yes before the end of the file was seen, and a file that is too long is refused.

`oracle/agent_threads.py <empty scratch directory> <omb program>` counts the threads that an agent really holds, while it waits for its model and while it runs a command, and compares them with `SESSION_TASKS`. It prints who holds them. Play it when a stage of a session gets or loses a task. The program needs its symbols.

`oracle/mcp_room.py <empty scratch directory> <omb program>` adds MCP servers while as many agents work as fit: the one without threads waits, Escape ends the wait with nothing written, and it goes on when agents are done. It does that also with an extension and a memory, ends omb by a signal meanwhile, and without any server.

`oracle/command_words.py <empty scratch directory> <omb program>` gives omb the words that omp takes as commands. At one that omb lacks it must end with status 2 before it writes a file or sends a request, and behind `--` the same word must reach the model. A slash command after `-p` must end the same way, and a path that looks like one must be sent.

`oracle/many_commands.py <empty scratch directory> <omb program>` works on the screen while agents run more commands than the host has processors: a command of the user, an answer of the model and Escape must each come within a second, `/exit` and SIGTERM must end omb within five. Then beside eight agents with one command each, which take the last tasks: a prompt is answered, and a tool asks another model about a picture.

`oracle/plugins.py <empty scratch directory> <omb program>` plays `omb plugin` and `omb install` at a real terminal, with a folder and with Git repositories of this machine: the question, a no, a yes, `doctor` with a changed file, `disable`, `enable` and `uninstall`, that an extension on trial has no terminal and may not change its own files, and the refusals without a terminal and in the shell of an agent. It needs Bun.

`oracle/worktree.py <empty scratch directory> <omb program>` plays agents with a copy of the repository: the question about a patch with a link, and `omb worktree` with a copy in use and one left by an omb that was killed.

`oracle/pictures.py <empty scratch directory> <omb program>` pastes pictures on a terminal of its own: by path, as a terminal sends them (OSC 5522), and broken ones; then `-c` must still have them. It also gives pictures as `@file`, on the screen and with `-p`, and one on stdin, which is refused.

`oracle/folders.py <empty scratch directory> <omb program>` plays `--add-dir`, `/add-dir`, `/remove-dir`, `/dirs` and `/move`: what the model gets of further folders, that nothing of another project starts or loosens a rule before a yes, and that the password of the first project and the user's own stay hidden after a move, from an agent and in a new process.

`oracle/restart.py <empty scratch directory> <omb program>` enters `/restart` on a terminal of its own: the same process must go on as a new run with the same session.

`oracle/handoff.py <empty scratch directory> <omb program>` makes the conversation smaller with `/handoff`, `/handoff --local` and `/compact <method>` on a terminal of its own, and looks at what the model gets afterwards.

`oracle/dials.py <empty scratch directory> <omb program>` plays `/shake`, `/force`, `/sampling` and `/skillful`: what the next requests have and lack, that a forced call still waits for a yes, what is left after `-c`, and that `-p` refuses all of them.

`oracle/own_words.py <empty scratch directory> <omb program>` checks that words of a file name no files.

`oracle/extension_command.py <empty scratch directory> <omb program>` runs a command of an extension while the agent rests, while it works and after a turn, and looks how soon its effects are there.

`oracle/nexus.py <empty scratch directory> <omb program>` plays Fireworks Nexus: keys and their sources, old model names, a wrong model that answers, the end of a sign-in and `/usage`. With `PLUGIN=<checkout of omp-fireworks-nexus>` it also checks how that plugin is turned off.

`oracle/server_redirects.py <empty scratch directory> <omb program>` has MCP servers redirect to another address, which must get no header, login, argument or refresh token.

`oracle/shared_servers.py <empty scratch directory> <omb program>` runs two sessions at the same time with one MCP server. It checks that the daemon has one process for both, that other keys mean another process, that no key is in a file or in `omb ps`, and what is left when a session or the daemon ends or is killed.

`oracle/eval_cells.py <empty scratch directory> <omb program>` runs cells of `eval` in Python and JavaScript: state, output, an exception, a figure, `read`, `write`, `sh` and `tool.<name>`, `%load`, a timeout and a reset. In the interactive mode it allows a cell, stops it with Escape and checks that the state is still there. With omb alone it also runs `eval` in an agent, in two sessions at once, with `completion()` and `agent()`, and kills omb while a cell runs. With `--omp <directory of the installed omp>` it plays the same against omp.

`oracle/lsp.py <empty scratch directory> <omb program>` runs language servers: which ones start with `-p`, what `write` and `lsp` say, an agent with the server of its session, the question on the screen, and what is left when omb ends or is killed.

`oracle/everyday.py <empty scratch directory> <omb program> <directory of the installed omp>` works a day in one project: on the screen with `read`, `edit`, `bash`, `eval`, a tool of an MCP server, `ask`, `todo`, an agent, a skill, `/compact`, `/tree` and `-c`, then with `-p`. Afterwards no process, lock or temporary file may be left, and omp must send the same conversation as omb when it goes on with each session. `--with trust` and `--with extension` add the question about a project's servers and an extension of the user.

`oracle/model_view.py` compares what the model sees when no `--tools` is given: the first request in an empty directory and in a git project with `AGENTS.md`, a rule and a skill, and 28 tool calls that the descriptions promise. Run it against each release build:

```sh
python3 packages/omb/oracle/model_view.py <scratch directory> <directory of the installed omp> <omb program>
```

`oracle/memory_writes.py` compares what both programs write down (`memory.backend: sharpshooter`), and lets two omb and one omp do it at the same time on the same files. It also types `/memory view`, `queue`, `sync` and `clear` on the screen. `oracle/memory_banks.py` compares the banks of `memory.backend: mnemopi`, and lets each program read what the other has stored. `oracle/memory_files.py` does that for the files of `memory.backend: local`: what a model is asked about earlier sessions, what is written, and `/memory clear`. `oracle/memory_server.py` plays a Hindsight server and compares what both send to it, and what each puts into the prompt of what it says. `oracle/two_signals.py <scratch directory> <omb program>` ends omb with two signals at once.

`oracle/memory.py` gives both programs the same remembered files (`memory.backend`) and compares the first request. It takes the same arguments and ends with status 1 when a line says FAIL:

```sh
python3 packages/omb/oracle/memory.py <scratch directory> <directory of the installed omp> <omb program>
```
