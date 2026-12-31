# omb_ca_builder

What a session is made of before it runs: the system prompt, the tools, and the checks around every call.

| File | Holds |
|---|---|
| `system_prompt.blood`, `prompts.blood` | `build_system_prompt(SystemPromptOptions)`: the blocks of the prompt. The texts are upstream's |
| `prompt_context.blood` | `find_prompt_context(cwd, settings, flags)`: the context files, rules and skills of a session, and what to tell the user about them |
| `rule_list.blood` | `find_all_rules(cwd, settings)`: the rules of a folder without a session, for `omb ttsr` |
| `prompt_files.blood` | the user's texts for the prompt: `SYSTEM.md`, `SYSTEM_TEMPLATE.md`, `APPEND_SYSTEM.md`, and the options that replace them |
| `skill_urls.blood` | `skill://` and `rule://` addresses |
| `skill_notice.blood` | the message that lists the skills when the user turns the list on in the middle of a conversation |
| `workspace_tree.blood` | `find_workspace_tree`: the files of the working directory, for `includeWorkspaceTree` |
| `environment.blood` | what the prompt says about the machine and the directory |
| `tools.blood` | `make_tools(env, names)`, and `AgentTools.Builtin`, the only place that turns a tool's name into its function; `BashRuns`: whether a command that takes long goes on in the background |
| `gates.blood` | `authorize_call`, and the two layers that ask it: `AgentTools.Gated` for the agent loop, `ToolGates.Session` for everything else |
| `extension_calls.blood` | what omb makes of what an extension says about a call of its tool |
| `extension_files.blood` | `find_session_extensions`: the extensions of a session, and which of them only the project brings along |
| `service_writes.blood` | what a write to `proc://` needs that types into a service or sets its mode; `judge_call`, the decision about any call before somebody is asked |
| `local_urls.blood` | `UrlHandlers.Session`: every address of a session, and `local://` |
| `help_urls.blood` | `help://<tool>/<topic>`: documents that the prompt and tool descriptions link |

## Order of the layers

```blood
provide { ToolSession.Live(..), omb_ca_secrets.Secrets.Of(..), .. } {
    provide { AgentTools.Builtin } {        // runs a tool, asks nobody
        provide { AgentTools.Gated } { .. } // asks, then runs it with the same arguments
    }
}
```

Give the agent loop `AgentTools.Gated`, never `Builtin`.

## Context files, rules and skills

```blood
let context = find_prompt_context(cwd, settings, PromptContextFlags { no_rules: true, model })?
for w in context.warnings { complain("Warning: $w") }
provide { UrlHandlers.Session(context) } {
    let t = context.texts
    let blocks = build_system_prompt(SystemPromptOptions { cwd, context, tools, custom_prompt: t.custom_prompt, template: t.template, template_file: t.template_file, append_prompt: t.append_prompt })?
}
```

It provides the layers of `omb_ca_discovery` itself, so files are read again at each call. Show the warnings: without them nobody notices that the model never got its instructions.

`SystemPromptOptions.under_settings` adds what the settings say: `personality`, `includeModelInPrompt`, `inlineToolDescriptors`, `tools.format`. When `describes_tools` says so, send the tools without their descriptions. Look for the workspace tree once for a session, so that its prompt stays the same.

For an agent that `task` starts, look with `agent_name`, since rules can name agents, and build with `subagent: true`, `interactive_chrome: true` (omp gives it the line about LaTeX also in a print run) and its own instructions as `last_block`. As in omp it gets `SYSTEM.md` and templates, but not `APPEND_SYSTEM.md`: leave `append_prompt` out.

`oracle/prompt_context.py <scratch directory> <directory of the installed omp 19.8.11>` records `fixtures/prompt_context.json` again, `oracle/skill_urls.py` with the same arguments `fixtures/skill_urls.json`, `oracle/subagent_prompt.py` `fixtures/subagent_prompt.json`, and `oracle/prompt_settings.py` `fixtures/prompt_settings.json`.

## Rules

- What was judged is what runs. Secrets are put back and limits applied before `authorize_call`, nothing after it. An extension's tool changes its arguments in `authorize_call`, before the question, so run the ones it returns.
- What a user reads and what is saved has placeholders, never the secrets.
- A tool or address that omb lacks is left out of the prompt, and refused by name when it is asked for.

A sentence of a document that omb cannot keep yet stands in a condition in `prompts.blood`. The constants at the top of `help_urls.blood` turn it on, together with the feature.

A new tool goes into `TOOL_NAMES`, `make_tools` and the four `match`es of `tools.blood`.
