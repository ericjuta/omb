# omb port contract

omb is oh-my-pi (omp) rewritten in Blood, functionally the same as omp.

- Upstream: `can1357/oh-my-pi` at `6259f67` (19.8.11), checked out at `~/.cache/omb/oh-my-pi`. The pin moves only on purpose.
- Bun for oracles and fixtures: 1.5.0 (SQLite 3.54.1, Unicode 18.0, but its `RegExp` still uses Unicode 17.0 properties). Each package's `PARITY.md` names the Bun version its fixtures were recorded with. After a Bun upgrade, regenerate them and explain every difference.
- Compiler: Blood 0.0.28, `~/.cache/omb/blood`. Its source and libraries: `~/.cache/omb/blood-src`.
  On the shared host both are links into `~/.cache/omb/current`, itself a link to the directory of one version. `ln -sfn blood-0.0.19 ~/.cache/omb/current` goes back to 0.0.19, and only commits from before the switch compile with that. `chmod g+w` on `~/.cache/blood` and on `bin-id`, `k2-std`, `objs`, `pkgs` and `toolchain` in it gives the permissions of before; 0.0.19 needs neither.
  There `blood` is a small script that sets `BLOOD_CACHE_MAX_GB=0` and starts `blood.real`: without that Blood deletes from a cache of more than 10 GB during every build and test. A compiler from elsewhere needs the variable. It also refuses `cache prune` on a cache that holds stores (`v1/ws`), because Blood would delete those of all projects: use `scripts/prune-cache`.

## Parity

- Upstream source decides behaviour. Same inputs give the same outputs, file formats, wire bytes, flags, settings keys, prompts and error text.
- Every provider, tool, mode and command in omp is in scope. No provider has priority as a product requirement.
- Client identity: towards every service that omp supports, omb behaves exactly as omp does: the same client identity, `User-Agent`, headers, versions, OAuth client ids and sign-in flows, `omp/19.8.11` included. Port them unchanged and compare the requests with upstream's byte for byte.
- The Claude subscription login is ported like every other login, and with it the client identity omp sends: Claude Code's user agent, identity text, billing header and `cch` attestation, account and device ids, `x-app: cli`, `X-Claude-Code-Session-Id`, the beta `oauth-2025-04-20` and Claude Code's TLS cipher list. Whether a text has such a token in it is asked of `omb_catalog.is_anthropic_oauth_token` only.
- State stays compatible with omp: session JSONL, `agent.db`, settings and skills.
- Prompts, JSON data and other assets are copied byte for byte, never paraphrased.
- Port a module's upstream tests with it. A test may be dropped only when it checks a JavaScript or Rust detail that cannot exist here; list each one in the package's `PARITY.md` with the reason.
- Anything not ported is listed in `PARITY.md` as missing. No stubs, no silent no-ops, no fake results.

## Platform

- Linux x86_64 with glibc decides behaviour. macOS arm64 is the second target. There are no other targets.
- Keep platform differences in C shims and small `std.os.linux()` or `std.os.macos()` checks. Keep the Linux path and its assertions intact.
- Do not claim that an emulation gives guarantees the host cannot provide. Return an error or an absent value when a feature is unavailable. Name the limit in the package's `PARITY.md`.
- Test the same behaviour on both systems where possible. For a feature macOS lacks, start the test with `if !std.os.linux() { std.test.skip("reason"); return }`. Give the actual reason. A bare return counts as a pass.
- Do not port code or tests that apply only to other platforms. This does not exclude the WebAssembly grammars that omp downloads. `omb_tree_sitter` runs them, and programs provide `omb_ts_grammars.InstalledGrammars(dir)`.
- Data stays portable: still parse and preserve foreign paths, line endings and settings that omp reads or writes on Linux.

## Layout

| omp | omb |
|---|---|
| `packages/<p>` | `packages/<p>`, package and namespace `omb_<p>` |
| `crates/<c>` | `packages/<c>`, or `packages/<c>_rs` when the name is taken |
| `packages/coding-agent` | about 50 packages `packages/ca_<name>`, namespace `omb_ca_<name>` |
| CLI entry | `packages/omb`, entry `omb.main` |

- Hyphens become underscores. The `omb_` prefix avoids Blood's own `diff`, `tui` and `http`.
- Files keep the upstream name in snake_case, so a reader can find the original. Tests go in `<file>_tests.blood`.
- The directories of `coding-agent` import each other in one big circle, which Blood refuses. Its packages therefore have a fixed order, and each may use only earlier ones: `contract_data`, `settings`, `contract_api`, `util`, `charts`, `secrets`, `models`, `registry`, `blobs`, `sessions`, `foreign`, `exec`, `discovery`, `daemon`, `mcp`, `urls`, `memory`, `judge`, `forge`, `web`, `files`, `lsp`, `eval`, `find`, `computer`, `browser`, `browser_relay`, `exthost`, `context`, `recovery`, `task`, `modes`, `builder`, `session`, `ui_kit`, `ui_composer`, `ui_tools`, `ui_transcript`, `ui_panels`, `ui_pickers`, `ui_apps`, `voice`, `slash`, `print`, `controllers`, `interactive`, `rpc`, `acp`, `commit`, `cli_tools`, `cli`.
- `AgentSession` is one task that owns the session state and reads an inbox. Its helpers are modules that take parts of that state.
- `workspace.blood` and `package.lock` have one owner, the integrator.

## Translating

| omp | omb |
|---|---|
| `throw`, rejected promise, `Result` | typed `fails { .. }`, one error type for each upstream error class |
| `T \| undefined`, `null` | `Option<T>`; keep absent and `null` apart where the JSON does |
| Discriminated union | `enum` with payloads |
| `unknown`, dynamic JSON | `std.json.Value`; unknown fields survive a round trip |
| `async`, `Promise.all`, `AbortSignal` | `fork` and `all` in a `scope`; `CancelToken` |
| Async iterators, event emitters | `std.sync.Channel` |
| Module-level mutable state | a `service` with a layer |
| Rust `Clone` and `Drop` on handles | `share` and `release` on a linear struct |
| `Arc<dyn Trait>` | a `service` and an id |
| Stored callbacks | an `enum` of actions or a `service`: closures cannot be stored |
| Handlebars prompts | the port of upstream's own renderer |

- JavaScript string lengths and offsets are UTF-16 units; Blood's are bytes. Convert wherever a length is stored, sent or shown.
- JavaScript numbers are `f64`. Match its number formatting in JSON and text.
- Object keys keep insertion order: use `std.OrderedMap` when order can be observed.
- File, network, clock, process and random access goes through `std.sys` services, so tests can replace it.

## Rules that Blood 0.0.28 checks

- A package that uses `omb_x`, or a method that `omb_x` adds to another type, lists `Dep { name: "omb_x" }` itself, also when it gets it through another package. What only tests use goes into `test_deps`.
- A generic value that is changed in place needs the bound `std.Storable`. With several bounds write `Trait.method<T>()`, not `T.method()`.
- A function that is neither `main` nor a test and provides a layer with C code behind it (`extern service`) names that service in its own `needs`. The error names the layer, not the C service: look at what the layer needs.
- A grant in `scripts/grants` names its `source`.
- `scripts/pkg check <p> --all-errors` stops at the package that fails first and at the first error in a definition. `blood check --all-errors` in a copy of the whole workspace shows more at once.

## Blood gaps

Found with 0.0.25 or earlier. The workarounds pass on 0.0.28; which of them it no longer needs has not been looked at.

- `check` can pass on code that `test` or `build` then refuses. Run the tests before calling anything done.
- Generic code cannot keep a value that a trait method borrowed (`moved_read_param`). Write one function per concrete type and share the logic that holds no views.
- `impl Trait for view str` is refused. Wrap the view in a struct and write `Eq` and `Hash` by hand.
- `Vec.append_copy` takes a `Vec`, not a slice. Use `reserve` and `std.buf.copy_from_slice`.
- A package that uses one wrapping C (such as `omb_vfs`) and provides its layers needs `ffi: Ffi {}` and `Dep { name: "omb_vfs", allow_ffi: true }`. Without them `check` passes and the link fails.
- `provide { pkg.Type.Bundle }` from another package is refused. Declare bundles at package level: `pkg.Bundle`.
- Closures cannot call an outer closure parameter. Use a named function.
- A pending linear value across `?` is refused. Settle it first with `defer`, `errdefer` or `try`.
- `race` fails to compile for generic non-`Copy` results, and does not wake a loser that waits on another scope's `CancelSource`. Run the work inline with a watcher task.
- A recursive function refused with `view_escapes` often needs `from {}`.
- Tests that read files need `provide { std.sys.Host }`; `provide { std.sys.Fs }` is refused.
- `std.sys.Env` and signals do not work in worker tasks. Pass the values in.
- Service operations cannot declare `needs`; put what they need on the layer.
- An `extern service` cannot be replaced in tests. Put an ordinary service in front of it.
- `std.sys.IoChild` reads fail at once in a cancelled task. Cleanup that runs a child should use `std.sys.Process.run_status`.
- Passing a slice to a function that stores a clone of it can be refused as `view_escapes`. Take the parameter by `move` and pass `.clone()`.
- A failed `assert` skips `defer`, so a failing test leaves its scratch directory behind.
- A dependency from Blood whose own dependencies need permissions gets a file in `scripts/grants`. `scripts/workspace` builds `workspace.blood` from those the packages use.
- `blood test` hides the output of passing tests. Use `--show-output` to see which parts a test could not run on this host.
- A recursive function with a large `match` gets a very large stack frame; 400 levels overflowed 8 MiB. Move each arm into its own function, set a depth limit, and test the limit on a pool thread.
- A large struct stored inside an enum enlarges the stack frame of every function that handles the enum. Box it.
- `.clone()` on a view is still a view. Use `.to_owned()`.
- Patterns cannot bind `mut`. Take the value out, change it and assign it back.
- Only the `_` arm of a `catch` can rethrow with `?`.
- Two layers that need each other are refused with `provider_cycle`, across packages too. Break the loop with a request queue.
- A file named `workspace.blood` inside a package is silently skipped, and a symlink inside a package makes it unloadable.
- `match` on a `view` of an enum copies what the arms bind onto the stack of the function, and a `str` of up to 23 bytes lives inside that copy. NEVER give C code a pointer to it that is used after the function returns.
- A struct around `Shared<Mutex<Vec<T>>>`, with a `T` of very many strings and lists, as the state of a layer: the ownership check gives up with `unsupported budget` and names an unrelated line. Make the bare `Shared<Mutex<Vec<T>>>` the layer's parameter.
- `[access] unsupported budget` at the first line of a function: the ownership check gives up on a type (`MAX_KIND_WALK_STEPS`, 65536 steps for one question, in `compiler/own/types/memo.blood`). Types that contain each other are walked again wherever they appear, and a `Box` does not stop that. It happened with the message type of the screen (`ScreenMail` in `ca_tui`) when a session tree, or a list of agent messages, came on top of the session events in it. Every function whose tasks or closures hold such a channel can be refused, so splitting one only moves the error to the next. The way out is a service of its own for such a type (`ScreenHistory` in `ca_tui`), and a message in the channel that only says that something is there. To find the type, add the variants one at a time, unused, and check. The same message comes when a type is more than 64 levels deep (`MAX_TYPE_DEPTH` in `compiler/own/types.blood`): each struct in a list costs three levels, so a chain of 21 that a `fork` reaches through two more structs is refused, although a chain of 21 that it gets itself passes. Then one struct less around the value is enough, or a service that holds it. The ref `omb/portmemory-blood-budget-2` has a small package with a case of each limit; check it with a new Blood before you keep a detour.
- Slicing a `str` inside a character traps. Check `is_char_boundary` before slicing user text at a computed offset.
- A task that waits on a channel holds a thread, and `PoolTasks` starts at most `max(256, 16 × CPUs)` of them. More tasks than that waiting on each other hang without an error: set a limit and test it.
- `fork` cannot borrow `mut` state or move a local into the task. Send it through a `Channel` and send it back.
- `Task.join` may run the child on the caller's stack. To get a fresh stack for deep recursion, wait on a `Channel` first, then join.
- A layer cannot name its own service in `needs`, but its operations can call code that needs it inside `provide { ThatLayer } { .. }`.
- `from {}` belongs on the service operation, not on the layer's.
- A layer that calls an `extern service` when it ends cannot be in the same `provide` as that service. Put it in a `provide` inside.
- `std.sys.Signals` watches `INT TERM HUP QUIT USR1 USR2` only. Use `pidfd` or a `signalfd` shim for children.
- `std.f32.sin` rounds differently from the C library's `sinf`, which Rust calls. Where bits must match, call the C library.
- `blood bench` cannot provide an `extern service`. Time such code in a test run with `--release`.
- `Channel.release` closes the channel even while a shared `Sink` or `Receiver` lives, and later sends are lost. Keep it in `Shared<Channel<T>>` and free it with `Shared.release_with`.
- A closure given to `Mutex.with` cannot move captured values in or change the caller's locals.
- `std.sys.Fs.write` waits until the file and its directory are on the disk, which took up to 4 s on a busy machine, and somebody waits with it. Use it for what a later step needs after a crash and nobody can make again, with the reason beside it. For everything else (results of tools and agents, caches, files in a temporary directory) use `omb_utils.write_unsynced`: also whole or not at all, and also `0600`. Blood's `Fs.write_atomic` does not sync either, but makes files that everybody can read.
- Service operations may have default bodies, and a default may call other operations of the service.
- `Box` has no mutable view: `take()`, change, then `Box.new`.
- A struct declared `linear` cannot be shared with a `fork`, even when its field can. Leave the keyword off; the field still makes it linear.
- Trait methods cannot declare `needs`.
- Blood cannot embed files. Large data goes in as a Base64 constant, unpacked at first use.
- `std`'s `exp`, `ln` and `expm1` differ from glibc in the last bit now and then.
- A layer that needs other layers gets its own copy of each, with all that those need: a tree, not a shared graph. Compile time about doubles with each level (12 layers that all need the ones before: 9 s; 16: no end after 73 s), and correct code may be refused with `UseUninit`. Provide in nested steps, the shared services outermost, and keep a layer with many needs out of the `provide` of another one. Two that met it: `Logger.Live` under `CredentialStore.Sqlite`. `scripts/layers` counts the copies for omb and fails above a limit; `check` does not notice them. Above the limit put the large layer behind a desk (`packages/ca_session/README.md`, "Desks") instead of raising the limit.
- `Vec.sort_by` compiles a whole sort, about 45 KB, for each type and comparison. For lists of up to some thousand elements write `omb_utils.sort_small(mut xs, { a, b => .. })`: the same order, and equal elements stay as they were. The owner of a package changes its calls when they touch them; a type only gets smaller once all its calls are changed.
- In a `--dev` build every function that needs a service gets, as hidden arguments, each value that the layer behind it holds, and those of every layer that one needs, copies counted. A function in the middle copies them all for each call: in omb-e49, 32 % of the code was such copying, and three quarters of what could be attributed came from `Env`, `Os` and `Dirs`. So a layer that many need holds one value: a cell (`Env.Held`, `Os.Held`, `Dirs.Held`, `Logger.Of`). A service that is only read at the start is read by the function that makes the cell, not listed in the layer's `needs`. A parameter that a `let` of the layer uses up still counts. The size of a value does not matter, so a `Box` does not help.
- A package whose tests provide a layer with foreign code (`Os.Live`, `ProcessTable.Live`) needs `ffi: Ffi {}` in its own manifest. `scripts/pkg` passes without it, the whole workspace does not, and a compiler cache that is shared with other runs can say `ok` all the same. To be sure, check with `BLOOD_CACHE_DIR` set to an empty directory that only you may write and that has no unreadable directory above it.
- A build leaves out every file named `*_tests.blood`, but `check` does not notice shipped code that uses something from one. It also leaves out `*_test.blood`. Never give real code such a name (`node_tests.blood` and `find_test.blood` were two). `scripts/check-head` compiles everything without them.
- `PoolTasks` can leave a single forked task asleep until another one is queued. Two ports met it; in the second, about half of the runs ended by SIGTERM hung and would have lost a login. Whoever forks one task in the background and does not join it at once forks an empty one after it (`let k = fork { () }`) and joins that later. See `packages/ai_auth/jobs.blood`.
- Call a function with `@budget(max_steps: ..)` only from a constant. As soon as the program can reach one while it runs, Blood counts steps in every function: omb grew from 41 to 108 MB, built for an hour, and would stop when the budget is spent. Build such a pattern with `RegExp.new`.
- A green `check` is not enough: some errors show only in `test`, such as a borrowed view that is passed to a service call.
- A bare `fork { .. }` statement is refused. Write `let t = fork { .. }` and join it.
- `check` can pass and `test` refuse with `UseUninit: already-moved slot` when a closure parameter is called after a `fork` in a loop. Split the function.
- The same refusal comes when a closure is used after a loop that also calls it, and with a second `fork` in one loop. Split there too.
- `priv` functions can be called from other files of the package, `priv` methods cannot.
- `UseUninit` at a `fork` can come from one more layer around the call, far away from the fork. Only a build of `omb` shows it, not `check` or package tests.
  Move that `fork` out of the long function: a small function that only starts and collects tasks passes. In a loop that does other work too, fork this function once before the loop and give it its starts through a channel (`start_jobs` in `packages/ai_agents/cursor/stream.blood`, `wait_for_usages` in `packages/ai_auth/select.blood`). What did not help there: fewer copies of layers behind a desk, and making the values that the task borrows before the loop. Write every loop that starts tasks this way from the beginning (`start_work` in `packages/ca_mcp/manager_work.blood`): code that has compiled for days is refused when a layer more comes above it. Such a refusal comes early in a build of omb, after 85 s and with 3.7 GB.
- What is registered with `std.os.term_exit_step_for` for a crash is also written at every normal end. Only a property registered with `term_exit_set_prop_for` under id 4, at most 32 bytes, can be replaced before that. Put there what does harm after an orderly end.
- `\x1b[r` (reset the scroll region) moves the cursor to the top. Write `\x1b7\x1b[r\x1b8`, or the next text overwrites the screen.
- Text that is built inside the field list of a log call is refused as an escaping view. Bind it to a name first.
- `"$$"` is one dollar sign, also in `contains()` and `starts_with()`. Write `"$$$$"` for two.
- Random numbers in a JavaScript recorder need `Math.imul`: `seed * 1103515245` loses digits and falls into a short cycle, so the same cases repeat. Count the distinct ones (`sort -u`).
- A `fork` in a comprehension cannot borrow the element. Pass the list and an index to a named function.
- A test that provides only a few services of the machine may run in the VM, which has no `MonotonicNs`, and is refused. Provide `std.sys.Host`.
- A channel closes when its last `Sink` is released, even if another would be made later, and what is sent after that is lost. Whoever hands out sinks to tasks holds one of their own until the end (`let open = notes.sink()`). A loop over `recv_timeout` must end on `.Closed`, or it spins at full load.
- NEVER wait on a channel with `recv` or `recv_timeout` outside of `omb_utils`: use `omb_utils.wait_recv` and `wait_recv_timeout`. Since 0.0.21 Blood answers `Closed` at once when the task's scope, or any scope around it, is cancelled, although the channel is open: loops spin, workers leave while others count on them, answers are lost. The same goes for a `send` on a channel with a limit. Blocks in `defer` are spared. `scripts/waits` finds them and holds the exceptions.
- NEVER wait inside a C function, not even with a time limit: let it only look (`poll` with 0, `select` with a zero timeout, `WNOHANG`, `LOCK_NB`), and wait with `omb_vfs.wait_fd`, or `wait_fds` for several descriptors. A pidfd tells of the end of a process. Blood gives out as many places to work as there are processors; its own waits (channels, `Clock.sleep`, `Poll.wait`) give the place back, and a wait in C keeps it. With 8 running commands on 8 processors no new task began in all of omb: no command of the user, no answer, no Escape. `std.rt.enter_blocking`, which Blood uses for itself, is refused in other packages. `wait_fd` may come back early, so look at your own condition each time. `scripts/waits` finds such calls in our `*shim.c` and holds the exceptions.
- A library function cannot `provide` its own `extern service`. Put it in `needs` and let the program provide it.
- `requires` is a keyword and cannot name a field.
- A trailing closure is refused in an `if` or `while` condition. Write `f({ x => .. })`.
- Returning `[]` as a slice is refused with `view_escapes`. Return an empty `Vec` field of the parameter.
- Indexing a const array of structs copies the whole array. Loop over the const, or use parallel arrays.
- `if r is .Var(v) { v.change(..) }` is refused, because `v` is a copy. Change it through a function that takes `mut`.
- `a ?? b` and a part of a value that is only borrowed are views of it. To keep the result, or to change the value afterwards, write `(a ?? b).clone()`.
- A method of a package that the manifest does not list in `deps` cannot be called with a dot.
- `std.sys.IoKind` tells `EPERM` (`NotPermitted`) from `EACCES` (`Denied`). Code that decides from a refusal checks both.
- With a `std.Clone` bound, `v[i]` of a type parameter is a clone. A view of it needs an accessor without that bound.
- A dot call on a generic trait value (`rules.write(..)`) becomes ambiguous when any package of the workspace declares a method of that name. Write `Rules.write(rules, ..)`.
- A dependency without `allow_ffi: true` or `caps` takes them from that package in the whole workspace, not only for you. The package's own check stays green, and `scripts/check-head` fails in someone else's tests. Grant what the dependency's own manifest declares.
- Do not give a package C code that calls back into Blood (`@export` functions, `allow_callbacks`), nor a dependency that has some. `blood test` compiles the tests of all packages above it in groups, one for each set of C code, and each group looks at all shared code again. `packages/git` is a copy without such a dependency for this reason.
- Keep `asm` out of large C files. Blood compiles a file with `asm` anew for every test binary that links it. `packages/pcre2/cpu_shim.c` shows a way.
- The tests of a package run beside each other, but the next package waits for the last of them. Give a test that takes more than five seconds parts, as in `packages/builtins_list/fixture_tests.blood`.
- One layer cannot provide two services that both have an op of the same name. A bundle cannot hold a layer that takes arguments.
- `priv` names of test files clash across the whole package.
- `str.push_byte` traps on a byte that is not ASCII. Push slices of whole characters.
- A layer method cannot return a `str` out of `mutex.with { .. }`. Use a free function.
- A method of our own around `Shared.with_mutex` makes every value that it returns count as a view (`view_escapes`), whatever its `from` says. Call `cell.with_mutex { .. }` where the value is needed (`packages/ca_settings/store.blood`).
- `omb_sqlite` is not shareable, so two stores cannot run in forks of one test.
- `"${e}"` of an enum with a derived `Show` prints `Type.Variant`.
- In a string, `$name` interpolates. Write `$$` for a dollar sign.
- `assert` counts as a failing exit, so release linear values before it.
- `std.sys.Command` cannot pass extra file descriptors to a child. Use named pipes.
- When a background task is told to stop, do its work once more before it ends: the stop can arrive together with the last request.
- `Map` hashes without a random seed. Use `std.SecureMap` when keys come from outside and could be hostile.
- A test that needs the C code of a dependency can fail to link when `-k` selects it alone (`undefined symbol: blood_term_wake`). It links when the whole package runs.

## Dependencies

1. Blood's `std` or a first-party `pkg/*` library, when it passes the ported tests.
2. A Blood port of the behaviour omp uses.
3. FFI to the C library upstream already uses (tree-sitter, PCRE2, zstd, opus), in its own small package.

Licences: omb is MIT. Some files of upstream's `crates/shell` say they port GNU bash, which is GPL-3, or follow glibc's regex code, which is LGPL. Never copy, translate or read those files for a port. Write that behaviour from the bash manual, POSIX, upstream's tests and the output of the installed `bash`, and say so in `PARITY.md`. Do not copy bash's help texts. For bash's `=~`, call glibc's `regcomp`. If a file turns out to be derived from GPL code, stop reading it and tell the integrator. Code from zsh, direnv, watchexec and other permissive projects keeps its notice, also where upstream left it out. A `=~` in the shell is `omb_shell_sys.ere_match`, not a port of upstream's own engine.

Regular expressions have five shared packages. Never write another engine or use Blood's `regex` in their place:

- `omb_js_regex`: wherever upstream TypeScript uses `RegExp`.
- `omb_regex_rs`: wherever upstream Rust uses the `regex` crate.
- `omb_fancy_regex`: wherever upstream Rust uses the `fancy-regex` crate, for look-around and backreferences.
- `omb_pcre2`: wherever upstream uses PCRE2.
- `omb_onig`: wherever upstream uses Oniguruma, such as syntax highlighting, jq and `find -regex`.

Other shared behaviour has one home too: `omb_js_date` for JavaScript dates, `omb_datetime` for `jiff` and `parse_datetime`, `omb_idna` for host names and Unicode normalization, `omb_sqlite` for databases, `omb_vcs` for git and jj, `omb_uucore` for sizes, checksums, shell quoting, modes, and for any recursive change to a directory tree, `omb_xutf` for the width and characters of terminal text and for broken UTF-8, `omb_mermaid` for Mermaid diagrams. Never run `git` directly.

Syntax trees come from `omb_ast`, which asks its `Grammars` service for a language. Only programs and tests that parse depend on `omb_ts_grammars`, 68 MB of generated C.

Before writing any general-purpose helper, look for it in the committed packages. If another package will need it too, tell the integrator, so it gets one shared home.

`std.url` accepts ASCII hosts only: call `omb_idna.ascii_host(url, base_scheme)` first. To print JSON or floats as Rust does, use `omb_web.json` and `omb_web.text.push_float`; to trim, split or change case as Rust does, use `omb_web.text`.

HTTP, WebSocket and HTTP/2 go through `omb_http`: `Dep { name: "omb_http", allow_ffi: true, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }`. Its TLS comes from the service `omb_http.Tls`. Blood's own TLS is unaudited and speaks TLS 1.3 only, so programs use the OpenSSL layer; nothing may send a credential over Blood's.

## Extensions

omp runs TypeScript extensions, hooks, custom tools and JS eval inside Bun. omb runs them in a separate `bun` host process that speaks JSON-RPC and offers the same extension API. omb starts it only when something needs JavaScript.

- The host lives in `packages/ca_exthost/host`. It reuses upstream's own extension runner and `thread/rpc.ts`, so ordering, timeouts and merging stay exact. The built bundle is committed with its build script, pinned lock file, licence notices and a hash check: building omb needs neither Bun nor a network.
- Transport: three named pipes in a private directory, one JSON message on each line. Standard input and output stay free for the extension.
- Each JS eval kernel gets its own Bun process, apart from the extension host.
- The browser page driver stays JavaScript with puppeteer, because `tab.run(code)` hands user code live page objects.

Nothing else may depend on Bun.

## Live data on this host

- omp runs on this machine. NEVER open, copy with a database tool, or write anything under `~/.omp`, and never point a test or oracle at it. Opening a SQLite file read-only still creates `-wal` and `-shm` files beside it.
- Build test data from upstream's schema code in a scratch directory outside the repository.
- Run recorders with `bun --no-install`. When a linked `node_modules` of upstream is missing, Bun otherwise downloads the published `@oh-my-pi` packages without a word and records another version. A folder `@oh-my-pi` in `.bun/install/cache` below the scratch home shows that it happened.
- Start every process that loads upstream code, an omp binary and a built omb in a comparison included, with `scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s XDG_CACHE_HOME=<scratch>/h bun ...`. It passes on `PATH` and the variables it is given, nothing else, and gives the command a network with nothing but 127.0.0.1. Without `HOME` it makes a scratch home and removes it afterwards.
- `scripts/offline` tells every program that there is no metadata service (`AWS_EC2_METADATA_DISABLED=true`), so what a program does with the account of an EC2 instance cannot be seen in it. `scripts/no-account <omb>` removes the variable for omb, answers as such a service, and counts the requests that go to an account which nobody has named: none may.
- Neither an empty environment nor made-up keys keep omp from a provider. On an EC2 machine the metadata service at 169.254.169.254 gives credentials to every process that asks, and omp asks: a recorder without a fence sent hundreds of model requests to Bedrock that way. They were refused. Upstream's Codex provider also asks registry.npmjs.org for the newest version, past a `fetch` that a recorder puts in place; set `PI_AI_CODEX_CLIENT_VERSION`.
- Every script and program that starts omp, upstream's code or a built omb runs `"$OMB_OFFLINE" --check` before anything else and ends when that fails; copy the line from a recorder in the same language. In TypeScript it stands in a module that is imported first when upstream is imported statically. A process that gets an environment of its own needs `OMB_OFFLINE` in it. Install packages and build before, outside of the fence.
- Setting `HOME` inside the script does nothing, because Bun's `os.homedir()` keeps the value from the start of the process. Setting only `HOME` is not enough either: `PI_SESSION_FILE` and `PI_TOUCH_SOCK` of a running omp session point into the real `~/.omp`. The script exits before its first upstream import unless `os.homedir()` is inside the scratch directory.
- Never read credentials, and never send requests to a provider from a test.

## Checks

- While working: `scripts/pkg test <p>` for both steps. Use `scripts/pkg check <p>` for check-only feedback. They run in a private copy, because a plain `blood check packages/<p>` loads the whole workspace and fails on anyone's unfinished file. Keep the same `OMB_WS`: the first `check` of a package in a new one checks all dependencies too (5 GB and three minutes for `ca_cli`), the later ones only what has changed. `blood test` says "ok" when a definition does not compile that no test reaches, so always `check` before `test`; `scripts/pkg test` does it by itself when anything has changed since the last good check, and runs no test when it fails.
- The repository is public. Commit no secrets, private names, email addresses or machine paths, and keep the licence notice of anything copied.
- The program that users get is built plain, without `--dev`: `scripts/pkg build omb -o <file>`. All runtime checks stay. A cold build of b40 on eight processors took 664 s and 22 GiB of free memory and swap, and gave 150 MiB. `--dev --opt=1` took as much of both and gave 179 MiB. The peak is in one Blood process, 21.3 GiB with eight jobs (after 314 s) and 20.5 GiB with one (after 20 minutes, and 17 GiB of it stayed), so fewer jobs do not help. Swap does: with 15 GiB of memory it took 6 GiB of swap, 64 minutes on two processors, and gave the same bytes. To try something out in a lane, build with `--dev` alone, because its cache is warm. What is handed over is tested with the binary for users.
- Blood packs all different calls of one instance of a function into one record, each with the types of all layers behind it, and reads at most 512 MiB of it back (16 MiB before 0.0.24, anomalyco/blood#6115). A function above that ends `lower` and a build with nothing but `error: the request is invalid`. omb's largest had 17 MB: split a function that has hundreds of calls below many layers.
- Nothing reaches `main` before `scripts/check-head` has passed on that exact commit. For a pull request that is the merged commit, not its branch: merge locally, check, and push what passed. No service checks this for you.
- Run `scripts/check-head` outside a shell that tracks its commands, such as the `bash` tool of omp or omb. Under one, the test of the change filter in `shell_sys` is skipped, because a process can have only one such tracker. `systemd-run --user --pipe --wait` starts it outside. A skip that names Linux or a missing program is a gap to look at; one that names macOS is expected on Linux.
- `scripts/pkg` takes omb dependencies from `HEAD`, so a package can only build on committed ones.
- Blood's default test build needs `lld`; GNU `ld` fails with a TLS mismatch. `scripts/pkg` finds the copy in `~/.cache/omb/lld`.
- A package is done when both pass, its upstream tests are ported, and `PARITY.md` is accurate.
- Never weaken a test to get a pass.
- Where upstream's bytes depend on an unstable sort, compare with an oracle that sorts stably, and say so in `PARITY.md`.
