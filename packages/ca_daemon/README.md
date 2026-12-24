# omb_ca_daemon

The process that keeps named services running when no command waits for them, and what a session needs of it. It is being written in four parts; so far only the first is here: the daemon's files, the lines of its protocol, and its store. **No daemon can be started yet.** `PARITY.md` lists what is missing and what differs from upstream.

| To | Use |
|---|---|
| find the daemon's directory, socket and files | `DaemonPlace.current()` and its methods |
| prepare the directory, take the lock of the one daemon, read or make its secret | `DaemonPlace.prepare`, `lock`, `token`, in this order |
| cut a connection into lines | `LineReader` |
| read the greeting and the requests of a client | `read_hello`, `read_request` |
| answer | `success_line`, `failure_line`, `refusal_line`, `event_line` |
| remember units across daemons | `DaemonStore.open`, `save`, `remove`, `load` |
| list units while no daemon runs | `read_stored_units` |
| know a process again | `ProcessMark.of`, `find` |

The types of the protocol are in `omb_ca_contract_api` (`daemon_wire`). The client's side is `omb_ca_sessions` (`daemon_link`) and `omb_ca_registry` (`daemon_client`); give it `DaemonPlace.target()`.

## Rules

- omb's daemon has its own directory, `run/omb-daemon` beside omp's `run/daemon`. omb never starts, stops or changes anything in omp's.
- The directory has mode 0700 and belongs to the user. If it does not, the daemon does not start, and leaves it as it is.
- The variables of a service are never written to the store.
- A process gets a signal only when its number, its start time and the boot of the machine are those of its mark. A row that cannot be read ends nothing.

## Tests

They use directories of their own, start no daemon and send no signals.
