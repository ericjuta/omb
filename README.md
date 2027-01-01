# omb

omb is a rewrite of [oh-my-pi](https://github.com/can1357/oh-my-pi) (omp), a terminal coding agent, in [Blood](https://github.com/anomalyco/blood), a new compiled systems language. The goal is one native binary that does everything omp does and reads the same sessions, settings and databases.

**This is an early version.** You can work with it as a coding agent in the terminal, but it lacks much of what omp has, and it has had little use outside of its tests. [What is missing](#what-is-missing) names the largest gaps.

This is an independent project, not affiliated with oh-my-pi or Blood.

## Start it

[Build it](#build-and-test) first and put `out/omb` in your `PATH`. Then, in the directory of your project:

```sh
omb                        # the interactive mode
omb -p "What is in here?"  # one prompt, the answer as text
```

If you use omp, omb also loads your extensions and hooks from there: programs in TypeScript or JavaScript that add tools and commands, or check what the agent does. They need [Bun](https://bun.sh) 1.5.0 or newer; without extensions you do not need it. omb cannot serve everything that they may use yet. When one needs something that is missing, omb does not start, because that extension may be there to forbid something. It names the extension and what is missing, and prints the option that leaves it out, such as `--no-extension '/home/you/.omp/agent/extensions/guard.ts'`. `--no-extensions` starts without any. Extensions that a project brings along only run after you have said yes to them on the screen.

omb reads and writes the same files as omp: `~/.omp` with its settings, logins and sessions. For your first try, give it a home of its own; [packages/omb/README.md](packages/omb/README.md) shows how.

A model can come from:

- a provider with an API key, from its usual variable (such as `ANTHROPIC_API_KEY`), from `models.yml` or stored by `omb login`
- a server of your own that speaks a provider's protocol, such as codex-lb, entered in `models.yml`; `packages/omb/README.md` has an example
- a login, such as that of a Claude or ChatGPT subscription: `omb login` signs in, and omb also uses the logins that omp has stored

In the interactive mode tools run without a question, as in omp. `--approval-mode always-ask` makes omb ask first. Before omb starts an MCP server or an extension that a project's own files name, it asks you on the screen; with `-p` it leaves out the servers that you have not allowed. It also asks once for each project before it starts language servers, because they run code of the project; `lsp.projectServers: own` in your own settings starts those that you have installed unasked. Other settings of the project it follows without asking. **Use this version only in projects you trust.**

## What is missing

- Parts of what extensions and hooks can use ([packages/ca_exthost/PARITY.md](packages/ca_exthost/PARITY.md) lists them), and custom tools and commands in TypeScript or JavaScript that are not part of an extension.
- The tools `debug`, `github` and others, and parts of `eval` ([packages/ca_eval/PARITY.md](packages/ca_eval/PARITY.md)). omb has `read`, `write`, `edit`, `grep`, `glob`, `find` when a judge model is available, `ast_grep`, `ast_edit`, `bash`, `eval` with Python and JavaScript, `web_search`, `lsp`, `task`, `wait`, `todo`, `ask`, the tools of MCP servers, and with their settings `checkpoint` and `rewind` (`checkpoint.enabled`), `context_notes` and `new_context` (`compaction.experimentalContextManagement`), `manage_skill` and `learn` (`autolearn.enabled`), `recall`, `retain`, `reflect` and `memory_edit` (`memory.backend: mnemopi`).
- Many of omp's commands and flags, and the modes `rpc` and `acp`. omb names what it lacks when you use it.
- For an unsupported command such as `omb bench`, omb stops rather than sending the command as a prompt.

`packages/ca_cli/PARITY.md` and `packages/ca_tui/PARITY.md` have the details.

## Search and count locally

`omb grep -g '*.blood' -C 1 'fn run_' packages/ca_cli` searches files and shows one line of context. Use `-f` for file names or `-c` for counts per file.

`omb toks README.md` compares token counts by encoding. `omb toks --json "hello world"` counts literal text unless it names a file. Estimates are marked separately. Neither command needs a login or starts a session.

## Keys, logins and saved resets

- `omb secrets add NAME` asks for a secret and hides what you type. `omb secrets` lists the names.
- `omb token PROVIDER | program` gives a key or a token to a program. `omb auth export > FILE` and `omb auth import FILE` take your keys and logins to another machine, and `omb auth key` shows the key that encrypts them. `omb auth key -` takes a new one from stdin: close every omb and omp before that. It keeps the previous key in a file beside `agent.db` and names it, because other profiles, backups and a session that is still open may need it. When you go back to that key, the file goes. On a terminal, `token`, `auth export` and `auth key` print only with `--reveal`. A token of a Claude subscription is never given out.
- `omb ssh add NAME --host ADDRESS` saves a host for this project, or with `--scope user` for all of them.
- `omb usage reset` lists the rate-limit resets that your accounts have saved, and `omb usage reset PROVIDER/ACCOUNT:RESET` spends one. It asks first, because a spent reset is gone; in a script `--yes` with the full name answers for you.

omb refuses these commands in the shell of an agent and in its `eval` cells. That stops accidents. It is no security boundary: an agent's commands run as you, so a command that sets out to can still read your keys and logins.

## Plugins

A plugin is a package that adds tools, commands, skills, hooks or MCP servers. omb uses those that omp has installed, and installs new ones itself:

```sh
omb plugin marketplace add owner/repo   # a marketplace is a list of plugins, here in a repository on GitHub
omb plugin install name@marketplace     # a plugin from it
omb install github:user/repo            # one from a Git repository
omb install ./my-plugin                 # your own folder, used where it is
omb plugin list
```

**What omb asks.** Before it installs, links or upgrades a plugin, adds a marketplace, or turns on something with code, omb shows where it comes from, what it adds, what of it runs, and what is new since your last yes. Only `y` or `yes` goes on, and no flag answers for you. `uninstall`, `disable`, `config` and removing or updating a marketplace ask nothing, because the command that you typed is the decision. Each of these changes needs a terminal, and omb refuses it in the shell of an agent.

**What a yes means.** omb then loads the plugin's extensions once, to see that they work. This trial runs their code with your rights. It is no sandbox: the code can read your files and use the network. omb only keeps the variables with your keys and your terminal from it, and ends it after a minute. An extension that fails, or that changes the plugin's own files, is not installed. After that the code runs in your sessions without another question, so say yes only to a plugin that you trust.

`omb plugin doctor` tells whether the files are still those that you said yes to. omb never upgrades a plugin by itself; `omb plugin upgrade` does.

## Run one tool yourself

`omb read src/a.ts:1-40` shows what the agent's tool `read` gives for a file, an archive member, a web page or an address such as `skill://name`. A local file needs no login and no model.

`omb find "where is the retry budget computed?" src` searches by meaning with your `judge` model. Without one it shows the lines with the words and ends with status 1. `--json` prints everything, `--no-judge` asks nobody.

`omb search --recency week "blood language"` searches the web with the model of the role `web`, or with the one that `--model` names.

`omb render-system` prints the system prompt that a new session here would send, and `--tool bash` what the model reads about one tool. Nothing is sent.

These commands keep no session. Secrets are hidden as they are from a model, and what a request has cost is printed on stderr. The setting `session.maxCost` holds.

## Start it your way

- `/modelpreset save deep` keeps the models of all roles and the thinking level under a name. `/modelpreset switch deep` goes to them, and `omb --preset deep` starts with them.
- `omb --offline` asks no provider but that of the session's model for anything beside the conversation. It is no firewall: commands, MCP servers and the pages that the agent opens still reach the network. `--no-judge` does the same for judges alone.
- `omb --profile work --alias omb-work` makes a command `omb-work` for bash, zsh, fish or PowerShell that starts omb with this profile. omb changes only its own lines in the file of your shell, and refuses a name that is taken.
- `eval "$(omb completions bash)"` lets Tab complete commands, flags, models and sessions. For zsh write `zsh`; for fish, `omb completions fish > ~/.config/fish/completions/omb.fish`.
- `omb --motion none` keeps the screen still, and `reduced` moves less. `--spinner-interval` and `--max-fps` set the details. `/settings` has the same for good.
- `omb --license` prints the licences of omb and of what is part of it.

## Record the screen

`/record` starts a recording of the conversation on your screen, and a second `/record` ends it. `omb play` shows the newest one, and `omb play FILE -s 2 -i 1` another one at double speed with no pause longer than a second. Space pauses, and `q` ends it.

omb hides the secrets that it knows and texts that look like keys. Look at a recording before you give it away: a secret that omb did not know when it was shown is in it.

## See what a session did

`/stats` opens a page about the use of all sessions, and `/trace` opens it at this one. `/local` lists the files that the agent has put into `local://` and opens one in your editor.

## Try rules and the shell

`omb ttsr list` shows the rules that stop a model while it writes. `omb ttsr test 'const x: any = 1'` tries them on a text, and `omb ttsr scan src` on the files of a folder. No model is asked.

`omb shell` is a console for the shell in which the agent's `bash` commands run. Ctrl+C stops a command, and `.exit` leaves.

## Status

omb tracks omp 19.8.11. Linux x86_64 is the reference platform. [macOS arm64](docs/macos.md) is experimental.

| Package | What it does | State |
|---|---|---|
| `diff` | Line and word diffs | Done |
| `wire` | Shared protocol types and their JSON | Done |
| `vfs` | Virtual filesystem used by the shell and file tools | Done |
| `utils` | Prompt rendering, archives, Markdown, HTML, logging, processes and other helpers | Done, except Mermaid diagrams |
| `iso` | Isolated copies of a working tree | Done; btrfs and ZFS untested on real filesystems |
| `idna` | International host names, as in `new URL` | Done |
| `sqlite` | SQLite 3.54.1 with the behaviour of `bun:sqlite` | Done |
| `js_regex` | JavaScript regular expressions, matching Bun | Done |
| `js_date` | JavaScript dates, matching Bun | Done |
| `regex_rs` | Regular expressions matching the Rust `regex` crate | Done |
| `pcre2` | Perl-compatible patterns, PCRE2 10.50 | Done |
| `omptype` | ArkType-compatible schema validation and JSON Schema | Done |
| `web` | Readable text from web pages, with 75 site handlers | Done |
| Everything else | Providers, agent loop, tools, terminal UI and more | Usable in part, see above |

"Done" means upstream's tests that apply on Linux are ported and pass. Each package's `PARITY.md` lists what differs from upstream.

## Build and test

Use [Blood 0.0.28](https://github.com/anomalyco/blood/releases/tag/v0.0.28) exactly. Other versions can reject the same source.

- Linux x86_64 with glibc: install Git and Clang 16 or later. At runtime you need OpenSSL 3 and libsecret. Download `blood-0.0.28-linux-x86_64.tar.gz`.
- macOS arm64: install the Xcode Command Line Tools with `xcode-select --install`. Run `brew install openssl@3`. Download `blood-0.0.28-macos-arm64.tar.gz`. The [Mac guide](docs/macos.md) has the full commands and known limits.

Check the archive against `SHA256SUMS.txt` in the release. Unpack it into `~/.cache/omb` with `blood` directly in that directory. From the root of the repository, run:

```sh
export PATH="$HOME/.cache/omb:$PATH"
export BLOOD_CACHE_MAX_GB=0 SOURCE_DATE_EPOCH=0
blood pkg fetch
mkdir -p out
blood build omb.main -o out/omb
./out/omb --version
```

The build needs 22 GiB of free memory and swap together, with one job as with eight, and takes about 11 minutes on eight processors. `scripts/install` checks that first, builds, tests the program and installs it. The build also needs more than Blood's default 10 GB cache. `BLOOD_CACHE_MAX_GB=0` stops Blood from deleting files during the build. Run one build at a time.

For tests, install `lld` with `ld.lld` on `PATH`, rsync and [Bun 1.5.0](https://github.com/oven-sh/bun/releases/tag/bun-v1.5.0). Some tests compare their results with Bun.

```sh
blood test packages/diff  # one package, all from the working tree
scripts/pkg test diff     # check changed inputs, then test diff with dependencies from HEAD
scripts/pkg check diff    # alternative when you want only the check
scripts/quick             # check the working tree with and without tests
scripts/check-head        # check and test the whole committed workspace
```

For local feedback, `scripts/pkg test` already checks changed inputs. Do not run a separate check first unless you need its result before testing. `scripts/test-pkg` exercises staging and invalidation in a temporary repository. When you are not sure which packages a change affects, commit the change in an isolated checkout and run `scripts/check-head` there. Always run it on the exact commit before publication, even if the package tests passed.

The workspace scripts use `~/.cache/omb/blood` by default. If you installed Blood elsewhere, set `BLOOD` to its absolute path. `scripts/workspace` prints the manifest for the packages in the working tree.

[PORTING.md](PORTING.md) has the rules every package follows, and the Blood problems found so far with their workarounds.

## Licence

MIT, the same as oh-my-pi. [LICENSE](LICENSE) keeps the original copyright notices.
