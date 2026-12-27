"""Pastes pictures into a built omb on a terminal of its own, with a scripted model: the path of a PNG, a PNG that the terminal
itself sends (OSC 5522), and broken ones. Then `-c` opens the session again, and the pictures are still there. With `-p` a picture goes along as
`@file`, but not on stdin.

    python3 pictures.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import base64, glob, json, os, struct, subprocess, sys, time, zlib

import replay
from hub import check, failed

sys.path.insert(0, replay.HERE + "/../../ca_tui/oracle")


def png(color):
    chunk = lambda name, data: struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))
    rows = (b"\0" + bytes(color) * 300) * 240
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 300, 240, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def b64(data): return base64.b64encode(data).decode()


def printed(work, program):
    replay.WORK, replay.OMP = work, program
    red = png((255, 0, 0))
    files = {"w/red one.png": red, "w/broken.png": red[:60], "w/huge.png": red + b"\0" * (21 << 20), "w/film.mp4": "x"}
    ask = lambda *words: replay.run(work + "/printed", program, [replay.said("Red.")] * 2, ["-p", *replay.M, *words], files)
    blocks = lambda r: [b for q in r["requests"] for m in q["body"].get("messages", []) if isinstance(m["content"], list) for b in m["content"]]
    r = ask("@red one.png", "Which color?")
    sent, words = [base64.b64decode(b["source"]["data"]) for b in blocks(r) if b.get("type") == "image"], json.dumps(blocks(r))
    check("-p sends a picture as it is", r["code"] == 0 and sent == [red] and "red one.png" in words and "Which color?" in words, (r["code"], r["err"], words[-800:]))
    check("the session keeps it", any('"image"' in s for s in r["sessions"]), r["err"])
    r = ask("@huge.png", "Which color?")
    check("one that is too large is left out with a warning", "too large" in r["err"] and "skipped: too large" in json.dumps(blocks(r)) and not [b for b in blocks(r) if b.get("type") == "image"], r["err"])
    for name, why in (("broken.png", "is not a decodable"), ("film.mp4", "sound or films")):
        r = ask("@" + name, "Look")
        check(f"{name} is refused before anything is sent", r["code"] == 1 and why in r["err"] and not r["requests"], (r["code"], r["err"]))
    p = subprocess.run([program, "-p", *replay.M, "Look"], cwd=work + "/printed/w", env={"PATH": os.environ["PATH"], "HOME": work + "/printed/h"}, input=red, capture_output=True, timeout=60)
    check("a picture on stdin is refused with a hint", p.returncode == 1 and b"-p @picture.png" in p.stderr, (p.returncode, p.stderr))


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    work, program = (os.path.realpath(a) for a in sys.argv[1:])
    printed(work, program)
    import scenarios, screens
    only = lambda step: {**step, "when": ["!" + replay.JUDGE, "!composer-prediction", "!<conversation>"]}
    scenarios.SCENARIOS["pictures"] = dict(config="", steps=[], script=[only(replay.said(f"Seen {i}.")) for i in range(1, 6)] + [*replay.JUDGED, *replay.JUDGED, replay.said("Beside.")], size=(40, 120))
    s = screens.Session("omb", program, work, "pictures")
    red, blue = png((255, 0, 0)), png((0, 0, 255))
    for name, data in (("red one.png", red), ("broken.png", red[:60])):
        with open(f"{s.dir}/w/{name}", "wb") as f:
            f.write(data)
    text = lambda: s.term.text()

    def until(what, seconds=30):
        end = time.time() + seconds
        while time.time() < end and s.proc.poll() is None:
            s.pump(0.1)
            if what():
                return True
        return bool(what())

    def paste(what): s.send(f"\x1b[200~{what}\x1b[201~")

    def offer(data):
        """What a terminal does for a paste: it names the types, and sends the one that is asked for in pieces."""
        packet = lambda fields, payload="": s.send(f"\x1b]5522;type=read:{fields};{payload}\x1b\\")
        asked = s.raw.count(b"]5522;type=read:mime=" + b64(b"image/png").encode())
        packet("status=OK"); packet("status=DATA:mime=" + b64(b"image/png")); packet("status=DONE")
        if not until(lambda: s.raw.count(b"]5522;type=read:mime=" + b64(b"image/png").encode()) > asked, 10):
            return False
        packet("status=OK")
        for i in range(0, len(data), 300):
            packet("status=DATA:mime=" + b64(b"image/png"), b64(data[i:i + 300]))
        packet("status=DONE")
        return True

    def requests():
        """The messages of each request of the conversation."""
        out = []
        with open(s.dir + "/log.jsonl") as f:
            for line in f:
                body = json.loads(line)["body"]
                if isinstance(body, dict) and "PICTURES" in json.dumps(body.get("messages")) and replay.JUDGE not in line:
                    out.append(body["messages"])
        return out

    def pictures(messages):
        blocks = [b for m in messages if isinstance(m["content"], list) for b in m["content"]]
        return [base64.b64decode(b["source"]["data"]) for b in blocks if b.get("type") == "image"]

    try:
        args = ["--model", "anthropic/claude-sonnet-4-5"]
        s.start(args)
        s.wait(scenarios.READY)
        s.settle()
        check("the terminal is asked for pictures", b"\x1b[?5522h" in s.raw, s.raw[-500:])
        s.send("PICTURES ")
        paste(s.dir + "/w/red\\ one.png")
        check("the path of a picture becomes a piece", until(lambda: "PICTURES [Image #1, 300x240]" in text()), text())
        s.send("\r")
        check("the model answers", until(lambda: "Seen 1." in text()), text())
        last = requests()[-1] if requests() else []
        check("the picture went along, as it is", pictures(last) == [red], [len(p) for p in pictures(last)])
        check("a note names the file", "red one.png" in json.dumps(last) and "Source path" in json.dumps(last), json.dumps(last)[-1500:])
        check("the note is not on the screen", "Source path" not in text(), text())
        kept = lambda: [p for p in glob.glob(s.dir + "/h/**/pasted-image-*", recursive=True, include_hidden=True)]
        check("the user's file is not copied", kept() == [], kept())

        s.settle()
        check("omb asks the terminal for its picture", offer(blue), text())
        check("it becomes the next piece", until(lambda: "[Image #2, 300x240]" in text()), text())
        check("its file is the user's alone and whole", len(kept()) == 1 and open(kept()[0], "rb").read() == blue and os.stat(kept()[0]).st_mode & 0o777 == 0o600, kept())
        s.send("this one\r")
        check("the model answers again", until(lambda: "Seen 2." in text()), text())
        last = requests()[-1] if requests() else []
        check("both pictures are in the conversation", pictures(last) == [red, blue], [len(p) for p in pictures(last)])
        check("a note names the file of the session", "local://pasted-image-" in json.dumps(last), json.dumps(last)[-1500:])

        s.settle()
        offer(red[:60])
        check("a broken picture is refused", until(lambda: "Unsupported clipboard image format" in text()) and "[Image #3" not in text(), text())
        paste(s.dir + "/w/broken.png")
        check("the path of a broken one stays text", until(lambda: "broken.png" in text()) and "[Image #3" not in text(), text())
        s.send("\x03")
        s.settle()
        s.send("/exit\r")
        s.finish(30)
        check("omb ends well and switches it off", s.proc.returncode == 0 and s.raw.rfind(b"\x1b[?5522l") > s.raw.rfind(b"\x1b[?5522h"), "\n".join(s.out[-60:]))

        s.start(["-c", *args])
        check("-c shows the pieces again", until(lambda: "[Image #1, 300x240]" in text() and "[Image #2, 300x240]" in text()), text())
        s.settle()
        paste(s.dir + "/w/red\\ one.png")
        check("the next one counts on", until(lambda: "[Image #3, 300x240]" in text()), text())
        s.send("and now\r")
        check("the model answers after -c", until(lambda: "Seen 3." in text()), text())
        last = requests()[-1] if requests() else []
        check("all pictures are still there", pictures(last) == [red, blue, red], [len(p) for p in pictures(last)])
        s.settle()
        s.send("/exit\r")
        s.finish(30)
        check("omb ends with status 0", s.proc.returncode == 0, "\n".join(s.out[-60:]))

        s.start(["-c", *args, "@red one.png", "GIVEN"])
        check("a picture of the command line has its piece", until(lambda: "[Image #4, 300x240]" in text()), text())
        check("the model answers the first prompt", until(lambda: "Seen 4." in text()), text())
        last = requests()[-1] if requests() else []
        check("the picture of the command line went along", pictures(last) == [red, blue, red, red] and "GIVEN" in json.dumps(last), [len(p) for p in pictures(last)])
        s.settle()
        s.send("/exit\r")
        s.finish(30)
        check("omb ends with status 0 again", s.proc.returncode == 0, "\n".join(s.out[-60:]))
    finally:
        s.server.terminate()
        s.server.wait()
        if getattr(s, "proc", None) and s.proc.poll() is None:
            s.proc.kill()
            s.proc.wait()
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
