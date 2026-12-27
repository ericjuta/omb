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
- the other logins that omp has stored, except those of Claude subscriptions

In the interactive mode tools run without a question, as in omp. `--approval-mode always-ask` makes omb ask first. Before omb starts an MCP server or an extension that a project's own files name, it asks you on the screen; with `-p` it leaves out the servers that you have not allowed. It also asks once for each project before it starts language servers, because they run code of the project; `lsp.projectServers: own` in your own settings starts those that you have installed unasked. Other settings of the project it follows without asking. **Use this version only in projects you trust.**

## What is missing

- Parts of what extensions and hooks can use ([packages/ca_exthost/PARITY.md](packages/ca_exthost/PARITY.md) lists them), and custom tools and commands in TypeScript or JavaScript that are not part of an extension.
- The tools `debug`, `github` and others, and parts of `eval` ([packages/ca_eval/PARITY.md](packages/ca_eval/PARITY.md)). omb has `read`, `write`, `edit`, `grep`, `glob`, `find` when a judge model is available, `ast_grep`, `ast_edit`, `bash`, `eval` with Python and JavaScript, `web_search`, `lsp`, `task`, `wait`, `todo`, `ask`, the tools of MCP servers, and with their settings `checkpoint` and `rewind` (`checkpoint.enabled`), `context_notes` and `new_context` (`compaction.experimentalContextManagement`), `manage_skill` and `learn` (`autolearn.enabled`), `recall`, `retain`, `reflect` and `memory_edit` (`memory.backend: mnemopi`).
- The login of a Claude subscription. omb neither makes nor uses one, because only Anthropic's own programs may.
- Many of omp's commands and flags, and the modes `rpc` and `acp`. omb names what it lacks when you use it.
- All subcommands but `login` and `ps`. Take care: omb sends others, such as `omb models`, to the model as a prompt.

`packages/ca_cli/PARITY.md` and `packages/ca_tui/PARITY.md` have the details.

## Status

It tracks omp 19.8.11 and runs only on Linux x86_64.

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

You need git, rsync, Bun 1.5.0 (some tests compare with it), Clang 16 or later, `lld` (for the tests), and Blood 0.0.25. Blood is pre-alpha and changes without backward compatibility, so use that exact version.

1. Download `blood-0.0.25-linux-x86_64.tar.gz` from [Blood's releases](https://github.com/anomalyco/blood/releases/tag/v0.0.25) and unpack it into `~/.cache/omb`. To use another place, set `BLOOD` to the binary's path.
2. Run the committed packages' tests:

   ```sh
   scripts/check-head
   ```

3. Build the binary:

   ```sh
   mkdir -p out
   BLOOD_CACHE_MAX_GB=0 ~/.cache/omb/blood build omb.main -o out/omb --dev --opt=1
   ./out/omb --version
   ```

   Without `BLOOD_CACHE_MAX_GB=0` Blood deletes from its cache as soon as that holds more than 10 GB, and omb needs more.

To work on one package, use `scripts/pkg check diff` and `scripts/pkg test diff`.

[PORTING.md](PORTING.md) has the rules every package follows, and the Blood problems found so far with their workarounds.

## Licence

MIT, the same as oh-my-pi. [LICENSE](LICENSE) keeps the original copyright notices.
