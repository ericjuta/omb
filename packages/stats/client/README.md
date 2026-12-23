# Stats dashboard client

The page that `omb stats` shows in the browser. It is upstream's client (oh-my-pi 19.8.11, `packages/stats/src/client`), built with
upstream's own settings. Its sources are not changed and not copied here: `upstream.json` names the commit.

| Path | Contents |
|---|---|
| `dist/` | the built page, the licences of the packages in it, and `manifest.json` with the hashes of all files |
| `../client_data.blood` | the same files, packed for the server, because Blood cannot embed files |
| `../client_data_tests.blood` | a test that unpacks them and compares sizes and hashes |
| `build/` | the scripts that write all of the above |
| `upstream.json`, `bun.lock` | the pinned commit and its lock file |

Building omb needs neither Bun nor a network. Only the commands below need Bun 1.5.0. Run them in this directory.

## Check

    bun build/check.ts              # do dist/ and client_data.blood belong to these sources?
    bun build/check.ts --rebuild    # also builds again and compares every byte

## Rebuild

    bun build/build.ts

This and `--rebuild` need an upstream checkout that has the commit: `--upstream <dir>`, by default `~/.cache/omb/oh-my-pi`. They
copy what they need to a temporary directory (200 MB) and install upstream's locked dependencies there.

To work offline, keep that copy: `--tree <dir>` fills the directory the first time and uses it without a network after that. Put
it outside the repository.

The scripts bundle upstream's code and do not run it. On a machine where omp is in use, still start them with a clean environment,
so that nothing can reach its files:

    S=$(mktemp -d)
    env -i PATH="$PATH" HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/h \
        bun build/build.ts --upstream <dir>

Two builds of the same commit give the same bytes.

## A new upstream version

1. Change `upstream.json`, and copy the commit's `bun.lock` here.
2. Run `bun build/build.ts`. It stops when a package has no licence file, or when upstream's `build.ts` writes `index.html` in
   another way.
