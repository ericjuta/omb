# Parity of omb_builtins_open

Port of `open.rs`, `open/linux.rs` and `open/xdg.rs` in upstream's `crates/builtins` (omp 19.9.1, MIT), for Linux. `open.blood` has the command line and the request, `xdg.blood` the desktop entries, `mimeapps.list` and MIME types, `linux.blood` the start of the application.

## Missing

- **D-Bus.** omp calls three services on the session bus. Here none is called:
  - The desktop portal, which picks an application when none is registered, and always inside of Flatpak and Snap. When there is a session bus, the installed `xdg-open` is run there by its path, for `open` too, and `open` waits for it. Without that program, or when it fails, `$BROWSER` is tried for a URL, and then `open` says as omp does that no application is registered, with status 3.
  - The file manager for `-R`. The folders are opened instead, without the files selected, as omp does when no file manager answers.
  - `DBusActivatable=true` entries. Their `Exec` is run, as omp does when the application is not on the bus. One without `Exec` goes to the installed `xdg-open`, and is refused with status 4 without it.
- **macOS.** `open_lacks_option` sends every command to the system's `open`. `open.rs` for macOS and Windows is not ported, nor is `start`.

## Differences

- `$TMPDIR` of the shell decides where `-f` and rendered internal URLs are saved. omp uses the one that its own process was started with. When `-f` cannot read its input to the end, the file is removed.
- A program is started by its whole path, which it sees as its own name. omp gives it the name as written. Scripts see no difference.
- An application gets two more variables, `OMB_DETACHED` and `OMB_OWN_SESSION`, as everything that `setsid` starts.
- With `-W` a small `/bin/sh` stands between: it starts the application, and leaves a file when that has ended. So the application is not the first process of its session, and what stops `open` does not reach it, as in omp.
- Whether a program can start is looked at beforehand: its directory, its rights, its `#!` line. A reason that only the system knows, such as a program that is also open for writing (`open -o p -a ./p`), is not told, and the status is 0.
- A relative directory in `PATH` counts from the shell's directory, not from that of omp's process.
- The contents of a FIFO or device are not looked at for its type, which is `text/plain` unless its name says more. omp waits for a writer, and takes the first bytes away from the application.
- `open -a` does not find a desktop entry whose file name is not UTF-8.

As in omp, `-n`, `-g`, `-j` and `-F` do nothing on Linux, `-b` takes the ID of a desktop entry, `-e` opens what is registered for plain text, and `-h`, `-H` and `--arch` are refused.

## Tests

All upstream tests for Linux are ported but `block_on_bus_reuses_multi_thread_runtime_without_spawning_helper_thread` and the calls of `dbus_activatable_open_works_outside_and_inside_tokio_runtimes` from different Tokio runtimes, as there is no runtime here; what the latter prints is tested. In `every_flag_reaches_the_request` the options without an effect are only parsed.

`oracle/compare.py` runs generated command lines and generated desktops through omp's own `open` and `xdg-open` and through a program made of `oracle/dispatch.blood.in`. Everything that could be started is made up in a scratch directory and writes down its arguments, directory, streams and environment; these are compared with status, outputs and the files left behind.

On 2026-12-31, 1500 command lines and 1500 desktops (seeds 6 and 11 to 13) agreed but for one: a program that is started while its own file is open for writing, which is listed above.
