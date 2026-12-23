# omb_ca_builder

What a session is made of before it runs: the system prompt, the tools, and the checks around every call.

| File | Holds |
|---|---|
| `system_prompt.blood`, `prompts.blood` | `build_system_prompt(SystemPromptOptions)`: the blocks of the prompt. The texts are upstream's |
| `environment.blood` | what the prompt says about the machine and the directory |
| `tools.blood` | `make_tools(env, names)`, and `AgentTools.Builtin`, the only place that turns a tool's name into its function |
| `gates.blood` | `authorize_call`, and the two layers that ask it: `AgentTools.Gated` for the agent loop, `ToolGates.Session` for everything else |
| `secrets.blood` | `Secrets`: puts placeholders where the user's secrets are, and the secrets back for a call |
| `local_urls.blood` | `UrlHandlers.Session`: `local://` addresses |

## Order of the layers

```blood
provide { ToolSession.Of(..), Secrets.Of(rules), .. } {
    provide { AgentTools.Builtin } {        // runs a tool, asks nobody
        provide { AgentTools.Gated } { .. } // asks, then runs it with the same arguments
    }
}
```

Give the agent loop `AgentTools.Gated`, never `Builtin`.

## Rules

- What was judged is what runs. Secrets are put back and limits applied before `authorize_call`, nothing after it.
- What a user reads and what is saved has placeholders, never the secrets.
- A tool or address that omb lacks is left out of the prompt, and refused by name when it is asked for.

A new tool goes into `TOOL_NAMES`, `make_tools` and the four `match`es of `tools.blood`.
