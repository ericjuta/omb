# Runs in the namespace of the cells, after the prelude and before the first cell.
def __omb_setup():
    import itertools
    import os
    import site
    import sys
    import threading

    runner = sys.modules["__main__"].__dict__
    if sys.platform == "darwin":
        import select

        # A large blocking FIFO write can sleep with readable bytes but no
        # kqueue event for the host. Finish one atomic write at a time. The
        # runner holds _OUT_LOCK until the whole frame has been flushed.
        frames = runner["_RAW_STDOUT"]

        class FrameWriter:
            def write(self, text):
                data = text.encode(frames.encoding, frames.errors)
                for at in range(0, len(data), select.PIPE_BUF):
                    frames.buffer.write(data[at : at + select.PIPE_BUF])
                    frames.buffer.flush()
                return len(text)

            def flush(self):
                frames.flush()

        runner["_RAW_STDOUT"] = FrameWriter()

    getpid = os.getpid
    kernel = getpid()
    numbers = itertools.count(1)
    guard = threading.Lock()
    waiting = {}
    ended = []

    class Reply:
        def __init__(self, body):
            self.body = body

        def read(self):
            return self.body

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    class Opener:
        """Stands in for the HTTP opener of the prelude: a call is a frame, and its answer comes through a pipe."""

        def open(self, request):
            if getpid() != kernel:
                raise RuntimeError("only the kernel's own process can call tools, not a process that a cell has forked")
            flush(runner["_current_run_id"]())
            number = next(numbers)
            box = [threading.Event(), None]
            with guard:
                if ended:
                    raise RuntimeError("omb takes no more calls")
                waiting[number] = box
            try:
                line = '{"type": "call", "id": %d, "call": %s}\n' % (number, request.data.decode("utf-8"))
                with runner["_OUT_LOCK"]:
                    runner["_RAW_STDOUT"].write(line)
                    runner["_RAW_STDOUT"].flush()
                box[0].wait()
            finally:
                with guard:
                    waiting.pop(number, None)
            if box[1] is None:
                raise RuntimeError("omb takes no more calls")
            return Reply(box[1])

    def record_changes():
        # Under the name of the runner, which leaves its own frames out of a traceback.
        file = runner["__file__"]
        with open(os.path.dirname(file) + "/changes.py", encoding="utf-8") as source:
            code = compile(source.read(), file, "exec", dont_inherit=True)
        emit = runner["_emit"]
        space = {"__name__": "omb_changes", "emit": emit}
        exec(code, space)

        def emit_after_changes(frame):
            if frame["type"] == "done":
                space["flush"](frame["id"])
            emit(frame)

        runner["_emit"] = emit_after_changes
        return space["flush"]

    def listen(answers):
        # `<number> <JSON>`. A number is never used again, so an answer that comes late reaches nobody.
        with os.fdopen(answers, "rb") as lines:
            for line in lines:
                number, _, body = line.partition(b" ")
                with guard:
                    box = waiting.pop(int(number), None)
                if box is not None:
                    box[1] = body
                    box[0].set()
        with guard:
            ended.append(True)
            left = list(waiting.values())
            waiting.clear()
        for box in left:
            box[0].set()

    class Missing:
        """A helper of omp that omb does not have."""

        def __init__(self, name):
            self.__name = name

        def __refuse(self):
            raise RuntimeError(f"omb does not have `{self.__name}` in eval yet")

        def __call__(self, *_args, **_kwargs):
            self.__refuse()

        def __getattr__(self, name):
            if name.startswith("__"):
                raise AttributeError(name)
            self.__refuse()

        def __repr__(self):
            return f"<{self.__name}: omb does not have it yet>"

    def refuse_write(path, _content):
        # The prelude of omp writes by itself when it cannot ask: from a task that goes on after its cell, or after a stop.
        # In omb a write() asks where the tool would, so without a cell there is none.
        why = sys.exc_info()[1]
        raise RuntimeError(
            f"write() to {path} was refused and nothing was written: only a cell that is still running can write ({why})"
        ) from None

    flush = record_changes()
    space = globals()
    space["_BRIDGE_OPENER"] = Opener()
    space["_write_in_place"] = refuse_write
    for name in (
        "archive", "browser", "budget", "computer", "dsm", "ratchet", "torbox",
    ):
        space[name] = Missing(name)
    threading.Thread(target=listen, args=(runner["OMB_ANSWERS"],), name="omb-answers", daemon=True).start()

    # What `-I` has left out. From here on it is the user's code that runs, and it may import what it likes.
    if sys.prefix == sys.base_prefix and not os.environ.get("PYTHONNOUSERSITE"):
        own = site.getusersitepackages()
        if os.path.isdir(own) and own not in sys.path:
            before = list(sys.path)
            site.addsitedir(own)
            added = [entry for entry in sys.path if entry not in before]
            at = next((i for i, entry in enumerate(before) if entry.endswith(("site-packages", "dist-packages"))), len(before))
            sys.path[:] = before[:at] + added + before[at:]
    given = [entry for entry in os.environ.get("PYTHONPATH", "").split(os.pathsep) if os.path.isabs(entry)]
    sys.path[:0] = [entry for entry in given if entry not in sys.path]


__omb_setup()
del __omb_setup
