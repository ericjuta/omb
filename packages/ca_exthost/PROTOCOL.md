# Extension host protocol

omb runs JavaScript in a separate Bun process, the host (`host/dist/host.js`, Bun 1.5.0). This file is the contract
between the two. `host/test/fake-omb.ts` is a complete, small implementation of omb's side.

    bun host.js <mode> <pipe directory>

| Mode | What it runs | Lifetime |
|---|---|---|
| `ext` | extensions, hooks, custom tools, custom commands of every session | one per omb process |
| `eval` | one JavaScript kernel (upstream's `eval/js`) | one per kernel |
| `page` | the driver of one browser tab (upstream's tab worker) | one per tab |

## 1. Pipes

omb makes a private directory (mode 0700) with three named pipes (mode 0600) and starts the host, which opens them in
this order and waits at each for the other side. omb may open them so that nobody waits; it must then tell the end of
`out` from a pipe that the host has not opened yet.

| Pipe | Direction | Carries |
|---|---|---|
| `in` | omb to host | requests, notifications, answers to ordinary calls |
| `out` | host to omb | everything the host sends |
| `ans` | omb to host | answers to blocking calls, and nothing else |

Each message is one line of JSON in UTF-8, ended by `\n`. There is no length limit; omb must read lines of many
megabytes. The host's stdin is a pipe to which omb never writes and which it holds open: end of file there means that
omb has ended, and the host kills itself (section 4). Its stdout and stderr belong to the code it runs: omb reads them as text for
the log and never as messages. omb must open its ends close-on-exec; the host does. No program an extension starts can
hold a pipe open, so end of file on `out` always means that the host has ended.

## 2. Messages

JSON-RPC 2.0. `params` is an object, except for `$/call` and `$/invoke`, where it is a list. Three additions:

- `"sync": true` on a request from the host: a blocking call. The host's only thread stands still until the answer
  arrives on `ans`. omb must answer without first waiting for anything from the host, and must not send the answer on
  `in`. There is at most one open blocking call. A call without `sync` is answered on `in`.
- `{"method":"$/abort","params":{"id":S,"reason":R}}` aborts signal `S`; there is no other cancellation. The aborted
  call still gets its answer or error.
- Errors have code `-32000` and `data` with an `err` value (section 3) when a handler threw, `-32600` when the host could
  not read the message. omb answers `-32601` for a method it does not have.

Order: the host writes messages in the order in which its code sends them, also across a blocking call. A notification sent before
a blocking read has been written before the read is.

omb must keep reading `out` while it writes to `in`. Both sides write whole lines and block when a pipe is full, so two sides
that only write would wait for each other.

## 3. Values

Plain JSON means itself. A field without a value is left out. Everything else is an object with the key `__rpc`:

| Value | Meaning |
|---|---|
| `{"__rpc":"undef"}` | `undefined` as a whole answer or list item |
| `{"__rpc":"num","v":"NaN"}` | `NaN`, `Infinity`, `-Infinity`, `-0` |
| `{"__rpc":"big","v":"123"}` | a bigint |
| `{"__rpc":"date","v":ms}` | a `Date`; `null` is an invalid one |
| `{"__rpc":"bytes","v":"<base64>","k":"Float32Array"}` | bytes; without `k` a `Uint8Array` |
| `{"__rpc":"map","v":[[k,v]]}`, `{"__rpc":"set","v":[]}` | a `Map`, a `Set` |
| `{"__rpc":"re","v":"source","f":"flags"}` | a regular expression |
| `{"__rpc":"err","name","message","stack","cause","props","hidden"}` | an error; `props` are its own fields |
| `{"__rpc":"fn","id":n,"sync":bool}` | a function of the sender |
| `{"__rpc":"sig","id":n,"aborted":bool,"reason":v}` | an `AbortSignal` of the sender |
| `{"__rpc":"p","id":n}` | a promise of the sender, settled by `$/settle {id, ok, value}` |
| `{"__rpc":"obj","kind":k,"id":n}` | a live object of the sender (section 7) |
| `{"__rpc":"back","id":n}` | the receiver's own function, signal or object `n`, sent back to it |
| `{"__rpc":"esc","v":{}}` | an ordinary object that itself has a key `__rpc`; only its fields are decoded |

`fn`, `sig`, `p` and `obj` ids are numbers chosen by the sender and share one space per side. The receiver calls a
function with `$/call [id, ...args]` and an object's member with `$/invoke [id, member, ...args]`. `sync: true` on a
function of omb makes the host call it with a blocking call.

A receiver that has forgotten a handle sends `$/release {"ids":[[id, times]]}`, where `times` is how often it had
received the handle. The sender may drop its entry when all of its sends are released. The host releases when its garbage
collector finds a handle unused. omb must release functions it stored (event listeners, job bodies) when it is done.

## 4. Start and end

1. `hello {protocol, mode, upstream, bun, pid, assets}` comes before anything can fail. omb ends a host whose `protocol` is
   not 1. `assets` maps file names to SHA-256.
2. The host asks for its assets with blocking calls `asset {name, sha256}`; omb answers `{text}` with the exact bytes of its
   own `models.json` or `rules.json`. Other bytes make the host fail. It also asks for the native
   `setHangulCompatJamoWidthOverride`, so omb must answer blocking calls before it sees `ready`.
3. `ready {}`, or `failed {error, stack}` and exit code 1.

`ping {}` answers `{}` in every mode. `shutdown {}` answers `{}` and then exits with code 0. The last message of an orderly end
is `exiting {code}`. When extension code calls `process.exit(code)` outside loading, omp ends; the host ends with that code,
and omb should end the same way. When `out` closes without `exiting`, the host crashed: every open call has failed, and
omb starts a new host and opens its sessions again. When omb closes `in` or `ans`, the host exits, also from inside
a blocking call. When its stdin ends, which the system sees to also when omb is killed, a second thread of the host kills the
process, whatever extension code is doing. Programs that an extension started are not ended by this.

SIGINT is ignored: a key press in omb's terminal reaches the whole process group. To stop code that never returns to the event loop,
omb kills the process.

## 5. `ext`: sessions

| Request | Parameters | Answer |
|---|---|---|
| `init` | `cwd`, `settings` (object `settings`), `theme {json, options}`, `terminal {columns, rows}` | `{}` |
| `session.open` | below | `{extensions, errors, customCommands, providers}` |
| `session.initialize` | `session`, `mode` (`tui`, `rpc`, `json`, `print`), `ui`, `keybindings`, `features` | `{providers}` |
| `ext.files` | `cwd`, `extensions` (paths), `project {root}` | `{extensions: [{path, digest, files, links, missing, partial, error}]}`: the files each one loads and their digest, without running any |
| `session.add` | `session`, `extensions` (paths), `digests` | as `session.open`, `errors` of the new ones |
| `session.describe` | `session` | `{extensions, errors, customCommands}` |
| `session.setFlags` | `session`, `flags` | |
| `session.suspend` | `session`, `extensions` (paths): these get no events until the next call | |
| `session.close` | `session` | |
| `ext.reload` | none; every session must be closed | |

`session.open` takes `session` (an id of omb's choice), `cwd`, `agentDir`, `extensions` (paths in load order), `digests` (by path: such an
extension runs only if `ext.files` still gives this digest, and from then on the host loads only files that it listed, as they were, and
what extensions without a digest ask for), `project` (its `root` is no extension's own folder), `customTools`
`[{path, source}]`, `customCommands` `[{path, source}]`, `nativeTools` (built-in tool name to its delegation guidance),
the live objects `settings`, `sessionManager` and `modelRegistry`, `agent` (identity of the session's agent), `flags`, `features
{memory, jobs, agents}`, and `inline` (section 8, `sessions.create`). omb finds the files; the host only loads them. A module
that fails is an entry `{path, error}` in `errors` and does not affect the others. Modules are evaluated once per process and
bound to each session.

An extension's description has `path`, `resolvedPath`, `label`, `active`, `events`, `tools`, `commands`, `flags`, `shortcuts`,
`messageRenderers`, `thinkingRenderers`, `textRenderers`, `transcriptPresenters`, `linkSchemes`, `composerShapes`,
`todoBackends`, `writeFallbacks`, `deleteFallbacks` and `registersProviders`. omb sends events only for names in `events`. A
tool has `name`, `label`, `description`, `parameters` (JSON Schema), `loadMode`, `sourceInfo`, `approval` (a level, a
policy, or `{dynamic: true}`), and booleans for its optional members. When an extension registers something later, the host sends
`ext.changed {session, extension}` with the new description.

`providers` holds registrations made while loading; later ones arrive as `registerProvider` on the model registry object. A
registration is `{name, sourceId, config}`: upstream's provider configuration in which each callable (streaming, OAuth,
usage, model discovery) is an `fn`. A provider's own stream function runs in the host: omb calls `config.streamOnMain(model,
context, options, sink)`, or `config.streamHookOnMain` for a hook around omb's own stream, and passes a function as `sink`. The host
calls `sink(event)` with the events of section 8, "Model requests". omb cancels with `options.signal`.

`session.initialize` runs before the first event. `ui` lists what the interface can do (`askDialog`, `formDialog`,
`declinableFormDialog`, `approve`, `searchSelect`, `openTerminal`, `composer`, `supportsEditor`,
`timeoutStartsOnPresentation`, `drawing`: views that an extension draws); without `ui`, `ctx.hasUI` is false. Without `drawing` the host
refuses `ctx.ui.custom` itself, says once in words that a drawn widget is not shown, and leaves out header and footer. Without `searchSelect` it asks with
`select` and `input` in turn, as upstream does then. `features` (`commands`, `sessionModes`, `ephemeralTurns`,
`live`) names the optional members `ctx` has.

Notifications from omb: `theme {json, options}`, `terminal {columns, rows}`, `bus.emit {session, channel, data}`.

## 6. `ext`: work

**Events.** `ext.emit {session, event, signal, agent, model, ui}` runs the handlers of `event.type` in order, with upstream's rules for chaining,
blocking and timeouts, and answers `{result, changes}`. `ui: false` says that the event is that of an agent without an interface: its handlers see `ctx.hasUI`
as false, and their dialogs answer at once. `result` is what upstream's runner returns for that event. `changes` holds
fields of the event that handlers changed in place, with their new values: omb must apply them (`tool_call` uses this for
`input`). `agent` is another agent that shares the session's extensions; `model` is the model of a provider request. A handler
that fails does not fail the call; it is reported with `ext.error {session, extensionPath, event, error, stack}`.

The `context` event has its own request, because it repeats the conversation. `ext.context {session, thread, keep, messages,
perCall, signal}`: the host keeps the first `keep` messages of the last call for this `thread` and appends `messages`; `perCall` lists
indexes of messages made for this one request. The answer is `{messages, rewriters}`, where a message is an index into the
conversation or `{message, perCall}`. After an error omb sends everything again with `keep: 0`.

**Tools.**

| Request | Parameters | Answer |
|---|---|---|
| `tool.validate` | `session, tool, toolCallId, params` | the arguments after validation and coercion |
| `tool.approval` | `session, tool, params` | `{approval, targets}` |
| `tool.run` | `session, tool, toolCallId, params, signal, onUpdate, toolCall, hasUI` | `{result, additionalContext}` |
| `tool.shellEnv` | `session, tool, command, cwd, env` | the environment to use |
| `tool.onSession` | `session, tool, event` | |

omb validates and approves before `tool.run`. The `tool_call` and `tool_result` events are omb's to send.

**Commands and shortcuts.** `command.run {session, name, args}`, `command.complete {session, name, prefix}`, `customCommand.run {session,
name, args, rawArgs}` (answers the prompt to send, or `null`), `customCommand.complete {session, name, prefix, cwd}`, `shortcut.list
{session}`, `shortcut.run {session, shortcut}`.

**Drawing.** A drawn thing is a component with a number. `render.toolCall {session, tool, args, options}`, `render.toolResult {session,
tool, result, options, args}` and `render.message {session, message, options}` answer `{component}`; `null` means that omb draws
its own default. `render.thinking {session, context}` answers a list of components. `render.text {session, context}` answers the
text and `render.present {session, block}` the presentation or `null`. `composer.shape {session, shape, method, args}` calls a
member of a registered composer shape.

`ui.rows {component, width, height}` answers `{rows, cursor}`: rows with escape sequences, no wider than `width`. The host sends
`ui.invalidate {component}` once when the rows are out of date and stays quiet until omb asks again. `ui.input {component, event}`
passes a key, paste, mouse or focus event in the form of upstream's `InputEvent` (`tui/src/driver/contract.ts`). `ui.dispose
{session, component, reason}` ends a component; for a `ctx.ui.custom` view with `session` given, its promise rejects with `reason`.

**Other.** `bus.watch {session, channel, listener}` answers a function that stops it. `files.write` and `files.delete` pass a
request omb could not do itself to the registered handlers and answer whether one did it. `todo.replace`, `todo.apply`,
`todo.settled` and `todo.close` run a todo backend; `todo.apply` asks back with the blocking calls `todo.current`, `todo.commit`,
`todo.closing` and `todo.selected`, each with `{session}`.

## 7. Live objects

omb owns these and sends them as `obj`. The host answers what it can from a copy; every other public member of the upstream
class arrives as `$/invoke`, blocking when the member is synchronous upstream.

| Kind | Members omb must have |
|---|---|
| `settings` | `attach`, `write`, `refresh`: upstream's `thread/services/settings.ts` |
| `session-manager` | `sync(revision)`, and the members of `SessionManager` |
| `model-registry` | `sync(revision)`, `registerProvider(registration)`, and the members of `ModelRegistry` |
| `agent-session` | `subscribe(listener)`, which answers a function that stops it, and the members of `AgentSession` |
| `auth-storage` | upstream's `thread/services/auth-remote.ts` |
| `agent-registry` | upstream's `thread/services/agents-remote.ts` |

`sync(revision)` is a blocking call before each read. It answers `null` when nothing changed since `revision`, else for a
session manager `{revision, reset, header, entries, leafId, cwd, sessionId, sessionName}` with only the new entries (all of them and
`reset: true` after a rewrite; `entries: null` when omb does not give them, and reading them then fails by name), and for a model registry `{revision, models, available}` where `available` holds
indexes into `models`. The first call passes -1.

## 8. What the host asks omb

Every request has `session` where it concerns one. (b) marks blocking calls.

**Session**, all under `session.`:

- (b) `activeTools`, `allTools`, `commands`, `thinkingLevel`, `serviceTiers`, `name`, `model`, `isIdle`, `hasPendingMessages`,
  `contextUsage`, `systemPrompt`, `approvalMode`, `skills`, `modeState`, `pendingPlanReview`, `resolvePlanReview {reviewId, choice, input}`
- `sendUserMessage {content, options, extension}` (the path of the extension that sends it), `setActiveTools {names}`, `setModel {model}`, `setName {name}`, `openPlanReview`,
  `setMode {request}`, `compact {instructions | options}`, `setSkillHidden {name, hidden}`, `contextBreakdown`, `ephemeralTurn {options,
  signal}`, `startLive {options}`, `waitForIdle`, `newSession {parentSession, setup}`, `branch {entryId}`, `navigateTree {targetId,
  options}`, `switch {path}`, `reload`
- notifications `sendMessage {message, options}`, `appendEntry {customType, data}`, `setLabel {targetId, label}`, `setThinkingLevel
  {level, persist}`, `setServiceTier {family, tier}`, `abort`, `shutdown`

**Tools.** `tools.native {session, tool, toolCallId, params, signal, onUpdate, toolCall}` runs the built-in tool that an extension's
tool of the same name replaces. The tool classes extensions construct themselves (`new BashTool(...)`, `createReadTool(cwd)`) use (b)
`tools.describe {tool, cwd, overrides}`, (b) `tools.approvalTargets {tool, cwd, overrides, args}` and `tools.execute {tool, cwd, overrides,
toolCallId, params, signal, onUpdate}`; `overrides` are settings that differ from omb's.

**Model requests.** The host has no provider of its own. When an extension calls upstream's request functions, omb sends the
request, with its own credentials, retries and refusals.

`ai.stream {function, api, model, context, perCall, sideRequestStart, options, onEvent}` streams an answer. `function` is `stream` or `streamSimple` and says which
options `options` holds. `api` is there when the extension called the function of one API (`streamAnthropic` gives
`anthropic-messages`): omb uses that implementation and the message still names `model.api`. `options` is upstream's record; `signal` is a
`sig`, `apiKey` a string or an `fn` that gives one, callbacks are `fn`, and an own `fetch` arrives as `fetchOnWorker`. `perCall` and `sideRequestStart` list the indexes of messages in
`context` that upstream marks as made for this one request and as the first of a side request; omb places its cache points by them. omb calls
`onEvent(event)` in order, then answers the final message. Events carry only what is new; the host keeps the message:

| Event | Fields |
|---|---|
| `start` | `message`: the message so far, usually without content |
| `text_start`, `thinking_start`, `toolcall_start` | `contentIndex`, `block`: the new content block |
| `text_delta`, `thinking_delta`, `toolcall_delta` | `contentIndex`, `delta` |
| `text_end`, `thinking_end`, `toolcall_end`, `image_end` | `contentIndex`, `block`: the finished block |
| `done` | `reason`, `message` |
| `error` | `reason` (`error` or `aborted`), `message` with `stopReason` and `errorMessage` |

A provider's failure is an `error` event, as upstream. A JSON-RPC error means that omb could not run the request; the stream then fails
with it. To cancel, the host aborts `options.signal`; omb ends the stream with an `error` event of reason `aborted` and answers. Streams
run side by side; nothing but the request's own `onEvent` ties an event to its stream.

`ai.call {function, model, request, options}` is a request with one answer, that of upstream's function: `embed`, `generateImage`,
`rerank`, `synthesizeSpeech`, `transcribeAudio` (`request.audio` is bytes), `submitVideo`, `pollVideo` and `downloadVideo` (`request` is
the job id). The answer of `downloadVideo` has as `body` two functions `{read, cancel}`: `read()` answers bytes, or `null` at the end.
`ai.judge {judge, request, options}` is upstream's `NativeJudge.judge`; `judge` holds the values its constructor got.

A stream function an extension registers with pi-ai's `registerCustomApi` runs in the host and sends omb nothing.

`extension` is the whole path of the extension that asks or tells; the host adds it to dialogs, `notify` and `status`, and omb shows who it is.

**Interface.** `ui.request {session, extension, kind, options, signal, ...}` with `kind` `select {title, items}`, `confirm {title, message}`, `input
{title, placeholder}`, `editor {title, prefill, editor}`, `ask {questions}`, `form {html}`, `declinableForm {html}`, `approve {prompt}`,
`openTerminal {request}` or `searchSelect {title, source}` (answer the item's number). (b) `ui.get {session, name}` with `name`
`linkClicksAvailable`, `editorText`, `vimState`, `toolsExpanded` or `focused {component}`. `ui.themes`, `ui.loadTheme {name}`, `ui.setTheme
{name}`. `ui.suspend` and `ui.resume` frame a time in which the extension owns the terminal.
`signal` is that of the dialog's options, of the call that asks (`tool.run`, `ext.emit`, `ext.context`), or of both: a dialog ends with its call. One that has ended without an answer
is answered `undefined`. When the time of `options.timeout` is over, omb calls `options.onTimeout` first.

Notification `ui.tell {session, extension, kind, ...}`: `notify {message, type}`, `status {key, text}`, `workingMessage {message}`, `title {title}`,
`editorText {text}`, `paste {text}`, `toolsExpanded {expanded}`, `rerenderMessage {timestamp}`, `refreshTranscript {ids}`, `composerShape {id,
paddingX}`; views in a place (`place` is `widget`, `footer` or `header`, with `key` and `owner` for widgets): `lines {lines}`, `mount
{component}`, `unmount`; `custom {component, overlay, fullscreen, mouse}` and `customClose {component}`.

Notification `ui.hook {session, hook, kind, handler}` with `kind` `terminalInput`, `composerKey`, `composerDecorator`, `composerSubmit`,
`composerVim` or `autocomplete`; `ui.unhook {session, hook}` removes it.

**Jobs and agents.** (b) `jobs.register {session, type, label, run, ...}` answers the job id; omb calls `run({jobId, signal, reportProgress,
...})`. When the session ends, the abort reason is an `err` named `SessionShutdownError`. (b) `jobs.snapshot`, (b) `jobs.cancel {id}`.
`agents.start {owner, cwd, spec, run, onMessage, onFollowUp}` answers `{id, jobId}`; omb calls `run(turn)` with `turn` as upstream's
`ExtensionAgentRunContext` without `isShutdown`. `agents.close {id}`. (b) `agents.registry` answers the `agent-registry` object.

**Sessions made by extensions.** `sessions.create` has the data options of `createAgentSession`. omb creates the session, calls
`session.open` with the `inline` number it was given, and only then answers `{session, sessionId, modelFallbackMessage}`. `sessions.open
{method, args}` runs a static method of `SessionManager` and answers the object; `create` and `createEmptySessionFile` are (b).

**Native functions.** `native {name, args}` calls a function of omp's native addon (`packages/natives/native/index.d.ts`); it is (b) when the
function is synchronous there. Loading every module needs only `setHangulCompatJamoWidthOverride` and `editErrorKinds`. Drawing needs
`visibleWidth`, `truncateToWidth`, `sliceWithWidth`, `wrapTextWithAnsi` and `highlightCode`; `countTokens` prices messages. The host keeps
the answers of functions without state. An instance of an addon class stays in omb: (b) `native.new {class, args}` answers a number,
`native.member {id, member, args, get}` uses it, notification `native.free {id}` ends it. Static members are functions
named `Class.member`. An answer or argument that is an instance is `{"$native": class, "id": n}`. `Process`, `FileLock` and `MessageCounter`
work inside the host. omb answers `-32601` for what it does not have; the extension sees that error at the call.

**Other.** `memory.status`, `memory.search {query, options}`, `memory.save {input}`, `annotations.submit {request}`, `annotations.open {request}`,
(b) `approvals.pending`, (b) `approvals.resolve {approvalId, answer}`, notification `log {level, message, context, timestamp}`.

## 9. `eval` and `page`

After `ready`, both sides exchange only the notification `message`, whose parameters are upstream's own worker messages, unchanged but for one:
`eval/js/worker-protocol.ts` and `tools/browser/tab-protocol.ts`. They carry data and `err` values, never handles.

One message is omb's own: `{"type":"changes","runId":…,"files":[[path, before, after, written, others], …]}` comes before a `tool-call` and before a `result`, when cells have
written text files in a checkout since the last one (`src/file-changes.ts`); `null` stands for no file. `written` has the paths that the cells used for the file, and
`others` what else its content was called when it was moved.

For `eval`, omb sends `init` with the snapshot and waits for `{"type":"ready"}`. The helpers a cell sees (`read`, `tool`, `agent`) are in
the bundle; the snapshot's `preludes` hold the source of further ones, such as a namespace for each connected app. A cell that calls
`process.exit` ends its kernel. `closed` answers `close`; omb then sends `shutdown` or kills the process.

For `page`, omb starts the browser and sends `init` with its WebSocket address. `dist/page-deps.js` (puppeteer and axe) is loaded in this
mode, or when an extension uses a browser helper.
