# omb

omb is a rewrite of [oh-my-pi](https://github.com/can1357/oh-my-pi) (omp), a terminal coding agent, in [Blood](https://github.com/anomalyco/blood), a new compiled systems language. The goal is one native binary that does everything omp does and reads the same sessions, settings and databases.

**You cannot use it as an agent yet.** The `omb` binary only answers `--version`. The port goes bottom up, and only the lowest layers are done.

This is an independent project, not affiliated with oh-my-pi or Blood.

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
| Everything else | Providers, agent loop, tools, terminal UI and more | In progress or not started |

"Done" means upstream's tests that apply on Linux are ported and pass. Each package's `PARITY.md` lists what differs from upstream.

## Build and test

You need git, rsync, Bun 1.5.0 (some tests compare with it), Clang 16 or later, `lld`, and Blood 0.0.19. Blood is pre-alpha and changes without backward compatibility, so use that exact version.

1. Download `blood-0.0.19-linux-x86_64.tar.gz` from [Blood's releases](https://github.com/anomalyco/blood/releases/tag/v0.0.19) and unpack it into `~/.cache/omb`. To use another place, set `BLOOD` to the binary's path.
2. Run the committed packages' tests:

   ```sh
   scripts/check-head
   ```

3. Build the binary:

   ```sh
   mkdir -p out
   ~/.cache/omb/blood build omb.main -o out/omb --dev --opt=1
   ./out/omb --version
   ```

To work on one package, use `scripts/pkg check diff` and `scripts/pkg test diff`.

[PORTING.md](PORTING.md) has the rules every package follows, and the Blood problems found so far with their workarounds.

## Licence

MIT, the same as oh-my-pi. [LICENSE](LICENSE) keeps the original copyright notices.
