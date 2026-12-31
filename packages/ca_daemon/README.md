# omb_ca_daemon

The process that keeps named services running when no command waits for them, and what the sessions of one omb need of it. What the tools do with services is in `omb_ca_exec`. `PARITY.md` lists what is missing and what differs from upstream.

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
| end a unit, or send it a signal | `send_signal`, the only thing here that does |
| make sure that a daemon runs | `ensure_daemon(place, program, signal)` |
| be the daemon | `run_daemon(args, ending)`, from `main`, for the arguments after `DAEMON_WORKER_ARG` |
| give sessions their services | `ServiceDesk`, `serve_services` and the layer `omb_ca_exec.Services.Desk`, see below |
| accept connections | `Door`, the only thing here that does |
| keep services running | `UnitTable`, see below |
| show output as a terminal leaves it | `TerminalReplay` for a whole log, `TerminalLines` while it comes |
| tell a client what stopping an adopted job ends | `adoption_notice`; it is also the member `notice` of the answer to `open` |

The types of the protocol are in `omb_ca_contract_api` (`daemon_wire`). The client's side is `omb_ca_sessions` (`daemon_link`) and `omb_ca_registry` (`daemon_client`); give it `DaemonPlace.target()`.

## The units

`UnitTable` holds the services, their owners and holders, and the requests that wait. It is a value that one loop owns, and it never waits itself:

```blood
let units = UnitTable.open(place, grace_ms, starter)?
units.connected(UnitConnection { id, mark })          // the process that the kernel names for the connection
units.request(connection, id, op)
loop {
    let seen = Bells.count(units.bell())
    let due = units.turn()                            // carries on what can go on
    for m in units.take_mail() { send(m) }
    Bells.wait(units.bell(), seen, due)
}
```

`daemon_server` is this loop, together with the door and the signals.

After `request`, `connected` or `disconnected`, make a turn at once. To end: `shut_down()`, then turns until `has_ended()`, then `close()`.

| File | |
|---|---|
| `units` | the table, who holds a unit, when it is idle |
| `unit_ops` | the requests; one that must wait is a `UnitAsk` that every turn looks at |
| `unit_run` | start, output, readiness, notices, end, restart |
| `unit_stop` | ending a unit, also one that does not want to |
| `unit_found` | adopted jobs, and what the last daemon left |
| `unit_start`, `unit_log` | processes and ports, the output files |

## The sessions' side

```blood
let desk = ServiceDesk.new()
fork { omb_ca_registry.serve_daemon(stop) }                     // the connection
fork { serve_services(desk, place, program, omp) }              // starts the daemon, reads what it tells
provide { omb_ca_exec.Services.Desk(desk.door(), place) } { .. } // needs DaemonClient.Of(place.target(), id)
desk.end()                                                      // after the last session
```

The layer only asks, so that it stays small. When this omb ends, its connection does, and the daemon ends what only this omb held.

## Rules

- omb's daemon has its own directory, `run/omb-daemon` beside omp's `run/daemon`. omb never starts, stops or changes anything in omp's.
- The directory has mode 0700 and belongs to the user. If it does not, the daemon does not start, and leaves it as it is.
- The variables of a service are never written to the store.
- A process gets a signal only when its number, its start time and the boot of the machine are those of its mark. A row that cannot be read ends nothing.
- A stop always ends: with a unit that has ended, or with an error that names what still runs. A stop looks at the whole tree again and again, but a process that starts, leaves its session and loses its parent between two looks (25 to 100 ms) is not found.
- When omb's shell is the main process of a service, a stop sends `TERM` to that one only. It passes the signal on, and a second one would cut an `EXIT` trap short. If the shell is gone while others still run, they get the signal from the daemon. Any other service, and an adopted one, gets it as a whole.
- What the shell of a service leaves when it ends by itself goes on. What it leaves when somebody has killed it goes with the next stop of that name, as long as this daemon runs. Nobody reads the output of such a program any more, so it dies of `SIGPIPE` when it writes, perhaps before its traps have run. On a terminal the system ends most of it by `HUP`; the daemon cannot tell there that the shell was killed. What has left the session of a killed shell is not found.
- What a killed daemon left is ended only when it is a session's service and its mark is right. Detached services go on.
- The environment of a service is that of its request, and nothing else.
- Only one daemon is started at a time. While it runs and has not opened its door (`starting.json` names it), nobody starts another one, however long that takes. Nobody ends it either: the error names the process, and the user decides.
- The daemon gets the variables in `DAEMON_VARIABLES` from the omb that starts it, and no others. A key never belongs in that list.
- The omb that starts the daemon gives its process number and start as an argument. The daemon looks for itself whether they fit, and never ends that omb or what it runs in.
- A connection gets nothing before its first line has shown the secret: 10 seconds, 64 KB, and one of 32 places. Who the client is says the kernel, not the client.
- Neither the daemon, nor an omb session that `send_signal` is told to spare, nor anything above them ever gets a signal. When one of them is part of a unit, nobody gets one.

## Tests

They use directories of their own. The server runs in a task of the test, and what is started as the daemon is a script that writes down how it was started. Signals go only to children of the test; what concerns the daemon itself and the processes above it is tested on made-up process tables, without sending anything.
