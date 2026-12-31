# omb_ca_exthost

Runs extensions in a Bun process and gives a session what they register. `PROTOCOL.md` is the contract between the two sides, `PARITY.md` says
what is missing, and `host/README.md` is about the JavaScript side.

| File | Contents |
|---|---|
| `host_process.blood` | the process: starting it, its pipes, its end |
| `bun_program.blood` | which Bun runs it |
| `host_files.blood`, `host_data.blood` | the packed program. `host/build/blood.ts` writes the second one after each `host/build/build.ts` |
| `values.blood` | values on the wire |
| `hub.blood` | the task that has the host, and calls to it |
| `trust.blood` | which extensions of a project the user has allowed |
| `load.blood` | loading files, and what they registered |
| `tools.blood` | their tools in a session |
| `providers.blood`, `provider_stream.blood` | providers that extensions register, and requests that they send |
| `model_requests.blood`, `host_fetch.blood` | requests that extensions have omb send, with a `fetch` of their own |
| `commands.blood` | commands of extensions |
| `session_requests.blood` | what extensions ask of the session and the user |
| `events.blood` | `Extensions.Hosted`: the events of a session, what extensions answer, and what they tell the user |

## Use

```blood
let hub = omb_ca_exthost.ExtensionHub.open()?
scope {
    let hosting = fork { omb_ca_exthost.serve_extension_hub(hub) }
    nudge_pool()   // or the task may sleep until it is joined
    provide { omb_ca_exthost.ExtensionHost.At(hub.door()) } {
        let env = omb_utils.program_env(secrets, omb_ca_builder.extension_env_names(settings))
        let bun = omb_ca_exthost.ready_bun(env, cwd, home)?
        let load = ExtensionLoad { bun, env, cwd, home, agent_dir, session_id, files, project_files }
        let asked = omb_ca_exthost.untrusted_extensions(load)?   // only where somebody can answer
        // .. ask the user about them, with the files, and with a word when `partial`; then for those with a yes:
        omb_ca_exthost.trust_extensions(cwd, home, agent_dir, allowed)?
        let loaded = omb_ca_exthost.load_extensions(load)?
        provide { omb_ca_exthost.ExtensionTools.Of(session_id, loaded.tools) } { .. }
    }
    hub.end()
    hosting.join_ok()
}
omb_ca_exthost.ExtensionHub.release(move hub)
```

- **Only with files:** without an extension to load, open no hub. Starting takes a second and 140 MB.
- **`env`:** only from `omb_utils.program_env`. `Env.all()` has what a project's `.env` says, and some variables make Bun run other code.
  `secrets` are the names of the keys of all providers that omb knows and those that the user's model settings name.
  The user's setting `extensionEnv` is a list of names, empty by default: variables with keys of providers that extensions see all the same. All
  extensions share one process, so it counts for all of them. The value of a project is ignored, with a line in the log.
- **`files` and `project_files`** come from `omb_ca_builder.find_session_extensions`. Files that the user names on the command line go into `files` only.
- **`loaded.untrusted`:** extensions of the project that did not run. The user must see `left_out_line` for each, on stderr with `-p`.
- **`loaded.left_out`:** extensions that use something omb does not have, and do not run. The user must hear of each. `own_tools` of `ExtensionLoad` are the names of omb's own tools: one that replaces such a tool counts as a guard.
- **`loaded.unserved`** is not empty: such an extension may be a guard, so do not go on. Name each file and what it registered, and `--no-extensions`.
- **`loaded.problems`:** the user must see each, on the screen and on stderr with `-p`. The file may have been a guard.
- **`hub.take_notices()`:** what nobody asked for, such as the end of the host. Show it.
- **Providers:** give `loaded.providers` to `ModelRegistry.register` before a model is chosen, provide `omb_ai_stream.ExtensionApis.Hosted` for those with a `stream`, call `hub.begin_requests()` and fork
  `serve_extension_requests(hub, sent)` where the layers of the session's requests are; `hub.end_requests()` ends it.
- **Commands:** `loaded.commands`. omb's own names come first. `run_extension_command` returns at once; look at `hub.take_notices()` for failures.
- **What extensions read:** `tell_host_fact` for `activeTools` and `model` (without its `headers`, which can hold keys) before the first event and at each change. An extension that reads what nobody has set gets an error with its name.
- **Active tools:** `choose_extension_tools` gives the names for the start and those that `ExtensionSession.set_active_tools` may turn on.
- **Requests of extensions:** provide `ExtensionSession` for `pi.sendUserMessage`, and `Ui` for `ctx.ui.select`, `confirm`, `input` and `editor`, around `serve_extension_requests`.
- **Events:** `ExtensionLoad.events` has the names of those that the session really tells; an extension that listens to another is `unserved`. Provide
  `Extensions.Hosted(session_id, loaded.events)` and use `Extensions.wants` and `emit`, as `omb_ca_session` does.
- **`hub.take_tells()`:** what extensions told the user with `ctx.ui.notify`, `setStatus` and `setWidget`, in the mode `tui` only, as in omp. When the host ends, the last ones take away
  what still stands on the screen.
- **After a crash** calls fail with the reason. `load_extensions` starts a new host.
- **Tools:** `ExtensionTools.all()` has them, with the file of each. Their names belong into `ToolSession.tool_names`. One with the name of a built-in tool takes
  its place; tell the user at the start (`omb_ca_builder.replaced_tool_lines`). `omb_ca_builder` does the rest: before the question `ExtensionTools.check` has the
  extension look at the arguments, and `run` gets `wire` of that, never what the model wrote.
