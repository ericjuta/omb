# Compare the shell's `rg` and `fd`

Use Linux, Python 3.9 or newer, and trusted local binaries. The script starts
itself under [scripts/offline](../scripts/offline) and checks the fence before
it starts any tool. It needs no Python packages. It does not build or install
anything. It makes a temporary home and tree, then removes them. There is no
option to search an existing directory.

## Smoke test

From the repository root:

```sh
python3 -B scripts/bench_search_test.py
python3 -I scripts/bench_search.py > smoke.json
```

The first command tests the comparison rules without running search tools.
The second checks 19 generated files (3,856 bytes) and takes one sample per
valid case. Use it to check dispatch and measurements, **not to rank tools**.
The summary goes to stderr. The JSON includes the resolved paths, versions,
SHA-256 hashes of binaries, harness and fixture, arguments, expected counts
and exit codes, individual samples in ns, and medians in ms.

## Load run, only after release builds finish

Wait for an idle host. Supply the actual release paths, not shell functions
or build commands. Replace the example paths below. Use the same paths for
a smoke run first, without `--load`.

```sh
python3 -I scripts/bench_search.py --load \
  --omb /path/to/omb --rg /path/to/rg --fd /path/to/fd \
  --bgrep /path/to/bgrep --bfd /path/to/bfd > search.json
```

`--load` requires `--omb`. The script cannot tell from `--version` whether a
build is optimized. For omitted paths it searches `PATH` for executables
(`fd`, then `fdfind` for the original finder). It checks each version banner.
A missing program, wrong banner or failed dispatch probe means `unavailable`,
not a substitute such as `grep` or `find`. A lone valid tool has no peer.
The script returns 1 if no measurement succeeded. For partial runs check
`unavailable`, each case's `paired` flag and each tool's `incomparable` reason.

The load profile keeps a two-file baseline. It also creates 4,096 files of
about 4 KiB each in a nested tree, one hidden decoy, and four files of about
16 MiB each. Allow at least 100 MiB and 4,300 free inodes in the temporary
directory. Searches cover literal and regex matches, misses, extension and
filename filters. They use ASCII, `LC_ALL=C`, `--no-ignore`, default hidden
file exclusion and the tools' default thread counts. Add `--threads 1` for
a separate run with `-j 1` for all tools. This does not pin CPUs.

## What the comparison measures

- The omb binary runs `__omp_worker_shell_room`, the native shell room in
  [program.blood](../packages/ca_cli/program.blood). The client speaks the
  [room protocol](../packages/shell_host/frames.blood) on descriptor 3. It
  requires `type rg` and `type fd` to report shell builtins and checks their
  versions separately. The worker and every tool get an empty directory for
  `PATH`. External tools run by resolved absolute path, never through a shell.
- Every tool must match the generated answers before the first timing round.
  `rg` must print path, line number and line text. `fd` must print paths.
  A miss must give no output and exit 1 for `rg` or 0 for `fd`. Only output
  order and one leading `./` are immaterial. Duplicate rows, wrong newlines,
  diagnostics or different status make that tool and case incomparable.
  Each repetition gets the same check. A failure discards the entire series.
- The load run uses two warmups, then nine measured samples per case by
  default (`--repeats N` to change this). Tool order rotates between rounds.
  All commands write to temporary regular files. The timer excludes fixture
  creation, opening and reading the output file, and checking results. No
  caches are flushed. This is not a cold-cache test.
- Wall time uses a monotonic clock. For omb it spans the command request and
  reply in **one running room**. CPU time comes from the worker's Linux process
  clock across its threads. For standalone tools wall time includes **starting
  a process** and waiting for it. CPU time is the change in child user plus
  system time. These are invocation costs, not isolated engine speeds. Do not
  attribute the difference on small inputs to search algorithms alone.
