# omb_ca_util parity

Slice A3 of upstream `packages/coding-agent` at 19.9.1: helpers that many of its parts use.

## What is here

| Upstream | Here |
|---|---|
| `utils/edit-mode.ts`, `utils/file-display-mode.ts` | `edit_mode` |
| `utils/tool-wire-name.ts` | `tool_wire_name`; it takes the names of the tools and answers with an index |
| `utils/image-format.ts` | `image_format` |
| `utils/image-input.ts` | `image_input`: the limits, the errors, WebP support, the end of a JPEG, the reason why a decode failed |
| `utils/image-resize.ts` | `image_resize` |
| `utils/image-loading.ts` | `image_loading`, `ico`, `image_source` |
| `utils/video.ts`, `utils/video-read.ts`, `utils/audio.ts`, `utils/media-file.ts` | `video`, `video_read`, `audio`, `media_file` |
| `utils/png-encode.ts` | `omb_bun_image` |
| `utils/tool-choice.ts`, `utils/tool-schema.ts`, `utils/shell-quote.ts` | `tool_choice`, `tool_schema`, `shell_quote` |
| `utils/stream-newlines.ts`, `resume-command.ts`, `prompt-path.ts`, `local-date.ts`, `caption.ts`, `tool-declarations.ts` | `text_utils` |
| `utils/redact-url.ts`, `open.ts`, the texts of `fetch-timeout.ts` | `redact_url` |
| `utils/ttyid.ts`, `hibernation-wake.ts`, `program-resume-token.ts`, `program-resume.ts` | `ttyid`, `program_resume` |
| `utils/run-status.ts` | `news` of `omb_ca_tui` |
| `startup-splash.ts`, `cli/worker-selectors.ts`, `telemetry-export.ts` | `startup` |
| `atoms/`, `extensibility/skill-tokens.ts` | `atom_*`, `wire_reference` |
| `session/model-mention-syntax.ts`, `session/model-usage-journal.ts` | `model_mention_syntax`, `model_usage_journal` |
| `tools/browser/tern/wire.ts`, `resolveTernPane` in `tern/kind.ts`, and the request of `stencil/tern.ts` (19.9.1) | `tern_client`; in messages of JSON only, and nobody reads but who waits |
| `utils/enhanced-paste.ts`, `html-paste.ts`, `clipboard.ts`, `file-dialog.ts`, `file-links.ts`, `external-editor.ts` | modules of the same names |
| `utils/terminal-graphics.ts`, `changelog.ts`, `usage-counter.ts`, `owner-private-dir.ts`, `nerd-font-glyphs.ts` | modules of the same names; `nerd_font_data` is generated |
| `utils/profile-tree.ts`, `cpuprofile.ts`, `sample-profile.ts` | modules of the same names |
| `perf/protocol.ts`, `wal.ts`, `aggregate.ts`, `report.ts`, `summarizeProfile` of `capture.ts` | `perf_store` |
| `commit/types.ts`, `commit/utils.ts`, `utils/commit-message-generator.ts` | `commit_types`, `commit_message` |
| `telemetry-export-otlp.ts` and what it uses of the SDK of OpenTelemetry | `telemetry_otlp` |
| `ovnfs/`, `worktree/` | `ovnfs_client`, `worktree` |
| `session/session-worktree.ts` | `session_worktree`; the hook is in `omb_vcs`, the questions are in `omb_ca_cli` |
| `subprocess/detached.ts`, `parent-watchdog.ts`, the commands and environments of `worker-client.ts` | `subprocess` |
| `stream/protocol.ts`, `paint-encoder.ts`, `redactor.ts` | `stream_screen`, `stream_wraps` |
| `stream/recording.ts`, `clip-upload.ts`, `player.ts` | `recording`, `playback` |
| `stream/publisher.ts`, `paths.ts`, `server-client.ts`, `streamer.ts` | `stream_link`, `stream_host` |
| `utils/command-args.ts` | `omb_ca_settings.parse_command_args`, `substitute_args` |

## Differences

- On macOS a worker can use the running build only while that executable still has a name.

- An SVG is drawn by `omb_natives_media`, within its limits (`packages/natives_media/PARITY.md`). Upstream has no limit on the time.
- Images saved to temporary files have other names: a hash of the base64 text.
- `LoadedImageInput.is_unchanged_file` takes the place of `noteBlobSourceFile`. Callers pass absolute paths.
- `utils/media-mime.ts` belongs to `media.*`, which omb does not have; the endings of media from the web are in `omb_ca_web`.
- The thumbnails of a video are made one after another. The version of ffmpeg is asked each time.
- ffmpeg and ffprobe read only files, and only the formats of the endings that omb takes. A playlist under the name of a recording is refused as an unsupported recording; upstream's ffmpeg opens the files and addresses that it names.
- `media_file` gets a closure that finds a file for a URL, not the router of internal URLs.
- `BoxEdges` is defined here; upstream has it in `ai/judgment`.
- Shrinking a picture to fit its byte limit does not try the full size a second time.

- `ProgramResume` and `terminal_copy_sequence` return what to write to the terminal; its owner writes it.
- The command that brings a session back has `--resume` where omp has `--restore`: omb does not go on with a turn that a crash has cut off.
- `open_path` returns when the desktop's program ends. Call it in a task of its own.
- The desktop's clipboard is read and written with `wl-copy`, `wl-paste`, `xclip` and `xsel`, not inside the process. omp 19.9.1 does it in the process first, also on macOS, and uses these only when that fails.
- HTML and call trees deeper than 1000 levels are cut there.
- A file in an editor beside omb is looked at every 50 ms.
- `changelog` gets the text that the program was built with (`bundled_changelog`, packed by `changelog/embed.py`), and `hidden` instead of a mode.
- `journalCompletion` is `model_usage_entry` and an append by the session.
- `commit_message` has the prompt and reads the reply. Choosing a model and asking it is up to the caller.
- The client of ovnfs opens a connection for each request.
- `worktree` gets the program of ovnfs and the way to copy files from its caller. Who owns the directory of a task, and how it is unmounted, the service `TaskIsolation` says.
- Links in the directory for worktrees are not followed. Upstream looks through them: it unmounts, releases and deletes what lies in the directory outside. Here a link is listed as `stray`, only the link is removed, and `TaskIsolation` never hears of what it names. A link to a checkout gets no reason to be cleared.
- A checkout is not removed when its `.git` file names the Git directory of another worktree, of a submodule or of a whole repository. Upstream deletes the directory, and with it the entry of the other worktree in its repository.
- After a removal the parent repository is not pruned. Upstream's prune also drops worktrees that are only out of reach, such as those on a disk that is not mounted.
- `worktree.onExit` set to `remove` or `force` still asks when something may be lost or is needed: uncommitted changes, also those that `--assume-unchanged` or `--skip-worktree` hides, commits that only a detached HEAD has, submodules with something in them, a program or a session of another process that works in the worktree, and in a checkout of ovnfs other branches, tags, notes or a stash that its source lacks or has at another commit. Upstream removes all of these with `force`, and knows of the hidden edits, the submodules and the others with no value.
- Whoever begins to work in a worktree after the look keeps it, and so does a stash, branch or tag that a checkout of ovnfs gets after it. Its branch is deleted only while it is still at the commit that the worktree began with. Upstream deletes what is there.
- The branch of a checkout of ovnfs goes to the source by a fetch without hooks. Upstream pushes it, which runs the hooks of both.
- A worktree of a session that cannot be made takes the branch that was made for it away again. Upstream leaves it, and the same name is then refused.
- An entry is looked at again before it is removed. One that is no longer in the directory for worktrees, or that got contents since, stays.
- The exporter writes the protobuf itself. It has a list of 2048 spans and as many log records, five seconds between two exports, and sums since the start. Certificates, the temporality of metrics and the batch sizes of the `OTEL_*` variables are not read.
- The attributes of judgments (`telemetry-judgment.ts`) belong to the package of judgments.
- References to attachments: the picture in a message does not say that it comes from a video; the notices do.
- Screens of a stream or recording that are wider or higher than 65,535 are refused. An invalid last line of a recording is ignored when no line break follows it.
- `StreamRedactor.new` gets the patterns of credentials and the secrets from the package that knows them.
- A secret is also hidden when it stands on several rows, behind frames and line numbers too, when its beginning has scrolled away, and when the address of a link has it. Upstream looks at each row alone. A piece from the middle of a secret counts from 8 bytes on. The first five characters of a known secret that is being typed can be in a frame, as upstream.
- A row of a stream or recording has only text, tabs, styles (`ESC [`, digits, `;` and `:`, `m`) and links to `http:`, `https:` and `mailto:`, also where it stood inside of another escape. `Playback` reduces the rows of a file the same way: a recording from somebody else gives no other orders to the terminal. Upstream lets the text of `OSC 66`, private sequences that end in `m` and links with any address through.
- The newest recording is only taken from a directory of the user's own.
- A recording can be read by its user only, never replaces a file, and its directory must be the user's own (`own_recordings_dir`). Its title is rid of secrets too. Upstream writes it with the usual rights into a directory that anybody can have made.
- `StreamPublisher`, `SessionRecorder` and `Playback` have no timers: they say when they are due.
- A frame to the stream server that is not taken within 10 seconds is dropped.
- `/record` writes to `omb-recordings` in the temporary directory.
- `watch_parent` runs in a task that the caller starts. It looks for the parent by its pid, not by a pidfd.
- omb replaces itself on `/restart` (`omb_natives_sys.exec_replace`), so there is no supervisor.

## Not needed

`utils/late-cleanup.ts`, `ipc.ts` (`safeSend`), `line-reader.ts` (`omb_utils.LineReader`), `fetch-timeout.ts` (`omb_utils.Signal.within`) and `sixel-passthrough.ts` (`omb_ca_contract_data`).

## Missing

- `utils/terminal-launch.ts` waits for the terminals of `omb_tui`.
- Taking samples of omb's own CPU use (`perf/sampler.ts`, `perf/thread-listener.ts`, `captureWindow`) and `debug/profiler.ts`: Blood has no profiler that a program can start itself. `perf_store` reads and writes what a sampler would give.
- `subprocess/worker-runtime.ts`, `transformers-types.ts` and the handles of `worker-client.ts` serve JavaScript workers with ONNX. omb has none so far.
- The microphone waits for the recorder of `omb_natives_sys`.
- `stream/console-tui.tsx` belongs to the command, `stencil/` waits for the browser protocol of Tern and the store of accounts.
- Everything for macOS and Windows, and PowerShell under WSL.

## Upstream's tests

| File | Tests | Ported | Left out |
|---|---|---|---|
| `edit-mode` | 5 | 5 | |
| `image-webp-exclusion` | 11 | 2 | the others go through the tools and the session |
| `image-*`, `video`, `audio` | | | see the head of each test file |
| `atoms-rich-text`, `atoms/*` | | the parts about text | drawing in the terminal |
| `program-resume`, `cpuprofile`, `external-editor`, `model-usage-journal`, `nerd-font-glyphs`, `redact-url`, `ttyid`, `open` | | all for Linux | Windows, macOS, WSL |
| `enhanced-paste`, `html-paste`, `clipboard`, `clipboard-osc52` | | all for Linux | Windows, macOS, WSL |
| `perf/aggregate`, `perf/report`, `perf/capture` | 15 | 15 | |
| `sample-profile` | | all but the last two groups | the read tool |
| `changelog`, `changelog-summary` | | all else | settings, the command; the changelog that ships |
| `terminal-graphics` | | all | |
| `run-status` | | | `news_tests` of `omb_ca_tui` has the states, what ends them and what the shell makes the terminal forget; messages, marks of prompts and the start are not there |
| `ssh-control-path` | | those of `owner-private-dir` | the paths of SSH |
| `session/session-worktree`, `task/ovnfs` | | making, looking at, the end, removing | the hook (`omb_vcs`), pickers, isolated tasks |
| `stream/paint-encoder`, `redactor`, `publisher`, `streamer` | 12 | 11 | a renderer without frames |
| `stream/player` | 3 | 3 | in `omb_ca_cli` (`play_command_tests`), where the command is |
| `parent-watchdog` | 5 | 2 | with recorded signals only: no real process was left without its parent |
| `telemetry-export` | 14 | 12 | the console exporters, which need a program; the price resolver goes through the agent loop there and through `record_chat_usage` here |

`commit_tests` replays 175 recorded calls of `tool-choice`, `commit/utils` and the message generator. `worktree_tests` has cases of its own for links and for checkouts that belong to somebody else.

The exporter was only read by the decoder in its tests, not by a collector and not beside the SDK.

Without tests: `file_dialog`.

## Recorded results

```sh
scripts/offline bun packages/ca_util/oracle/commit_texts.ts <upstream> > packages/ca_util/fixtures/commit_texts.jsonl
bun packages/ca_util/oracle/file_urls.ts > packages/ca_util/fixtures/file_urls.jsonl
scripts/offline bun packages/ca_util/oracle/sample_profile.ts <upstream> > packages/ca_util/fixtures/sample_profile.txt
scripts/offline bun packages/ca_util/oracle/stream_rows.ts <upstream> > packages/ca_util/fixtures/stream_rows.jsonl
```

`oracle/nerd_font_data.ts` writes `nerd_font_data.blood` from the names of Nerd Fonts 3.4.0 (MIT).
