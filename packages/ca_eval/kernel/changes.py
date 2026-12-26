"""Records what cells do to the text files of a checkout: each time the content before and after.

Both are read at the operation itself. What somebody else writes into the same file between two of them is therefore in
neither, and where this file cannot tell who wrote something it records nothing. No cell may notice it: an error in here is
swallowed, and one of the real function goes on as it is. The frames of this file count as the runner's, which hides them.

Recorded are files opened for writing with `open` (also by `pathlib` and `shutil`) once they are closed, and `os.rename`,
`replace`, `remove`, `unlink`, `truncate`, `link` and `shutil.rmtree`. Not recorded are `os.open`, `mmap`, paths relative
to a `dir_fd`, a file that stays open, and other processes.

`bridge.py` runs this with `emit`, which sends a frame, and gets `flush`.
"""

import builtins
import io
import os
import shutil
import stat
import sys
import threading
import time

MOST_BYTES = 4 << 20
# For one operation on a directory.
MOST_FILES = 200
# In one frame, in characters.
MOST_TEXT = 32 << 20
# How long an operation may take when somebody else can have written meanwhile.
MOST_SECONDS = 2.0
# How long all the reading for one frame may take.
MOST_WORK = 2.0
SKIPPED = {".git", ".jj", "__pycache__", "node_modules", "site-packages", "dist-packages"}
UNKNOWN = object()

getpid = os.getpid
kernel = getpid()
os_open, os_read, os_close, monotonic = os.open, os.read, os.close, time.monotonic
# The garbage collector can close a file while this thread holds the lock.
lock = threading.RLock()
live = {}
pairs = []
latest = {}
checkouts = {}
spent = 0.0
kept = 0


class Operation:
    """What is being done to one file, by one or more at the same time."""

    __slots__ = ("path", "count", "before", "began", "is_alone", "is_unclear")

    def __init__(self, path):
        self.path = path
        self.count = 1
        self.began = monotonic()
        self.is_alone = True
        self.is_unclear = False
        self.before = content(path)


def content(path):
    """The text of a file, None when there is none, and UNKNOWN for anything else."""
    try:
        file = os_open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    except (FileNotFoundError, NotADirectoryError):
        return None
    except OSError:
        return UNKNOWN
    try:
        about = os.fstat(file)
        if not stat.S_ISREG(about.st_mode) or about.st_size > MOST_BYTES:
            return UNKNOWN
        data = bytearray()
        while len(data) <= MOST_BYTES:
            more = os_read(file, MOST_BYTES + 1 - len(data))
            if not more:
                break
            data += more
    except OSError:
        return UNKNOWN
    finally:
        os_close(file)
    if len(data) > MOST_BYTES or 0 in data:
        return UNKNOWN
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return UNKNOWN


def real_place(path, follow=False):
    """Where a path leads. Its last part may itself be a link, which only an operation on its target follows."""
    path = os.fsdecode(path)
    name = os.path.basename(path.rstrip("/"))
    if follow or name in ("", ".", ".."):
        return os.path.realpath(path)
    return os.path.join(os.path.realpath(os.path.dirname(path.rstrip("/"))), name)


def in_checkout(folder):
    known = checkouts.get(folder)
    if known is None:
        above = os.path.dirname(folder)
        known = os.path.lexists(folder + "/.git") or (above != folder and in_checkout(above))
        checkouts[folder] = known
    return known


def counts(path):
    path.encode("utf-8")
    return SKIPPED.isdisjoint(path.split("/")) and in_checkout(os.path.dirname(path))


def below(path):
    """What to add to `path` for each file in it; nothing to add for a file."""
    if not stat.S_ISDIR(os.lstat(path).st_mode):
        return [""]
    out = []
    for folder, folders, files in os.walk(path):
        folders[:] = [name for name in folders if name not in SKIPPED]
        out += [folder[len(path):] + "/" + name for name in files]
        if len(out) > MOST_FILES:
            raise OverflowError
    return out


def begin(paths):
    """Reads the files before something is done to them. Answers what `finish` needs."""
    global spent
    held = []
    began = monotonic()
    try:
        with lock:
            if spent > MOST_WORK:
                return held
            for path in dict.fromkeys(paths):
                now = live.get(path)
                if now is None:
                    now = live[path] = Operation(path)
                else:
                    now.count += 1
                    now.is_alone = False
                held.append(now)
            spent += monotonic() - began
    except BaseException:
        finish(held, is_unclear=True)
        raise
    return held


def finish(held, is_unclear=False, is_watched=False):
    """Reads the files again. `is_watched`: a write of somebody else would have been noticed, however long it took."""
    global spent
    began = monotonic()
    try:
        with lock:
            for now in held:
                now.count -= 1
                now.is_unclear = now.is_unclear or is_unclear
                if now.count:
                    continue
                del live[now.path]
                if now.is_unclear or now.before is UNKNOWN or (began - now.began > MOST_SECONDS and not (is_watched and now.is_alone)):
                    continue
                after = content(now.path)
                if after is not UNKNOWN and after != now.before:
                    note(now.path, now.before, after)
            spent += monotonic() - began
    except Exception:
        pass


def note(path, before, after):
    global kept
    size = len(after or "")
    last = latest.get(path)
    if last is not None and last[2] == before:
        if kept + size <= MOST_TEXT:
            kept += size
            last[2] = after
        return
    size += len(before or "")
    if kept + size <= MOST_TEXT:
        kept += size
        latest[path] = [path, before, after]
        pairs.append(latest[path])


def flush(run):
    """Sends what was recorded. `run` is the cell that omb knows, and any will do: they all belong to one agent."""
    global spent, kept
    if not (pairs or spent) or not run or getpid() != kernel:
        return
    with lock:
        files = [pair for pair in pairs if pair[1] != pair[2]]
        pairs.clear()
        latest.clear()
        checkouts.clear()
        spent = 0.0
        kept = 0
    if files:
        emit({"type": "changes", "id": run, "files": files})


class File(io.FileIO):
    """The lowest layer of a file that is open for writing. Every write and every way to close it comes through here."""

    def _omb_start(self, held):
        self._omb_held = held
        self._omb_seen = self._omb_stamp()
        self._omb_is_unclear = self._omb_is_shared = False

    def _omb_stamp(self):
        about = os.fstat(super().fileno())
        return about.st_size, about.st_mtime_ns, about.st_dev, about.st_ino

    def _omb_do(self, change, *args):
        if "_omb_held" not in self.__dict__ or getpid() != kernel:
            return change(*args)
        if self._omb_stamp() != self._omb_seen:
            self._omb_is_unclear = True
        try:
            return change(*args)
        finally:
            self._omb_seen = self._omb_stamp()

    def write(self, *args):
        return self._omb_do(super().write, *args)

    def truncate(self, *args):
        return self._omb_do(super().truncate, *args)

    def fileno(self):
        # Whoever has the number can write without this class.
        self._omb_is_shared = True
        return super().fileno()

    def close(self):
        held = self.__dict__.pop("_omb_held", None)
        if held is None or self.closed or getpid() != kernel:
            return super().close()
        is_unclear = True
        try:
            there = os.stat(held[0].path)
            now = self._omb_stamp()
            is_unclear = self._omb_is_unclear or now[2:] != (there.st_dev, there.st_ino) or (now != self._omb_seen and not self._omb_is_shared)
        except Exception:
            pass
        try:
            return super().close()
        finally:
            finish(held, is_unclear, is_watched=not self._omb_is_shared)

    def __repr__(self):
        return super().__repr__().replace("<FileIO", "<_io.FileIO", 1)


File.__name__ = File.__qualname__ = "FileIO"
File.__module__ = "_io"


def plan_open(file, mode="r", buffering=-1, encoding=None, errors=None, newline=None, closefd=True, opener=None):
    """What `begin` answers for an `open` that `open_file` can do just like the real one, and None for any other."""
    given = set(mode)
    is_binary = "b" in given
    if (
        len(given) != len(mode) or given - set("rwxabt+") or len(given & set("rwxa")) != 1 or (is_binary and "t" in given)
        or (is_binary and not (encoding is errors is newline is None)) or buffering == (1 if is_binary else 0)
        or closefd is not True or opener is not None or isinstance(file, int)
    ):
        return None
    path = real_place(file, follow=True)
    held = begin([path]) if counts(path) else None
    if held and held[0].before is UNKNOWN:
        finish(held)
        return None
    return held or None


def open_file(held, file, mode="r", buffering=-1, encoding=None, errors=None, newline=None, closefd=True, opener=None):
    """The layers that `io.open` makes."""
    try:
        raw = File(file, "".join(sign for sign in mode if sign in "rwxa+"))
    except BaseException:
        finish(held)
        raise
    try:
        raw._omb_start(held)
        if buffering == 0:
            return raw
        size = buffering
        if size < 0 or (size == 1 and "b" not in mode):
            size = getattr(raw, "_blksize", io.DEFAULT_BUFFER_SIZE)
            if sys.version_info >= (3, 14):
                size = max(min(size, 8 << 20), io.DEFAULT_BUFFER_SIZE)
        buffer = (io.BufferedRandom if "+" in mode else io.BufferedWriter)(raw, size)
        if "b" in mode:
            return buffer
        text = io.TextIOWrapper(buffer, encoding, errors, newline, buffering == 1)
        text.mode = mode
        return text
    except BaseException:
        raw.close()
        raise


class Recorded:
    """Stands in for a function of Python, and passes for it."""

    def __init__(self, real, module, targets=None):
        self.__dict__.update(
            __wrapped__=real, __module__=module, __name__=real.__name__, __qualname__=real.__qualname__, __doc__=real.__doc__, _omb_targets=targets,
        )

    def __call__(self, *args, **kwargs):
        real = self.__wrapped__
        held = None
        if getpid() == kernel:
            try:
                held = begin([path for path in self._omb_targets(*args, **kwargs) if counts(path)])
            except Exception:
                pass
        if not held:
            return real(*args, **kwargs)
        try:
            return real(*args, **kwargs)
        finally:
            finish(held)

    def __getattr__(self, name):
        return getattr(self.__dict__["__wrapped__"], name)

    def __repr__(self):
        return repr(self.__wrapped__)

    # `os.unlink in os.supports_dir_fd`
    def __eq__(self, other):
        return other is self or other is self.__wrapped__

    def __hash__(self):
        return hash(self.__wrapped__)

    def __reduce__(self):
        return self.__name__


class RecordedOpen(Recorded):
    def __call__(self, *args, **kwargs):
        mode = args[1] if len(args) > 1 else kwargs.get("mode", "r")
        if mode in ("r", "rb") or getpid() != kernel:
            return self.__wrapped__(*args, **kwargs)
        held = None
        try:
            if not set("wxa+").isdisjoint(mode):
                held = plan_open(*args, **kwargs)
        except Exception:
            pass
        return self.__wrapped__(*args, **kwargs) if held is None else open_file(held, *args, **kwargs)


def of_path(path, *, dir_fd=None):
    return [real_place(path)] if dir_fd is None else []


def of_truncate(path, length):
    return [] if isinstance(path, int) else [real_place(path, follow=True)]


def of_link(src, dst, *, src_dir_fd=None, dst_dir_fd=None, follow_symlinks=True):
    return [real_place(dst)] if dst_dir_fd is None else []


def of_rename(src, dst, *, src_dir_fd=None, dst_dir_fd=None):
    if src_dir_fd is not None or dst_dir_fd is not None:
        return []
    src, dst = real_place(src), real_place(dst)
    if not (counts(src) or counts(dst)):
        return []
    return [place + name for name in below(src) for place in (src, dst)]


def of_rmtree(path, ignore_errors=False, onerror=None, *, onexc=None, dir_fd=None):
    path = real_place(path)
    return [path + name for name in below(path)] if dir_fd is None and counts(path) else []


builtins.open = io.open = RecordedOpen(io.open, "io")
for name, targets in (
    ("rename", of_rename), ("replace", of_rename), ("remove", of_path), ("unlink", of_path), ("truncate", of_truncate), ("link", of_link),
):
    setattr(os, name, Recorded(getattr(os, name), "os", targets))
shutil.rmtree = Recorded(shutil.rmtree, "shutil", of_rmtree)
