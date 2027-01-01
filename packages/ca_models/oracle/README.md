# Oracles

Each script runs upstream's own code and writes what it did. The tests replay the files in `../fixtures`.

| Script | Fixture | Replayed by |
|---|---|---|
| `resolve.ts <out> [seed] [random selectors]` | `resolve.jsonl` | `resolve_tests.blood` |
| `registry.ts <out>` | `registry.jsonl` | `registry_tests.blood` |
| `default.ts <out>` | `default.jsonl` | `default_tests.blood` |
| `session.ts <out>` | `session.jsonl` | `session_tests.blood` |
| `discovery.ts <out>` | `discovery.jsonl` | `discovery_tests.blood` |
| `auth.ts <out> [rounds] [seed]` | `auth.jsonl` | `auth_settings_tests.blood` |
| `list.ts <out> [rounds] [seed]` | `list.jsonl` | `list_tests.blood` |

They need the published package of upstream, whose sources are those of the pinned commit. `S` is a new directory outside the repository:

```sh
mkdir -p $S/home && cp packages/ca_models/oracle/*.ts $S && cd $S
echo '{"private":true,"dependencies":{"@oh-my-pi/pi-coding-agent":"19.9.1"}}' > package.json && bun install
<omb>/scripts/offline ORACLE_SCRATCH=$S HOME=$S/home TMPDIR=$S XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d \
	XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h TZ=UTC bun --no-install resolve.ts resolve.jsonl
```

omb names itself omp 19.8.11 still, so set that as the version in the `package.json` of each `@oh-my-pi` package before you record.

Without `--no-install` Bun would fetch a newer release when `node_modules` is missing. A script stops before it loads anything of upstream when the home directory is not inside `ORACLE_SCRATCH`. Nothing is sent to a provider: requests fail, and the keys are made up.

To replay a file that is not committed, name it in `OMB_RESOLVE_CASES`, `OMB_REGISTRY_CASES`, `OMB_DEFAULT_CASES`, `OMB_SESSION_CASES`, `OMB_DISCOVERY_CASES`, `OMB_AUTH_CASES` or `OMB_LIST_CASES`.
