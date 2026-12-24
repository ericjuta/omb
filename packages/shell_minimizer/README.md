# omb_shell_minimizer

Shortens the output of a command before the model sees it: passed tests, progress bars and repeated lines go, failures and summaries stay. It stands for upstream's `crates/shell/src/minimizer`.

Nothing here runs a command. The shell asks how to run one, captures its output, and passes that in.

## Use

```
let config = MinimizerConfig.from_options(MinimizerOptions { enabled: .Some(true) }, MinimizerEnv { home })
match mode_for(command, config) {
    .None => stream the output as it comes,
    .WholeCommand => {
        let out = apply(command, captured, exit_code, config)
        show(out.text)
        if out.original_text is .Some(all) { save(all) }
    }
    .SegmentedChain => run each segment of analyze(command) and call apply for it,
}
```

- `from_options` reads the settings file, so it needs `Fs` and `Stdio`. The caller passes the two environment variables that count, `HOME` and `OMP_MINIMIZER_LEGACY_FILTERS`, in `MinimizerEnv`. Everything else is pure.
- `apply_bytes` takes output as it was captured. Broken UTF-8 reads as U+FFFD.
- `out.filter` names the filter that wrote the text or says why it is unchanged: `too-short` (under 1,000 characters), `too-large`, `piped`, `compound`, `parse-error`, `unknown`, `unsupported`, `disabled`, `exit-skip`, `pipeline-noop`, `passthrough`.
- `chain_output` puts the results of the segments of a chain together.

## How a filter is found

`detect` reads the program and its subcommand out of the command, past `sudo`, `env` and the like. `supports` says whether a filter in `filters/` knows them. If so, that filter runs, and after it the pipeline for the same command, if there is one. If not, a pipeline alone runs.

A pipeline is a TOML table of patterns. The package has its own in `defs/`; a settings file can add more under `[filters.NAME]`, which come first. Blood cannot embed files, so `builtin.blood` holds a copy of `defs/`. After a change there:

```
packages/shell_minimizer/oracle/defs.py > packages/shell_minimizer/builtin.blood
```

A test fails when the two differ.

## Files

| Files | What they hold |
|---|---|
| `engine`, `output`, `config` | `apply`, its result, the settings |
| `plan`, `detect` | the shape of a command, and its program |
| `pipeline`, `builtin`, `defs/` | pipelines |
| `primitives` | cutting, grouping and counting lines |
| `filters/dispatch` | which filter a program has; commands such as `npx` and `uv run` that start another |
| `filters/*` | one file for each family of tools |

`oracle/record.py` makes the fixtures from a checkout of upstream; start it with `scripts/offline`.
