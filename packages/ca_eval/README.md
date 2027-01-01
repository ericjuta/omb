# omb_ca_eval

The tool `eval`: cells of Python or JavaScript in a process that keeps its state from call to call, and the way from a cell to the session's tools. Port of upstream's `src/tools/eval.ts` and `src/eval`. `PARITY.md` lists what is missing and what differs.

| File | Holds |
|---|---|
| `eval_tool.blood` | `eval_tool`: the tool as the model sees it; `run_eval_tool`; `judged_arguments`: the text of `%load` |
| `eval_docs.blood` | `help://eval/agents`, `judge` and `helpers`: what a model reads before it uses these helpers |
| `cell.blood` | one cell from its start to its end: its output, its time, its calls, how it is stopped |
| `cell_result.blood` | what the model and the user get of it |
| `bridge_calls.blood` | what a cell gets when it calls a tool or a helper |
| `cell_jobs.blood` | `CellJobQueue` and `CellJobs`: cells that go on in the background |
| `requests.blood` | `RequestHub` and `CellRequests`: what cells have asked models, from the start to the answer; how many at once |
| `handles.blood` | `agent()`, and waiting for agents and completions |
| `completion.blood` | `completion()`: which models, in which order, and the request |
| `changes.blood` | what cells wrote into files: leaves out what is private or ignored, and tells the session |
| `commit_prompts.blood` | what the model reads about `commit`; the drafts are in `omb_ca_commit` |
| (in `omb_ca_browser`) | `browser`: `bridge_calls` hands its calls over, `cell` takes the pictures |
| `server_globals.blood` | the globals for MCP servers, and the calls of their methods |
| `hints.blood` | `HintDoor`: has a small model write when to use such a global |
| `judging.blood` | `judge()` and `judge_batch()`: questions and answers in the words of a cell, pictures |
| `kernel_hub.blood` | `KernelHub` and `PythonKernels`: the task that has the kernels of a session, one of each language |
| `js_kernel.blood` | the kernel of JavaScript: `host.js eval` of `omb_ca_exthost`, as its `PROTOCOL.md` says; the text of its errors |
| `interpreter.blood` | `choose_python` and `choose_bun`: which program, and with what environment |
| `kernel/` | the Python code. `boot.py`, `bridge.py` and `changes.py` are omb's; `embed.py` writes them into `sources.blood` with upstream's runner and preludes |

## A session

```blood
let hub = KernelHub.open()?
scope {
    let keeper = fork { serve_python_kernels(hub) }
    provide { PythonKernels.At(hub.door()), ToolDispatch.Queued(calls.door()) } { .. } // the session, with its tools
    hub.end()
    keeper.join_ok()
}
hub.release()
```

Each session and each agent has a hub of its own. No process is started before the first cell, and none is left when `keeper` is done.

So that a cell can go on in the background, the session also forks a clerk where its tools and checks are:

```blood
let queue = CellJobQueue.new()
scope {
    let clerk = fork { serve_cell_jobs(queue) }
    provide { CellJobs.Queued(queue.door(budget)) } { .. } // the session's tools
    // First end its jobs: cancel_and_reap.
    queue.end()
    clerk.join_ok()
}
queue.release()
```

With `CellJobs.Waiting` every call waits for its cell.

What cells ask models needs a second hub, further out, where models can be asked. Its task also chooses the models of `completion()`:

```blood
let hub = RequestHub.open()
scope {
    let clerk = fork { serve_cell_requests(hub) }
    provide { CellRequests.At(hub.door()) } { .. } // the session, with its Python
    hub.end()
    clerk.join_ok()
}
hub.release()
```

## Rules

- A cell gets nothing that its session may not use. `run_eval_tool` takes the names of the tools, and every call goes through `ToolDispatch`, where the same checks wait as for the model's calls. Never answer a call here.
- Nothing of a project runs before the first cell. `boot.py` starts with `-I`, in a directory of omb's own, and imports there what the runner would import later.
- What is judged is what runs, also when a cell is only `%load`: the gate calls `judged_arguments` before it asks, and `run_eval_tool` reads no file. A `%load` further down in a cell or in a loaded file is read by the runner while the cell runs, as `%run` and `open` are.
- A `judge_batch()` is a job of `omb_ca_exec.JobManager` under its own id, so its end arrives by itself and `proc://` and `wait` know it. The task that has settled an item tells the board, never under the lock of the book. With too many jobs a batch runs without one.
- No request to a model goes past `CellRequests`. It asks the limit on cost before each, holds the process to 8 at once (4 for a session with a limit), counts them for the line at the end of the cell, and ends them with the session. A session may always have one on its way, so that none waits for another. The hints about MCP servers go through the same hub with the same limits, after the requests of cells.
- A request outlives its cell. The user's stop ends what the cell has started; the end of the cell's time does not.
- An answer has the number of its call, and a number is used once.
- A call holds up the agent for at most a minute. Then its cell is a job like a command of `bash`: `proc://` shows it, and its result arrives by itself. When the process has no three tasks left for it, the call waits for its cell.
- A cell that waits behind another one in the kernel can be stopped without ending the kernel. `KernelDesk.waits_for_another` tells the two cases apart.
- An interrupted cell gets no answers for a moment (`REFUSE_AFTER_MS`). With both at once the cell may be over before the interrupt comes, and then that ends the kernel.
- The kernels read a file before and after each write of a cell, at the write and never later, because others write into the same files. Where they cannot tell whose a content is, they say nothing: `commit` then shows it as unrecorded. They must not change what a cell sees.
- After a change in `kernel/`, run `python3 kernel/embed.py <omp 19.9.1>/packages/coding-agent/src/eval/py`.

## Tests

`cells_tests` runs the 125 cells of `fixtures/cells.jsonl` and compares text, output, views, events, exit code and what was cut with omp. `fixtures/js_cells.jsonl` has 112 more of JavaScript. `oracle/cells.py` has the list and `oracle/cells.ts` records it; `PARITY.md` says how. `eval_tests` has what omp does not do, or does in another way; `completion_tests` and `judging_tests` play the models. Both start the installed `python3`, 3.12 for the texts of errors. `js_tests` runs cells of JavaScript in the installed `bun`, and passes without a word where there is none.
