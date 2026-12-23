# omb_ca_session

One task owns a session: it writes the file, starts the runs, repeats what failed for a passing reason, and ends the session.

```blood
let line = SessionLine.new()
provide { AgentListener.Session(line.door()), ApprovalReports.Session(line.door()), AgentHost.Session(facts, line.door()), .. } {
    run_session(line, mut manager, agent, SessionPlan {}, output) { door =>
        door.prompt([message])?          // returns when the agent has settled, retries included
        let closed = door.close()?       // the file is complete and given up
    }
}
line.release()
```

| File | Holds |
|---|---|
| `mail.blood` | `SessionLine` and `SessionDoor`: how everyone else talks to the session |
| `session_task.blood` | the task itself, and `run_session` |
| `recovery.blood` | what follows a run: nothing, another try, or a word to a model that said nothing |
| `reminder.blood` | the date and the directory in front of the user's first message |
| `head.blood` | the entry that keeps the prompt and the tools as they were sent |
| `exit.blood` | the entry about the end, and the repair of a turn that a dead process left open |
| `host.blood` | the layers for one session, and what the settings say about requests |

## Rules

- The session's task never waits for the agent, a tool or a reader. It only takes mail.
- Whoever sends mail always gets an answer. After the end the answer is `SessionEnded`, at once.
- `AgentListener.Session` waits until an event is dealt with. So a response is in the file before its first tool starts, and a result before the next request. Partial responses are not waited for.
- `close` notes the end in the file first, stops the run, and waits at most `wait_ms`. Then it kills what the session's shells left and gives up the claim on the file, whatever still runs. If the answer says `is_idle: false`, exit the process: `run_session` returns only when every tool has.
- Output goes to an unbounded channel, so a reader that does not read delays nothing.

`PARITY.md` lists what differs from upstream.
