# Parity of omb_ca_daemon

Upstream: `packages/coding-agent/src/daemon` and `src/launch`, compared with 19.9.1. What changed since 19.8.11:

- `9c77e1e69e`, `95556b7f86`, `4c2c1a0454`: a stop sends `TERM` only to omb's shell when that is the main process of the service, on pipes or on a terminal. The shell tells everything that it runs, once, and stays until that has ended. When the time of the stop is up, everything that is left gets `KILL`.
- `78f22f26`: the claim of a start names the started daemon and holds until that one has opened its door or has ended. The error for a daemon that does not answer names the process.
- `OMP_DAEMON_IDLE_GRACE_MS=-1` keeps the daemon for ever; 0, other negative values and what is no number mean three seconds. It stays three seconds at least until the first request.
- A socket that this process may not use (`EACCES`, `EPERM`) is an error at once, and no daemon is started because of it.
- A unit has none of the three marks by which a shell, a kernel of `eval` or a session around the omb that asked for it ends what it has left (`outliving_variables` in `omb_ca_exec`). When there was one, the unit has `OMPCODE`, so that commands with credentials still refuse to run in it.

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
- What a service starts in a session of its own while it ends is found only as long as its parent is there, and the daemon looks ten times a second. One that it has not seen by then goes on.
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
- Until the first request, and not only until the first greeting, the daemon stays for three seconds at least: whoever starts it here connects once to see that it is there, and once more to ask.
- An `open` that still waits behind another one for the same service is dropped when its connection is lost. Upstream carries it out, and so replaces what the other one has just got with a service that nobody holds. An `open` that has begun goes on, as in upstream, also when its client is gone before the daemon has read it.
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
- A stop with omb's real shell, by the tests. Here a script has its place, and those of `omb_shell_host` have no daemon. Only a built omb has both: `packages/omb/oracle/services.py` checks it.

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
| `idle-grace` (19.9.1) | ported in `daemon_server_tests` with times that are made up, and in `daemon_wire_tests` of `omb_ca_contract_api`; the end of a real daemon is in `daemon_server_tests` |
| `bash-session-tag` (19.9.1) | ported in `units_tests` for pipes, terminals and detached services; for shared MCP servers in `shared_tests` of `omb_ca_mcp`. That the daemon itself has no mark: `daemon_tests`, it gets seven variables |
| `open-after-disconnect` | ported in `units_tests` |
| `launch`: claims | ported in `daemon_server_tests`: one of many, after a while, never beside one that starts |
| `launch`: `liveHandover` | dropped: no daemon is replaced |
| `client`: a second start, a start that fails, one that hangs, another secret, its variables and directory, a tunnel | ported in `daemon_server_tests` |
| `client`: a look that starts nothing | `session_services_tests` |
| `client`: an `open` that is given up, a daemon that is killed, completions that come again | `daemon_tests` of `omb_ca_registry`, `unit_found_tests` |
| `client`: older daemons, `upgrade`, leases handed over (8 cases) | dropped: no daemon is replaced |
| `board-register` | the first two: `units_tests` ("a service lives as long as somebody holds it"); `registerOnBoard`, also with an answer that comes after the end: `daemon_tests` of `omb_ca_registry` |
| `reexec`, `touch`, `lsp-*` and `*-module` | those parts are missing |
