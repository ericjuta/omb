# omb_ca_contract_api

The interfaces that the packages of the coding agent are written against. A package that offers something implements a service from here. A package that uses it names the service, never the other package. The code blocks below are shortened; the source has the full signatures. `PARITY.md` lists what is ported and what is missing.

## Rules

1. Blood cannot store a closure. Every upstream object with functions is split into plain data and a service.
2. Two layers that need each other are refused. Where upstream calls in a circle, one direction goes through a queue: the layer holds only the sending end, and a loop below it does the work.
3. The task that runs a session provides the session's services around it. So no operation takes a session id, and a subagent's task provides its own set.
4. A function names only the services it uses. A test provides those and nothing else.
5. An operation that a host may lack has a default that acts as if upstream's member were not set. Where the caller must know, there is a question for it, such as `Ui.can`.

| Upstream | Here |
|---|---|
| `AgentTool`, `Tool` | `omb_agent.AgentTool` and `omb_agent.AgentTools`; `ToolSource` |
| `ToolSession` (about 130 members) | `ToolEnv`, `SessionState`, `SessionQueue`, `ToolDispatch`, `StagedActions`, and services of the packages that own the rest |
| `AgentToolContext` | `ToolOrigin`, beside `omb_agent.ToolCallContext` |
| `AgentSessionHandle` | `Sessions` |
| `ExtensionUIContext`, RPC `extension_ui_request` | `Ui` |
| `ProtocolHandler`, `InternalUrlRouter` | `UrlHandlers` |
| `Capability`, `Provider` | `CapabilityItem`, `CapabilityProviders`, `ProviderSwitches` |
| `ExtensionRunner` seen from the session | `Extensions` |
| `ClientBridge` | `ClientBridge` |
| `Shell` of `pi-natives` | `ShellEngine` |
| LSP write-through | `FileObserver` |

## Tools

`omb_agent` already has the tool as data (`AgentTool`) and one service with an operation for each function (`AgentTools`). There is no second pair here. This package adds where a tool comes from and what it gets:

```blood
pub enum ToolSource { Builtin, Mcp { server: str, tool: str }, Extension { path: str }, Custom { path: str }, Kernel }

/// Facts about the session that do not change during a call. Plain data, copied freely.
pub struct ToolEnv {
    pub cwd: str, pub session_id: str, pub agent_id: str, pub task_depth: u64,
    pub settings: omb_ca_settings.Scope, pub has_ui: bool, pub can_prompt_user: bool, ..
}

/// How this call was made: by the model, or by another tool.
pub struct ToolOrigin { pub primary: bool, pub parent_tool_call_id: Option<str>, pub programmatic: bool, pub raw_images: bool, pub asks_only: bool, .. }
```

A tool package exports two functions:

```blood
pub fn wait_tool(env: ToolEnv) -> Option<omb_agent.AgentTool>
pub fn run_wait(env: ToolEnv, origin: ToolOrigin, args: std.json.Value, call: omb_agent.ToolCallContext, batch: omb_agent.ToolBatch) -> omb_agent.AgentToolResult
    needs { SessionState, std.sys.Clock, std.tasks.Tasks } fails { omb_agent.ToolError }
```

- **Tool:** decodes `args`, works with the services it names, reports through `call.reports`.
- **Test:** builds a `ToolEnv.for_test(cwd)`, provides `SessionState.Memory` and what else the tool names, and calls `run_wait`.
- **Engine:** `ca_builder` has the only `match` from a tool to its function, in its layer for `AgentTools`. The session task provides that layer around the agent loop.
- **Cycle avoided:** tool packages never see each other or the builder.

### Questions of agents

`AgentQuestions` brings the question about a call of an agent to the screen of the session at the top, and says which agents wait there and for how long. The gate asks through `Ui.OfCaller`, which lets an agent ask for an approval and nothing else. With `-p` and between two sessions there is no screen, and the call is refused.

### A tool that calls tools

bash runs tool commands, eval runs `tool(..)`, an extension calls the built-in tool it replaced. A layer cannot need itself, so these calls go through a queue:

```blood
pub shareable service ToolDispatch {
    fn call(request: ToolRequest, reports: Option<view omb_agent.ToolReports>, signal: omb_utils.Signal) -> omb_agent.AgentToolResult fails { omb_agent.ToolError }
}
```

- **Tool:** `ToolDispatch.call(..)` waits for the result. When `signal` fires, the inner call is cancelled too, and the outer one still waits for it to end.
- **Engine:** the session makes a `ToolCallQueue`, gives `queue.door()` to `ToolDispatch.Queued`, forks `serve_tool_calls(queue, budget)` beside the agent loop and inside the layer of `AgentTools`, and calls `queue.end()` when the loop is over. `end` fails at once every call that waits, so nobody waits for a session that is gone.
- **Gates:** each such call passes `ToolGates`, which `ca_builder` implements: lookup, schema, policy, extensions, stream rules, approval, and after the call secrets, stream rules and extensions. The service has no layer here that lets a call through. `PARITY.md` has upstream's order and what it skips.
- **Test:** `ToolDispatch.None` has no tools; or a layer of the test answers.
- **Cycle avoided:** `AgentTools` → bash → `AgentTools`.

### Staged actions

`resolve`, `reject` and `propose` act on something another tool left behind. Upstream keeps a function for it. Here the tool stages data, and a service carries it out:

```blood
pub struct StagedAction { pub id: u64, pub tool: str, pub label: str, pub data: std.json.Value }
pub service StagedActions {
    fn apply(action: StagedAction, reason: str, signal: omb_utils.Signal) -> omb_agent.AgentToolResult fails { omb_agent.ToolError }
    fn reject(action: StagedAction, reason: str, signal: omb_utils.Signal) -> Option<omb_agent.AgentToolResult> fails { omb_agent.ToolError }
}
```

The tool that staged it exports the two functions and `ca_builder` matches on `tool`. The actions themselves are in `SessionState`.

### The task budget

Blood holds a thread for each task that waits, and the pool has `max(256, 16 × CPUs)` threads at most. When all of them wait, the process hangs without an error. So the process has one `TaskBudget`, made with `TaskBudget.for_process()`, and everything that waits takes a share of it:

- `serve_tool_calls` takes one task for each call and refuses the call when none is left.
- The agent loop's parallel calls take theirs through `omb_agent.ToolSlots.Within(budget)`. Provide that layer once, around everything that runs agents. Without a free task a call starts later. The only call of a session takes nothing: the session holds what it needs, because no model answers meanwhile. A worker shell has no keeper or lifetime slot in the main process. An in-process shell uses local slots.
- What tools take beside that (`take_for_tool`: further calls, commands and cells that may go on in the background, further requests of cells) leaves 5 tasks free, because a command may run for hours and questions must not wait for it.
- Starting an agent takes `SESSION_TASKS` (18) and one task more that follows its run. The session at the top holds 18 too. Three tasks work for all sessions: one answers requests for keys, one passes the results of jobs on, and one closes GitLab's workflows. With extensions each session holds one more, and with a memory another one (`TaskBudget.session`). Agents and MCP servers leave 12 free for tools and for questions at desks. The question for the key of a request takes none: whoever sends the request holds the tasks for it already. An agent without a place waits: an idle agent gives its tasks up for it, and the user is told when all agents work.
- A request of a cell takes one, and a request to a chat model beside the conversation takes `omb_ca_session.STREAM_TASKS` (4) while it is made.
- MCP takes 5 tasks. With the first server it takes 7 more, and one for each program and five for each server over HTTP. Servers that come while the session runs take theirs then, all or none: `/mcp` claims them (`TaskBudget.claim`), waits, and lets the user end the wait. Language servers take 2, and one for each written file that they look at, if it is free. The memory takes 2 and extensions 8.

Up to 16 CPUs the pool has 254 usable threads, and 39 are kept back. The session at the top and what works for all sessions hold 21, and without any MCP server MCP and language servers hold another 7 (5 + 2). That leaves 187, so 9 agents can work at the same time. With one to three MCP servers over HTTP it is 8, with extensions and a memory 7, and fewer with more. `task_budget.blood` says what a session holds. A share is linear: the compiler refuses code that forgets to release it.

## What a tool sees of its session

`SessionState` is what tools read and change and the session keeps: todo list, goal and plan mode, checkpoints, file versions, staged actions. `SessionJournal` is what they read of the session's file: its branch and the notebook, which they can replace.

```blood
pub shareable service SessionState {
    fn todo() -> Versioned<Vec<TodoPhase>>
    fn replace_todo(version: u64, phases: Vec<TodoPhase>) -> bool
    fn bump_file_version(path: str) -> u64
    ..
}
```

Upstream reads a list, changes it and puts it back, which is safe on one thread. Here `change_todo { phases => .. }`, `change_goal` and `change_plan` do that: they try again when another task changed the value in between. Nothing waits while it holds the lock.

`SessionState.Memory(cell)` is the real layer, not only one for tests: a small record behind a mutex, which the session task shares. A tool changes it without waiting for the session, which may itself be waiting for the tool. Do not keep it across a call of the tool: upstream's `ToolSession` is made anew for each call, and so is `ToolEnv`.

While the session at the top plans, its agents only read. `PlanReaders` knows which: all but those that were at work when the planning began. The program has one, `omb_ca_task` tells it when an agent works, and `SessionCell.of_agent(readers, id)` makes the state of an agent's session look there. A tool that changes something asks `SessionState.only_reads()`.

`SessionQueue` is everything a tool sends without wanting an answer. One enum, one operation:

```blood
pub enum SessionNotice { Steer(..), Defer(..), TodoCommitted(..), LateDiagnostics(..), FileChanged(..), LaunchCompleted(..), JobNotify(..), ServiceNotify(..), .. }
pub service SessionQueue {
    fn accepts(kind: SessionNoticeKind) -> bool
    /// `false`: nobody will read it.
    fn post(notice: SessionNotice) -> bool
}
```

- **Tool:** bash refuses `notify` when `accepts(.JobNotify)` is false, as upstream does when the member is missing.
- **Never full:** `post` does not wait and drops nothing. A newer todo list, list of active tools or set of diagnostics for the same file replaces one that was not read yet, and token counts are added up. Nothing else is merged.
- **Test:** `SessionQueue.To(notices.door())`; `notices.take()` gives what arrived. `SessionQueue.None` accepts nothing.
- **Engine:** the session task waits on `notices.ready()` together with its inbox. Late diagnostics carry the file version they belong to, so the session drops stale ones where upstream calls `isStale`.
- **Cycle avoided:** session → tools → session.

The rest of `ToolSession` already has an owner: settings (`env.settings`), jobs, artifacts, models, MCP, memory, the agent registry. A tool names that package's service. What upstream registers as a callback for the end of a session is the end of a layer here; a change of session arrives through `SessionState.watch(sink)`.

## Other sessions

```blood
pub shareable service Sessions {
    fn create(spec: SessionSpec, events: Option<view std.sync.Sink<WireSessionEvent>>, signal: omb_utils.Signal) -> SessionInfo fails { SessionError }
    fn info(agent_id: str) -> Option<SessionInfo>
    fn list() -> Vec<SessionInfo>
    fn ask(agent_id: str, op: SessionOp, signal: omb_utils.Signal) -> SessionAnswer fails { SessionError }
    fn watch(agent_id: str, events: std.sync.Sink<WireSessionEvent>) -> bool
}
```

- **Tool:** `task` calls `create`, then `ask(id, .Prompt(..))`, and reads the events from its own channel. `info` never waits: it gives the copy that the session last put into the directory.
- **Program:** the root loop owns `SessionStarts` and calls `next()`. For each request it runs the session in a task of its own, inside that session's services, calls `enter_session(directory, info, inbox)`, and answers. `start.share` holds the session's tasks; release it when the session has ended.
- **Session:** its task owns a `SessionInbox`, answers each `SessionCall`, and calls `update_session` when something that can be seen changes. At the end it calls `leave_session` and then releases the inbox, which fails at once whoever still waits.
- **Too many:** `create` fails with a message when the `TaskBudget` has no tasks for another session. It does not wait.
- **Test:** `Sessions.None`, or `Sessions.Running` with a session that echoes, as in `sessions_tests.blood`.
- **Cycle avoided:** `AgentTools` → `Sessions` → `AgentTools`.
- **Bare type:** the directory is `std.sync.Shared<std.sync.Mutex<Vec<SessionRow>>>` and no struct. Blood refuses a struct around it with `unsupported budget`, because the messages of a session hold too many strings and lists. Do not put it into a struct either.

## Questions to the user

```blood
pub enum UiRequest { Select(..), Confirm(..), Input(..), Editor(..), Ask(..), Form(..), Approve(..), OpenTerminal(..) }
pub enum UiAnswer { Picked(str), Confirmed(bool), Text(str), Asked(..), Form(..), Approval(..), Terminal(..), Declined, Cancelled }
pub enum UiTell { Notify(..), Status(..), Title(..), Widget(..), EditorText(..), .. }
pub service Ui {
    fn can(feature: UiFeature) -> bool
    fn ask(request: UiRequest, watch: Option<std.sync.Sink<UiDialogEvent>>, signal: omb_utils.Signal) -> UiAnswer
    fn search(title: str, options: UiOptions, queries: std.sync.Sink<UiSearchQuery>, signal: omb_utils.Signal) -> Option<u64>
    fn tell(message: UiTell)
}
```

- **Tool or extension:** asks and gets one answer. `watch` hears when a countdown starts, is reset or runs out.
- **`search_select(title, source)`** takes the search as closures and answers the open picker's queries on the caller's own task. Where the host has no live picker it uses `Select` and `Input`, as upstream.
- **Engine:** one layer each for terminal, RPC and ACP. `Ui.None` cancels everything.
- **Approvals:** show `ApprovalPrompt.facts`, the whole call. `full` and `compact` are upstream's texts, which are shortened.
- **JSON:** that of RPC and of the extension host is made from the same enums.
- **Test:** a layer that returns prepared answers.
- **Waiting for the user:** `Ui.Tracked` wraps a layer and brackets each dialog without a timeout, for the run's clock.
- **Cycle avoided:** tools and extensions → interface → session.

Views that an extension draws itself (`custom`, widgets with nodes, composer hooks) are ids of components in the host process, not part of `ask`.

## Internal URLs

A scheme is data (`SchemeSpec`: backing, selectors, write policy, limits) and one service with an operation for each member of upstream's `ProtocolHandler`:

```blood
pub service UrlHandlers {
    fn schemes() -> Vec<SchemeSpec>
    fn resolve(url: InternalUrl, context: UrlContext, signal: omb_utils.Signal) -> InternalResource fails { UrlError }
    fn write(..) ; fn locate(..) ; fn enumerate(..) ; fn read_directory(..) ; fn complete(..)
    fn write_tier(..) ; fn cancels(..) ; fn rewrites(..) ; fn edit_locate(..) ; fn edit_fetch(..) ; fn edit_update(..)
    fn prompt_doc(scheme: str, host: SchemeHost) -> Option<str> ; fn prompt_reference(scheme: str) -> Option<str>
}
```

- **Tool:** `read`, `write`, `grep` and bash ask here and never test for a scheme's name.
- **Engine:** each package with handlers exports functions. `ca_builder` matches on the scheme and first checks the rules upstream checks at registration.
- **Test:** `UrlHandlers.None`, or a layer with one scheme.
- **Cycle avoided:** router ↔ handlers. A handler never calls the router.

## Capabilities

Context files, skills, rules, MCP servers and the other kinds are records with a source. `CapabilityItem` is a closed enum over the thirteen kinds, with `key`, `validate`, `extension_id` and `source`.

```blood
pub service CapabilityProviders {
    /// Every provider with the capabilities it loads, in registration order.
    fn list() -> Vec<ProviderEntry>
    fn load(capability: CapabilityId, provider: str, context: LoadContext) -> LoadResult fails { LoadError }
}
```

`load_capability(id, options)` holds upstream's rules: order, shadowing, disabled items, validation, warnings. `load_skills`, `load_rules` and so on return the records. `ProviderSwitches` keeps which providers are off and the settings that say so. `ca_discovery` implements the providers. A test gives items directly. Cycle avoided: settings ↔ discovery.

## Extensions

```blood
pub service Extensions {
    fn wants(event: ExtensionEventKind) -> bool
    fn emit(event: ExtensionEvent, signal: omb_utils.Signal) -> ExtensionReply fails { ExtensionFailure }
}
```

`ExtensionEvent` has all events of extensions and hooks. Its JSON is upstream's event, which is what the host process takes. `ExtensionReply` has the merged result by kind, as upstream's runner returns it. `ca_exthost` implements it, and `Extensions.None` wants nothing, so a program without extensions starts no process. The caller asks `wants` first and builds no event that nobody reads. Cycle avoided: extension types ↔ interface, sessions, models: events hold ids and records, and live objects exist only in `ca_exthost`.

## Commands

```blood
pub service ShellEngine {
    fn open(options: ShellOptions, signal: omb_utils.Signal) -> ShellId fails { ShellError }
    fn run(shell: ShellId, command: ShellRun, output: std.sync.Sink<ShellOutput>, signal: omb_utils.Signal) -> ShellExit fails { ShellError }
    fn fork(shell: ShellId) -> ShellId ; fn adopt(..) -> bool ; fn abort(..) ; fn close(..)
    fn jobs(shell: ShellId) -> Vec<ShellJob> ; fn cancel_job(..) -> bool ; fn streams(..) -> Vec<ShellStream> ; fn read_stream(..)
}
```

- **Tool:** bash uses only this. Output arrives in order on the channel.
- **Engine:** the first layer runs `/bin/bash`; what it cannot do (fork, tool commands, file-system routing, tapped pipes) fails with `ShellError.Unsupported`, which names it. The embedded shell replaces the layer later and the tool stays the same.
- **Test:** a layer that prints a script and ends with a status.
- **Requests back to the host** (tool commands and URL files) are messages on `ShellRun`'s own channel, answered by the bash tool's task, for the same reason as `search_select`.

## Files and the client

`FileObserver` hears of writes by `edit` and `write` and returns diagnostics: `FileObserver.None` says that there are none, and `FileObserver.Servers` of `ca_lsp` asks the language servers. `ClientBridge` is the editor that started omb over ACP: `capabilities`, `read_text_file`, `write_text_file`, `request_permission`. `ClientBridge.None` has none of them, and tools then use the disk.

## Completion

`CommandAndFileCompletion` belongs to the composer. It holds the commands as data; `CommandCompletions` gives their live descriptions and the choices for their arguments, and `FileSearch` finds files behind `@`.

- **Composer:** calls `suggest(lines, line, column, partial, signal)`, or at once `command_names` and `mid_prompt`, then `apply` with the item that was taken. Columns are bytes.
- **An item with an `InlineAction`** runs a command from inside a draft: remove what was typed, then run `command` with `argument`.
- **Addresses:** `suggest_urls` and `apply_url` do the same for `scheme://`, through `UrlHandlers.complete`.
- **Test:** `CommandCompletions.None`, `FileSearch.None`.

## Parts that a session keeps

These are plain structs without a service. The session's task owns them and calls them; none has a timer or a task of its own.

- **`TokenRateMeter`:** tokens per second while a message streams. Give `snapshot()` to a `TokenRateMirror` elsewhere when `revision()` changed, and the streamed text otherwise.
- **`ToolChoiceQueue`:** which tool the model must call next. `next_choice`, then `resolve` or `reject`.
- **`CacheWarmer`:** keeps the provider's prompt cache alive. Call `due` at `due_at`, do the step it returns, and answer with `decided`, `compacted`, `refresh_sent` or `refreshed`. After any call, cancel a running refresh once `is_wanted(id)` is false, and still hand back its reply.
- **`RawSseBuffer`:** what a provider sent, for the debug view. `RawSseCapture` shares it with readers.
- **`EvalFormatMemo`:** the last code of an `eval` card, laid out by `eval_format`. Keep one for each card.

## Wire types

`mcp_wire`, `lsp_wire`, `lsp_mux`, `daemon_wire`, `agent_hub` and `job_widgets` are the records of MCP, LSP and the daemon. They decode upstream's JSON and write it back, unknown members included. The clients are services of the packages that own the connections.

What a foreign server sends is read with `read_foreign<T>(value)`: it leaves out members of the wrong kind where they are optional. Lists keep their entries as JSON, and `.read()` gives the good ones and the number of bad ones, so one malformed tool does not cost the others.

## Extensions seen from outside

`extension_data.blood` has what the rest of omb knows of custom commands and tools: `CustomCommands` runs a command by name, `TranscriptPresenters` asks how to show a block, `CustomToolSessionEvent` is what a tool hears of its session. `display_text` and its relatives make text from outside safe to draw.

## Shapes that were tried

`services_tests.blood` keeps the risky ones working: a tool that calls tools of its own session five deep while another session does the same, a call past the limit, a refused call, cancelling through a nested call, a queue that ends while calls wait, and a picker that is fed by its caller.
