"""Records what cells do to the text files of a checkout: each time the content before and after.

Both are read at the operation itself. What somebody else writes into the same file between two of them is therefore in
neither, and where this file cannot tell who wrote something it records nothing. No cell may notice it: an error in here is
swallowed, and one of the real function goes on as it is. The frames of this file count as the runner's, which hides them.

Recorded are files opened for writing with `open` (also by `pathlib` and `shutil`) once they are closed, and `os.rename`,
`replace`, `remove`, `unlink`, `truncate`, `link` `shutil.rmtree` and `copyfile`. Not recorded are `os.open`, `mmap`, paths relative
to a `dir_fd`, a file that stays open, and other processes.

`bridge.py` runs this with `emit`, which sends a frame, and gets `flush`.
"""

import builtins
import io
import os
import pathlib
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

    __slots__ = ("path", "written", "others", "count", "before", "stamp", "began", "is_alone", "is_unclear")

    def __init__(self, path):
        self.path = path
        self.written = set()
        self.others = set()
        self.count = 1
        self.began = monotonic()
        self.is_alone = True
        self.is_unclear = False
        self.before, self.stamp = content(path)


def stamp_of(about):
    return about.st_size, about.st_mtime_ns, about.st_dev, about.st_ino


def content(path):
    """The text of a file and its stamp. Instead of a text None when there is no file, and UNKNOWN for anything else."""
    try:
        file = os_open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    except (FileNotFoundError, NotADirectoryError):
        return None, None
    except OSError:
        return UNKNOWN, None
    try:
        about = os.fstat(file)
        if not stat.S_ISREG(about.st_mode) or about.st_size > MOST_BYTES:
            return UNKNOWN, None
        data = bytearray()
        while len(data) <= MOST_BYTES:
            more = os_read(file, MOST_BYTES + 1 - len(data))
            if not more:
                break
            data += more
        if stamp_of(os.fstat(file)) != stamp_of(about):
            return UNKNOWN, None
    except OSError:
        return UNKNOWN, None
    finally:
        os_close(file)
    if len(data) > MOST_BYTES or 0 in data:
        return UNKNOWN, None
    try:
        return data.decode("utf-8"), stamp_of(about)
    except UnicodeDecodeError:
        return UNKNOWN, None


def place(path, follow=False):
    """Where a path leads, the path as the cell wrote it, and what else the content is or was called: omb looks whether one of the
    names, or a link on the way, is private. The last part may itself be a link, which only an operation on its target follows."""
    path = os.path.join(os.getcwd(), os.fsdecode(path)).rstrip("/")
    name = os.path.basename(path)
    if follow or name in ("", ".", ".."):
        return os.path.realpath(path), path, ()
    return os.path.join(os.path.realpath(os.path.dirname(path)), name), path, ()


def add(where, name):
    return where[0] + name, where[1] + name, ()


def in_checkout(folder):
    known = checkouts.get(folder)
    if known is None:
        above = os.path.dirname(folder)
        known = os.path.lexists(folder + "/.git") or (above != folder and in_checkout(above))
        checkouts[folder] = known
    return known


def counts(where):
    path, written, _ = where
    (path + written).encode("utf-8")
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


def begin(places):
    """Reads the files before something is done to them. Answers what `finish` needs."""
    global spent
    held = []
    size = 0
    began = monotonic()
    try:
        with lock:
            for path, written, others in dict.fromkeys(places):
                if spent + monotonic() - began > MOST_WORK or size > MOST_TEXT:
                    finish(held, is_unclear=True)
                    held = []
                    break
                now = live.get(path)
                if now is None:
                    now = live[path] = Operation(path)
                    size += len(now.before) if isinstance(now.before, str) else 0
                else:
                    now.count += 1
                    now.is_alone = False
                now.written.add(written)
                now.others.update(others)
                held.append(now)
            spent += monotonic() - began
    except BaseException:
        finish(held, is_unclear=True)
        raise
    return held


def finish(held, is_unclear=False, stamp=None):
    """Reads the files again. `stamp`: what the only file had after its last write. A write of somebody else would have been
    noticed until then, however long it took."""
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
                if now.is_unclear or now.before is UNKNOWN or (began - now.began > MOST_SECONDS and not (stamp and now.is_alone)):
                    continue
                if spent + monotonic() - began > MOST_WORK:
                    continue
                after, seen = content(now.path)
                if after is not UNKNOWN and after != now.before and (stamp is None or stamp == seen):
                    note(now, after)
            spent += monotonic() - began
    except Exception:
        pass


def note(now, after):
    global kept
    path, before = now.path, now.before
    size = len(after or "")
    last = latest.get(path)
    if last is not None and last[2] == before:
        if kept + size <= MOST_TEXT:
            kept += size
            last[2] = after
            last[3] |= now.written
            last[4] |= now.others
        return
    size += len(before or "")
    if kept + size <= MOST_TEXT:
        kept += size
        latest[path] = [path, before, after, now.written, now.others]
        pairs.append(latest[path])


def flush(run):
    """Sends what was recorded. `run` is the cell that omb knows, and any will do: they all belong to one agent."""
    global spent, kept
    if not (pairs or spent) or not run or getpid() != kernel:
        return
    with lock:
        files = [[path, before, after, sorted(written), sorted(others)] for path, before, after, written, others in pairs if before != after]
        pairs.clear()
        latest.clear()
        checkouts.clear()
        spent = 0.0
        kept = 0
    if files:
        emit({"type": "changes", "id": run, "files": files})


class File(io.FileIO):
    """The lowest layer of a file that is open for writing. Every write and every way to close it comes through here."""

    def _omb_start(self, held, is_emptied):
        self._omb_held = held
        self._omb_seen = self._omb_stamp()
        # A file that was not emptied is still the one that was read before.
        self._omb_is_unclear = not is_emptied and (self._omb_seen[0] > 0 if held[0].before is None else self._omb_seen != held[0].stamp)
        self._omb_is_shared = False

    def _omb_stamp(self):
        return stamp_of(os.fstat(super().fileno()))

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
        is_unclear, now = True, None
        try:
            there = os.stat(held[0].path)
            now = self._omb_stamp()
            is_unclear = self._omb_is_unclear or now[2:] != (there.st_dev, there.st_ino) or (now != self._omb_seen and not self._omb_is_shared)
        except Exception:
            pass
        try:
            return super().close()
        finally:
            finish(held, is_unclear, None if self._omb_is_shared else now)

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
        or closefd is not True or isinstance(file, int)
        # Python 3.9 opens a `Path` with an opener that does what `open` does by itself.
        or (opener is not None and getattr(opener, "__func__", UNKNOWN) is not getattr(pathlib.Path, "_opener", None))
    ):
        return None
    where = place(file, follow=True)
    held = begin([where]) if counts(where) else None
    if held and held[0].before is UNKNOWN:
        finish(held)
        return None
    return held or None


def open_file(held, file, mode="r", buffering=-1, encoding=None, errors=None, newline=None, closefd=True, opener=None):
    """The layers that `io.open` makes."""
    try:
        raw = File(os.fspath(file), "".join(sign for sign in mode if sign in "rwxa+"))
    except BaseException:
        # Another process can have made the file, for example, and this one can have failed because of it.
        finish(held, is_unclear=True)
        raise
    try:
        raw._omb_start(held, "w" in mode)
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
        # Python before 3.11 asks for the number there, and nobody else has it yet.
        raw._omb_is_shared = False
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
                held = begin([where for where in self._omb_targets(*args, **kwargs) if counts(where)])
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
    return [place(path)] if dir_fd is None else []


def of_truncate(path, length):
    return [] if isinstance(path, int) else [place(path, follow=True)]


def way(path):
    """A path, and what it becomes with each link that it leads through."""
    out = [path]
    while len(out) <= 40:
        parts = [name for name in path.split("/") if name not in ("", ".")]
        before = ""
        for i, name in enumerate(parts):
            if name == "..":
                path = "/".join([os.path.dirname(before), *parts[i + 1:]])
                break
            try:
                target = os.readlink(before + "/" + name)
            except OSError:
                before += "/" + name
                continue
            path = os.path.join(before + "/", target, *parts[i + 1:])
            break
        else:
            break
        out.append(path)
    return out


def called(old, new):
    """All names of a content that is moved or copied. The links to it are followed now: the cell may remove them."""
    last = latest.get(old[0])
    return (*way(old[1]), new[1], *((*last[3], *last[4]) if last else ()))


def of_link(src, dst, *, src_dir_fd=None, dst_dir_fd=None, follow_symlinks=True):
    if src_dir_fd is not None or dst_dir_fd is not None:
        return []
    new = place(dst)
    return [(new[0], new[1], called(place(src), new))]


def of_copyfile(src, dst, *, follow_symlinks=True):
    new = place(dst, follow=True)
    return [(new[0], new[1], called(place(src, follow=True), new))]


def of_rename(src, dst, *, src_dir_fd=None, dst_dir_fd=None):
    if src_dir_fd is not None or dst_dir_fd is not None:
        return []
    src, dst = place(src), place(dst)
    if not (counts(src) or counts(dst)):
        return []
    out = []
    for name in below(src[0]):
        old, new = add(src, name), add(dst, name)
        names = called(old, new)
        out += [(old[0], old[1], names), (new[0], new[1], names)]
    return out


def of_rmtree(path, ignore_errors=False, onerror=None, *, onexc=None, dir_fd=None):
    where = place(path)
    return [add(where, name) for name in below(where[0])] if dir_fd is None and counts(where) else []


replaced = [RecordedOpen(io.open, "io")]
builtins.open = io.open = replaced[0]
for name, targets in (
    ("rename", of_rename), ("replace", of_rename), ("remove", of_path), ("unlink", of_path), ("truncate", of_truncate), ("link", of_link),
):
    replaced.append(Recorded(getattr(os, name), "os", targets))
    setattr(os, name, replaced[-1])
shutil.rmtree = Recorded(shutil.rmtree, "shutil", of_rmtree)
# Its `open` records the copy too, but does not know of what. `copy`, `copy2`, `copytree` and `move` go through it.
shutil.copyfile = Recorded(shutil.copyfile, "shutil", of_copyfile)
# Before Python 3.11 `pathlib` keeps the functions of its own import.
accessor = getattr(pathlib, "_NormalAccessor", None)
if accessor is not None:
    for name, value in list(vars(accessor).items()):
        for function in replaced:
            if function == value:
                setattr(accessor, name, function)
