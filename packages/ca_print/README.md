# omb_ca_print

Answers prompts without an interface: `-p` prints the last answer, `--mode json` every event as a line of JSON.

`run_print(door, outputs, options, watch)` prompts the session of `door`, prints what arrives in `outputs`, and closes the session. It returns the exit status. `stop_print(door, watch, reason)` is the cleanup for a signal.

`PromptExtras.after` gives the messages that go with a prompt, such as the files it names. It is asked when it is the prompt's turn, so it sees what the prompts before have changed. `PromptExtras.None` adds nothing.

- One task writes the output. If nobody reads the pipe, only that task waits: the session saves, stops and closes all the same.
- After a write that failed, the rest is read and dropped, and the status is 1.
- A run that `session.maxCost` stopped prints no answer. Its notice goes to standard error, and the status is 3.
- With `is_idle: false` in the result a tool still runs. End the process then.

`events.blood` has the form of the JSON lines, `persistence.blood` what a user hears when a session cannot be saved.
