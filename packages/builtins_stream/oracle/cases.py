#!/usr/bin/env python3
"""Write cases for the oracle: `cases.py COUNT [SEED [HARVEST WORK]] > in.jsonl`, COUNT random ones for each utility.

HARVEST is what `harvest.py` took out of upstream's tests; WORK takes the place of the directories they
ran in. Bytes are the characters U+0000 to U+00FF.
"""

import json
import random
import re
import sys


def case(argv, stdin="", files=None, env=None):
    out = {"argv": argv}
    if stdin:
        out["stdin"] = stdin
    if files:
        out["files"] = files
    if env:
        out["env"] = env
    return out


def raw(text):
    """The UTF-8 bytes of `text` as characters."""
    return text.encode("utf-8", "surrogateescape").decode("latin-1")


UTF8 = {"LC_ALL": "C.UTF-8"}


def sed(script, stdin="abc\n", options="", files=None, env=None):
    return case(["sed", *options.split(), raw(script)], raw(stdin), files, env)


ABC = "a\nb\nc\nd\n"
L5 = "l1\nl2\nl3\nl4\nl5\n"
F = {"f1": "a\nb\nc\n", "f2": "d\ne", "f3": "x\n"}
# What upstream's tests of the compiler and the matcher ask of its functions, asked with whole scripts.
SED = [
    # Commands and their addresses (`compiler`: get_cmd_spec, get_verified_cmd_spec, compile_address, compile_address_range).
    *[sed(s, L5, o) for o in ("", "-n", "--posix") for s in (
        "@", "1", "1,2", "1,2q", "1,2i\\\nx", "1,2=", "1,2a\\\nx", "1,2r x", "1:a", "1}", "1,2}", "}", "1#c", "#n\np", "#no\np", "p #c", "2p", "2,4p", "2,+1p", "2~2p", "0~2p", "2,~4p", "1~0p", "$p", "2,$p", "0,/l/p", "1,/l/p",
        "0p", "0,3p", "0,~2p", "0!p", "2,p", "2,xp", ",3p", "+2p", "~2p", "/l2/,/l4/p", "/l2/,+1p", "/l2/,~2p", "/l2/,3p", "/l3/,2p", "/L3/Ip", "/L3/I,/L4/Ip", "\\,l2,p", "\\cl2cp", "2!p", "2!!p", "2! p", "2 ! p", "2,3!p",
        "99999999999999999999p", "2,99999999999999999999p", "2~p", "2,~p", "2,+p", "2 , 3 p", "3,1p", "2,2p", "$!p", "$!N;p", "/l2/,/nope/p", "/l5/,/l1/p", "2,/l/p", "/l/,/l/p", "4,~4p", "3~99p", "2,~1p", "/l3/ p", "/l/;p", "  2p", ";;p;;", "p;", "{p};p", "{p;p}", "{}", "{;}", "2{}", "2{p}",
        "2{=;p}", "{{p}}", "{p", "p}", "2,4{/l3/{s/l/X/;b};p}", "k", "p p", "pp", "p;;p", "y/l/L/p", "d;p", "2d", "2q", "2q5", "2 q 5", "2Q", "2Q7", "q300", "q-1", "q 1x", "l", "l 1", "l 2", "l 3", "l0", "l x", "=", "z", "x", "x;G", "h;G", "H;x", "g", "F", "n", "N", "N;N;P;D", "$!N;P;D", "D", "n;n;s/l/X/", "v", "v 4.2")],
    # Text (`compile_text_command`).
    *[sed(s, "x\ny\n", o) for o in ("", "--posix") for s in ("a", "a\\", "a hello", "a\\hello", "a\\\nhello", "a\\\nhello\\\nworld", "a\\\n  two\\  spaces", "a   lead", "a\\  lead", "a\\tab", "a \\tab", "a\\\n\\tab", "a x\\\ny\np", "a a\\qb", "a a\\\\b", "1i\\\n  x", "$a end", "c new", "1c\\\nnew", "1,2c new",
        "$!c new", "2!c x", "1{a x\n}", "a x;p", "a x}", "a\nx", "a \\", "a x\\", "i\\", "i\\\n", "i\\\n\n", "a\\\\", "a \\x41\\x5c", "a \\cA", "a \\d065", "ax", "a\\ x", "a\\\n\\  x")],
    # Labels and branches.
    *[sed(s, "aab\nb\n") for s in (":a;s/a/x/;ta", "b", "b;p", "bend;p;:end", "b end ; p; : end", ":", ": ", ":a b", "b nope", "t nope", "s/a/x/;t;s/$/!/", "s/a/x/;tz;s/$/!/;:z", ":a;:a;p", "s/a/x/;n;t;s/$/!/", "ba}", "{:a;n;ba}", "2{bx};p;:x", ":x;p;1bx2;:x2", "T", "b#c", "b;:")],
    # Replacements (`compile_replacement`, `Replacement::apply`).
    *[sed(s, "abc abc\n", o) for o in ("", "--posix") for s in ("s/b/[&]/", "s/b/[\\&]/", "s/b/\\0\\0/", "s/\\(a\\)\\(b\\)/\\2\\1/g", "s/b/x\\ny/", "s/b/x\\\ny/", "s/b/\\t\\a\\f\\v\\r|/", "s/b/\\/\\//", "s,b,\\,/,", "s/b/\\q\\z/", "s/b/\\cA\\c[/", "s/b/\\d065\\o101\\x41/", "s/b/\\d;\\o9\\xg/", "s/b/\\x2/",
        "s/b/\\x26/", "s/b/\\x5c/", "s/b/\\o46/", "s/b/\\d300/", "s/b/\\u2665/", "s/b/\\U0001F600/", "s/b/\\uD800/", "s/b/\\UFFFFFFFF/", "s/b/\\Ux\\u&\\E&/", "s/abc/\\u&/2", "s/abc/\\U&/g", "s/a\\(b\\)c/\\l\\U\\1&/", "s/b/\\1/", "s/b/a\\", "s/b/a", "s/b", "s/", "s", "s/b/x/3", "s/b/x/0", "s/b/x/2g", "s/b/x/g2", "s/b/x/gg", "s/b/x/pp",
        "s/b/x/2 3", "s/b/x/99999999999999999999", "s/b/x/p", "s/b/x/gp", "s/b/x/I", "s/B/x/I", "s/B/x/i", "s/b/x/M", "s/b/x/m", "s/b/x/q", "s/b/x/;p", "s/b/x/ ; p", "s/b/x/}", "s/b/x/w", "s/b/x/w ", "s/b/x/w out", "s/b/x/pw out", "s/b/x/w /dev/stdout", "s/b/x/w /dev/stderr", "s/b/x/#c", "s/b/x/ p", "s/b/x/\np",
        "s/b*/x/g", "s/b*/x/2", "s/$/x/g", "s/^/x/g", "s/^a/x/g", "s/c$/x/g", "s//x/", "s/b/x/;s//y/", "s/\\(b\\)/x/;s//<\\1>/", "/c/s//x/", "s|a\\|b|x|", "s.a\\.b.x.", "s*a\\*b*x*", "s(a(x(", "s/a/\\(/", "sxaxbx", "s a b ", "s\ta\tb\t", "s1a1b1", "s/a/b/e", "s/.*/echo hi/e", "s/x*/-/g", "s/b\\|/-/g")],
    # `y`.
    *[sed(s, "abc\\/\n", o) for o in ("", "--posix") for s in ("y/abc/xyz/", "y/abc/xy/", "y/ab/xyz/", "y/a/", "y/a/b", "y", "y/", "y//", "y///", "y/a\\/b/xyz/", "y/\\//x/", "y/\\\\/x/", "y/a\\nb/xyz/", "y/a/\\n/", "y/a\\qb/wxyz/", "y,a\\,,xy,", "y/aa/xy/", "y/abc/xyz/g", "y/abc/xyz/;p", "y/abc/xyz/}", "y/a/\\", "y/a\\", "y/a/\\x41/", "y/a/&/")],
    sed("y/é/e/", "été\n"), sed("y/e/é/", "ete\n"), sed("y/é/e/", "\xff\udcff\n"), sed("y/aé/éa/", "aé\n", env=UTF8),
    # Files.
    *[sed(s, "x\n", "--sandbox") for s in ("r x", "w x", "R x", "W x", "e", "s/a/b/e", "s/a/b/w x", "p")],
    *[sed(s, "x\ny\n", files=F) for s in ("r f1", "1r f1", "r", "r ", "R", "w", "W ", "0r f1", "0r f2", "0,1r f1", "0R f1", "r nope", "R nope", "R f1", "R f2", "R f1\nR f1", "r f2", "r f1;p", "w out", "w out\nw out", "w out\np", "w /dev/stdout", "w /dev/stderr", "w /dev/fd/1", "w /dev/fd/x", "W out", "r /dev/stdin", "w f1", "$r f1", "r f2\na x", "a x\nr f2", "i x\nr f2",
        "e echo a", "1e printf 'a\\nb'", "e false", "e echo x >&2", "e exit 3", "e nosuchcommand", "e cat", "s/x/echo &&&/e", "s/x/printf 'q\\n\\n'/e", "e")],
    # Escapes and lists in a regex (`delimited_parser`).
    *[sed(f"s/{r}/X/g", t, o) for o in ("", "-E") for t in ("a.b[c]\\d/\t+{2}\n",) for r in (
        ".", "\\.", "\\[", "[.]", "[qr]", "[^abc]", "[]abc]", "[^]abc]", "[\\nabc]", "[a\\nbc]", "[abc\\n]", "[a\\]bc]", "[[:digit:]]", "[[:alpha:]]", "[[:foo:]]", "[[=a=]]", "[[.a.]]", "[[.ch.]]", "[[.space.]]", "[abc", "[[:digit:]", "[abc\\", "[[x]yz]", "[a/c]", "ab\\/c", "\\(.\\)", "ab\\n", "a\\{1,3\\}", "a\\{2,3", "a\\{2d,3\\}",
        "a{1,3}", "a{2,3", "a{}", "a{ }", "a{2d,3}", "a{2,-3}", "a{3,2}", "a\\{3,2\\}", "a\\{,2\\}", "a{,2}", "a{,}", "a\\{,\\}", "a\\{\\}", "a{2,3,}", "a\\{2,3,\\}", "a{32767}", "a{32768}", "a{32768,1}", "a{1,32768}", "{", "a|{", "\\{", "a\\{", "a{", "}", "\\}", "a\\", "\\(\\\\", "[\\]", "[\\n]", "[\\t]", "[\\q]", "[\\d065]", "\\d065", "\\o141", "\\x61", "\\x5b", "\\x5e", "\\x2e", "\\x2a", "\\cA", "\\c",
        "\\w", "\\W", "\\s", "\\S", "\\b", "\\B", "\\<", "\\>", "\\`", "\\'", "\\+", "+", "a+", "a\\+", "a\\?", "a?", "?", "\\?", "*", "\\*", "**", "a**", "a*?", "a*+", "^*", "^", "$", "a$b", "a^b", "\\^", "\\$", "\\(^a\\)", "(^a)", "(a", "a)", "\\(a", "a\\)", "()", "\\(\\)", "a|b", "a\\|b", "|a", "a|", "(|a)", "(a|b)*c", "\\(a\\)\\1", "(a)\\1", "\\1", "(a)\\2", "a\\{1\\}\\{2\\}", "a{1}{2}", "(*a)", "(+a)", "[a-", "[z-a]", "[a-c-e]", "[--/]", "[a-[:digit:]]", "\\u0061", "\\uD800", "\\e", "\\z", "\\A", "\\/", "a\\/", "\\-", "\\ ", "\\\"", "\\%", "&", "\\&")],
    *[sed(f"s,{r},X,", "a,b\n") for r in ("a\\,b", "[,]", "a,b", "\\,")], sed("s[a\\[0-9]bc[X[", "a5bc\n"), sed("s[abc[X[", "abc\n"), sed("s|a\\|b|X|", "a|b\n"), sed("s+a\\+b+X+", "aab a+b\n"), sed("s+a\\+b+X+", "aab a+b\n", "-E"),
    # The matcher (`fast_regex`).
    *[sed(s, "foo bar foo\nfoo\n\nbarfoo\nfoo$\n", o) for o in ("", "-E") for s in ("s/^foo$/X/", "s/^foo/X/", "s/foo$/X/", "s/foo/X/g", "s/foo/X/2", "s/^$/X/", "s/$/X/", "s/^/X/", "s/foo\\$$/X/", "s/^f\\oo/X/", "/^foo$/d", "/foo/!d", "/^$/d", "s/\\(o\\)\\1/<\\1>/g", "s/(o)\\1/<\\1>/g", "s/o*/x/g", "s/\\bfoo\\b/X/g", "s/\\Bfoo/X/g")],
    sed("s/é/E/g", "été\n"), sed("s/./X/2", "éa\n"), sed("s/[é]/E/", "é\n"), sed("s/./X/g", "é\udcff\n", env=UTF8), sed("s/\\(.\\)\\1/<\\1>/g", "éé\udcff\udcffaa\n"), sed("s/\\w/X/g", "é1\n"), sed("s/\\w/X/g", "é1\udcff\n"), sed("s/[[:alpha:]]/X/g", "é1\udcff\n", env=UTF8), sed("s/É/x/I", "é\n", env=UTF8), sed("s/É/x/I", "é\n"),
    sed("s/[^a]/X/g", "\udcffab\n"), sed("s/\udcff/x/", "\udcff\n"), sed("p\udcff", "x\n"), sed("s/a/x/é", "a\n"), sed("s/a/xé/;é", "a\n"),
    # Output, terminators and files.
    *[case(["sed", *a.split(" ")], "1\n2", {**F, "d/": ""}) for a in ("p f2", "p f2 f1", "-n $p f1 f2", "-s -n $p f1 f2", "-n $= f1 f2 f3", "-s -n $= f1 f2 f3", "-n F f1 - f3", "N f2 f3", "-n $!{$!p} f1 f3", "$d f1 f2", "2q f1 f2", "4q f1 f2", "$!d f1 nope f2", "p nope", "p d", "$d f1 d", "N f1 d f2", "p f1 d f2", "-s p f1 d f2",
        "-i p f1 f2", "-i.bak p f1", "-i -n p f1", "-i d f1", "-i 1q f1 f2", "-i $s/$/x/ f2", "-i p nope", "-i p nope f1", "-i p d", "-i p f1 d f2", "-i p -", "-i s/a f1", "--in-place=.b s/a/x/ f1", "--in-place s/a/x/ f1", "-ibak s/a/x/ f1", "-i=.o s/a/x/ f1", "-ni p f1", "-Ei s/(a)/<\\1>/ f1", "-in p f1", "-i F f1", "-i = f1", "-i w\\ out f1", "--follow-symlinks -i p f1",
        "-e p -e d f1", "-f nope", "-f d f1", "-e p", "-e", "-f", "", "-n", "-x", "--help", "--version", "-l 5 l f1", "-l x l f1", "--line-length=5 l f1", "--length=5 l f1", "--quiet p f1", "--silent p f1", "--qui p f1", "--debug p f1", "-a p f1", "-u p f1", "-u -n 2p", "-z p f1", "-s F f1 f2", "-E -r p f3", "-- p f3", "p -n f3", "p -- -n", "-n -n p f3", "-e p f3 -e p", "-i -s p f3", "-E s/a|b/x/ f1")],
    case(["sed", "-i", "", "s/a/x/", "f1"], "", F), case(["sed", "-Ei", "", "s/(a)/x/", "f1"], "", F), case(["sed", "-i", "s/a/x/", ""], "", F), case(["sed", "", "f2"], "", F), case(["sed", "p", ""], "", F), case(["sed", "-e", "a\\", "-e", "x", "f1"], "", F), case(["sed", "-e", "a x\\", "-e", "y", "f1"], "", F), case(["sed", "-e", "s/a/x\\", "-e", "y/", "f1"], "", F),
    case(["sed", "-e", "{p", "-e", "}", "f3"], "", F), case(["sed", "-n", "/a/,/b/p", "f1", "f1"], "", F), case(["sed", "-i", "s/a/x/", "link"], "", {**F, "@link": "f1"}), case(["sed", "--follow-symlinks", "-i.o", "s/a/x/", "link"], "", {**F, "@link": "f1"}),
    *[case(["sed", *o, "-f", "s"], "a\nb\n", {"s": raw(t)}) for o in ([], ["-n"]) for t in ("p\n", "p", "", "\n\n", "#n\np\n", "#!/bin/sed -f\np\n", "p\r\n", "s/a/x/\r\np\n", "a\\\nx\n", "a x", "{\np\n}\n", "{\np\n", "p\nk\n", "s/a\n/x/", "s/a/x\\\ny/\n", "y/a/x", "b x\n", "}\n", "a\\\n", "i\\\n  x\\\n  y\n", "é\n", "\udcff\n", "p;\udcff", "//p\n", "s/\\(a\\)/\\2/\n", "s/[/x/\n", "p\0p\n")],
    # What a file's `-n` line, options and the environment have to do with each other.
    *[sed(s, "a\nb\nc\nd\ne\n", o) for o in ("", "-n", "-s", "-u", "-z") for s in ("2,3c\\\nX", "2,3!c\\\nX", "$!N;2,3c\\\nX", "/b/,/c/{/c/!d}", "1!G;h;$!d", "$!{h;d};x;G", "N;N;s/\\n/+/g", "2{h;d};${G}", "x;p;x", "n;d", "2{n;n;q}", "/b/{x;p;x}", "2,4{=;/c/d}", "1,3{H;d};x", "$!N;s/\\n/ /", ":a;N;$!ba;s/\\n/,/g", ":a;$!{N;ba};y/\\n/,/", "s/\\(.\\)/\\1\\n/;P;d", "1d;n;d", "0~3d", "2~3!d", "w out", "2,/d/w out", "=;l;a x")],
]

# Upstream's tests that make a host of their own, so that `harvest.py` does not see them.
BYTES = "ab\xffcd\n"
HOSTED = [case(["sed", *a], t) for a, t in (
    ([""], BYTES), (["-n", "1,12p"], "ab\xff\ncd\xfe"), (["s/a/X/"], BYTES), (["s/[bc]/X/g"], BYTES), (["s/\\(.\\)c/\\1X/"], BYTES), (["s/\\(.\\)c/\\U\\1x/"], BYTES), (["s/\\(.\\)c/\\u\\1x/"], BYTES),
    (["s/\\(.\\)\\1/X/g"], "a\xff\xffb\n"), (["-n", "/c/p"], BYTES), (["-n", "/.cd/p"], BYTES), (["s/./X/g"], BYTES), (["s/./X/g"], raw("é🙂\n")), (["s/./X/g"], "\xc3\xa9\xff\n"), (["y/ad/XY/"], BYTES),
    (["-n", "l"], "ab\xff\t\\cd\0\xfe\n"), (["-n", "h;z;g;N;P"], "ab\xff\ncd\xfe\n"))]
HOSTED += [case(["sed", *(raw(o) for o in a.split(" "))], t, None, {"LC_ALL": l}) for l, a, t in (
    *[("C.UTF-8", a, t) for a, t in (("s/\\(a\\)\\|\\(b\\)\\1/X/", "bb\n"), ("s/[a-Z]/x/I", "b\n"), ("-E s/[a-Z]/x/I", "b\n"), ("-n /[a-Z]/Ip", "b\n"), ("s/[A-z]/x/I", "_\n"), ("s/[Z-~]/x/I", "a\n"), ("s/[A-C]/x/I", "b\n"), ("s/I/x/I", raw("ı\n")),
        ("s/[Z-a]/x/I", "b\n"), ("s/[Z-ı]/x/I", "Z\n"), ("s/[a-z]/x/gI", "\xc4pfel\n"), ("s/I/x/I", "\xb1\n"), ("s/I/x/Ig", "\xc4\xb1\xff\n"))],
    *[("C", a, t) for a, t in (("s/[a-~]/x/I", "_\n"), ("s/[^A-z]/x/I", "_\n"), ("-E s/[^A-z]/x/I", "_\n"), ("s/[^A-z]/x/IM", "_\n"), ("s/[^Z-z]/x/I", "a\n"), ("-n /[^A-z]/Ip", "_\n"), ("-n /[A-z]/IMp", "_\n"), ("s/[^a-Z]/x/I", "a\n"), ("s/[^a-Z]/x/I", "a1\n"),
        ("-n /[^a-Z]/Ip", "ab\n"), ("-n /[^a-Z]/IMp", "ab\n"), ("-n N;/a[^a-Z]b/IMp", "a\nb\n"), ("s/[a-Z]/x/I", "b\n"), ("s/[A-z]\\|[a-~]/x/I", "_\n"), ("s/[A-za-~]/x/I", "_\n"), ("-E s/[A-za-~]/x/I", "_\n"), ("-n /[A-z]\\|[a-~]/Ip", "_\n"), ("s/[A-z]*[a-~]*/x/I", "_`\n"),
        ("s/[@-aa-Z]/x/I", "_\n"), ("s/[^a-~a-Z]/x/I", "_\n"), ("s/[[:digit:]a-ZA-z]/x/I", "_\n"), ("s/[é@-aa-Z]/x/I", "_\n"), ("s/[[.a.]-Z]/x/I", "b\n"), ("-n /[[=a=]a-Z]/IMp", "b\n"), ("s/[a-Z]/x/I", "b\xff\n"), ("s/[Z-ı]/x/I", "Z\n"), ("s/I/x/I", raw("ı\n")))],
    *[(l, a, t) for l in ("C", "C.UTF-8") for a, t in (("--posix s/\\(a\\)\\|\\(b\\)\\1/X/", "bb\n"), ("--posix s/\\(a\\)\\|\\(b\\)\\1/X/", "a|ba\n"), ("s/\\(a\\)\\(b\\|\\1\\)/X/", "aa\n"), ("-E s/(a)(b|\\1)/X/", "aa\n"))])]

WORDS = ["", "a", "b", "aa", "ab", "aab", "abc", "B", "1", "foo", "foo bar", "a b", "x=1;y=2", "a.b", "a/b", "a|b", "(a)", "[a]", "a\\b", "a\tb", "é", "été", "ÀB", "\udcff", "a\udcffb", "a&b", "a*", "12 34", "^a$", "_"]


class Gen:
    def __init__(self, seed):
        self.r = random.Random(seed)

    def lines(self, end="\n"):
        r = self.r
        body = end.join(r.choice(WORDS) for _ in range(r.randrange(7)))
        return body + (end if r.random() < 0.8 else "")

    def number(self):
        return self.r.choice(["0", "1", "2", "3", "4", "$", "10"])

    def atom(self, extended):
        r = self.r
        one = r.choice(["a", "b", "o", ".", "[ab]", "[^a]", "[a-c]", "[[:alpha:]]", "[[:digit:]b]", "\\.", "\\w", "\\W", "\\s", "\\b", "\\n", "é", "x", " ", "\\t", "[é]", "[]a]", "[^]a]", "/" if r.random() < 0.05 else "=", "\\/", "\\<", "\\>"])
        if r.random() < 0.2:
            inner = self.regex(extended, 1)
            one = f"({inner})" if extended else f"\\({inner}\\)"
        if r.random() < 0.3:
            one += r.choice(["*", "+", "?", "{2}", "{0,2}", "{,3}"] if extended else ["*", "\\+", "\\?", "\\{2\\}", "\\{0,2\\}", "\\{,3\\}"])
        return one

    def regex(self, extended, depth=3):
        r = self.r
        out = "".join(self.atom(extended) for _ in range(r.randrange(1, 4)))
        if r.random() < 0.15:
            out += ("|" if extended else "\\|") + self.atom(extended)
        if r.random() < 0.12:
            out = "^" + out
        if r.random() < 0.12:
            out += "$"
        if r.random() < 0.06:
            out += "\\1"
        if r.random() < 0.05:
            # Something wrong.
            at = r.randrange(len(out) + 1)
            out = out[:at] + r.choice(["(", ")", "\\(", "\\)", "[", "]", "{", "}", "\\{", "\\}", "*", "\\", "+", "|", "{1", "\\2", "[z-a]", "[[:x:]]", "{2,1}", "\\c", "\\d1"]) + out[at:]
        return out

    def replacement(self):
        r = self.r
        return "".join(r.choice(["x", "Y", "&", "\\1", "\\0", "\\n", "\\t", "\\U", "\\L", "\\u", "\\l", "\\E", "é", "\\&", "\\\\", " ", "-", "[", "\\x41", "\\\n", "\\q", "abc", "\\2" if r.random() < 0.3 else "z"]) for _ in range(r.randrange(5)))

    def address(self, extended):
        r = self.r
        one = lambda: self.number() if r.random() < 0.6 else f"/{self.regex(extended)}/" + r.choice(["", "", "", "I", "M", "IM"])
        kind = r.random()
        if kind < 0.45:
            return ""
        if kind < 0.7:
            out = one()
        elif kind < 0.92:
            out = one() + "," + r.choice([one(), one(), "+" + r.choice("012"), "~" + r.choice("0234")])
        else:
            out = r.choice("0123") + "~" + r.choice("0123")
        return out + r.choice(["", "", "", "!", " ", "! "])

    def command(self, extended, depth=2):
        r = self.r
        kind = r.random()
        address = self.address(extended)
        if kind < 0.42:
            flags = "".join(r.choice(["g", "p", "2", "3", "I", "M", "g", ""]) for _ in range(r.randrange(3)))
            return address + f"s/{self.regex(extended)}/{self.replacement()}/{flags}"
        if kind < 0.5:
            letters = "abcxoé1 "
            n = r.randrange(1, 4)
            pick = lambda: "".join(r.choice(letters) for _ in range(n if r.random() < 0.95 else n + 1))
            return address + f"y/{pick()}/{pick()}/"
        if kind < 0.6:
            return address + r.choice("aic") + r.choice([" text", "\\\ntext", "\\\n one\\\ntwo", " \\ttab", "\\text", " é"]) + "\n"
        if kind < 0.65 and depth:
            return address + "{" + ";".join(self.command(extended, depth - 1) for _ in range(r.randrange(4))) + r.choice(["}", "\n}", ";}"])
        if kind < 0.72:
            return address + r.choice(["r f1", "r f2", "r nope", "R f1", "R f2", "w out", "W out", "w /dev/stdout", "0r f1", "w out2", "e echo x"]) + "\n"
        if kind < 0.75:
            return address + r.choice(["bz", "tz", "b", "t"])
        if kind < 0.77:
            return "$!N;P;D"
        if kind < 0.79:
            return address + r.choice(["q", "q3", "Q", "Q4", "l 5", "l1", "l0"])
        return address + r.choice(["p", "p", "d", "h", "H", "g", "G", "x", "n", "N", "P", "=", "l", "z", "F", "p", "h", "k" if r.random() < 0.05 else "x"])

    def sed(self):
        r = self.r
        extended = r.random() < 0.4
        argv = ["sed"] + (["-E"] if extended else [])
        for option, chance in (("-n", 0.3), ("-s", 0.1), ("-z", 0.07), ("-u", 0.05), ("--posix", 0.06), ("-i", 0.1), ("-i.o", 0.04)):
            if r.random() < chance:
                argv.append(option)
        script = r.choice([";", ";", "\n"]).join(self.command(extended) for _ in range(r.randrange(1, 5)))
        if "bz" in script or "tz" in script:
            script += "\n:z" if r.random() < 0.98 else ""
        end = "\0" if "-z" in argv else "\n"
        files = {"f1": raw(self.lines(end)), "f2": raw(self.lines(end)), "f3": raw(self.lines())}
        operands = [r.choice(["f1", "f2", "f3", "-", "nope"][: 5 if r.random() < 0.2 else 3]) for _ in range(r.randrange(4))]
        if len(script) > 3 and r.random() < 0.04:
            at = r.randrange(len(script))
            script = script[:at] + script[at + 1 :]
        # An empty block ends upstream's script; `PARITY.md` lists it.
        script = re.sub(r"\{[;\n ]*\}", "{b}", script)
        # `D` with what appends a newline never ends.
        if "D" in script:
            script = r.choice(["$!N;P;D", "$!N;l;P;D", "N;N;D", "N;D", "N;s/a/x/;D", "/a/D;p", "1!D"])
        return case([*argv, raw(script), *operands], raw(self.lines(end)), files, r.choice([None, UTF8]))


    def sd_find(self):
        r = self.r
        one = lambda: r.choice(["a", "b", ".", "\\d", "\\w+", "[a-c]", "a|b", "(a)(b)?", "(?P<n>\\w)", "^", "$", "\\n", "\\b", "x*", "é", "l(\\d)", "\\s+", " "])
        out = "".join(one() for _ in range(r.randrange(1, 4)))
        if r.random() < 0.06:
            out += r.choice(["(", "[", "*", "\\", "{2,1}", "(?=a)", "\\1"])
        return out

    def sd(self):
        r = self.r
        argv = ["sd"]
        for option, chance in ((["-F"], 0.15), (["-p"], 0.25), (["-A"], 0.03), (["-n", str(r.randrange(4))], 0.2), (["--expect", str(r.randrange(4))], 0.15), (["-U", str(r.randrange(4))], 0.25)):
            if r.random() < chance and not (option[0] == "-U" and "-p" in argv and r.random() < 0.9):
                argv += option
        if r.random() < 0.4:
            argv += ["-f", "".join(r.choice("ceimswx") for _ in range(r.randrange(1, 4)))]
        into = "".join(r.choice(["x", "$1", "$0", "${1}", "$2", "$n", "${n}y", "$$", "\\n", "\\t", "\\x41", "\\u00e9", "é", " ", "-", "\\", "$", "${", "$1a", "&", "\\xzz"]) for _ in range(r.randrange(4)))
        files = {"f1": raw(self.lines()), "f2": raw(self.lines()), "f3": "a\0b\n" if r.random() < 0.3 else "a\xffb\n"}
        operands = [r.choice(["f1", "f1", "f2", "f3", "nope"][: 5 if r.random() < 0.15 else 4]) for _ in range(r.randrange(1 if "-U" in argv and r.random() < 0.9 else 0, 4))]
        return case([*argv, "--", raw(self.sd_find()), raw(into), *operands], raw(self.lines()), files)

    # awk. Loops count with variables of their own, so that every program ends; `for (k in a)` only adds
    # up, because its order is not told.

    def awk_number(self):
        return self.r.choice(["0", "1", "2", "3", "10", "0.5", "1e3", "-1", ".5", "1e300", "7", "100000", "2147483648", "1e18", "0x11", "1.", "017"])

    def awk_text(self):
        return '"' + self.r.choice(["", "a", "b", "10", "9", " 3 ", "3x", "abc", "a b", "0", "+1", "1e2", "0x10", "é", "A", "\\t", "\\\\", "\\x41", "\\101", "a,b;c", "nan", "inf", "-inf", ".", "%"]) + '"'

    def awk_re(self):
        r = self.r
        return "/" + "".join(r.choice(["a", "b", ".", "[a-c]", "[^a]", "l", "[0-9]+", "(a|b)", "^", "$", "x*", "a?", "\\.", "[[:alpha:]]", "b+", "a{2}", "é", "\\/", " "]) for _ in range(r.randrange(1, 4))) + "/"

    def awk_place(self):
        r = self.r
        return r.choice(["x", "y", "z", "x", "y", "$0", "$1", "$2", "$NF", "$(1)", "NF", "a[x]", 'a["k"]', "a[1]", "a[1,2]", "$4"])

    def awk_expr(self, depth=2):
        r = self.r
        if depth == 0 or r.random() < 0.2:
            return r.choice([self.awk_number, self.awk_text, self.awk_place, lambda: r.choice(["NR", "FNR", "NF", "length", "$0", "$1", "$2", "$3", "x", "y", "FILENAME", "RSTART", "RLENGTH", "SUBSEP"])])()
        e = lambda: self.awk_expr(depth - 1)
        kind = r.randrange(16)
        if kind < 3:
            return f"{e()} {r.choice(['+', '-', '*', '+', '-', '*', '^', '/', '%'] if r.random() < 0.6 else ['+', '-', '*'])} {e()}"
        if kind == 3:
            return f"{e()} {e()}"
        if kind == 4:
            return f"({e()} {r.choice(['<', '<=', '==', '!=', '>', '>='])} {e()})"
        if kind == 5:
            return f"({e()} {r.choice(['&&', '||'])} {e()})"
        if kind == 6:
            return f"({e()} ? {e()} : {e()})"
        if kind == 7:
            return f"{r.choice(['!', '-', '+'])}{e()}"
        if kind == 8:
            return f"({e()} {r.choice(['~', '!~'])} {r.choice([self.awk_re(), self.awk_text()])})"
        if kind == 9:
            return f"({self.awk_place()} {r.choice(['=', '+=', '-=', '*=', '/=', '%=', '^='])} {e()})"
        if kind == 10:
            return r.choice(["{}++", "{}--", "++{}", "--{}"]).format(self.awk_place())
        if kind == 11:
            return r.choice([f"({e()} in a)", f"(({e()},{e()}) in a)", self.awk_re(), "f(x)", f"f({e()})", f"g({e()}, a)", f"h({r.randrange(6)})"])
        if kind < 15:
            return self.awk_call(e)
        return f"({e()})"

    def awk_call(self, e):
        r = self.r
        return r.choice([
            lambda: f"length({e()})", lambda: f"substr({e()}, {e()})", lambda: f"substr({e()}, {e()}, {e()})", lambda: f"index({e()}, {e()})",
            lambda: f"split({e()}, a)", lambda: f"split({e()}, a, {r.choice([self.awk_re(), self.awk_text()])})", lambda: f"match({e()}, {self.awk_re()})",
            lambda: f"{r.choice(['sub', 'gsub'])}({self.awk_re()}, {r.choice([self.awk_text(), chr(34) + '[&]' + chr(34), chr(34) + chr(92) * 2 + '&' + chr(34)])})",
            lambda: f"{r.choice(['sub', 'gsub'])}({self.awk_re()}, {self.awk_text()}, {self.awk_place()})", lambda: f"{r.choice(['toupper', 'tolower', 'int', 'sqrt'])}({e()})",
            lambda: f'sprintf("{self.awk_format()}", {e()}, {e()})', lambda: "length(a)",
        ])()

    def awk_format(self):
        r = self.r
        one = lambda: "%" + r.choice(["", "", "-", "0", "+", " ", "#", "-0", "+ "]) + r.choice(["", "", "5", "12", "1"]) + r.choice(["", "", ".0", ".2", ".5", "."]) + r.choice("ddifeEgGosxXcuss")
        return r.choice(["", "<"]) + one() + r.choice(["|", " ", "%%"]) + one() + r.choice(["", ">", "\\n"])

    def awk_statement(self, depth=2):
        r = self.r
        kind = r.randrange(17 if depth else 9)
        if kind < 3:
            return "print " + ", ".join(self.awk_expr() for _ in range(r.randrange(1, 4)))
        if kind == 3:
            return f'printf "{self.awk_format()}", {self.awk_expr()}, {self.awk_expr()}'
        if kind < 7:
            return self.awk_expr()
        if kind == 7:
            return r.choice(["delete a", "delete a[x]", "print", "next", "exit", "exit 3", "nextfile", 'print x > "out"', 'print $1 >> "f3"', 'close("out")', "getline", "getline x", 'getline < "f2"', '(getline y < "f2") > 0', "print NR, NF, $0"][: 15 if r.random() < 0.5 else 3])
        if kind == 8:
            return r.choice(["OFS = \"-\"; $1 = $1", "FS = \",\"", 'ORS = "|\\n"', "CONVFMT = \"%.2g\"", "OFMT = \"%.3f\"", "$0 = \"p q r\"", "NF = 2", "$5 = 1", 'SUBSEP = ":"', 'RS = ""'])
        body = "{ " + "; ".join(self.awk_statement(depth - 1) for _ in range(r.randrange(1, 3))) + " }"
        n = f"c{depth}"
        if kind < 12:
            return f"if ({self.awk_expr()}) {body}" + (f" else {body}" if r.random() < 0.4 else "")
        if kind == 12:
            return f"for ({n} = 0; {n} < 3; {n}++) {body}"
        if kind == 13:
            return f"{n} = 0; while ({n}++ < 3) {{ if ({self.awk_expr()}) {r.choice(['break', 'continue'])}; {body} }}"
        if kind == 14:
            return f"{n} = 0; do {body} while (++{n} < 2)"
        if kind == 15:
            return "n = 0; for (k in a) n++; print n"
        return f"print length($0), {self.awk_expr()}"

    def awk(self):
        r = self.r
        items = []
        for _ in range(r.randrange(1, 4)):
            pattern = r.choice(["", "", "BEGIN", "END", "END", self.awk_re(), self.awk_expr(), "NR==2,NR==3", f"{self.awk_re()},{self.awk_re()}"])
            body = "{ " + r.choice(["; ", "\n"]).join(self.awk_statement() for _ in range(r.randrange(1, 4))) + " }"
            items.append(pattern + (" " + body if not pattern or pattern in ("BEGIN", "END") or r.random() < 0.7 else ""))
        text = "\n".join(items)
        if r.random() < 0.05:
            at = r.randrange(len(text))
            text = text[:at] + r.choice(["", ")", "(", "}", "{", '"', "/", "in", ";", "&", "\\", "getline"]) + text[at + 1 :]
        for name, body in (("f", "function f(v) { v = v 1; return v }"), ("g", "function g(v, b, i) { b[v] = i; i++; return length(b) }"), ("h", "function h(n) { return n <= 1 ? 1 : n * h(n - 1) }")):
            if name + "(" in text or r.random() < 0.1:
                text += "\n" + body
        argv = ["awk"]
        for option, chance in ((["-F", r.choice([",", ":", "\\t", "t", " ", "[0-9]", "l", "|", ""])], 0.25), (["-v", r.choice(["x=3", "y=a\\tb", "z= 4 ", "x=0x1", "NR=7", "FS=,", "bad"])], 0.2)):
            if r.random() < chance:
                argv += option
        words = lambda: "".join(r.choice(["a b c", "10 9", "l1,l2,l3", "", " lead 3.0", "abc 1e2 0x10", "é a", "-5 +5", "a:b", "aa bb\tcc"]) + r.choice(["\n", "\n", "\n", "\n\n", "\r\n"]) for _ in range(r.randrange(5))) + r.choice(["", "", "end 1"])
        files = {"f1": raw(words()), "f2": raw(words()), "f3": raw(words())}
        operands = [r.choice(["f1", "f2", "f3", "-", "x=5", "FS=:", "nope"][: 7 if r.random() < 0.3 else 3]) for _ in range(r.randrange(3))]
        return case([*argv, "--", raw(text), *operands], raw(words()), files)


def harvested(path, work):
    seen = set()
    for line in open(path):
        one = json.loads(line)
        root = one.pop("root")
        text = json.dumps(one, sort_keys=True)
        if root != "/":
            text = text.replace(json.dumps(root)[1:-1], work)
        # Scripts of 100,000 blocks and their like are in the tests themselves.
        if text not in seen and len(text) < 20_000:
            seen.add(text)
            yield json.loads(text)


# `unescape`, whose own test calls the function.
SD = [case(["sd", "--", "x", t], "x") for t in ("a\\tb\\n", "\\x41B", "\\u00e9!", "\\'\\\"\\\\n", "\\xG \\u00Z1 \\q", "trailing\\")]


def awk(program, stdin="", *options):
    return case(["awk", *options, "--", raw(program)], raw(stdin))


# Upstream's tests of functions of awk, asked as programs.
AWK = [
    # `sprintf`
    *[awk(f"BEGIN {{ printf {a} }}") for a in (
        '"%d|%5d|%-5d|%05d", -3.9, 42, 42, -42', '"%x %X %#x %o %#o", 255, 255, 255, 8, 8', '"%.3d|%+d|% d", 7, 7, 7', '"%u", -1', '"%i", "12abc"',
        '"%f %.2f %8.3f %-8.1f|", 3.14159, 2.005, 3.14159, 2.5', '"%e %E %.0e", 1234.5, 0.00012, 5', '"%g %g %g %G %#g", 100000, 1000000, 0.0001, 1e-5, 1.5',
        '"%.3g %g", 3.14159, 0', '"%s|%5s|%-5s|%.2s", "abc", "abc", "abc", "abc"', '"%c%c%c", 65, "hello", "66"', '"%*d|%-*d|%.*f", 4, 1, 3, 2, 1, 2.26',
        '"100%%"', '"%5s|", "é"', '"%s %s", "a"', '"%z", 1', '"%", 1', '"%5", 1', '"%d %d", 1e19, -1e19', '"%x", -1', '"%d %x %o", "nan", "inf", "-inf"', '"%c%c%c", 0, 256, 1114112',
        '"%.400f", 1/3', '"%1000d|", 1', '"%-1000s|", "a"', '"%99999999999d", 1', '"%*d", -5, 3', '"%.*f", -1, 2.5', '"%a", 1', '"%ld %hd %lld", 1, 2, 3', '"%5c|%-5c|", "é", 65', '"%5%|"')],
    *[awk(f'BEGIN {{ printf "%.{p}{c}", {n} }}') for c in "feg" for p in (17, 18, 19, 25, 60) for n in ("0", "1", "0.1", "1/3", "2/3", "2^-20", "0.5", "1e22", "1e23", "123456789.125", "9.999999999999999999", "2^-1074", "1.7976931348623157e308", "2^-60", "99999.99999999999", "3e-300")],
    # Numbers in messages.
    *[awk(f"BEGIN {{ {w} }}") for n in ("-1e300", "-2^100", "-0.5", "-1e-7", "-123.456", "1e300", "2^100", "1000001.5", "1e7", "123456789012345678", "-1e21", "-1.5e-10", "log(-1)", "-log(0)", "log(0)") for w in (f"NF = {n}", f"$({n}) = 1", f"print $({n})")],
    # `substr`, `sub`, `gsub`, `split`
    *[awk(f'BEGIN {{ print substr("{t}", {a}) }}') for t in ("hello", "héllo") for a in ("2, 3", "0, 3", "-1", "4, 10", "2, 2", "1.5, 2", "1e300", "-1e300, 1e301", '"nan"', "2, -1", "0.5, 1.5")],
    *[awk(f"{{ n = {f}; print n, $0 }}", t + "\n") for t in ("abc", "foo", "", "aaa bbb") for f in ('gsub(/x*/, "-")', 'gsub(/b*/, "-")', 'gsub(/o/, "[&]\\\\&")', 'sub(/o/, "0")', 'gsub(/^a/, "X")', 'gsub(/$/, "X")', 'gsub(/a|b/, "\\\\\\\\&")', 'gsub("a", "<&&>")')],
    *[awk(f'BEGIN {{ n = split("{t}", a{s}); for (i = 1; i <= n; i++) printf "<%s>", a[i]; print n }}') for t in ("  a \\t b\\n", "a::b", "", "abc", " a  b", "aXXb") for s in ("", ', ":"', ', ""', ", / +/", ', " +"', ', " "', ', "X"', ", /X/")],
    # Records
    *[awk('{ printf "<%s>", $0 } END { print NR, RT }', t, "-v", f"RS={rs}") for t in ("a\r\nb\nc\r", "a;b;", "", "\n\na\nb\n\n\nc\n", "a12b345c", "aéb", "\n") for rs in ("\\n", ";", "", "[0-9]+", "é", "ab?")],
    # Tokens
    *[awk(p) for p in ("BEGIN { a += 1 ** 2 !~ $3; print a }", "BEGIN { print 1e x, 1e+, 1.5.2 }", 'BEGIN { print "a\\tb\\n\\101\\x41\\.\\"" }', 'BEGIN { print "a\\tb\\" }', "BEGIN { print 1;;; print 2 }", "BEGIN { print /=/ ? 1 : 2 }", "BEGIN { a = 4; a /= 2; print a }",
        'BEGIN { print "a\nb" }', "BEGIN { print 1 # x\n}", "BEGIN { print 1, \\\n 2 }", "BEGIN { print @ }", "BEGIN { print 1 & 2 }", "BEGIN { print a.b }", 'BEGIN { print "\\u00e9\\u{e9}\\xzz" }', "BEGIN{print length}", "BEGIN{print length length}", "BEGIN { getline = 1 }", "BEGIN", "function f(x) {}", "BEGIN { func }", "BEGIN { print > }", "BEGIN { print(1)(2) }", "BEGIN { print (1,2) in a }", "BEGIN { print 1 > 2 ? 3 : 4 }", "BEGIN { print -1 " " -1 }", "BEGIN { print 2^3^2, -2^2, !1 + 1, 1 - -1 }")],
    # Regexes
    *[awk(f'BEGIN {{ t = "{t}"; print match(t, "{r}"), RSTART, RLENGTH }}') for t in ("ab123c", "abcd", "a\\nb", "a]{x*") for r in ("[]a]", "[^]a]", "a{2,3}", "{x", "*a", "a+?", "[[:alpha:]_]", "b|bc", "(a|ab)(c|bcd)", "x*", "[0-9]+", "a.b", "(", "[a", "a)", "+", "()", "a||b", "[z-a]", "\\\\<a", "\\\\y", "[[:x:]]", "a{,2}", "a{1", "a{2,1}", "[\\\\]]", "[a\\\\]b]", "$a", "a^")],
    # Numbers
    *[awk("{ print ($1 == $1 + 0), $1 + 0, -$1, $1 * 1 }", t + "\n") for t in ("12", "1e3", ".5", "0x1A", "12abc", "info", "", "3.5kg", "1e", "-inf", "+nan", "inf", "nan", "-nan", "+.5e-3x", "1e400", "-0", "00012", "1e+", ".", "+")],
    *[awk(f"BEGIN {{ x = {n}; print x; print x \"\" }}") for n in ("3.0", "-0.5", "1/3", "123456789.5", "1e30", "1e15", "1e16", "1e17", "2^53", "2^53+1", "2^63", "-2^63", "2^64", "0.1+0.2", "1e-5", "100000 * 100000", "-0", "log(-1)", "-log(0)", "1e6", "1234567", "0.0000001")],
    *[awk(f"BEGIN {{ printf \"%.12g\\n\", {n} }}") for n in ("sin(1)", "cos(1)", "atan2(1, 2)", "atan2(0, -1)", "exp(1)", "exp(1000)", "log(10)", "sqrt(2)", "sqrt(-1)", "int(-3.7)", 'int("3abc")', "2^0.5", "(-8)^(1/3)", "0^0", "5 % 3", "-5 % 3", "5.5 % 2")],
    *[awk(f"BEGIN {{ {p} }}") for p in ("print srand(1), srand(2), srand()", "srand(1); print rand(), rand(), rand()", "print rand()", "srand(5); x = rand(); srand(5); print x == rand()", 'srand("x"); print rand()', "srand(1e10); print rand()", "srand(-1); print rand()", "srand(0.5); print rand()")],
    *[awk('{ print toupper($0), tolower($0), length($0), index($0, "s") }', t + "\n") for t in ("straße ÀÉ", "ǆ Σς ﬁ", "abc")],
]


def panics(argv):
    """Whether upstream ends with "internal error" here, which nobody wants to have."""
    return "s/\\uD800/X/g" in argv or "--posix" in argv and ("s/b/\\uD800/" in argv or "s/b/\\UFFFFFFFF/" in argv)


def main():
    count = int(sys.argv[1])
    g = Gen(int(sys.argv[2]) if len(sys.argv) > 2 else 1)
    cases = list(harvested(*sys.argv[3:5])) if len(sys.argv) > 3 else []
    if len(sys.argv) > 3 or count == 0:
        cases += HOSTED + SED + SD + AWK
    for make in (g.sed, g.sd, g.awk):
        cases += [make() for _ in range(count)]
    for one in cases:
        if panics(one["argv"]):
            continue
        print(json.dumps(one, sort_keys=True))


main()
