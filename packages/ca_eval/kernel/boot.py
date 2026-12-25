"""Starts the Python kernel of omb: `python -I -X utf8 -u boot.py <folder>`.

With `-I` Python looks for modules neither in the working directory nor in PYTHONPATH nor in the user's own site
directory, so nothing of a project runs while the kernel is set up. `bridge.py` brings the last two back at the end.
An older Python must be able to read this file.
"""

import sys

if sys.version_info < (3, 9):
    sys.exit(200 + min(sys.version_info[0], 3) * 10 + min(sys.version_info[1], 9))

import os
import threading


def _end_with_omb(life, read=os.read, killpg=os.killpg):
    """omb holds the other end of `life` and never writes. When it is closed, omb is gone, also after a SIGKILL."""
    try:
        while read(life, 1):
            pass
    except OSError:
        pass
    killpg(0, 9)


def _join_pipes(folder):
    life = os.dup(0)
    threading.Thread(target=_end_with_omb, args=(life,), name="omb-life", daemon=True).start()
    requests = os.open(folder + "/in", os.O_RDONLY)
    frames = os.open(folder + "/out", os.O_WRONLY)
    answers = os.open(folder + "/ans", os.O_RDONLY)
    os.dup2(requests, 0)
    os.dup2(frames, 1)
    os.close(requests)
    os.close(frames)
    return answers


OMB_ANSWERS = _join_pipes(sys.argv[1])

# The runner and the prelude import these only when a cell runs. By then a file of the project could stand in for them.
import concurrent.futures.thread
import ctypes
import importlib.util
import timeit
import urllib.error
import urllib.parse
import urllib.request

# The runner leaves out the frames of its own file from a traceback.
__file__ = sys.argv[1] + "/runner.py"
sys.argv[:] = [__file__]
with open(__file__, encoding="utf-8") as _file:
    _runner = _file.read()
exec(compile(_runner, __file__, "exec", dont_inherit=True))
