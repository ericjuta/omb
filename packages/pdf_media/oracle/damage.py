"""Damage PDFs at random: python damage.py OUT COUNT FILE.."""
import os, random, sys

out, count, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
os.makedirs(out, exist_ok=True)
for i in range(count):
    r = random.Random(i)
    name = files[i % len(files)]
    data = bytearray(open(name, "rb").read())
    for _ in range(r.choice([1, 1, 2, 5, 20])):
        at = r.randrange(len(data))
        k = r.randrange(7)
        if k == 0:
            data[at] = r.randrange(256)
        elif k == 1:
            data[at] ^= 1 << r.randrange(8)
        elif k == 2:
            del data[at : at + r.choice([1, 2, 10, 200])]
        elif k == 3:
            data[at:at] = bytes(r.randrange(256) for _ in range(r.choice([1, 4, 30])))
        elif k == 4:
            data[at:at] = r.choice([b"<<", b">>", b"[", b"]", b"(", b")", b" endobj ", b" endstream ", b" 0 R ", b" 99999999999999999999 ", b"-1", b"/Kids", b" stream\n", b"BT ", b"Tj "])
        elif k == 5:
            digits = [j for j in range(at, min(at + 400, len(data))) if 48 <= data[j] < 58]
            if digits:
                data[r.choice(digits)] = 48 + r.randrange(10)
        else:
            j = r.randrange(len(data))
            data[at : at + 40] = data[j : j + 40]
        if not data:
            data = bytearray(b"%")
    if r.random() < 0.1:
        del data[r.randrange(len(data)) :]
    with open(os.path.join(out, "%05d_%s" % (i, os.path.basename(name))), "wb") as f:
        f.write(data)
