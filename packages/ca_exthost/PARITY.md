# Parity: extension host

Upstream: oh-my-pi 19.9.1 (`a1f4b256`), Bun 1.5.0. `host/dist/host.js` runs upstream's extension loader, runner, tool wrappers,
JavaScript evaluator and page driver; the parts below differ. The version that it names to other services is still omb's, 19.8.11 (`identity` in `host/upstream.json`).

## In a session

omb loads extensions and runs their tools. The rest comes in further steps. Until then an extension that registers something
omb does not serve is left out as a whole, and the rest starts without it: a line names the file and what it registered. One that may be a guard
stops the start, because without it nothing would be protected: it listens to `tool_call`, `tool_call_final` or `tool_result`, or its tool takes the place of
one of omb's, so it can forbid a call; it listens to `context` or
`before_provider_request`, so it can hide secrets from the provider; or it listens to `before_subagent_spawn`, `input`, `user_bash` or `user_python`, so it can
forbid or change an agent, what you type or a command of yours. The line then says how to start without it. What an extension only calls fails at the call, by name.

| Not yet | |
|---|---|
| events and hooks (`pi.on`) that a session does not tell yet: all but those in `TOLD_KINDS` and `ASKED_KINDS` of `omb_ca_session` (`extension_feed.blood`); shortcuts, renderers, todo backends, file fallbacks | leave the extension out, or stop the start |
| `shellEnv` and `onSession` of a tool | the same |
| `ctx.ui` but for `notify`, `setStatus`, `select`, `confirm`, `input`, `editor`, `searchSelect` and widgets of plain lines (`custom`, a view of its own, is refused before anything of it runs; a drawn widget is refused once in words; the others, such as `setTitle`, are refused once in the conversation); `pi.sendMessage` and all other calls into the session but for `sendUserMessage`, `appendEntry`, `abort` and the active tools; members of `ctx.sessionManager` that need more than its entries and the name of its file; `ctx.modelRegistry` but for the list of models | fail at the call |
| drawing of a tool's call and result (`renderCall`, `renderResult`) | omb's own cards |
| custom tools and commands in TypeScript or JavaScript that are no extensions (`.omp/tools/`, `.omp/commands/<name>/index.ts`) | the start names their files and leaves them out |

- **Requests to other models** (`completeSimple`, `streamSimple` and their like): omb sends them with its own key, only to models that the user can use, and takes only the name of the model from the extension,
  not its address or headers. They count for the session's cost and its limit, and the session's file lists them as `extension`. The answer comes whole, not in pieces. Secrets are hidden, and stay hidden in the
  answer. `onPayload` gets the body, without a key; `onResponse` gets the head of the response without cookies. A `fetch` with such a request is not called, since it would see the key; the request is then
  tried once only. `modelRegistry.resolver` gives a function that finds no key. Marks of messages for prompt caching do not count.
- **The reminder of date and directory** stands in the first message of a request that an extension has put together anew (`context`), in omp in the user's prompt.
- **`message_end` of an answer that calls a tool** reaches extensions before their own tool runs. omp puts such events into a queue and does not wait for it, so the tool may run first and not know of that answer yet.
- **A message that `before_agent_start` adds** counts as the agent's (`attribution: "agent"`), whatever the extension says of it. In omp it has the attribution of the prompt, mostly `"user"`; omb takes some messages of the user's for his own words, and what an extension writes is not that.
- **Requests that extensions cannot see:** those to Cursor, Devin, Antigravity, the agent of GitLab Duo and omp's own gateway (`pi-native`), and those with an API that an extension has made up. Their bodies have the login in them or are no JSON, and omp shows only those to Cursor and Devin. While an extension listens to `before_provider_request`, a request to such a model is not sent, and the user reads why. The same holds for a `completeSimple` with `onPayload`; without it the request goes out.
- **Judgments** (`resolveJudge` of `judgment`): omb chooses the model, keeps the answers and notes the cost, so `journalJudgmentUsage` and `sharedJudgmentCache` do nothing. `primaryModel` gives only `provider` and `id`, and is looked up when the session starts and when its model changes, not after a change of the settings. Secrets stay hidden in the answers. A judge that fails reaches the extension as a plain `Error` with upstream's message.
- **Flags** (`pi.registerFlag`) need their value behind `=`: `--name=value`. In omp `--name value` works too, but omb reads the command line before any extension is loaded and would take the value for a prompt.
- **What an extension registers after the start:** the model gets a tool with the next prompt, through the same questions as the others; `eval` cannot call it. A command registered so late is not in the
  list of commands. A tool that is registered again with other parameters keeps its old description until the tools change. In omp all of this counts at once.
- **Models** (`ctx.modelRegistry`): the list has the chat models that the user can choose now and those made for judging, without their headers. **No key** is given out: `getApiKeyForProvider` and `getApiKey` find none, whatever the provider.
- **Files with long results** (`ctx.sessionManager.getArtifactManager`): there is none for an extension, and `getArtifactPath` finds nothing.
- **An entry of its own** (`pi.appendEntry`) cannot have a name that means something to omb or omp (`own_names.blood` in `omb_ca_session`), and neither can a message that `before_agent_start` adds: it is left out with a notice.
- **`session_before_compact`:** a summary of an extension counts when the entry that it keeps first is in the conversation; otherwise omb writes its own, with a notice. omb counts the tokens itself and does
  not take a provider's sealed history or an archive of pictures from an extension. The event has no `method`.
- **`credential_disabled`** comes with the next thing that happens in the session, and in omp at once.
- **Providers** (`pi.registerProvider`) bring models with their own key, address and `stream`. omb leaves out, with a line that says why, a provider with a login (`oauth`), `credentials`, own lists of
  models, images, searches or `streamSimple`, and one that takes the name of a provider that is there (`omb_ca_models`). `usage` is ignored: no plan meter yet.
  - Without a `stream` of its own a provider and its models can only have the APIs `openai-completions`, `openai-responses`, `anthropic-messages` and `google-generative-ai`. The others can take a login of the user's that omb finds by itself, such as that of AWS. For the same reason its `compat` cannot say that it is a provider omb knows (`firstPartyProvider`, `officialEndpoint` and their like).
  - Every member of a registration is on a list of those that omb takes. omb refuses the provider for any other, by name, among them `modelOverrides`, whose headers could name another provider's key.
  - Its key is found by omb and given to its own `stream` only. A `!command` for it runs without the variables with keys of other providers, and one that names such a variable is refused; the user's setting `extensionEnv`
    lets them through.
  - When its `stream` has omb's adapter do the work (`streamOpenAICompletions`, with a `fetch` of its own if it likes), omb takes the model and settings of the request that it sent out, not what the extension made of the model.
- **Another session** (`/new`, `/clear`, `/resume`, `/fork`) begins with a new process, so extensions hear `session_shutdown` and `session_start`, and never `session_switch`, `session_clear` or `session_branch`.
- **Agents** of a session, however deep, go past `tool_call`, `tool_call_final` and `tool_result` of the session's extensions, with the session's `ctx`. As in omp they have no interface: `ctx.hasUI` is false then, and a dialog is answered at once as if it was closed, so no agent waits for the user there. The other events, the tools and the commands of extensions are not there for them; in omp they are. An agent does not get a tool of omb's own that an extension has replaced, and it can use the providers of extensions.
- **Tools turned on or off** with `pi.setActiveTools` change with the next prompt; in omp with the next request.
- **Commands** (`pi.registerCommand`) run at once, also while the agent works. omb's own commands and the user's files come first. Not yet: completions of their arguments, and commands in a prompt of `-p`.
- **A changed `content` of `tool_result` that omb cannot read**: the model is told that the result was left out, and the user is told why. omp sends what the extension gave, whatever it is. In both the model never gets the original then. When a handler throws or takes too long, the original goes on, as in omp.
- **What extensions change of a request** (`context`, `before_agent_start`, `before_provider_request`): secrets are hidden after all of them, so one that an extension puts in does not go out. They get bodies, never headers or keys.
  - An answer that omb cannot read counts as none: the request goes out as it was, and a notice says so. So does one that would leave no message. omp sends what it gets.
  - Messages of `before_agent_start` are the extension's (`attribution` `agent`), whatever they say of themselves. A system prompt from there holds for that prompt and is not hidden in the session file's record of the request's head.
  - `before_provider_request` comes for the requests of the conversation. In omp it also comes for the request of a summary.
- **`tool_call`** comes before the question to the user, and the arguments that come back are the ones he is asked about and that run. An extension that fails, does not answer or says something unreadable refuses the call.
- **`tool_call_final`** comes last, after the rules and the user's answer, for every call of the session and its agents, also in the mode `yolo`. It can only refuse: whatever else it returns or changes counts for nothing, and a call that a rule or the user refuses does not reach it. An extension that fails or does not answer there refuses the call. `pi.supportsFinalToolCall` is `true`.
- **`path` and `paths` of an `edit`** in these events are the files that omb itself would change, in the format that is set. As in omp a move names both places, but not one in the format with hashes.
- **`ctx.getApprovalMode()`** gives the mode of the settings. omb looks at it whenever the session does something, so a change can reach an extension a moment later than in omp.
- **The reason for an answer to an approval** (`ctx.resolveToolApproval` with `reason`) has nothing to belong to, because extensions do not answer approvals here. `tool_approval_requested` is not told either, so nobody gets its new `source`, `input` and `masked`.
- **`/reload`** ends the host and starts a new one with the session; omp puts new extensions into the process that runs. The old ones hear `session_shutdown` with `reason: "reload"`, and the new ones `session_start`. Modules are read anew, also behind a link that leads elsewhere now. The project's files need the user's yes as at every start. omb tries the new ones before it ends the old ones: `packages/ca_tui/PARITY.md`.
- **Extensions that do not start in a later session** (`/reload`, `/new`, `/resume`): the session opens without them, and no tool runs there, for its agents neither, because one may have been a guard. The screen says why. `/reload` tries them again. They may take a minute. The first start ends with the error, as before, and so does `-p`.
  - Nothing goes to a model before the user has allowed it, once for the session: "Extensions are missing. Send to <model> without them?", with the no first. That holds for prompts, agents, titles, side questions, goals, loops, compactions, web searches, the memory's own models and a Hindsight server, whose pieces wait in the outbox. A prompt, `/btw` and `/compact` ask; everything else is refused until then. After a no only `/reload` asks again.
  - When the session's model comes from such an extension, another one stands in, and the session's file keeps its own. A new session keeps the one that `/new` handed on. Without any other the screen opens without a model, and `/model` chooses one. A yes holds for the whole session, also after `/model`.
  - The same question comes when the host ends by itself in a running session and an extension listened to `context` or `before_provider_request`: a request that the host had just then is not sent, agents at work stop at their next one, and in `-p` the run ends with an error.
- **`tool_result`** hears of a result without secrets, and what it makes of it is cleaned again. Once the call was stopped nobody waits for it, and the model gets only a line that the output is left out; in omp the handler still hears of it and the call waits. Neither program shows it what comes on another way: updates while a tool runs, which only the screen gets, and what a job in the background or an agent says when it is done, which comes as a message. `context` has those.
- **`input`** runs in the interactive mode only, as in omp, but also before a message to the working agent. A text that an extension has changed goes to the agent as it stands, with a line that says so. It calls no skill and no command but one of an
  extension, and takes only files of the project along; in omp it counts as typed. An extension that fails there refuses the text, which goes back to the prompt; omp goes on without it.
- **Dialogs, notices and widgets** say which extension they are from.
- **Questions of extensions** (`ctx.ui.select`, `confirm`, `input`, `editor`):
  - Closed, stopped by their signal or without a screen they have no answer, as in omp. omb also ends them with the call of a tool or the event that asks: when the user stops the run, the question goes away. In omp one without a `signal` of its own stays.
  - `timeout` counts as in omp from when it is the turn of the question, each key begins it anew, and `onTimeout` is called. A list then gives the chosen line or its first one. For `confirm` omp answers yes then, because Yes stands first; omb answers no. A list that never was on the screen has no answer.
  - Not there: `onTimeoutStart`, `onTimeoutReset`, `onLeft`, `onRight`, `onExternalEditor`, the marks of `selectionMarker`, `icon`, and what the user had pointed at in a list without choosing it.
  - `searchSelect` is what omp does where a list cannot change while it is open: a list with "Load more…" and "Search…", and a field.
- **Widgets** (`setWidget`): lines without colors, at most ten of each as in omp, and all together at most a quarter of the screen. They are not there while a question, a form, a list or a login is open, and go when the host ends.
  Changes within a tenth of a second are shown as one.
- **`setHeader` and `setFooter`** do nothing, as in omp's terminal.
- **`pi.sendUserMessage`** gives the agent a message of the extension, with its name on the screen and in the session; in omp it looks like the user's. Text only.
- **`pi.setActiveTools`** cannot turn on a tool that `--tools` or the definition of an agent left out.
- **Programs that an extension starts** (`pi.exec`) run without a question and without the variables that extensions do not see. They end with the session; one that must go on has to be started detached, in a session of its own.
- **Trust:** omp runs a project's extensions without asking (`isProjectTrusted()` is always `true`). omb runs those that only the project brings along (its `.omp/extensions`
  and hooks, its setting `extensions`, plugins of its own registry) after the user has allowed them, once for each project and content of their files; they run from the next session on. Until then, and
  with `-p`, they are left out with a line that says so. `<agent dir>/project-trust.json` has the answers (`omb_ca_settings.ProjectTrust`).
  - **One rule:** once an extension of the project runs, the host loads only files that the user has allowed, as they were then, wherever they lie. The others that load
    are the user's own extensions and what their files ask for, Bun's own modules and the host itself. This counts for `import`, `require`, workers, native addons
    and libraries opened with `bun:ffi`, at any time, and for the file behind a link. An error names the file. Nothing that merely lies beside an extension of the user's
    is his.
  - An extension's files are those found through its source, and all in its own folder: that of its `package.json` or `index` file. Links in it are listed with what
    they lead to, and count. A folder with more than 2000 files or 64 MB counts only as far as the source leads. An extension that writes into its own folder is asked
    about again at the next start.
  - It protects against files that changed or were not shown, not against allowed code that wants to get around it: that can evaluate text or forge its stack.
  - What the rule does not see: text that an extension reads and evaluates, and programs that it starts. `cc` of `bun:ffi` is refused to an extension of the project,
    because nobody sees which files a compiler reads. While an extension of the project runs, a user's own extension is refused
    a file where omb cannot see who asks: for an import out of a `data:` or `blob:` module, and for a worker or a library that a CommonJS module starts by itself.
  - A plugin of the user's own registry that is a link into a project counts as the user's, and so does every file that his own settings name by its whole path.
- **The host's program** lies in a new folder that only the user can enter, under `$XDG_RUNTIME_DIR`, or omb's folder in the user's cache, or the folder for temporary files.
  It is removed at the end. After `kill -9` the folder in the cache (8 MB) stays.
- **"Approve for this session"** for a tool of an extension counts for that extension's tool only, not for omb's own of the same name, nor the other way round.
- **Macros** (`with { type: "macro" }`) do not run, in no extension: Bun loads them past every check.
- **Environment:** omp's extensions see all of `process.env`, with what a project's `.env` added. omb gives them what it was started with, without
  the variables with keys and logins of model providers, web search and the other services that omb uses (the names in `models.yml` too, and `AWS_ACCESS_KEY_ID` and its like). Others stay: `GH_TOKEN` and `GITHUB_TOKEN`, which omb reads for pages of GitHub, and `NPM_TOKEN` belong to your own tools, and `OTEL_EXPORTER_OTLP_HEADERS` to telemetry. The user's own setting `extensionEnv` (omb only, a list of names, empty by default) lets some of them through, for all extensions
  together because they share one process. A project's value is ignored, with a line in the log.
- **A project cannot turn off an extension of the user's.** In omp its settings can (`disabledExtensions`, `extensions`, `disabledProviders`), and so can a hook or an
  extension of the same name in the project. In omb the user's runs all the same, before the project's: it may be a guard.
  Nor can the project turn one on again that the user has turned off: it is asked about like the project's own.
- **Omb's own tools in the place of which an extension puts its own** count at least as what they were: `bash` and `task` as `exec`, `write`, `edit` and `ast_edit` as `write`. The
  extension cannot spare the user a question about them (`policy: "allow"`). The user hears of each at the start and in each question. In omp the extension decides.
- **The files that a tool names** (`approvalCacheTargets`) are compared with omb's own rules and `tools.restrictedFolders`. A replaced `write`, `edit` or `ast_edit` that names
  none is asked about in every mode but `yolo`.
- **`ctx.resolveToolApproval` is refused**, for good unless somebody needs it: an extension would answer for the user.
- **A tool that the user has forbidden** (`tools.approval`) is refused before the extension sees the call.
- **The arguments of a call** are checked against the tool's own schema before the approval; in omp after it. The question shows them with the defaults, and these run.
- **Settings:** of the user's settings an extension sees `modelRoles`, `enabledModels`, `disabledProviders`, `modelProviderOrder`, `models.noJudge`, `models.offline` and `extensionHandlers.toolCallTimeoutMs` (of which a project can only make a shorter one than the user's), as they are when the session begins and after each change of its model. Of `modelRoles` it sees only names of models. The model of `--model` is the role `default` there. Models whose account only the machine knows (`packages/ca_models/PARITY.md`) are not among those that `ctx.models` lists or resolves; when omb therefore takes another model for a role than the first that it names, the role shows that model. For all others it sees omp's defaults, because they can hold keys.
- **Without extensions** a start pays only for looking: about 2 ms beside the 15 ms for context files (measured on the 8-core host).
- **Bun** is the first `bun` on the `PATH`, and must be 1.5.0 or newer. Entries inside of the project (the outermost repository around the working directory; an empty `.git` is none, and neither is a folder on another disk to whose dot folders the home leads by the same name, such as `~/.cache`; a link such as `~/docs` changes nothing) and in a `node_modules` are passed over;
  below the user's home directory only the project itself counts. Without Bun an extension stops the start.
- **Where it runs:** all extensions share one process, which gets the environment omb was started with. It starts in a directory of its own
  and goes to the project afterwards, because Bun would run what the project's `bunfig.toml` names.
- **An extension that never returns** freezes omp. omb ends the host when it does not answer for five seconds after a call was
  cancelled, or while loading takes longer than 30 seconds. A tool that nobody cancels may take as long as it likes, as in omp, and calls that wait for it do not
  change that; one that is cancelled while it waits ends at once.
- **A host that ended** fails the calls that were open; the session goes on without extensions until they are loaded again, after the question above if one of them could change what goes to a model. omp ends when an
  extension ends its process.
- **When omb is killed** or ends at a signal, the host and the programs that extensions have started are gone soon after, also out of an endless loop. In omp such programs can live on.

## Not offered

**Modules.** Upstream lets an extension import any file of `@oh-my-pi/pi-coding-agent`. The host offers those that upstream's documents,
examples, bundled extensions, `legacy-pi-compat` and extension tests import and that work without omp's engine
(`DOCUMENTED_SUBPATHS` in `host/build/rules.ts`), and every module of the other packages that upstream offers. An import of another
module fails that extension only, with an error that names the module. `missing` in `host/dist/exports.json` lists all of them.

| Modules left out | Reason |
|---|---|
| `cli/*`, `cli-commands`, `commands/*`, `main`, `commit/*`, `slash-commands/*`, `plan-mode/*` | omb's own command line and commands |
| `modes/*` | omb's own interface; in this process there is no terminal to draw on |
| `session/*`, `registry/*`, `task/*`, `system-prompt`, `irc/*`, `goals/*`, `advisor/*` beyond the offered ones | omp's engine: its state lives in omb, a second copy here would be empty |
| `exec/*`, `tools/*`, `edit/*`, `lsp/*`, `dap/*`, `debug/*`, `ssh/*`, `mcp/*`, `web/*`, `exa/*`, `eval/*` | tool implementations that omb runs; the tool classes themselves are offered as proxies |
| `capability/*`, `config/*`, `discovery/*`, `extensibility/*`, `secrets/*`, `internal-urls/*` beyond the offered ones | internals nobody documents or imports |
| `memories/*`, `memory-backend/*`, `hindsight/*`, `judgment` | omb's memory; `ctx.memory` works |
| `stt/*`, `export/*`, `markit/*`, `autoresearch/*`, `utils/*` | internals nobody documents or imports |
| `atoms`, `binja/*`, `disasm/*`, `ghidra/*`, `ida/*`, `if-bench/*`, `size-bench/*`, `wm-bench/*` | binary analysis and benchmarks, not for extensions |

Upstream's tests import some of these to build their fixtures: `cli/plugin-cli`, `commands/plugin`, `commands/update`,
`eval/js/context-manager`, `eval/js/worker-entry` (starts a worker when it loads), `eval/py/executor`, `exec/bash-executor`, `irc/bus`,
`irc/messaging`, `modes/interactive-mode`, `modes/rpc/rpc-mode`, `modes/rpc/rpc-subagents`, `modes/runtime-init`, `registry/agent-chat`,
`registry/agent-lifecycle`, `session/agent-storage`, `session/async-job-delivery`, `session/context-usage-runtime`,
`session/session-advisors`, `system-prompt`, `task/eval-tools`. All run the engine.

**Exports.** Some offered modules contain functions that start omp's engine (`buildSystemPrompt`, `discoverMCPServers`,
`createTools`, `runSubprocess` and others; `engine` in `exports.json`). They can be imported and throw when used, naming themselves.

**Provider implementations.** omb sends every request to a provider, so the bundle has none of upstream's implementations. Messages,
converters, parsers, schemas and types of `@oh-my-pi/pi-ai` stay. `host/build/provider-rules.ts` has the rules; `exports.json` lists the names.

| Exports of `@oh-my-pi/pi-ai` and `@oh-my-pi/pi-catalog` | In the host |
|---|---|
| `stream`, `streamSimple`, `complete`, `completeSimple`, the stream function of every API (`streamAnthropic`, `streamOpenAIResponses` and others), `embed`, `generateImage`, `rerank`, `synthesizeSpeech`, `transcribeAudio`, the video functions, `NativeJudge` (`forwarded`) | omb does the request |
| clients, sessions, transports, request setup, credentials of cloud providers (`provider`) | refused when used, by name |
| logins, token refreshes, sign-outs, usage requests and discovery of built-in providers | refused when used; `ctx.modelRegistry` and its `authStorage` do these in omb |
| what passes for Claude Code (`disguise`): its user agent and headers, version, identity text, billing header, attestation, device id, tool prefix and TLS fingerprint | left out on purpose, finally, and refused when used. The build fails when one of the strings of `DISGUISE_STRINGS` is in its output |
| `@oh-my-pi/pi-catalog/discovery/cursor-proto`, `discovery/devin-proto`, `wire/devin-proto` | cannot be imported: only those implementations read them |

**Client identities.** Towards every other service omb behaves as omp does, so constants, header helpers and version helpers come unchanged
from upstream's modules. As in omp, `getCodexClientVersion()` may ask npm for the newest version in the
background, and `getKimiCommonHeaders()` keeps a device id in the agent directory. Clients, transports, discovery and logins are omb's, as above.

An extension's own provider runs in the host as before, also when it builds on `streamAnthropic` or another of the forwarded functions.

## Decided

- The browser driver keeps upstream's stealth scripts (`tools/puppeteer/*stealth*`), identical to omp: they hide from websites that a
  program drives the browser.

## Different

- A forwarded request follows omb's rules for credentials, retries and refusals, not upstream's. A callback in its options is a call
  between two processes.
- `compact()` from `@oh-my-pi/pi-agent-core` always summarises with a model request; the providers' own compaction endpoints are not used.
- An extension runs in another process than omb. Reading `ctx` or a live object is a blocking call, so a loop of thousands of such reads is
  slower than in omp. Reads of session entries and models use a copy that is refreshed with one call.
- `process.stdout` is a pipe, not the terminal. An extension that writes escape sequences to it draws nothing; `ctx.ui` works. While a new
  plugin is tried, its extensions cannot open `/dev/tty` either.
- Built-in tool classes (`new BashTool(...)`) keep constructor, schema and `execute`; private members and subclass hooks into their
  implementation do not exist.
- `CreateAgentSessionResult.setToolUIContext` does nothing: omb chooses the interface of a session.
- Changes that a handler makes in place to the event objects of `message_update`, `message_end`, `tool_execution_update`,
  `assistant_message`, `input` and `resources_discover` do not reach omb; returned values do.
- Objects of the native addon live in omb. Classes that omb has not ported fail when they are constructed, with the class name.
- An error outside every handler is reported and the host goes on; omp would end.
- `node:sqlite`, `bun:sqlite`, `fetch` and files work as in omp, because they are Bun's.

## Tests

`process_tests.blood` tells the keeper of the host the time: it stands still where an end must not wait for `TERM` or `KILL`.

`host/test/upstream/expected.json` is the exact list. "Ported" means: upstream's unchanged test file runs on the modules that the
bundle is built from, with the native addon and built-in tools in another process behind the protocol.

- 57 upstream files, 589 tests pass. 7 tests in them are not ported. Model requests in them cross the protocol to upstream's own
  providers in the other process, with a `fetch` the test supplies.
- 22 upstream examples (extensions, hooks, the custom tool) load in the bundle.
- One test runs the same probe in the bundle and on upstream's modules and compares the client identities.
- 106 tests of omb's own drive the bundle through the protocol, 13 of them about model requests and providers.
- `oracle_tests.blood` loads the small extensions of `oracle/cases.ts` and compares with what omp's own loader, runner and tool adapter made of them
  (`fixtures/tools.json`): 23 tools, 6 files that do not load, 49 calls with arguments, approval, reports, results and errors. The words of
  every error are the same. Not in it: what the agent loop does before and after a call, which `omb_agent` compares itself.
- `events_tests.blood` tells the extensions of `oracle/event_cases.ts` about events and compares with what omp's own runner did (`fixtures/events.json`): 30 events of 19
  kinds, with what the handlers saw, their joined answers, their errors, `notify` and `setStatus`. Not in it: time limits, `tool_call` and `tool_result`.
- `trust_tests.blood` and `host/test/files.test.ts`: what of a project runs, and when. omp has nothing to compare with.
- `hub_tests.blood` runs the packed host from Blood: a tool, errors, a crash, nonsense on the pipe, an endless loop, and SIGKILL to omb.

Three files of extension features are not run, because they drive omp's session or interactive mode in the same process:
`extension-session-modes.test.ts`, `extension-context-breakdown.test.ts` and `extension-hot-reload.test.ts`. Four tests of `extensions-runner.test.ts` ask omp's edit tool
for its files; `final_check_tests.blood` of `omb_ca_builder` has two of their formats. Two tests of `extensions-runner.test.ts` run
omp's own eval and bash tools and are left out. The Blood side has to test these. One test of
`legacy-pi-bundled-subpath-overrides.test.ts` calls `anthropicModelManagerOptions`, which the host refuses (Claude Code's headers).

No test drives a real browser (upstream skips `tools/browser-run-listeners.test.ts` without Chrome, 10 tests): the page driver is tested up to its connection, and upstream's `browser-run` tests cover running code
against a page object.
