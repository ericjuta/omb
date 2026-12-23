# omb_clap

`clap` 4.6.10 as upstream's utilities use it: same results, help, error text and error kinds.

## Describe a command

`Command`, `Arg` and `Group` are plain values with a default for every field but the name. Field names are clap's, except `requires_args`: `requires` is a Blood keyword.

```blood
pub fn app() -> omb_clap.Command {
    omb_clap.Command {
        name: "tac",
        about: "Write each file to standard output, last line first.",
        infer_long_args: true,
        args: [
            omb_clap.Arg { id: "before", short: 'b', long: "before", action: .SetTrue, help: "attach the separator before" },
            omb_clap.Arg { id: "separator", short: 's', long: "separator", value: .Bytes, value_name: "STRING", help: "use STRING as the separator" },
            omb_clap.Arg { id: "file", action: .Append, value: .Bytes },
        ],
    }
}
```

`oracle/spec.py TOOL < fixtures/commands.jsonl` writes this value for any upstream utility.

From a derive: the id is the field's name, `value_name` that name in upper case, `struct_name` the struct. A `bool` is `.SetTrue`, a `Vec` `.Append`, an `Option` nothing special, and any other field without a default is `required`.

Each package tests its commands with `assert app().problems().is_empty()`, which finds unknown ids, names used twice, and settings that contradict each other.

## Parse

```blood
let m = try { app().parse(argv, width)? } catch {
    omb_clap.Error { kind, text, .. } => ...
}
```

- `argv` starts with the program's name, as bytes. `width` is the number of terminal columns, or 0 for unknown.
- `text` is complete, newline included. `e.use_stderr()` is false for `--help` and `--version`.
- `kind == .UnknownArgument` is what sends a command to the installed program.
- Read values by id: `m.flag`, `m.count`, `m.text`, `m.uint`, `m.int`, `m.value`, `m.values`, `m.take`, `m.source`, `m.index`. A wrong id traps.
- Values of `.Custom("name")` are checked by the package's own layer of `ValueCheck`, with `parse_with`.
- `Command.error` words an error of the program's own as clap does; `Command.help` gives the help alone.
