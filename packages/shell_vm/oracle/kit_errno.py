#!/usr/bin/env python3
"""Prints what Linux answers to the file operations of `testing_tests.blood`, one per line:
`OP A B ERRNO`. Run it as an ordinary user; it works in a scratch directory of its own.
The fixture was made on tmpfs (`TMPDIR=/dev/shm`): for a rename onto a directory that is not empty XFS
answers EEXIST, tmpfs and ext4 ENOTEMPTY."""
import os, shutil, tempfile

root = tempfile.mkdtemp(prefix="kit-errno-")
p = lambda s: root + s
os.umask(0)
for d in ("/d", "/d/sub", "/full", "/empty", "/shut", "/noread"): os.mkdir(p(d), 0o755)
for f, m in (("/f", 0o644), ("/d/x", 0o644), ("/full/y", 0o644), ("/secret", 0o000), ("/ro", 0o444), ("/shut/in", 0o644), ("/noread/in", 0o644)):
    os.close(os.open(p(f), os.O_CREAT | os.O_WRONLY, m)); os.chmod(p(f), m)
for link, target in (("/ln", "f"), ("/dl", "d"), ("/dang", "nowhere/x"), ("/new", "made"), ("/loop1", "loop2"), ("/loop2", "loop1"), ("/up", "../" + os.path.basename(root) + "/d/x")): os.symlink(target, p(link))
os.mkfifo(p("/pipe"), 0o644)
os.chmod(p("/shut"), 0o666); os.chmod(p("/noread"), 0o311)

R, W, C, T, X, N, NB = os.O_RDONLY, os.O_WRONLY, os.O_CREAT, os.O_TRUNC, os.O_EXCL, os.O_NOFOLLOW, os.O_NONBLOCK
opens = lambda flags: lambda a, b: os.close(os.open(p(a), flags, 0o644))
ops = {
    "open_r": opens(R), "open_w": opens(W), "open_rw": opens(os.O_RDWR), "open_wc": opens(W | C), "open_wcx": opens(W | C | X), "open_rn": opens(R | N), "open_wnb": opens(W | NB),
    "stat": lambda a, b: os.stat(p(a)), "lstat": lambda a, b: os.lstat(p(a)), "access_r": lambda a, b: acc(a, os.R_OK), "access_w": lambda a, b: acc(a, os.W_OK),
    "access_x": lambda a, b: acc(a, os.X_OK), "readdir": lambda a, b: os.listdir(p(a)), "readlink": lambda a, b: os.readlink(p(a)),
    "chdir": lambda a, b: os.chdir(p(a)), "unlink": lambda a, b: os.unlink(p(a)), "rmdir": lambda a, b: os.rmdir(p(a)), "mkdir": lambda a, b: os.mkdir(p(a), 0o755),
    "rename": lambda a, b: os.rename(p(a), p(b)), "symlink": lambda a, b: os.symlink(a, p(b)), "link": lambda a, b: os.link(p(a), p(b), follow_symlinks=False),
}
import ctypes
libc = ctypes.CDLL(None, use_errno=True)
def acc(a, mode):
    if libc.access(p(a).encode(), mode) != 0: raise OSError(ctypes.get_errno(), "")

# In this order: later lines see what earlier ones changed.
cases = """open_r /nope|open_r /f|open_r /f/x|open_r /f/|open_r /d|open_w /d|open_wc /d|open_r /secret|open_w /ro|open_r /ro|open_r /shut/in|open_r /noread/in
open_r /noread/none|open_wc /noread/new|open_wc /nope/x|open_wc /f/x|open_wc /made/|open_wcx /f|open_wcx /dang|open_rn /ln|open_rn /f|open_r /ln|open_r /dl/x|open_r /up
open_r /dang|open_wc /dang|open_wc /new|stat /made|open_r /loop1|open_r /loop1/x|open_wnb /pipe|open_rw /pipe|stat /ln|stat /dang|lstat /dang|lstat /dl/|stat /d/../f|stat /f/..
stat /f/.|stat /nope/..|stat /shut/in|stat /shut|access_r /secret|access_x /f|access_w /ro|access_r /f|access_x /d|access_r /dang|access_r /nope|readdir /f|readdir /nope|readdir /noread|readdir /dl
readlink /f|readlink /ln|readlink /nope|readlink /d|chdir /f|chdir /d|chdir /shut|chdir /nope|chdir /ln|unlink /d|unlink /nope|unlink /f/|unlink /dl|unlink /shut/in|unlink /noread/in
rmdir /f|rmdir /full|rmdir /nope|rmdir /empty/.|rmdir /d/sub/..|rmdir /empty|rmdir /empty|rmdir /ln|mkdir /f|mkdir /d|mkdir /nope/x|mkdir /f/x|mkdir /m/|mkdir /noread/m|mkdir /dang
rename /nope /z|rename /f /d|rename /d /f|rename /m /full|rename /d /d/sub/in|rename /d /d|rename /f /nope/z|rename /f /f|rename /d/sub/.. /z|rename /f /fresh/|rename /m /m2/|rename /f /g|stat /f|stat /g
rename /m2 /d/sub|stat /m2|rename /g /secret|stat /g|link /d /dlink|link /nope /q|link /ro /secret|link /ro /hard|unlink /ro|stat /hard|link /dang /q|lstat /q|symlink /f /secret|symlink /f /nope/x|symlink /f /s"""
for line in cases.replace("\n", "|").split("|"):
    op, *args = line.split(" ")
    a, b = args[0], args[1] if len(args) > 1 else "-"
    try: ops[op](a, b); code = 0
    except OSError as e: code = e.errno
    print(op, a, b, code)
os.chdir("/")
os.chmod(p("/shut"), 0o755); os.chmod(p("/noread"), 0o755)
shutil.rmtree(root)
