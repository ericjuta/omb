"""Plays an omb that is killed while a cell runs: `orphan.py <folder with boot.py and runner.py>`.

Prints what still lives a second later. The kernel and what a cell has started end with omb; a process that
has made itself independent of the kernel goes on.
"""

import json
import os
import signal
import subprocess
import sys
import time

folder = sys.argv[1]
if sys.argv[2:] == ["omb"]:
    for name in ("in", "out", "ans"):
        os.mkfifo(f"{folder}/{name}")
    requests = os.open(folder + "/in", os.O_RDWR)
    answers = os.open(folder + "/ans", os.O_RDWR)
    frames = os.open(folder + "/out", os.O_RDWR)
    kernel = subprocess.Popen(
        [sys.executable, "-I", "-X", "utf8", "-u", folder + "/boot.py", folder],
        stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, start_new_session=True,
    )
    code = f"""
import os, subprocess, time
plain = subprocess.Popen(["sleep", "300"])
alone = subprocess.Popen(["sleep", "300"], start_new_session=True)
with open({folder!r} + "/new", "w") as file:
    file.write(f"{{os.getpid()}} {{plain.pid}} {{alone.pid}}")
os.rename({folder!r} + "/new", {folder!r} + "/pids")
time.sleep(300)
"""
    os.write(requests, (json.dumps({"id": "cell", "code": code}) + "\n").encode())
    while not os.path.exists(folder + "/pids"):
        time.sleep(0.02)
    os.kill(os.getpid(), signal.SIGKILL)


def lives(pid):
    try:
        if sys.platform == "darwin":
            os.kill(pid, 0)
            return True
        with open(f"/proc/{pid}/stat") as file:
            return file.read().rsplit(")", 1)[1].split()[0] != "Z"
    except OSError:
        return False


subprocess.run([sys.executable, __file__, folder, "omb"], check=False, timeout=20)
with open(folder + "/pids") as file:
    kernel, plain, alone = (int(p) for p in file.read().split())
until = time.time() + 5
while (lives(kernel) or lives(plain)) and time.time() < until:
    time.sleep(0.05)
print("kernel", lives(kernel), "child", lives(plain), "independent", lives(alone))
if lives(alone):
    os.kill(alone, signal.SIGKILL)
