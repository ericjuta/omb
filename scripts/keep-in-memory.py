#!/usr/bin/env python3
"""Hold the store that Blood reads in memory for as long as process PID lives.

    scripts/keep-in-memory.py PID LIMIT_MB FLOOR_MB

Blood maps the pack files of its store and reads them in pieces of 4 KB, in no order. On this host the kernel drops
such files from its cache within seconds, with 10 GB free, and each piece then costs a read from the disk: a run that
computes for five minutes waits for ten more. This looks for files of a store (.blood, and from Blood 0.0.23 on v1/ws
in the cache) that PID or a process below it has mapped, reads them once from start to end and locks them, up to
LIMIT_MB together. With less than FLOOR_MB of memory available it lets go of everything, until there is twice as much.
It only makes things faster: what it cannot do it says once and leaves alone, and it writes nothing to the store.

A file that grows is locked further. One that is written anew is another file: the new one is locked when Blood maps
it, and the old one let go when nobody has it mapped any more.
"""
import ctypes
import os
import sys
import time

READ, SHARED = 1, 1
PAGE = os.sysconf("SC_PAGE_SIZE")
SMALLEST = 4 << 20
FAILED = ctypes.c_void_p(-1).value

libc = ctypes.CDLL(None, use_errno=True)
libc.mmap.restype = ctypes.c_void_p
libc.mmap.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_long]
for call in (libc.munmap, libc.mlock):
    call.argtypes = [ctypes.c_void_p, ctypes.c_size_t]


def status(pid):
    """Parent and start time of a process; nothing when it is gone or only waits to be reaped."""
    try:
        with open(f"/proc/{pid}/stat") as line:
            fields = line.read().rpartition(")")[2].split()
    except OSError:
        return None
    return None if fields[0] == "Z" else (int(fields[1]), fields[19])


def mapped(top):
    """The files of a store that the process or one below it has mapped."""
    children = {}
    for pid in filter(str.isdigit, os.listdir("/proc")):
        found = status(pid)
        if found:
            children.setdefault(found[0], []).append(int(pid))
    paths, family = set(), [top]
    for pid in family:
        family += children.get(pid, [])
        try:
            with open(f"/proc/{pid}/maps") as maps:
                for line in maps:
                    path = line.rstrip("\n").partition("/")[2]
                    if "/.blood/" in path or "/v1/ws/" in path:
                        paths.add("/" + path)
        except OSError:
            continue
    return paths


def available():
    """Megabytes that the host can still give out."""
    with open(os.environ.get("OMB_MEMINFO", "/proc/meminfo")) as lines:
        for line in lines:
            if line.startswith("MemAvailable:"):
                return int(line.split()[1]) >> 10
    return 0


def complain(why, told=[]):
    if not told:
        told.append(why)
        print(f"keep-in-memory: {why}; the run goes on without it, slower", file=sys.stderr, flush=True)


def release(parts):
    for at, size in parts:
        libc.munmap(at, size)


def lock(path, start, size):
    """The address of a locked mapping of the file from start on, or nothing."""
    try:
        fd = os.open(path, os.O_RDONLY)
    except OSError as error:
        complain(f"cannot read {path}: {error.strerror}")
        return None
    try:
        # In order and in large pieces first: the lock alone would read it as slowly as Blood does.
        os.lseek(fd, start, os.SEEK_SET)
        left = size
        while left > 0:
            got = len(os.read(fd, min(left, SMALLEST)))
            if got == 0:
                return None
            left -= got
        at = libc.mmap(None, size, READ, SHARED, fd, start)
    except OSError:
        return None
    finally:
        os.close(fd)
    if at in (None, FAILED):
        return None
    if libc.mlock(at, size) != 0:
        complain(f"cannot lock {path}: {os.strerror(ctypes.get_errno())}")
        libc.munmap(at, size)
        return None
    return at


def main():
    top, limit, floor = int(sys.argv[1]), int(sys.argv[2]) << 20, int(sys.argv[3])
    started = status(top)
    held = {}  # (device, inode): [(address, size)..], from the start of the file on without a gap
    wanted = floor
    while started and (status(top) or (0, None))[1] == started[1]:
        if available() < wanted:
            if held:
                complain(f"less than {floor} MB of memory available")
            for parts in held.values():
                release(parts)
            held.clear()
            wanted = 2 * floor
            time.sleep(1)
            continue
        wanted = floor
        seen = set()
        for path in mapped(top):
            try:
                stat = os.stat(path)
            except OSError:
                continue
            key = stat.st_dev, stat.st_ino
            seen.add(key)
            parts = held.get(key, [])
            start = sum(size for _, size in parts)
            # A file that grows is taken further in whole pages, and not for every small step.
            size = (stat.st_size - start) // PAGE * PAGE
            total = sum(size for parts in held.values() for _, size in parts)
            if size < SMALLEST:
                continue
            if total + size > limit:
                complain(f"{path} is too large for the limit of {limit >> 20} MB")
                continue
            at = lock(path, start, size)
            if at is not None:
                held.setdefault(key, []).append((at, size))
        for key in [key for key in held if key not in seen]:
            release(held.pop(key))
        time.sleep(1)


if __name__ == "__main__":
    main()
