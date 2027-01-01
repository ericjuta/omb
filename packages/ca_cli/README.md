# omb_ca_cli

The command line of omb, and the one place where all services of the program meet.

`run_program(words)` runs omb and returns its exit status. The program in `packages/omb` links the C code in and calls it.

| File | Holds |
|---|---|
| `args.blood` | `parse_args`, all flags of omp, and `missing_feature`, which names those omb cannot serve yet |
| `start.blood` | the directory, the prompts from stdin and `@files`, and opening the session |
| `model.blood` | which model answers and how hard it thinks |
| `program.blood` | the layers, stage by stage |
| `subagents.blood` | what stands above all sessions: jobs, agents, and the only way into the stages of a session |
| `side_questions.blood`, `side_history.blood`, `side_tern.blood` | the task that answers `/btw`, its files, and the few commands of Tern that an answer may use |
| `agents.blood` | the sessions of agents: choosing what they need, starting them, and answering what others ask of them |
| `logins.blood` | the stages for the accounts in `agent.db`, and the settings about them |
| `login_command.blood` | `omb login` and its screen, and the same login inside the interactive mode |
| `services.blood` | the connection of a session to omb's daemon, and the services of its agents |
| `shared_servers.blood` | MCP servers in omb's daemon: how a session gets there, and what the daemon has for them |
| `ps_command.blood` | `omb ps`, which shows and changes services from outside a session |
| `top_screen.blood` | the screen of the session at the top, for the questions of its agents |
| `grep_command.blood` | `omb grep`: regex search with `omb_xfs`, independent of the agent's grep tool |
| `toks_command.blood` | `omb toks`: file or literal text counts with `omb_utok` |
| `secrets_cli.blood` | `omb secrets`, and for every command with credentials: where it does not run, and how a secret comes in and goes out |
| `token_command.blood` | `omb token`: the key or the login of a provider for another program |
| `auth_command.blood` | `omb auth export`, `import` and `key` |
| `ssh_command.blood` | `omb ssh` and `/ssh`: the hosts in `ssh.json` |
| `plugin_command.blood` | `omb plugin` and `omb install`, and the question at a terminal before plugins change |
| `plugin_trial.blood` | trying the extensions of a new plugin in a process of their own, and what Bun and they may see |
| `reset_command.blood` | `omb usage reset` and `/usage reset`: listing saved resets, and using one once |
| `plugins_host.blood` | `/plugins` and `/marketplace`: the lists, the question on the screen before a plugin is changed, and what the start says about updates |
| `tool_once.blood`, `run_once.blood` | `omb read`, `find`, `search` and `render-system`: a session in memory that runs one tool for the user, or shows its prompt |
| `ttsr_command.blood`, `ttsr_scan.blood` | `omb ttsr`: the rules that watch what a model writes, listed, tried on a text, and on the files of a folder |
| `shell_console.blood` | `omb shell`: a console for the shell of `bash`, without a session |
| `subcommands.blood` | the commands of omp, and where omb stops because it does not have one |
| `worktree_command.blood` | `omb worktree`, which shows the copies of agents, removes those left by an omb that has ended, and adds a worktree |
| `session_worktree.blood` | `/wt`, and the settings `worktree.{clone,cleanSource,onStart,onExit}`: the worktrees that sessions go to |
| `hub_host.blood` | what the hub of `/model`, `/context` and `/agents` shows, and the user's choices for agents |
| `moved_names.blood` | the line, once ever, about roles and agents that go to another provider than by omp's order |
| `recent_models.blood` | the models that the user has taken last, in a file of omb's own |
| `usage_host.blood` | the two pages of `/usage`, and when a provider is asked again |
| `plugins_page_host.blood` | the page of plugins in `/settings` |
| `git_host.blood` | the task that works on the repository for `/git`, and looks every two seconds whether it has changed |
| `review_host.blood`, `review_prompt.blood` | `/review`: what is to be read, the question with the number of reviewers, and the request for the agent |
| `commit_command.blood` | `/commit`, which asks the agent to commit its own changes |
| `export_command.blood` | `/export`, `/dump`, `/fresh`, `/changelog` and `--export` |
| `fleet_host.blood`, `deeds_host.blood` | what an open `/hub` gets by itself: the opened agent as it works, numbers from transcripts, and the log of what agents did |
| `screen_host.blood` | what the interactive mode asks for: other sessions, models, thinking levels and accounts |
| `form_pictures.blood` | pictures for a form of `ask`: files that no restricted folder has, and addresses that the user has clicked on |

## Stages

Each stage in `program.blood` provides what the next one needs:

`run_program` (environment, log, signals) → `run_launch` (settings, HTTP, databases) → `run_with_settings` (models, sessions) → `run_with_models` (secrets) → `run_with_secrets` (tools) → `run_with_tools` (providers) → `run_with_host` (the session with printing), or `show_session` (the session on the terminal, with `omb_ca_tui`).

`with_subagents` and what follows it in `subagents.blood` stand above the sessions; from `enter_stages` on there is one of everything for each session, that of an agent too. `with_bash_jobs` runs the commands of a session in a task beside it and stops those that are left when the session ends.

`run_with_models` makes one `JournalCell` for the session at the top, and `Launch` lends it to the sessions of its agents. Never make another for an agent: each line of `changes.jsonl` builds on the one before.

`/new` and `/resume` end one session, with its agents and jobs, and start the next: `run_sessions` goes through `run_with_models` again with the command line that `args_after` makes.

A new service goes into the bundle of the first stage that can make it. `omb_ca_exec`'s and other packages' layers for tests never belong here.

## Tests

`args_tests.blood`, `subcommands_tests.blood` and `login_command_tests.blood` need nothing. Tests that start the program are in `packages/omb/README.md`.

## Session launch flags

| Flag | Effect for this run |
|---|---|
| `--agent-name NAME` | Selects rules whose `agents` patterns match the main agent. omb trims the name and converts it to lower case. An empty name uses `main`. Subagents retain their own names. |
| `--hide-thinking` | Hides thinking blocks on the interactive screen, including earlier messages. It does not change the model's reasoning level, the session file, JSON output or `--print-thoughts`. |
| `--no-title` | Prevents an approved plan from naming the session. It does not erase a name or disable the terminal window title. |
| `--no-pty` | Disables the interactive terminal for finite bash commands. A command that requests one runs without it and reports the fallback. This does not disable the screen or change service terminals. |

The last two flags set `PI_NO_TITLE=1` and `PI_NO_PTY=1` in the launch environment. Omitting a flag preserves the inherited value. Print and JSON runs cannot get an interactive bash terminal. None of these flags grants approval or changes the agent's permissions.
