#!/usr/bin/env python3
"""Warn when a function of a program that was built comes near a limit of Blood 0.0.19 to 0.0.23.

    scripts/records.py WORKSPACE

For each instance of a function Blood packs what it calls into one record, each call with the types of all its layers.
From 16 MiB on it cannot read the record back, and `build` and `lower` end with nothing but "the request is invalid"
(anomalyco/blood#6115). This finds such records in the store of 0.0.19 and names those above 12 MB, each size once for
a workspace. Only a build that has ended well leaves them there: `check` and `lower` do not. The store does not tell the
function in words, but the number of its different calls. It changes nothing in the store and never fails a run.
"""
import glob
import mmap
import os
import sys

WARN = 12_000_000
LIMIT = 16 << 20
MAGIC = b"\x28\xb5\x2f\xfd"
# How a record begins: the facet `Parameters`, an answer that is ready.
PARAMETERS = b"\x11\x00"


def frames(data):
    """Offset and unpacked size of each zstd frame that says its size."""
    at = data.find(MAGIC)
    while 0 <= at < len(data) - 18:
        flags = data[at + 4]
        single = flags >> 5 & 1
        width = (single, 2, 4, 8)[flags >> 6]
        start = at + 6 - single + (0, 1, 2, 4)[flags & 3]
        if width and not flags & 8:
            yield at, int.from_bytes(data[start : start + width], "little")
        at = data.find(MAGIC, at + 4)


def number(raw, at):
    """A number of 7 bits in each byte, and where it ends."""
    value = shift = 0
    while True:
        value |= (raw[at] & 127) << shift
        shift += 7
        at += 1
        if raw[at - 1] < 128:
            return value, at


def records(path):
    """Bytes and calls of each record in the file that is large enough for a warning."""
    from compression import zstd

    with open(path, "rb") as file:
        if os.fstat(file.fileno()).st_size == 0:
            return
        with mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as data:
            for at, size in frames(data):
                # Up to twice the limit: what lies above is another kind of record, or no frame at all.
                if not WARN < size < 2 * LIMIT:
                    continue
                try:
                    head = zstd.ZstdDecompressor().decompress(data[at : at + (1 << 20)], 64)
                    if head.startswith(PARAMETERS):
                        size, start = number(head, len(PARAMETERS))
                        yield size, number(head, start)[0]
                except (zstd.ZstdError, IndexError):
                    continue


def main():
    workspace = sys.argv[1]
    store = os.path.join(glob.escape(workspace), ".blood/store-main/k2-cache/build")
    told = os.path.join(workspace, ".records")
    try:
        # Blood changes between two places, `build` and `build/spare`. Older builds are still in them.
        files = [path for path in glob.glob(store + "/memo.*") + glob.glob(store + "/spare/memo.*") if os.path.isfile(path)]
        found = {f"{size} {calls}" for path in files for size, calls in records(path)}
        known = set()
        if os.path.exists(told):
            with open(told) as file:
                known = set(file.read().split("\n"))
        for one in sorted(found - known):
            size, calls = map(int, one.split())
            print(f"records: a function with {calls} different calls needs {size} of {LIMIT} bytes; above that omb does not build any more. Split it (PORTING.md, Checks).", file=sys.stderr)
        if found - known:
            with open(told, "a") as file:
                file.write("".join(one + "\n" for one in sorted(found - known)))
    except (ImportError, OSError, ValueError) as error:
        print(f"records: not looked at: {error}", file=sys.stderr)


if __name__ == "__main__":
    main()
