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
| `load.blood` | loading files, and what they registered |
| `tools.blood` | their tools in a session |

## Use

```blood
let hub = omb_ca_exthost.ExtensionHub.open()?
scope {
    let hosting = fork { omb_ca_exthost.serve_extension_hub(hub) }
    nudge_pool()   // or the task may sleep until it is joined
    provide { omb_ca_exthost.ExtensionHost.At(hub.door()) } {
        let bun = omb_ca_exthost.ready_bun(path, cwd, home)?
        let loaded = omb_ca_exthost.load_extensions(ExtensionLoad { bun, env, cwd, agent_dir, session_id, files })?
        provide { omb_ca_exthost.ExtensionTools.Of(session_id, loaded.tools) } { .. }
    }
    hub.end()
    hosting.join_ok()
}
omb_ca_exthost.ExtensionHub.release(move hub)
```

- **Only with files:** without an extension to load, open no hub. Starting takes a second and 140 MB.
- **`loaded.unserved`** is not empty: do not go on. Name each file and what it registered, and `--no-extensions`.
- **`loaded.problems`:** the user must see each, on the screen and on stderr with `-p`. The file may have been a guard.
- **`hub.take_notices()`:** what nobody asked for, such as the end of the host. Show it.
- **After a crash** calls fail with the reason. `load_extensions` starts a new host.
- **Tools:** `ExtensionTools.all()` has them, with the file of each. One with the name of a built-in tool takes its place. Its calls go through omb's
  approval like all others: `approval` of the tool, or `ExtensionTools.approval` when `asks_per_call`; `extension_origin_line` belongs into the question.
