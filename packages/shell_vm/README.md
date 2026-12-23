# omb_shell_vm

The shell's engine: compiled commands, the state of virtual processes, and expansion. It stands for upstream's `crates/shell/src/bash` with its `ir` and `vm`. The scheduler, the commands and the builtins come with later slices; so far nothing here runs a command.

Text is bytes everywhere. The package touches the system only through the services of `omb_shell_base`: `Host`, `Fs`, `File`, `Fds`, `Timer`, `Bells`.

## Compiled commands

`lower(cc, src, mode, features, deferred)` compiles a parsed command to a `Unit`: flat operations beside tables of words, redirections and patterns. With `deferred` the bodies of functions keep their syntax until `materialize` compiles them for the first call. `compile_all` does a whole source. A unit is plain data that `bind.Pack` stores; its id is a hash of source, mode, features and aliases. `disasm` and `asm` write and read it as text. `unit_syntax` gives the syntax tree back, in the form that traces store.

`Units` keeps compiled units by id. Nothing counts references: when `is_full` says so, the owner marks what is still named and calls `sweep`.

## State

`Root` holds the main shell's state in a `StateStore` and what is derived from it. A `Vproc` is a virtual process. The main shell's variables, options and scopes are in the store; a subshell has an image, made by `Root.fork`, that shares records until one side writes, and scopes of its own. Every function takes both and answers for that process:

```
let v = root.lookup(vp, "PATH")
root.store_var(mut vp, "x", .Some(Var.scalar("1", Attrs.NONE)), .Dynamic)
root.push_scope(mut vp, Scope { function: .Some(name), params: .Some(args) })
root.option(vp, .Nullglob)
```

- Whoever gives a process up also releases its image: `root.store.images.release(image)`.
- After changing the store without `Root`, call `Root.reload`.
- `Root.sync` writes `$?`, jobs and the like to the store after a step, and `Root.load` reads them back.

`Kernel` is what all processes of a shell share: `Root`, `Units`, the caches of patterns and arithmetic, and messages that wait to be printed (`notes`).

## Expansion

Expansion never waits. When it needs the output of a command or an answer of the filesystem it stops with `Stop.Need`. The caller gets the answer, adds it and calls again with the same `Expansion`:

```
let x = Expansion {}
loop {
    match (try { k.expand_words(mut vp, unit, words, mut x)? }) {
        .Ok(args) => return args,
        .Err(.Need { need }) => x.answer(get(need)),
        .Err(.Error { diag, gives_up }) => return fail_with(diag, gives_up),
    }
}
```

`Expansion` keeps the finished words and a log of what the interrupted part has read and assigned, so nothing is done twice. `expand_text` is for the value of an assignment, `expand_pattern` for `case`, `expand_regex` for `=~`, `expand_elems` for `a=(..)`, `expand_document` for here-documents, `evaluate` for `((..))`. `assign` and `assign_items` store values.

`GivesUp` says how much a failure ends: the rest of the line, or the shell.

`Kernel.perform` answers a `Probe` (files, `PATH`, globs, users, input) and is called again with its `ProbeIo` while something is pending. `Kernel.request` does the same for the file operations of zsh's modules, whose failures carry an `errno`, and `Kernel.fd_request` for their work on descriptors: reads with a timeout, `select`, locks, sockets.

## zsh and editing

The core never looks into zsh. `shell_zsh` provides the `Dialect` layer, `shell_zle` the `Editor` layer; the default ones refuse. A layer keeps what it needs for a process under its `vpid`.

`ShellArgs.parse_exe` (`invocation.blood`) reads the command line of `bash`, `sh` and `zsh`, and `JobTable` (`jobs.blood`) numbers jobs and finds them by `%spec`.

## Tests

`fixtures/expand.txt` holds over 3,500 scripts and what bash 5.3 prints for them; `BASH53=/path/to/bash oracle/expand.py` writes it. `test_kit_tests.blood` has the small shell that runs them.
