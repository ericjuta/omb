{% if embeddedShell %}Persistent bash 5.3.{% elif ownShell %}Persistent bash 5.3, built into omb. Variables, functions, traps, open files and `jobs` persist between calls; `set -e` does not.{% else %}Bash, as installed on this host. Variables, functions, aliases and options persist between calls; traps, `set -e`/`-x` and `jobs` do not.{% endif %}
Each call starts in the session cwd with `set -e` off{% if hasPty %}; `pty` = interactive{% endif %}.
{% if embeddedShell %}
Internal URIs work as paths for builtins/coreutils, redirects, globs.
In-process builtins, ahead of PATH: {{ builtins | join(", ") }}.
Run finite commands directly (default deadline {{defaultTimeoutSec}}s). Need the foreground back immediately? Use `cmd &`. Each surviving shell job gets a `proc://` ID; `nohup`/`disown` do not hide it.
{% if strictJobScope %}Unnamed work needs a finite deadline here, including `&`; set `timeout` for long jobs.{% else %}An omitted `timeout` limits the foreground command, not the children it leaves. Supply a positive `timeout` for a finite background job; `0` removes the deadline unless `tools.maxTimeout` caps it.{% endif %}
`notify` reports matching output lines once backgrounded; it does not background a call. Match only lines you'd act on: too many matches switch it off.
{% else %}
Internal URIs are not paths here; use the tools that read and write them.
Run finite commands directly (default deadline {{defaultTimeoutSec}}s); `0` removes the deadline unless `tools.maxTimeout` caps it. `cmd &` goes on after the call, but its later output is lost: redirect it to a file.
{% if hasJobs %}A command that takes longer than a minute goes on as a background job, and its result arrives as a follow-up.
`notify` reports matching output lines once backgrounded; it does not background a call. Match only lines you'd act on: too many matches switch it off.
{% endif %}{% endif %}
Don't trunc output by habit, result will be summarized and saved as an artifact.
{% if approvalPatternsActive %}
`bash.patterns` allow rules auto-approve only one plain, parseable command. These force a prompt: unquoted `|`, `;`, `&`, `<`, `>`, `(`, `)`, `{a,b}`, `#` comments or line breaks; `$` expansions (`$VAR`, `${…}`, `$(…)`, `$((…))`) or backticks outside single quotes; a `!`/`time` prefix; a glob in the command name{% if allowCompoundCommands %}. Exception: a one-line `&&` chain of literal commands that each match an allow rule (no globs, leading `~`, `cd`/`export`/other shell-state builtins, or `sh`/`env`/`sudo`-style wrappers){% endif %}. `$'…'` counts as literal. Prefer separate or parallel calls over pipes, loops and redirects; pass multi-line text single-quoted, not via heredoc or `$(…)`.
{% endif %}
{% if hasLaunch %}
Long-lived services:
- Use `name` for a supervised server, `ready` to await startup. No command `timeout`; pty defaults true.
- ready needs log regex or port (both if given); host defaults localhost, ready.timeout 30s.
- `notify` (regex) sends each matching output line as a follow-up while the service runs.
{% if canManageServices %}- `o2ctl services add <name> <pid>` adopts a process you intentionally backgrounded. NEVER adopt another tool's self-managed daemon.
- `o2ctl services list`, `status <name>`, `logs <name> [--lines N]`, `restart <name>`, `stop <name>`, `detach <name>` (unregisters an adopted service without stopping it).
- `o2ctl` must be the only command of its call: no pipes, variables or other commands.
{% endif %}{% endif %}
{% if embeddedShell %}
Need a job's outcome? Use `wait`, not `sleep; tail` or `while pgrep`. A build lock? Run the build; let it wait on the lock.
{% endif %}
