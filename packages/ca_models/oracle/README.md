# Oracles

Each script runs upstream's own code and writes what it did. The tests replay the files in `../fixtures`.

| Script | Fixture | Replayed by |
|---|---|---|
| `resolve.ts <out> [seed] [random selectors]` | `resolve.jsonl` | `resolve_tests.blood` |
| `registry.ts <out>` | `registry.jsonl` | `registry_tests.blood` |
| `default.ts <out>` | `default.jsonl` | `default_tests.blood` |

They need the published package of upstream, whose sources are those of the pinned commit. `S` is a new directory outside the repository:

```sh
mkdir -p $S/home && cp packages/ca_models/oracle/*.ts $S && cd $S
echo '{"private":true,"dependencies":{"@oh-my-pi/pi-coding-agent":"19.8.11"}}' > package.json && bun install
env -i PATH="$PATH" ORACLE_SCRATCH=$S HOME=$S/home TMPDIR=$S XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d \
	XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h TZ=UTC bun resolve.ts resolve.jsonl
```

A script stops before it loads anything of upstream when the home directory is not inside `ORACLE_SCRATCH`. Nothing is sent to a provider: requests fail, and the keys are made up.

To replay a file that is not committed, name it in `OMB_RESOLVE_CASES` or `OMB_REGISTRY_CASES`.
