# Extension host

The JavaScript side of omb's extensions: one Bun program made of upstream's own extension runtime (oh-my-pi 19.8.11) and a small
layer that joins it to omb. `../PROTOCOL.md` is the contract, `../PARITY.md` lists what is missing.

| Path | Contents |
|---|---|
| `src/` | the link (`host.ts`, `pipe.ts`, `codec.ts`), the `ext` mode (`ext/`), stand-ins for what omb owns (`replace/`, `native*.ts`), the `eval` and `page` modes, what cells write (`file-changes.ts`) |
| `build/rules.ts` | every change made to upstream's sources, with its reason |
| `build/provider-rules.ts` | what replaces upstream's provider implementations, and the strings of Claude Code that may not be in the bundle |
| `upstream.json`, `bun.lock` | the pinned commit, its lock file and the hashes of the data files omb supplies |
| `dist/` | the committed bundle, its licence notices, the list of modules (`exports.json`) and the hashes that tie it to the sources (`manifest.json`) |

## Commands

Run them in this directory with Bun 1.5.0.

    bun test test/*.test.ts --timeout 60000      # the tests of the bundle; no network, no provider
    bun build/check.ts                           # is dist/ built from these sources?
    bun build/build.ts                           # builds dist/ again
    bun test/upstream/run.ts                     # upstream's own extension tests and examples, and the client identities

The last two need an upstream checkout (`--upstream <dir>`, default `~/.cache/omb/oh-my-pi`) and download its dependencies from npm.
Two builds of the same sources give the same bytes.

Both run upstream's code, so they give it a clean environment with a home directory of its own (`build/scratch.ts`), and `test/upstream/run.ts` starts the tests with `scripts/offline`. Do not load upstream's modules
in any other way: they would open the user's `~/.omp`.

## Cost

Measured on a busy 8-core host (load 33): `ext` is ready after 0.8 to 1.4 s with 140 MB resident, `eval` after 0.6 to 0.8 s with 90 MB, `page`
after 1.2 s with 150 MB. Bare Bun takes 15 MB. omb should start the `ext` host only when there is something to load, and need not wait
for it before the first screen.

## A new upstream version

1. Change commit, version and hashes in `upstream.json`; copy the commit's `bun.lock` here. `packages/catalog` must carry the
   same `models.json` and `rules.json`, or the host refuses to start. Take out of `LATER_TEXTS` in `build/rules.ts` what the commit has itself.
2. `bun build/build.ts`. A rule that no longer matches upstream's text stops the build and names the file.
3. `bun build/blood.ts` packs the result for the program.
4. Run both test commands. Raise `PROTOCOL` in `src/protocol.ts` when a message changed.
