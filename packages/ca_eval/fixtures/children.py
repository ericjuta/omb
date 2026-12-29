"""Run in a cell. Report the session's family, then an independent daemon."""

import os
import subprocess
import sys

# Apple hides the environment of /bin/sleep. Keep it for group cleanup, but
# use Python where the kernel's environment mark identifies a new session.
sleeper = [sys.executable, "-c", "import time; time.sleep(300)"]
plain = subprocess.Popen(["sleep", "300"])
leader = subprocess.Popen(sleeper, start_new_session=True)
branch = subprocess.Popen(
    [sys.executable, "-c", """
import subprocess
child = subprocess.Popen(['sleep', '300'])
print(child.pid, flush=True)
child.wait()
"""],
    start_new_session=True, stdout=subprocess.PIPE, text=True,
)
child = int(branch.stdout.readline())
assert os.getsid(leader.pid) == leader.pid
assert os.getsid(child) == branch.pid

# This leader no longer has the kernel as its parent. Wait for its launcher
# to exit before ending the cell, just as setsid -f would do on Linux.
daemon = int(subprocess.check_output(
    [sys.executable, "-c", """
import subprocess, sys
p = subprocess.Popen(sys.argv[1:], start_new_session=True, stdout=subprocess.DEVNULL)
print(p.pid)
""", *sleeper], text=True,
))
assert os.getsid(daemon) == daemon
print(os.getpid(), plain.pid, leader.pid, branch.pid, child, daemon)
