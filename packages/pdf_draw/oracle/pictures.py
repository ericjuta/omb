"""Turns what the oracle wrote into fixtures.

usage: python3 pictures.py OUT_DIR FILE.rgb..          one PNG for each
       python3 pictures.py --column OUT_FILE FILE.rgb..  all below each other, in the given order
"""
import os
import struct
import sys
import zlib


def load(name):
    with open(name, "rb") as f:
        data = f.read()
    w, h = struct.unpack("<II", data[:8])
    return w, h, [data[8 + 3 * w * y:8 + 3 * w * (y + 1)] for y in range(h)]


def chunk(name, data):
    return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))


def save(name, w, rows):
    body = b"".join(b"\0" + r + b"\0" * (3 * w - len(r)) for r in rows)
    with open(name, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, len(rows), 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(body, 9)) + chunk(b"IEND", b""))


if sys.argv[1] == "--column":
    pictures = [load(f) for f in sys.argv[3:]]
    save(sys.argv[2], max(p[0] for p in pictures), [r for p in pictures for r in p[2]])
else:
    for f in sys.argv[2:]:
        w, _, rows = load(f)
        save(os.path.join(sys.argv[1], os.path.basename(f)[:-4] + ".png"), w, rows)
