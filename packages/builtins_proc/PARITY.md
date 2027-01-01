# Parity of omb_builtins_proc

Port of `ps.rs`, `top.rs`, `lsof.rs`, the Linux part of `lsof/` (`linux.rs`), `pgrep.rs`, `pkill.rs`, `pidwait.rs`, `proc_match.rs`, `proc_pattern.rs`, `proc_select.rs` and the Linux part of `proc_snapshot.rs` in upstream's `crates/builtins` (omp 19.9.1; the recordings are of 19.8.11), for Linux x86_64. The macOS and Windows branches are not ported: `pkill -I` and `pkill -l`, `-a` for ancestors, `-v` for `pkill`, BSD's messages and libproc, and `lsof`'s scanners of macOS and Windows.

## Different on purpose

- **`pkill` spares the other shells of the same omb.** The worker of each shell is a child of omb with the same command line. Beside this process and its ancestors, which upstream spares too, `pkill` refuses to signal a child of this process's parent that has this process's command line, and says `refusing to signal pid N (another shell of this omb)`. `pkill -f omb` thus ends neither this omb nor another of its shells. It does reach another omb of the same user and that omb's shells, as the system's `pkill` would, and the processes omb starts for a command with a terminal or for a service (`__omp_worker_shell_process`): they run the user's commands, as a program the shell starts does.
- **`pkill -q VALUE` sends through the pidfd.** Upstream pins the process with a pidfd and then calls `sigqueue` on the bare number, which another process can have taken by then. omb sends the same `SI_QUEUE` record (sender, user and value) with `pidfd_send_signal`. The receiver sees what `sigqueue` would send.

## Different from the shell's own `kill`

The shell's `kill` signals only what the shell started (`omb_shell_host/PARITY.md`). `pkill` follows the kernel instead: root may signal anybody, everybody else the processes whose real user is theirs, as the system's `pkill` on `PATH` does. A script can therefore `pkill` a process that `kill PID` refuses, as it could with the installed `pkill` before.

## What the shell changes

- As in 19.9.1 (`07f293077`), `pgrep` finds the process that runs it, the worker, unless `-A` is given; `pkill` and `pidwait` never do.
- Native utilities run in the shell worker. "This process" is the worker: `-g 0` and `-s 0` mean the worker's group and session, and `-A` leaves out the worker's ancestors.
- `ps` without selectors lists the processes of this process's terminal, or else of its session. The worker leads a session of its own without a terminal, so plain `ps` lists the worker alone; `ps -e`, `ps aux` and the selectors are not affected.
- `ps` writes START in the zone of the shell's `TZ`, as `date` and `uptime` do; upstream reads the zone of its own process.
- `lsof` lists the worker's descriptors by their numbers in the worker. A file that the shell opens with `exec 7>file` showed as descriptor 10 in a check, not 7, as the shell need not place its descriptors at their own numbers.
- `$$` is a number above every pid (`omb_shell_host/PARITY.md`), so `pgrep -P $$` finds nothing.
- The six are foreground tasks of the room; `pidwait`, `top` and `lsof` cannot be paused, as no native task can. `top` without `-n` writes a snapshot every `-d` seconds until the command is cancelled, as upstream's does.

## `ps` and procps

`ps` follows upstream, which covers a part of procps' `ps` in its own way. These differences from procps 4.0.4 come from upstream:

- Without selectors upstream lists the processes of this process's terminal, or else of its session. procps lists the processes of the same effective user on the same terminal, no terminal counting as one, in every session (`select.c`, `STANDARD` 0xaa00). Run without a terminal, procps therefore lists all of the user's processes that have none.
- Columns are as wide as their widest value, not of procps' fixed widths.
- A width of `-o name:width` beyond 65535 on a padded column ends `ps` with `ps: internal error`, status 1: upstream's Rust formatter panics there and its host reports the panic so. omb checks the width before it pads, so the worker never allocates the padding.
- `-f` shows the numeric UID, not the user's name.
- TIME is written as elapsed time (`MM:SS`, `HH:MM:SS`, `D-HH:MM:SS`), not as procps' `[DD-]HH:MM:SS`.

## `top`

On Linux `top` gives way to the system's (`omb_builtins.lacks_option`) unless it has an option that only upstream's takes: `-r`, `-stats`, `-sort` and the other long ones with one dash, `--rows`, `--sort`, `--stats`, `--full-command`, or a column of `-o` in small letters. Upstream always runs its own. That one knows no load and no memory of the machine, shows 0 % for every process in the first snapshot, the only one of `top -bn1`, and never ends without `-n`, where the system's ends at once without a terminal. Without a `top` on `PATH` omb's runs.

`top -d` takes a float, which `omb_clap` has no kind for. omb reads the value after clap and words a value that is no number as clap does (`invalid value 'x' for '--delay <DELAY>': invalid float literal`, status 2). When another argument after it is wrong too, clap reports that one first, where upstream reports the delay.

## `lsof`

`lsof` follows upstream, which follows lsof 4.91 for the options it takes and says so in its banner. These differences from lsof come from upstream: host names come from `/etc/hosts` alone, with no reverse lookup in DNS, and port names from `/etc/services`; the tasks (threads) of a process are not listed, as with `-Ki`; `-o` writes an offset as `0t` and decimal up to 100,000,000, and from there as `0x` and hexadecimal; `-c /re/b` uses extended syntax; a process whose files cannot be read is passed over unless `-V`; a file-system operand also selects the descriptors open through its mount, as overlayfs needs. The installed lsof of the b25 host is 4.95, whose banner and help differ.

Only `-i @name` for a name not in `/etc/hosts` asks the C library's resolver, as upstream's `ToSocketAddrs` does. Cancelling the command does not interrupt that wait. Elsewhere cancellation is cooperative, as upstream's: it is asked between processes and between the entries of `+d` and `+D`, not within the reading of one process or one blocking call.

Stricter than upstream: `-F` fields are escaped. `-F c`, `L` and `n`, the names of commands, users, files, hosts and services, write control characters as lsof's table does: `^A`, `\t`, `\n` and `\xNN`. Upstream writes `-F c`, `L` and the names of hosts and services raw. In the table COMMAND and the names of files are escaped, as upstream's; USER and the names of hosts and services are written as they are, as upstream's.

## How `ps` gives way to the system's

Upstream looks up the lists of `-t`, `-u`, `-U` and `-G` while it reads the words, so an unknown one is the refusal even when an option after it is unknown too. omb looks them up after the words, in their order, before it reports a refusal of the words: the same message. To know whether the shell should run `PATH`'s `ps` (an option refused with the hint), omb reads the words without looking the lists up. `ps -t no-such-tty --forest` therefore runs the system's `ps`, which reports the terminal, where upstream reports it itself.

## Tests

The tests of the files above are ported, but those that check Rust or tokio: that a `pidwait` holds no thread of the blocking pool (here a test waits for an end and a cancellation instead), that the chain stays in inline storage, the parsing of macOS's `KERN_PROCARGS2`, `ps`'s start times of pid 1 against macOS's `/bin/ps`, `top`'s load and CPU lines of macOS, and `lsof`'s tests of macOS. `lsof`'s test that a device pair does not make a mount point calls `is_mount_point`, which needs a host of the shell here; the tests of `mount_root` (the kernel's answer it takes) and of a file operand beside another open file cover it. `lsof`'s test of a UDP socket uses a child of bash that holds one through `/dev/udp`, as omb opens no UDP socket of its own; the tests of the cwd row and of `-c` use a child `sleep`, not this process. The test of `sys::env_value`, `ignores_hangup` and `output_file` belongs to `omb_natives_sys`, where those live. Upstream's tests of the guard send `SIGCONT` across the user's whole process table; here they choose from made-up tables and send nothing, and every test that signals selects only its own children (`-P`). Tests of omb's own: the other shells of one omb, `pkill` refusing an ancestor and never selecting this process, `-q`, pidfiles, usage errors and help.

The test of a cancelled `top` waits for the first snapshot.

Not proven:

- A process whose `stat` is not UTF-8 is left out of the snapshot, as upstream reads it as text.
