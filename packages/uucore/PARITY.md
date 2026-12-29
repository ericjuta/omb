# omb_uucore parity

Upstream: the crate `uucore` 0.8.0 with `os_display` 0.1.4, and the parts of `bigdecimal` 0.4.11, `glob` 0.3.4, `unit-prefix` 0.5.2 and `z85` 3.0.7 that it calls. All are MIT; the `LICENSE-*` files hold their notices. The list of parts comes from what `crates/builtins` of omp 19.8.11 imports.

## Shape

| `uucore` | Here |
|---|---|
| `Quotable::quote`, `maybe_quote` | `quote`, `maybe_quote` |
| `mode::parse`, `parse_numeric`, `parse_symbolic` | `parse_mode`, `parse_numeric_mode`, `parse_symbolic_mode` |
| `entries::uid2usr`, `gid2grp`, `usr2uid`, `grp2gid` | `uid_to_user`, `gid_to_group`, `user_to_uid`, `group_to_gid` |
| `Locate::locate` | `by_id`, `by_name` |
| `safe_traversal::DirFd` with `SymlinkBehavior` | `DirFd` with `follow: bool`; the `f` of `fstat`, `fchown`, `fchmod` is gone |
| `safe_traversal::Metadata`, `FileInfo`, `FileType` | `omb_vfs.Metadata`; `same_file` compares device and inode |
| `fsext::FsUsage`, `statfs` | `omb_vfs.StatFs`, `Fs.stat_fs` |
| `fs::display_permissions_unix`, `sane_blksize::DEFAULT` | `display_permissions`, `DEFAULT_BLKSIZE` |
| `backup_control::determine_backup_mode`, `determine_backup_suffix`, `get_backup_path` | `BackupOptions.mode`, `BackupOptions.suffix_or_default`, `backup_path` |
| `update_control::determine_update_mode` | `UpdateMode.from_options` |
| `ShortcutValueParser` | `shortcut_value` |
| `colors::TERMS` | `COLOR_TERMS` |
| `read_os_string_lines` | `byte_lines` |
| `i18n::get_locale_encoding`, `charmap::mb_char_len`, `datetime::get_locale_months` | `LocaleVars.encoding`, `MbEncoding.char_len`, `LocaleVars.months` |
| a reader or writer that hashes | `Digest.update` |

## Differences

- The environment is never read; callers pass the values. Nothing is cached for the process.
- The clap arguments of `backup_control` and `update_control` belong to the utilities, with their help texts.
- `backup_path` looks for files through `omb_vfs`, so it works for provider paths too.
- `pipe` makes descriptors that a new process does not inherit. Upstream's do pass on.
- On macOS the kernel chooses pipe capacity. `splice` copies one bounded chunk rather than using a zero-copy syscall.
- macOS mount records have no mount root field. Options include the access mode, `nosuid`, `nodev`, `noexec` and `noatime`.
- `splice_exact` fails with `UnexpectedEof` when the source ends early. Upstream loops for ever in a release build.
- A line of the mount table that is too short is skipped. Upstream panics.
- Digests `Sha512_224` and `Sha512_256` are added for `shasum`.
- A precision or width above 65,535 prints. Upstream panics. A precision above 1,000 in a float format is filled up with zeros as upstream does.
- A number of more than 100,000,000 digits does not become an integer. Upstream sets no limit.
- `N%` sizes take the size of the memory from the caller: `total_memory` reads it from the text of `/proc/meminfo`.
- Blanks around the parts of a mode, a tunable and similar are ASCII only. Upstream also trims other Unicode spaces.
- A locale name with a BCP 47 extension (`en-u-ca-buddhist`) counts as no locale. No such locale can be installed.
- The set of zero-width characters is that of `unicode-width` 0.2.3, as a list of exceptions over Blood's tables. Move it to `omb_xutf` if that package offers the same set.

## Left out

Nothing in `crates/builtins` calls these:

- the `printf` engine (`FormatArgument`, escapes, `%*d`) and the integer formats; omp has its own `printf`
- `ExtendedParser` for integers and `f64`, with octal and binary numbers
- `checksum::validate` and `compute`, `lines`, `ringbuffer`, `perms`, `buf_copy`, `utmpx`, `fsxattr`, `selinux`, `tty`, `uptime`
- `fs::canonicalize` and the other file helpers, which `omb_vfs` has
- the collator, decimal separators and calendars, `format_system_time`, `ChildExt`, `getsid`, signal handlers
- uucore's message catalogues; texts are the English ones
- support for systems other than Linux on x86_64 and macOS on arm64

## Tests

The parts above have 266 upstream tests: 259 in `uucore` and 7 in `os_display`. 198 are ported, most of them joined by subject. The 68 others test:

| Tests | Reason |
|---|---|
| 27 of `format`, 5 of `num_parser`, 7 of `checksum::validate`, 5 of `i18n`, 3 of `time`, 1 of `process` | left out above |
| 8 of `fs`, 4 of `safe_traversal` | types and helpers of `omb_vfs`; a descriptor of -1, which an owned descriptor never is |
| 5: Windows in `sum` and `os_display`, types with a `quote` method | not on Linux, or no such trait |
| 2 of `hardware` | caching |
| 1 of `shortcut_value_parser` | invalid UTF-8, which clap refuses before |

Added here:

- 42184 records in `fixtures/` of what the crates answer for generated input: quoting, zero-width characters, version order, patterns, numbers, float formats, sizes, times, checksums, encodings, algorithm names, modes, permissions, paths, signals, locales and character lengths. All are the same here. `oracle/` writes them: `cargo run --release -- ../fixtures`. A debug build stops on an integer overflow inside `bigdecimal`.
- The attack `safe_traversal` exists for. A test runs `rm -r` over a tree and, before each of its calls in turn, swaps one of three directories for a link to a place outside. Nothing outside is ever lost. The same walk with links allowed does lose files.
- Users, groups, mounts and `splice` on the machine that runs the tests.
