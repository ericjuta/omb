# Parity of omb_ca_daemon

Upstream: `packages/coding-agent/src/daemon` and `src/launch`, 19.8.11.

| Upstream | Here |
|---|---|
| `daemon/paths.ts` | `place` |
| `daemon/server.ts`: `readOrCreateToken`, `parseHello`, `parseRequest`, the frames | `place`, `lines` |
| `daemon/store.ts` | `store` |
| `daemon/children.ts`: `isSameProcess`, `processStartTime` | `identity` |
| `daemon/protocol.ts`, `daemon-types.ts` | `omb_ca_contract_api`, `omb_ca_contract_data` |
| `daemon/client.ts` | `omb_ca_registry` |

## Missing

- Part 2: the units (`units.ts`, the rest of `children.ts`, `launch/terminal-lines.ts`, `terminal-output.ts`).
- Part 3: the server, starting a daemon (`server.ts`, `launch.ts`, `start-failure.ts`).
- Part 4: the tool's side (`launch/services.ts`).
- Replacing a running daemon by a newer omb (`upgrade`), the modules (`daemon/modules`), and `touch-client.ts`.

## Differences, on purpose

- **A daemon of omb's own.** Its directory is `run/omb-daemon`, and `OMB_DAEMON_DIR` names another one. Upstream has one daemon for all; a newer omp would replace its program and take over the services of omb. There is no TCP.
- **Variables are not stored.** Upstream writes the environment of each service, keys included, to `daemon.db`. So after a crash of the daemon, a detached service that is found again cannot be started anew by its name.
- **Another protocol number is refused**, and the message says how to end the old daemon. omb replaces no daemon that runs.
- A process is known by its number, its exact start in clock ticks and the boot of the machine. Upstream allows a second of difference and does not know the boot.
- The directory must be private already. Upstream takes any.
- Members of a launch that this version does not know are not stored.
- A row that cannot be read is reported to the caller. Upstream logs it.
- A store of a newer schema is refused. Upstream opens it.
- An unknown request and a wrong one get different errors, with the reason.

## Tests of upstream

| `test/daemon` | |
|---|---|
| `store.test.ts`: no store yet | ported |
| `store.test.ts`: variables are stored once | dropped: they are not stored |
| `store.test.ts`: a crash and a restart | comes with parts 2 and 3 |
| `build.test.ts` | dropped: no daemon is replaced |
| `launch`, `client`, `unit-lifecycle`, `proc-units`, `proc-adopt`, `open-after-disconnect`, `board-register` | come with parts 2 and 3 |
| `reexec`, `touch`, `lsp-*` and `*-module` | those parts are missing |
