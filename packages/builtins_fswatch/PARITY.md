# Parity of omb_builtins_fswatch

Port of upstream's `fswatch` (`crates/builtins/src/fswatch.rs`, `fswatch/`), which has the command line and the output of fswatch 1.22 over a watcher of its own. That watcher is `omb_xfs.watch` here. The code is upstream's, which is MIT; fswatch itself was not read.

## Differences

- The help is in omb's own words, because upstream's may come from fswatch, which is GPL-3.
- Linux has the monitors `inotify_monitor` and `poll_monitor`, as upstream. macOS has only `poll_monitor`, because `omb_xfs.watch` has no FSEvents and no kqueue. The tables for those two and for Windows are left out, and with them what only they use: `--no-defer` and the property `darwin.eventStream.noDefer` are accepted and change nothing, as upstream does on Linux.
- `--monitor-property windows.ReadDirectoryChangesW.buffer.size=N` changes nothing. Upstream's inotify monitor reads that many bytes at once then, which shows nowhere.
- A watch ends with status 141 within a tenth of a second once the reader of its output is gone. Upstream's ends at the next event.
- A cancelled watch ends within a tenth of a second also while the pipe it writes to is full.

As upstream, and unlike fswatch: `-1` with `-o` ends, an unknown property is accepted, `-v` prints nothing more, and `%K` and `%P` are always empty.

## How it runs

Upstream's watcher has a thread of its own that filters and formats, and hands the output to the utility without a limit. Here the utility watches, and a second task writes. So a slow reader does not make the queue of the system overflow in either.

## Tests

Upstream's 19 tests are ported. Of the test of the flags of the system the parts for FSEvents, kqueue and Windows are left out. Added are: `--prune` in a running watch, a reader that goes away, a cancel while the pipe is full, and that the help names every option.

`oracle/compare.py` runs 585 command lines that end at once and 65 watches through this package and through upstream's own shell, and compares status, output and messages, without the text of the help. On 2026-12-31 nothing differed from upstream 19.9.1. See the head of the file for how to run it; the program comes from `oracle/dispatch.blood.in`. By hand, both also answered a queue that overflowed in the same way, with and without `--allow-overflow`, and this one lost none of 24000 events, more than the queue holds, while its reader slept.
