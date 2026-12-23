#!/usr/bin/env python3
"""Write cases for the oracle: `cases.py COUNT [SEED] > in.jsonl`, COUNT random ones for each utility.

First come the calls of upstream's own tests. Bytes are the characters U+0000 to U+00FF.
"""

import json
import random
import sys

ABC1 = "a9993e364706816aba3e25717850c26c9cd0d89d"
ABC256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
ABC5 = "900150983cd24fb0d6963f7d28e17f72"
DATA = {"data": "abc"}
HI256 = "8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4"
A = {"a": "a\nb\nd\n", "b": "b\nc\nd\n"}
BA = {"a": "b\na\n", "b": "b\na\n"}
PASTE = {"a": "a1\na2\n", "b": "b1\nb2\n", "c": "c1\nc2\n"}
TWO = {"f1": "a\nb\n", "f2": "c\nd\n"}
TEN = "".join(f"{i}\n" for i in range(1, 13))
BSD = "a\nbb\nccc\ndddd\n"


def case(line, stdin="", files=None, env=None):
    out = {"argv": line.split(" ") if isinstance(line, str) else line}
    if stdin:
        out["stdin"] = stdin
    if files:
        out["files"] = files
    if env:
        out["env"] = env
    return out



def pair(options, a, b, stdin=""):
    return case(f"diff {options} a.txt b.txt".replace("  ", " "), stdin, {"a.txt": a, "b.txt": b}, {"TZ": "Asia/Tokyo"})


OTT = ("one\ntwo\nthree\n", "one\nTWO\nthree\n")
TREE = {"a/common.txt": "same\n", "b/common.txt": "same\n", "a/sub/inner.txt": "old\n", "b/sub/inner.txt": "new\n"}
DIFF = [
    pair("", "one\ntwo\n", "one\ntwo\n"), *[pair(o, *OTT) for o in ("", "-u", "-c", "-U0", "-u0", "-U 0", "-ru", "-urN", "-rq", "-u -c", "-u -L before -L after", "-u --label before --label after", "-L 1 -L 2 -L 3")],
    pair("", "one\ntwo\n", "one\n"), pair("", "one\n", "one\ntwo\n"), pair("", "one\n", "one"), pair("-u", "one", "one\n"), pair("-w", "one  two\n\tthree\n", "onetwo\nthree \n"), pair("-w", "one\n", "two\n"),
    pair("-b", "one   two \n", "one two\n"), pair("-b", "onetwo\n", "one two\n"), pair("-i", "One Two\n", "oNE tWO\n"), pair("-B", "one\n\ntwo\n", "one\ntwo\n"),
    pair("-B", "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\n", "a\n\nb\nc\nd\ne\nf\ng\nh\ni\nJ\n"), pair("-B", "\xce\xb1\n\n\xcf\x89\n", "\xce\xb1\n\xce\xb2\n\xcf\x89\n"),
    pair("-B -U1", "a\nb\nold\n", "\na\nb\nnew\n"), pair("-B -U1", "a\nb\nc\nold\n", "\na\nb\nc\nnew\n"), pair("-iw -U1", " \xc3\x89 \n\xe5\x8f\xa4\n", "\xc3\xa9\n\xe6\x96\xb0"),
    pair("--strip-trailing-cr", "one\r\ntwo\r\n", "one\ntwo\n"), pair("", "one\r\ntwo\r\n", "one\ntwo\n"), pair("-s", "same\n", "same\n"), pair("-s -w", "same  x\n", "same x\n"), pair("-q", "x\n", "y\n"),
    pair("--color=always", "x\n", "y\n"), pair("", "aa\0bb", "aa\0cc"),
    *[case(o, "a\nc\n", {"one.txt": "a\nb\n"}) for o in ("diff -u --label left one.txt --label right -", "diff --label=left one.txt --label=right - -u", "diff one.txt nope.txt", "diff only-one", "diff -N nope.txt one.txt", "diff one.txt -", "diff --help")],
    case("diff a b", files=TREE), case("diff -r a b", files={**TREE, "a/only.txt": "left\n", "b/other.txt": "right\n"}), case("diff -r a b", files={"a/f.txt": "same\n", "b/f.txt": "same\n"}),
    case("diff -r -x *.log -x .git a b", files={"a/.git/state": "x\n", "a/keep.txt": "old\n", "b/keep.txt": "new\n", "a/skip.log": "left\n", "b/other.log": "right\n"}),
]

UPSTREAM = [
    case("base32", "hello"), case("base32 --decode", "NBSWY3DP\n"), case("base32 --wrap 4", "hello"),
    case("base32 input", files={"input": "hello"}), case("base32 --decode", "!"),
    case("base64", "hello"), case("base64 -D", "aGVsbG8=\n"), case("base64 -d", "aGVsbG8=\n"), case("base64 -w 4", "hello"),
    case("base64 -d -i", "aG$Vs$bG8=\n"), case("base64 -", "hello"), case("base64 -d", "!"), case("base64 input", "ignored", {"input": "hello"}),
    *[case("base64 -d", t) for t in ("aGVsbG8sIHdvcmxkIQ==", "aGVsbG8sIHdvcmxkIQ== \n", "aGVsbG8sIHdvcmxkIQ=", "MTIzNA==MTIzNA", "MTIzNA==\nMTIzNA", "aGVsbG8sIHdvcmxkIQ \n")],
    case("cksum", "hi"), case("cksum input", files={"input": "hi"}), case("cksum -a sha256", "hi"), case("cksum -a sha256 --untagged", "hi"),
    case("cksum -a sha256 --base64", "hi"), case("cksum -a blake2b -l 8", "abc"), case("cksum -l 16"), case("cksum -a sha256 -t"),
    case("cksum -c list", files={"data": "hi", "list": f"SHA256 (data) = {HI256}\n"}), case("cksum -c list", files={"list": "(data)= abcdef\n"}),
    case("cksum -c -b list", files={"data": "hi", "list": f"SHA256 (data) = {HI256}\n"}), case("cksum -a crc -c"),
    case("cmp -s a b", files={"a": "same", "b": "same"}), case("cmp -s a c", files={"a": "same", "c": "different"}),
    case("cmp a b", files={"a": "one\ntwo\n", "b": "one\ntXo\n"}), case("cmp -i 0:2 file", "xxabc", {"file": "abc"}), case("cmp -n 0x2 file", "abZ", {"file": "abc"}),
    case("cmp -l a b", files={"a": "abc", "b": "axd"}), case("cmp -x a b", files={"a": "abc", "b": "axd"}),
    case("cmp -h left right", files={"a": "same", "b": "same", "@left": "a", "@right": "b"}),
    case("comm a b", files=A), case("comm -1 - b", "a\nb\n", {"b": "b\nc\n"}), case("comm - -"),
    case(["comm", "-z", "--output-delimiter=|", "--total", "a", "b"], files={"a": "a\0b\0", "b": "b\0c\0"}),
    case("comm --check-order a b", files=BA), case("comm --nocheck-order a b", files=BA),
    case("cut -f 2 -d :", "left:right\n"), case("cut -b 2-4 input", files={"input": "abcdef\n"}), *[case(f"cut {o}", "a\n") for o in ("-f0", "-c0", "-f3-1", "-b-", "-fx")], case("cut"),
    *[case(["cut", "-d", "a", "-f1-", "--output-delimiter=|"], t) for t in ("a.a.a\n", "\n", "abcxyz\n", "...ab...ab...")],
    *[case(["cut", "-w", "-f", f, "--output-delimiter=|"], t) for f in ("1-", "2", "2,4") for t in (" . . \n", "\t.\t.\t\n", "...  ... \t...\t ... \t ...\n", " \t\t...\n", "...\t  \n", "\t a b \t cd\t\t\n")],
    *DIFF,
    case("head -123FooBar"), case("head -n 1 missing f1 f2", files={"f1": "a\n", "f2": "b\n"}), case("head -n 1 d f", files={"d/": "", "f": "a\n"}),
    case("head", TEN), case("head -v input", files={"input": "a\nb\n"}), case("head -n -1 input", files={"input": "a\nb\nc\n"}),
    *[case(f"head {o}", BSD * 9) for o in ("-n -10M -vz", "-5", "-2b", "-5 -c 1", "-n 1 -c 1 -n 5 -c kiB -vqvqv", "--silent", "-n IsThisTheRealLife?", "-c IsThisJustFantasy",
        "-10K", "-1M", "-1G", "-1k", "-5m", "-1mmk", "-1vz", "-1vzqvq", "-1vzc", "-105kzm", "-5n", "-5c5", "-k", "-1000000000000000m", "-10000000000000000000000",
        "-n -5 -", "-c -5", "--lines -5", "-- -5", "-5qz -", "- -5", "-5 -20 -")],
    *[case(f"head {o} {n}", "a\nb\nc\ndef") for o in ("-c", "-n") for n in range(-5, 5)], *[case(f"head -n {n}", "a\nb\nc\ndef\n") for n in range(-5, 0)],
    case("md5 data -", files=DATA), case("md5", "abc"), *[case(f"md5 {o}", "abc", DATA) for o in (
        "-q data", "-r data", "-r -q data", "-s abc data", "-qs abc", "-r -s abc", "-s abc -r", "-q -s abc -r", "-p data", "nope data", f"-c {ABC5.upper()} data", "-c 0123 data",
        "-q -c 0123 data", "-c 0123 -s abc", "-s abc -c 0123", "-c 0123 data nope", f"-c {ABC5}", "-t")],
    case("md5sum", "abc"), case("md5sum data", files=DATA), case("md5sum -c checksums", files={**DATA, "checksums": f"{ABC5}  data\n"}),
    case("md5sum -c --status", "0" * 32 + "  data\n", DATA), case("md5sum -c --quiet", f"{ABC5}  data\n", DATA),
    case("md5sum -c --strict", f"not a checksum line\n{ABC5}  data\n", DATA), case("b2sum -l 8", "abc"), case("b2sum -l 7"),
    case("nl a -", "z\n", {"a": "x\n\ny"}), *[case(f"nl {o}", "\\:\\:\\:\nh\n\\:\\:\nb1\nb2\n\\:\nf\n") for o in ("-ha -fn", "-ha -fa -p")],
    case("nl -d X -ba -fn", "X:\na\nX:X:\nb\n"), case("nl -d  -ba", "\\:\\:\n\n"), case("nl -ba -l 2", "a\n\n\\:\\:\n\nb\n\n"), case("nl -bt -l 2", "a\n\n\nb\n"),
    case("nl -b pa\\+", "aa\nb\na+\n"), case("nl -b pa+", "aa\na+\n"), case("nl -b p\\(a\\)\\1", "aa\nab\n"), case("nl -v -2 -n rz -w 4", "a\nb\nc\n"), case("nl -n ln -w 3 -v 9 -i -10", "a\nb\n"),
    case(["nl", "-s", ": "], "a\n\n"), case("nl missing a", files={"a": "x\n"}), case("nl -v 9223372036854775807", "a\nb\n"), case(["nl", "-l", "99999999999999999999", "-w", " +2"], "a\n"),
    *[case(f"nl {o}", "a\n") for o in ("-b x -n xx", "-b x -w 0 -h y", "-w 5x", "-w 2147483648", "-v -99999999999999999999", "-l -1")],
    case("paste -d ,: a b c", files=PASTE), case("paste -s -d , a b", files=PASTE), case("paste - -", "first\nsecond\n"), case("paste -z -d ,", "a\0b"),
    case("paste -s -d \\0", "a\nb\n"), case("paste -d \\"), case("paste input", files={"input": "line"}),
    *[case(f"seq {o}") for o in ("3", "2 2 10", "-s , 1 3", "-s, 1 3", "-w 8 10", "1 0.5 2", "foo", "1 0 5", "-f %04.1f 1 2", "0x1p0 0x1p0 0x3p0", "--help")],
    # What the parser makes of a number shows in the width and the digits of the output.
    *[case(f"seq -w {n} 1 {n}") for n in ("123", "123.45", "-0.1", "-.1", "123e4", "123e-4", "-1e-3", "123.45e6", "123.45e-6", "123.45e-1", "-0.1e0", "-0.1e2", "-.1e0", "-.1e2",
        "-1.e-3", "-1.0e-4", "-0e0", "-0e-0", "-0e1", "-0e+1", "-0.0e1", "-0.0", "-0e-1", "-0.0e-1", "0xff", "0xff.1", "-0x0", "0", "0.1e1", "0.1E1", "1.0e1", "0x10", ".0", "10e-1",
        "1.2.3", "1e2e3", "1e2.3", "-+-1", "0xg", "nan", "NAN", "-nan", "1e92233720368547758070")],
    *[case(f"seq {o}") for o in ("inf 1 1", "infinity 1 1", "+inf 1 1", "-inf -1 1", "-infinity -1 1", "1 -1 inf", "1 inf 5")],
    *[case(f"shasum {o}", "abc", DATA) for o in ("", "-a 256 data", "-b data", "--tag -a256 data", "-a 512224 --tag data", "-a 512256 data", "nope data", "-c nofile data", "-a 3", "-a sha1", "-q",
        "-b -t", "--tag -t", "-v") if o],
    case("shasum", "abc"), case("shasum -U crlf bin", files={"crlf": "x\r\ny\rz\n", "bin": "a\r\n\0"}), case("shasum -0", "0110 0001\n"), case("shasum -0", "0110000"),
    case(["shasum", "x\\y"], files={"x\\y": ""}), case("shasum -c", "\\da39a3ee5e6b4b0d3255bfef95601890afd80709  x\\\\y\n", {"x\\y": ""}),
    case("shasum -c", f"{ABC1}  data\n{ABC1}  other\n", {**DATA, "other": "abd"}), case("shasum -c", f"{ABC1}  data\n", DATA),
    case("shasum -c -", f"{ABC256} *data\nSHA1 (data) = {ABC1}\n# comment\nSHA384 (data) = cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7\n", DATA),
    case("shasum -c", f"{ABC1}  data\n{ABC1}  gone\n", DATA), case("shasum -c --ignore-missing", f"{ABC1}  data\n{ABC1}  gone\n", DATA), case("shasum -c --ignore-missing", f"{ABC1}  gone\n", DATA),
    case("shasum -c -w", f"{ABC1}  data\n\nnot a line\n", DATA), case("shasum -c --strict -q", f"{ABC1}  data\n\nnot a line\n", DATA), case("shasum -c -s", "0" * 40 + "  data\n", DATA), case("shasum -c -s", "junk\n"),
    case("tac input.txt", files={"input.txt": "a\nb\nc\n"}), case("tac", "one\ntwo\nthree\n"), case("tac -", "x\ny\n"), case("tac -s ,", "a,b,c,"), case("tac -b -s /", "/abc/def"),
    case("tac -r -s [,;]", "a,b;c"), case("tac -r -s [", "abc"), case("tac nope.txt good.txt", files={"good.txt": "1\n2\n"}), case("tac --help"),
    case("tail -n 1", "first\nlast\n"), case("tail -n 1 log", files={"log": "first\nlast\n"}), case("tail -r log", files={"log": "first\nsecond\nthird\n"}), case("tail -2", "one\ntwo\nthree\n"),
    *[case(f"tail {o}", BSD * 5, TWO) for o in ("-20 f1 f2", "-5 -q f1", "+1 f1", "-1c f1", "-n +2 f1", "-c -1 f1", "--lines -1 f1", "-- -5", "-1 f1 f2", "-r -n 2", "-rq -n 2 f1 f2", "-r -n 1 f1 f2", "-r -2", "-r -b 1", "-r -b +2",
        "-r -f", "-r -F", "-r --follow=name", "-5n", "-5c5", "-1vzc", "-5m", "-105kzm", "-k", "-cc", "+5", "+0", "-n -0", "-n +0", "-c 0", "-c +0", "--retry", "--pid 1", "--pid=-5", "--pid x", "--pid 99999999999", "--pid=", "-s x", "-s 1e3",
        "--max-unchanged-stats=x", "--max-unchanged-stats 4294967296", "-n x", "-c x", "-b x", "-n 1 -c 3 f1", "-c 3 -n 1 f1", "f1 missing f2", "-v f1", "--follow=x", "-F -", "f1/x", "/dev/stdin", "--help", "-z", "-b 1", "-b +1", "-b +2")],
    *[case(f"tail -r -b {n}", "x" * 1000 + "\nend\n") for n in ("1", "+2")], *[case(f"tail -r {o}", BSD) for o in ("-c 3", "-c 6", "-c 13", "-c -100", "-c 0", "-c +3", "-n +2", "-n +1", "-c +1", "-n +0", "-n +100")], *[case(f"tail -r -c {n}", BSD[:-1]) for n in (3, 6)],
    case("tr a z", "banana"), case("tr -d aeiou", "beautiful day"), case(["tr", "-s", " "], "a    b  c"), case("tr -s a-c x", "abcccade"), case("tr abc"), case("tr \\400 x", " 0"),
    case("tr -d a-c\\n\\141", "xaybzc\n!"), case("tr -d [:digit:][:upper:]", "a1B2c"), case("tr abcdef [x*3]", "abcdefg"), case("tr abcdef [x*03]", "abcdefg"), case("tr abcdef 1[x*]2", "abcdefg"),
    case("tr -cd a-c", "abcdef\n"), case("tr -t a-f 12", "abcdef"), case("tr -d [=x=]", "axb"), case("tr -d z-a", "x"), case("tr [x*] y", "x"), case("tr a-z [:digit:]", "x"),
    case("uniq", "a\na\nb\nc\nc\n"), *[case(f"uniq {o}", "a\na\nb\nc\nc\n") for o in ("-c", "-d", "-D", "-u")], *[case(f"uniq {o}", "1 a\n2 a\n3 b\n") for o in ("-1 -f 0", "-f 0 -1", "-f 1", "-1")],
    case("uniq -s 1", "1x\n2x\n3y\n"), case("uniq -w 1", "ax\nay\nbz\n"), case("uniq -i", "A\na\nB\n"), case("uniq -z", "a\0a\0b\0"), case("uniq input output", files={"input": "a\na\nb\n"}),
    case("uniq missing"), case("uniq --gro -c"),
    case("wc", "one two\n"), case("wc -l input", files={"input": "hello\nworld\n"}), case("wc -l missing good", files={"good": "x\n"}), case("wc -l --files0-from names", files={"first": "a\n", "names": "first\0"}),
    case("wc -clm f", files={"f": "a" * 130 + "\x80\xbf\xc0\n\xff\n"}), case("wc -L", "\xc3\xa9\tx\n12345\x08\n", env={"LC_ALL": "C.UTF-8"}),
]



def follow(line, steps, files=None, stdin=""):
    """`tail` while files change. Between two steps it gets the time to see the first."""
    out = case("tail " + line, stdin, files)
    out["steps"] = [["wait", 500]]
    for step in steps:
        out["steps"] += [step, ["wait", 700]]
    return out


LOG = {"log": "first\n"}
FOLLOW = [
    follow("-f log", [["append", "log", "second\n"]], LOG),
    follow("-f log", [["write", "log", "x\n"], ["append", "log", "y\n"]], LOG),
    follow("-f log", [["rename", "log", "old"], ["append", "old", "more\n"], ["wait", 2000]], LOG),
    follow("-f log", [["remove", "log"], ["write", "log", "new file\n"]], LOG),
    follow("-f log", [["write", "new", "third\n"], ["rename", "new", "log"], ["append", "log", "fourth\n"]], LOG),
    follow("-f a b", [["append", "a", "3\n"], ["append", "b", "4\n"], ["append", "b", "5\n"], ["append", "a", "6\n"]], {"a": "1\n", "b": "2\n"}),
    follow("-q -f a b", [["append", "a", "3\n"], ["append", "b", "4\n"]], {"a": "1\n", "b": "2\n"}),
    follow("-f missing", []), follow("-f log missing", [["append", "log", "second\n"]], LOG), follow("-f dir", [], {"dir/": ""}), follow("-f log dir", [["append", "log", "x\n"]], {**LOG, "dir/": ""}),
    follow("-f", [], None, "a\nb\n"), follow("-f -", [], None, "a\nb\n"), follow("-f - log", [["append", "log", "x\n"]], LOG, "a\n"),
    follow("--follow=name log", [["remove", "log"], ["write", "log", "again\n"]], LOG),
    follow("--follow=name log", [["rename", "log", "old"], ["append", "old", "x\n"]], LOG),
    follow("-F log", [["write", "new", "third\n"], ["rename", "new", "log"], ["append", "log", "fourth\n"]], LOG),
    follow("-F log", [["remove", "log"], ["write", "log", "again\n"]], LOG),
    follow("-F log", [["write", "log", "x\n"], ["append", "log", "y\n"]], LOG),
    follow("-F log", [["remove", "log"], ["mkdir", "log"], ["remove", "log"], ["write", "log", "z\n"]], LOG),
    follow("-F missing", [["write", "missing", "here\n"], ["append", "missing", "more\n"]]), follow("-F dir", [["remove", "dir"], ["write", "dir", "file\n"]], {"dir/": ""}),
    follow("-F d/log", [["remove", "d"], ["mkdir", "d"], ["write", "d/log", "back\n"], ["append", "d/log", "more\n"]], {"d/log": "first\n"}),
    follow("-f --retry missing", [["write", "missing", "here\n"], ["append", "missing", "more\n"]]), follow("-f --retry missing", [["mkdir", "missing"]]),
    follow("-F link", [["append", "log", "second\n"], ["write", "log2", "other\n"], ["remove", "link"], ["link", "log2", "link"]], {**LOG, "@link": "log"}),
    follow("-f --use-polling -s 0.1 log", [["append", "log", "second\n"], ["write", "log", "x\n"]], LOG),
    follow("-F --use-polling -s 0.05 log", [["append", "log", "second\n"], ["write", "new", "third\n"], ["rename", "new", "log"], ["remove", "log"], ["write", "log", "n\n"]], LOG),
    follow("-F --use-polling -s 0.05 --max-unchanged-stats 1 log", [["write", "new", "third\n"], ["rename", "new", "log"]], LOG),
    follow("--follow=name --use-polling -s 0.05 log", [["remove", "log"]], LOG), follow("-f --debug log", [], LOG), follow("-f --debug --use-polling log", [], LOG),
    follow("-f --pid 2147483600 log", [], LOG), follow("-f -n 0 log", [["append", "log", "x\n"]], LOG), follow("-n +1 -f log log", [["append", "log", "x\n"]], LOG), follow("-20f log", [["append", "log", "x\n"]], LOG),
]

WORDS = ["", "a", "b", "aa", "ab", "B", "1", "2 x", "  a", "a b c", "x\ty", "\xc3\xa9t\xc3\xa9", "\xff\xfe", "a,b;c", "\\n", "10", "9", "\0z", "A a", "x" * 30, "\r", "a  b"]


class Gen:
    def __init__(self, seed):
        self.r = random.Random(seed)

    def text(self, most=9, end="\n"):
        r = self.r
        body = end.join(r.choice(WORDS) for _ in range(r.randrange(most)))
        return body + (end if r.random() < 0.8 else "")

    def some(self, options, most=3):
        return [o for o in self.r.sample(options, self.r.randrange(min(most, len(options)) + 1))]

    def flat(self, options, most=3):
        return [w for o in self.some(options, most) for w in (o if isinstance(o, list) else [o])]

    def names(self, least=0):
        return [self.r.choice(["a", "b", "-", "c.txt", "missing", "dir"] if self.r.random() < 0.3 else ["a", "b", "c.txt"]) for _ in range(self.r.randrange(least, 4))]

    def files(self, end="\n"):
        return {"a": self.text(end=end), "b": self.text(end=end), "c.txt": self.text(end=end), "dir/": ""}

    def base32(self, name="base32"):
        r = self.r
        if r.random() < 0.5:
            return case([name, "-d", *self.some(["-i"])], "".join(r.choice("ABCDEFabcdef234567=\n+/!") for _ in range(r.randrange(24))))
        return case([name, *self.flat([["-w", str(r.randrange(20))], ["-w", "0"], ["-w", "x"], ["-w", "-1"]], 1), *self.names()[:1]], self.text(), self.files())

    def base64(self):
        return self.base32("base64")

    def sums(self, name, options=()):
        r = self.r
        if r.random() < 0.4:
            size = {"md5sum": 32, "b2sum": 128, "sha1sum": 40, "sha224sum": 56, "sha256sum": 64, "sha384sum": 96, "sha512sum": 128}.get(name, 64)
            tag = {"md5sum": "MD5", "b2sum": "BLAKE2b", "cksum": "SHA256"}.get(name, name[:-3].upper())
            lines = [r.choice([f"{'0' * size}  a", f"{'f' * size} *b", f"{tag} (a) = {'0' * size}", f"{'0' * size} c.txt", "junk", "# x", "", f"{'0' * (size - 2)}  a", f"{'E' * size}  missing", f"\\{'0' * size}  a\\nb", "MD5 (a) = " + "0" * 32]) for _ in range(r.randrange(5))]
            return case([name, "-c", *self.some(["--quiet", "--status", "--strict", "-w", "--ignore-missing", "-t", "-z", "--tag"], 2)], "\n".join(lines) + r.choice(["", "\n"]), self.files())
        return case([name, *self.flat(["-b", "-t", "-z", "--tag", *options, *(["--quiet"] if r.random() < 0.1 else [])]), *self.names()], self.text(), {**self.files(), **({"n\nl": "x"} if r.random() < 0.1 else {})})

    def cksum(self):
        r = self.r
        algorithms = ["crc", "crc32b", "bsd", "sysv", "md5", "sha1", "sha224", "sha256", "sha384", "sha512", "blake2b", "sm3", "sha2", "sha3", "shake128", "shake256", "blake3", "x"]
        return self.sums("cksum", [["-a", r.choice(algorithms)], ["-a", r.choice(algorithms)], ["-l", r.choice(["0", "8", "128", "224", "256", "257", "512", "x"])], "--untagged", "--raw", "--base64"])

    def cmp(self):
        r = self.r
        return case(["cmp", *self.flat(["-l", "-s", "-b", "-x", ["-n", r.choice(["0", "3", "2k", "x"])], ["-i", r.choice(["1", "2:1", "0:3", "x"])]]), *self.names(1), *r.choice([[], ["1"], ["1", "2"]])], self.text(), self.files())

    def comm(self):
        files = {k: "".join(sorted(v.splitlines(True))) if self.r.random() < 0.7 and not k.endswith("/") else v for k, v in self.files().items()}
        return case(["comm", *self.flat(["-1", "-2", "-3", "--check-order", "--nocheck-order", "--total", ["--output-delimiter", self.r.choice([",", "", "ab"])], "-z"]), *(self.names(2) + ["a", "b"])[:2]], self.text(), files)

    def cut(self):
        r = self.r
        lists = ["1", "2-", "-2", "1,3", "2-3,1", "3-2", "0", "x", "1-2,4-", "", "2,2", "18446744073709551616", "1 3", "-"]
        mode = r.choice(["-b", "-c", "-f", "-f"])
        return case(["cut", mode + r.choice(lists) if r.random() < 0.5 else mode, *([r.choice(lists)] if r.random() < 0.6 else []), *self.flat([["-d", r.choice([",", " ", "", "ab", "\xc3\xa9", "\t"])], "-s", "--complement", ["--output-delimiter", r.choice([",", "", "--"])], "-z", "-n", "-w"])], self.text(), self.files(), r.choice([{}, {"LC_ALL": "C.UTF-8"}]))

    def diff(self):
        r = self.r
        one = [r.choice(WORDS) for _ in range(r.randrange(14))]
        two = [r.choice(WORDS) if r.random() < 0.2 else w for w in one if r.random() < 0.85]
        end = lambda lines: "\n".join(lines) + ("\n" if r.random() < 0.8 else "")
        files = {"a": end(one), "b": end(two), "d1/x": end(one), "d2/x": end(two), "d1/only": "1\n", "d2/sub/y": "2\n"}
        names = r.choice([["a", "b"]] * 5 + [["d1", "d2"], ["a", "missing"], ["a", "-"], ["d1", "a"], ["a"], ["a", "a"]])
        options = ["-q", "-s", "-i", "-w", "-b", "-B", "-r", "-N", "-a", "--strip-trailing-cr", ["-x", r.choice(["x", "o*"])], ["-U", str(r.randrange(4))], "-u", "-c", ["-L", "one"], ["-L", "two"], "-u1", "-c2"]
        chosen = self.flat(options)
        if ("-u" in chosen or "-c" in chosen or "-U" in chosen or "-u1" in chosen or "-c2" in chosen) and chosen.count("-L") < 2:
            chosen += ["-L", "x", "-L", "y"][: 2 * (2 - chosen.count("-L"))]
        return case(["diff", *chosen, *names], self.text(), files, {"TZ": "UTC"})

    def head(self, name="head"):
        r = self.r
        count = r.choice(["0", "1", "3", "-2", "-0", "+2", "100", "1b", "2K", "x", "99999999999999999999"])
        return case([name, *self.flat([["-n", count], ["-c", count], "-q", "-v", "-z", "-3", "-2c", "+2"]), *self.names()], self.text(), self.files(r.choice(["\n", "\0"])))

    def tail(self):
        out = self.head("tail")
        if self.r.random() < 0.3:
            out["argv"].insert(1, "-r")
        return out

    def md5(self):
        return case(["md5", *self.flat(["-q", "-r", "-p", ["-s", "abc"], ["-c", "00"], "-x"]), *self.names()], self.text(), self.files())

    def nl(self):
        r = self.r
        style = lambda: r.choice(["a", "t", "n", "pa", "p^x", "p[ab]", "x"])
        files = self.files()
        files["a"] = r.choice(["\\:\\:\\:\nh\n", ""]) + files["a"] + r.choice(["\\:\\:\nb\n", "\\:\nf\n", ""])
        return case(["nl", *self.flat([["-b", style()], ["-h", style()], ["-f", style()], ["-n", r.choice(["ln", "rn", "rz", "x"])], ["-w", r.choice(["1", "3", "0", "x"])], ["-v", r.choice(["5", "-3", "x"])], ["-i", r.choice(["2", "0", "-1"])], ["-l", "2"], "-p", ["-s", ":"], ["-d", r.choice(["x", "xy", ""])]], 4), *self.names()], self.text(), files)

    def paste(self):
        r = self.r
        return case(["paste", *self.flat(["-s", "-z", ["-d", r.choice([",", ",;", "\\n", "\\0", "\\t\\\\", "\\", "", "\xc3\xa9x", "\\q"])]]), *self.names()], self.text(), self.files(), r.choice([{}, {"LC_ALL": "C.UTF-8"}]))

    def seq(self):
        r = self.r
        number = lambda: r.choice(["0", "1", "5", "10", "-3", "2.5", "0.10", "1e1", "-0", "007", "0x1f", "1.", ".5", "x", "12345678901234567890", "+4", "1e-2", "inf"][: 18 if r.random() < 0.3 else 14])
        numbers = [number() for _ in range(r.randrange(1, 4))]
        if len(numbers) == 3 and numbers[1] in ("0", "-0", "0.10", ".5", "1e-2"):
            numbers[1] = "3"
        if "inf" in numbers[-1:] or "12345678901234567890" in numbers[-1:]:
            numbers[-1] = "4"
        if numbers[0] in ("inf", "12345678901234567890"):
            numbers[1:-1] = ["3"] * len(numbers[1:-1])
        return case(["seq", *self.flat(["-w", ["-s", r.choice([",", "", ":::"])], ["-t", "!"], ["-f", r.choice(["%g", "%.3f", "%05.1e", "x%%%f", "%x", "%s", "%", "a", "%a", "%'f", "%+g"])]], 2), *numbers])

    def shasum(self):
        return self.sums("shasum", [["-a", self.r.choice(["1", "224", "256", "384", "512", "512224", "512256", "7"])], "-U", "-0"])

    def tac(self):
        r = self.r
        return case(["tac", *self.flat(["-b", "-r", ["-s", r.choice(["a", "ab", ",", "", "[ab]", "x*", "a.", "^a", "\\(a\\|b\\)", "a+", "a\\{2\\}", "b$"])]]), *self.names()], self.text(), self.files())

    def tr(self):
        r = self.r
        sets = ["a", "a-z", "A-Z", "[:lower:]", "[:upper:]", "[:digit:]", "[:space:]", "[:x:]", "[x*]", "[x*3]", "[x*09]", "\\n", "\\101", "\\400", "a\\-z", "z-a", "abc", "", "[=a=]", "[=ab=]", "\xc3\xa9", "\\", "[a", "a-", "-", "[:alnum:]", "[::]", "0-9", "[:blank:]b"]
        return case(["tr", *self.some(["-d", "-s", "-c", "-t", "-C"], 2), *[r.choice(sets) + (r.choice(sets) if r.random() < 0.3 else "") for _ in range(r.randrange(1, 4) if r.random() < 0.2 else 2)]], self.text(14))

    def uniq(self):
        r = self.r
        n = r.choice(["0", "1", "2", "x", "99999999999999999999"])
        lines = [r.choice(["a", "A", "a b", "x b", "b", "", " a", "aa", "1 2 3"]) for _ in range(r.randrange(9))]
        return case(["uniq", *self.flat(["-c", "-d", "-D", "-u", "-i", ["-f", n], ["-s", n], ["-w", n], "--group", "--group=" + r.choice(["both", "append", "prepend", "x"]), "--all-repeated=" + r.choice(["none", "separate", "prepend"]), "-1", "+1", "-z"]), *self.names()[:1]], "\n".join(lines) + "\n", self.files())

    def wc(self):
        r = self.r
        return case(["wc", *self.flat(["-l", "-w", "-c", "-m", "-L", "--total=" + r.choice(["always", "only", "never", "auto", "x"]), "--files0-from=-"]), *self.names()], self.text() if r.random() < 0.7 else "a\0b\0", self.files(), r.choice([{}, {"LC_ALL": "C.UTF-8"}]))


def main():
    count = int(sys.argv[1])
    g = Gen(int(sys.argv[2]) if len(sys.argv) > 2 else 1)
    cases = UPSTREAM + FOLLOW
    for name in "base32 base64 cksum cmp comm cut diff head md5 nl paste seq shasum tac tail tr uniq wc".split():
        cases += [getattr(g, name)() for _ in range(count)]
    for name in "b2sum md5sum sha1sum sha224sum sha256sum sha384sum sha512sum".split():
        cases += [g.sums(name, [["-l", "128"], ["-l", "7"]] if name == "b2sum" else []) for _ in range(count // 3)]
    for one in cases[len(UPSTREAM + FOLLOW):]:
        # Options also come behind operands, and what is wrong has to be told in the same words.
        if g.r.random() < 0.15:
            rest = one["argv"][1:]
            g.r.shuffle(rest)
            one["argv"][1:] = rest
    for one in cases:
        print(json.dumps(one, sort_keys=True))


main()
