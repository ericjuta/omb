# Parity of omb_ca_daemon

Upstream: `packages/coding-agent/src/daemon` and `src/launch`, 19.8.11. Taken over early from 19.9.x:

- `9c77e1e69e`, `95556b7f86`, `4c2c1a0454`: a stop sends `TERM` only to omb's shell when that is the main process of the service, on pipes or on a terminal. The shell tells everything that it runs, once, and stays until that has ended. When the time of the stop is up, everything that is left gets `KILL`.
- `78f22f26`: the claim of a start names the started daemon and holds until that one has opened its door or has ended. The error for a daemon that does not answer names the process.

| Upstream | Here |
|---|---|
| `daemon/paths.ts` | `place` |
| `daemon/server.ts`: `readOrCreateToken`, `parseHello`, `parseRequest`, the frames | `place`, `lines` |
| `daemon/store.ts` | `store` |
| `daemon/children.ts`: `isSameProcess`, `processStartTime` | `identity` |
| `Process.terminate`, `killTree` and `killProcessFamily` as `units.ts` uses them | `signals` |
| `daemon/protocol.ts`, `daemon-types.ts` | `omb_ca_contract_api`, `omb_ca_contract_data` |
| `daemon/client.ts` | `omb_ca_registry`; starting a daemon: `daemon_start` |
| `daemon/server.ts` | `daemon_door`, `daemon_server` |
| `daemon/launch.ts`, `start-failure.ts` | `daemon_start` |
| `daemon/units.ts` | `units`, `unit_ops`, `unit_run`, `unit_stop`, `unit_found`, `unit_start`, `unit_log` |
| `daemonClient`, `subscribe` and the leases in `launch/services.ts` | `session_services` |
| `launch/terminal-lines.ts`, `terminal-output.ts` | `terminal_lines`, `terminal_replay` |

## Missing

- The touch broker of `server.ts`.
- Replacing a running daemon by a newer omb (`upgrade`), the modules (`daemon/modules`) but for tunnels (`DaemonModules`: a module has no units, so `list` does not show what it runs), and `touch-client.ts`.
- macOS hides the environment of Apple programs, so a detached orphan with no remaining family links may not be found by its environment mark. See `packages/shell_sys/PARITY.md`.

## Differences, on purpose

- **A daemon of omb's own.** Its directory is `run/omb-daemon`, and `OMB_DAEMON_DIR` names another one. Upstream has one daemon for all; a newer omp would replace its program and take over the services of omb. There is no TCP.
- **Variables are not stored.** Upstream writes the environment of each service, keys included, to `daemon.db`. So after a crash of the daemon, a detached service that is found again cannot be started anew by its name.
- **Another protocol number is refused**, and the message says how to end the old daemon. omb replaces no daemon that runs.
- A process is known by its number, its exact start in clock ticks and the boot of the machine. Upstream allows a second of difference and does not know the boot.
- A signal for a unit that has the daemon or a session to spare below it is refused as a whole. Upstream spares only the daemon.
- Before the greeting is accepted a line may have 64 KB. Upstream allows 16 MB from the start.
- A secret that omb has not made is refused. Upstream takes any text.
- The daemon is started with seven variables of its starter, with the values that omb was started with, and its directory. Upstream gives it all but those of the project's `.env`.
- A service on a terminal does not get the daemon's own variables. In upstream they stand behind those of the request.
- A new daemon does not end the omb that has started it, also when that one runs in a service that the last daemon left.
- A connection has 10 seconds for its greeting; at most 32 may wait with that, and at most 1024 be connected. A client that leaves much unread for 30 seconds is given up. Upstream has no such limits.
- `upgrade` always answers that the daemon is busy.
- A client learns of new completions within 100 ms, not at once.
- A failed start is remembered without its error code.
- At most five daemons are started in a minute by all clients together, not counting those that ended as they should. omp has no such limit.
- The name of a daemon that starts is in a file of its own, `starting.json`, and is a `ProcessMark`. The claim stays locked from the look at it until the name is written, so a client that is held up in between holds the others back. Upstream names the daemon after its lock is free, and has a second for that.
- No daemon is started while another one has the place, also when that one is ending. Upstream starts one each second, which finds the lock taken and leaves.
- **A restart needs the daemon that started the service.** For one that was found again after a crash it is refused, and the message says why.
- An adopted job is refused when an omb session runs in it or below it, and also later no stop ends it as long as that is so. Upstream ends the session with it. As upstream, the job is ended 15 seconds after its session unless it is persistent; the answer to `open` says so in `notice`, and names the processes.
- A service that starts an omb of its own can be ended by others, but not by that omb.
- A stop that ends nothing gives up after ten times `KILL` with an error, and the unit is shown as running. Upstream shows it as exited.
- A stop that a killed daemon had not finished is not finished for a detached service. Upstream ends it.
- When the shell of a service has gone before what it ran, the daemon sends those a `TERM`. If the shell was killed after it had told them, they get a second one. Upstream lets them run until the time is up, and sends nobody a signal when the shell had ended before the stop.
- What the killed shell of a service on pipes has left is ended by a stop or a new service with the name, although the service counts as failed. Upstream leaves it.
- A request with something wrong in it is refused before the service that it replaces is stopped.
- `describe` answers no variables.
- New input is refused while the service has not read the earlier one. Upstream lets it wait.
- The log of a detached service that starts again is kept as the older file, so an old line does not make it ready.
- Columns of a line are characters. Upstream counts UTF-16 units.
- The directory must be private already. Upstream takes any.
- Members of a launch that this version does not know are not stored.
- A row that cannot be read is reported to the caller. Upstream logs it.
- A store of a newer schema is refused. Upstream opens it.
- An unknown request and a wrong one get different errors, with the reason.

## Not proven

- Holding services again after a connection was lost while the daemon went on.
- A stop with omb's real shell. The tests here have a script in its place, and those of `omb_shell_host` have no daemon. Only a built omb has both: the check belongs in `packages/omb/oracle/services.py`.

## Tests of upstream

| `test/daemon` | |
|---|---|
| `store.test.ts`: no store yet | ported |
| `store.test.ts`: variables are stored once | dropped: they are not stored |
| `store.test.ts`: a crash and a restart | `unit_found_tests` |
| `build.test.ts` | dropped: no daemon is replaced |
| `proc-units`, `proc-adopt`, `unit-lifecycle` | ported in `units_tests` and `unit_found_tests` without a server; the idle exit is in `daemon_server_tests` |
| `test/bash-tool-commands`: a named service gets one `TERM` and the time for its cleanup (19.9.x, `9c77e1e69e`) | the daemon's part is in `units_tests`, with a script in the place of the shell; what the shell does with the signal is in `omb_shell_host` |
| `test/launch/terminal-lines`, `terminal-output` | ported in `terminal_tests` |
| `launch`, `client`, `open-after-disconnect`, `board-register` | not ported one by one; tunnels, claims, starts that fail or hang, and lost connections are in `daemon_server_tests` and `units_tests` |
| `reexec`, `touch`, `lsp-*` and `*-module` | those parts are missing |
