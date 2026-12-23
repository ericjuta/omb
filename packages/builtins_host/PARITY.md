# Parity of omb_builtins_host

Port of `host.rs`, `openfile.rs`, `stdio.rs` and `speech.rs` of upstream's `crates/builtins` (omp 19.8.11), for Linux x86_64. MIT, as upstream.

## Different on purpose

- Upstream has synchronous and asynchronous utilities and process builtins. Here all block the task they run on. The asynchronous ones keep their output in memory until `flush_output`, as upstream does.
- Upstream drops the body of a cancelled asynchronous utility. Here the body ends itself: `flush_output`, `sync_output` and reads fail with `omb_vfs.cancelled`.
- `CommandRunner` is a service, and an invocation names its runner by `RunnerId`. Signals go through an operation instead of a channel. The runner owns no thread of the host: `wait` blocks.
- `SpeechHost` is a service; its `None` layer answers `Unconfigured`.
- `Fd` has one open form. `omb_vfs.File` already tells a machine's descriptor from a provider's file.
- Two writers never exist for one merged stream; a `StreamWriter` is always a shared, locked one.
- The width for help texts comes with the invocation (`help_width`). Upstream's clap asks the terminal of the process.
- `OpenFile`, `StreamWriter` and the like are released by hand; upstream drops them.

## Missing

- **Panic containment.** A trap ends the whole process: Blood cannot catch one. Upstream turns a panic into `NAME: internal error` and status 1.
- `ChildEnv`, `oom`, and the shared modules `locale`, `time_zone`, `duration`, `deep`, `stack`, `root_guard`, `atomic_write`, `file_backup`, `block_size`, `exec_line`, `fsmeta`, `quoting_style`, `bre` and `date_parser` are not here yet.

## Tests

Upstream has 20 tests in `host.rs`, 3 in `stdio.rs` and 4 in `openfile.rs`. All are ported, some joined, but one: `resolves_msys_and_tmp_aliases_to_native_locations`, which is for Windows. The two that guard a single-threaded runtime against blocking (`pipe_read_to_end_waits_for_a_later_writer`, `stdin_pipe_read_waits_for_a_later_writer`) check here that a read waits for its writer.
