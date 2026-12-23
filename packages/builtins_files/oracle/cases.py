#!/usr/bin/env python3
"""Cases for the oracle: `cases.py` writes the ones of the fixtures, `cases.py COUNT SEED [NAME..]`
random ones. No case names a root, because upstream's real code runs them."""

import json
import random
import sys

TREE = [
    ["dir", "d"], ["file", "d/a", "alpha"], ["dir", "d/sub"], ["file", "d/sub/b", "beta"], ["link", "d/l", "a"],
    ["file", "f", "one\n"], ["file", "g", "two\n", 0o600], ["file", "x", "#!\n", 0o755], ["link", "lf", "f"], ["link", "ld", "d"],
    ["link", "dead", "nowhere"], ["hard", "h", "f"], ["dir", "e"], ["file", "r", "ro", 0o444],
]
LOCKED = [["dir", "k", 0o555], ["file", "k/in", "x"], ["dir", "n", 0o000], ["dir", "w"], ["dir", "w/k", 0o500], ["file", "w/k/deep", "y"], ["file", "w/free", "z"]]
SPECIAL = [["fifo", "p"], ["socket", "s"], ["dir", "q"], ["fifo", "q/p", 0o600], ["socket", "q/s"], ["file", "u", "secret", 0o000]]
SMALL = [["dir", "d"], ["file", "d/a", "alpha"], ["file", "f", "one\n"], ["file", "r", "ro", 0o444], ["file", "z", ""], ["link", "l", "f"], ["dir", "e"]]
OLDER = [["file", "f", "new\n"], ["file", "g", "old\n"], ["old", "g"], ["dir", "e"], ["file", "e/f", "there"], ["old", "e/f"], ["file", "e/g", "newer"]]
SIDE = [*TREE, ["dir", "\\S/m"], ["file", "\\S/t", "side"], ["dir", "\\S/m/d"], ["link", "\\S/l", "t"], ["dir", "\\S/full"], ["file", "\\S/full/x", "x"]]

RM = [
    (SMALL, "", """f|f z|missing|-f missing|-f|-f missing f|d|-r d|-R d e|-d e|-d d|-d f|-r .|-r ..|-r d/.|-r d/..|-r ./|-rf .|-r e/|-r d///|l|-r l/|l/|f/
        -f f/x|f/x|-f|-v f|-rv e|-dv e|-rf d missing f|-v ./f|-v d//a|-r d//|--no-preserve f|--no-preserve-roo f|--no-preserve-root f|-x f|--interactive=never r|--interactive=bad f
        |--recursive --force d|--interactive=no z|-- f|--|-rv l|-rfv missing|-d missing|-rd d|-rfd d|-r f|--one-file-system -r d|--preserve-root -r d|--preserve-root=all -r d"""),
    (SMALL, "y\n", "-i f|-i z|-i r|-i l|-I f z r l|-I f|-ri e|-ir l|-di e|-i missing|-if f|-fi f|-fi missing|-I -r d|--interactive=once -r d|--interactive=always f|--interactive f|---presume-input-tty r"),
    (SMALL, "n\n", "-i f|-i z|-i r|-i l|-I f z r l|-I f|-ri e|-ri d|-di e|-I -r d|---presume-input-tty r|---presume-input-tty f|---presume-input-tty -f r"),
    (SMALL, "y\ny\ny\ny\n", "-ri d|-ri d f|-i f z|-rI d|-riv d|-rif d|-rfi d"),
    (SMALL, "y\nn\ny\n", "-ri d|-i f z r|-rI d"),
    (SMALL, "Yes\nnot\n\nyo\n", "-i f z r l|-i f/"),
    (TREE, "", "-r d|-rv ld|-r ld/|h|-r d e f g|-rf d missing|dead|lf|-r dead"),
    (LOCKED, "", "-r k|-rf k|-r n|-rf n|-d n|-r w|-rf w|k/in|-f k/in|-r w/k|-d k|-d w"),
    (LOCKED, "y\n" * 9, "---presume-input-tty -r k|---presume-input-tty -r n|-ri k|-ri n|-di n|-ri w/k"),
    (SPECIAL, "", "p s|-r q|-v p|u|-f u"),
    (SPECIAL, "n\n", "-i p|-i s|---presume-input-tty u"),
]
CP = [
    (TREE, "", """f new|f g|f e|f e/new|f missing/new|f new/|f g/|missing new|missing e|d new|-r d new|-r d e|-r d/. e|-r d/ e|-r ld new|-r ld/ new|-rL d new|-rH ld new|-rP ld new
        |f g e|f g new|f g h|d f e|-r d f e|-r d f missing e|f f e|f ./f e|d/a f|d/a e d/a|f f|f ./f|f h|f lf|lf f|lf new|-P lf new|-d lf new|-a lf new|-L lf new|dead new|-P dead new|f dead
        |--remove-destination f dead|-f f dead|f r|-f f r|--remove-destination f r|-n f g|-n f new|--update=none f g|--update=none-fail f g|--update=none-fail f new|-u f g|--update=all f g
        |-l f new|-l f g|-lf f g|-l lf new|-lP lf new|-s f new|-s f g|-sf f g|-s f e|-s \\R/in/f e|-s d/a new|-s d/a e/x|-l d new|-rl d new|-rs d new|-rs \\R/in/d new|-l f h|-lf f h
        |-v f new|-v f g|-v f g e|-v --remove-destination f g|-p f new|-p g new|-p x new|x new|-a x new|--preserve=mode x new|--no-preserve=mode x new|-p --no-preserve=mode x new|--no-preserve=mode -p x new
        |--preserve=timestamps f new|--preserve=ownership g new|--preserve=bad f new|--preserve=mode,timestamps x new|--preserve=context f new|--preserve=all x new|--preserve x new|--preserve=links f h e|-d f h e|-a f h lf e|f h e
        |-a d new|-pr d new|-r --preserve=links . new|-r . e|-r . missing/x|-r d d|-r d d/new|-r d d/sub|-r d ld|-r d ld/new|-T f e|-T f g|-rT d e|-rT d new|-T f g e|-t e f g|-t missing f|-t f g|-t e|-rt e d f
        |--parents d/sub/b e|--parents -v d/sub/b e|--parents d/sub/b new|--parents -r d/sub e|--parents -rv d/sub e|--parents f e|-p --parents d/sub/b e
        |-b f g|-b f new|-b f e|--backup=numbered f g|--backup=simple f g|--backup=none f g|--backup=t f g|--backup=bad f g|--backup=n f g|-S .bak f g|--suffix=.bak -b f g|-S a/b f g|-bv f g|-b f f|-bf f f|-b f lf|-b lf f|-bn f g|-b --update=none f g
        |--attributes-only x g|--attributes-only x new|--attributes-only -p x g|--attributes-only lf new|--attributes-only -P lf new|--strip-trailing-slashes f/ e|--strip-trailing-slashes -r ld/ e|f/ e|--copy-contents f new
        |-r d f|-r d r|-r e new|-rv d new|-rv d e|-rn d e|--reflink=never f new|--reflink=auto f new|--reflink=bad f new|--reflink=always --sparse=always f new|--sparse=always f new|--sparse=never f new|--sparse=bad f new|--reflink=never --sparse=auto x new
        |-Z f new|--context f new|--context=c f new|--debug -n f g|--debug --update=none f g|-x -r d new||f|-r|-R d new|-c f new|--par d/a e|--pre=mode x new|-ab f g|-fi f g|-lr d new|-rd ld new|-rdL ld new|-rLd ld new|-aL ld new|-aH ld new|-HR ld new|g f|-c g f|\\R/in/d/a new
        |lf lf|lf ld|ld new|-r ld ld|-P lf dead|-P lf g|--remove-destination -P lf g|-P lf lf|--remove-destination lf f|--remove-destination f lf|--remove-destination f h|--remove-destination f f|-f f f|-f f h|-dR d e|-rf d f"""),
    (TREE, "y\n", "-i f g|-i f new|-i f r|-if f r|-i --remove-destination f r|-iv f g|-iu f g|-bi f g|-i f g e"),
    (TREE, "n\n", "-i f g|-i f new|-i f r|-if f r|-i --remove-destination f r|-iv f g|-iu f g|-ri d e|-in f g|-ni f g"),
    (OLDER, "", "-u f g|-u g f|-u f g e|-uv f g e|--update f g|--update=older g f|-ur e new|--update=none f g e|-ub f g"),
    (OLDER, "n\n", "-ui f g|-ui g f"),
    (LOCKED, "", "k/in new|k/in k/new|w/free k|-r w new|-a w new|-r k new|-a k new|-r n new|-a n new|-rp w new|w/free n/x|-r w/k n"),
    (SPECIAL, "", "-r p new|-r s new|-r q new|-a q new|-a p new|-r --copy-contents u new|u new|-f u new|-l p new|-s p new|f u"),
    (SPECIAL, "y\n", "-ri p s|-ri s p"),
    (SMALL, "", "l e|-r . .|-r ./ e|-r d f e|z f|f z|d/a d|d/a ."),
    ([["holes", "big", 3000000, 1000000, "data"], ["holes", "none", 3000000, 0, ""], ["file", "zeros", "\0" * 9000]], "", "big new|none new|--sparse=always big new|--sparse=never big new|--sparse=always zeros new|-a big new|--sparse=always none new"),
    (SIDE, "", "f \\S|-a d \\S/new|-a d f h \\S|-r \\S/m .|-r d \\S/m|-x -r d \\S/m|-l f \\S/new|-lr d \\S/new|-s \\R/in/f \\S/new|--reflink=always f \\S/new|-a lf \\S|\\S/t f|f \\S/l"),
]
MV = [
    (TREE, "", """f new|f g|f e|f e/|f new/|f missing/new|missing new|missing e|missing/ new|d new|d e|d d/new|d d|d d/sub|d f|f d|f f|f ./f|f h|h f|lf f|f lf|lf new|lf lf|ld e|ld d|ld/ new|d ld|dead new|f dead|f ld|-h f ld|-h f ld/|-h d ld
        |f g e|f g new|f g h|f missing g e|f d/a e|d/a \\R/in/d/a e|-n f g|-n f new|-f f r|f r|--update=none f g|--update=none-fail f g|--update=none-fail f g e|-u f g|--update=all f g|-T f e|-T d e|-T d f|-T e d|-T f g e|-T d new|-T f new/
        |-t e f g|-t missing f|-t f g|-t e|-t e -T f|f||-v f new|-v f g|-v f g e|-v d e|-b f g|-b f new|-bv f g|-b d e|--backup=numbered f g|--backup=numbered f d/a e|--backup=none f g|--backup=bad f g|-S .bak f g|-S .bak -bv f g|-b f g~
        |-bn f g|-b --update=none f g|-b --update=none-fail f g|--strip-trailing-slashes f/ new|--strip-trailing-slashes ld/ new|f/ new|. e|. new|.. e|d/. e|d/.. e|e d|--debug -n f g|--debug --update=none f g|--debug f new|-Z f new|--context f new
        |d/sub .|d/a .|d/sub/b d/a .|-T e d/sub|e d/sub/|e/ new/|d/ e/|./f e//|-fn f g|-nf f g|-if f g|-x f|--tar=e f"""),
    ([*TREE, ["dir", "e/d"], ["file", "e/f", "there"]], "", "d e|f e|-n f e|-v f e|-b f e|-b d e|-T d e|-f f e|--backup=numbered f e"),
    ([*TREE, ["dir", "e/d"], ["file", "e/d/x", ""]], "", "d e|-f d e|-b d e|-v d e|d f e|-T d e/d"),
    ([["file", "a", "a"], ["file", "a~", "b"], ["file", "a.~1~", "c"], ["file", "b", "d"]], "", "-b a~ a|--backup=simple a~ a|-b b a|--backup=existing b a|--backup=numbered b a|--backup=nil b a|--backup=never b a|-S x --backup=simple b a"),
    (TREE, "y\n", "-i f g|-i f new|-i f r|-iv f g|-i f g e|-bi f g|-i d f|-i d e"),
    (TREE, "n\n", "-i f g|-i f new|-i f r|-iv f g|-i d f|-fi f g|-ni f g|-iT f g"),
    ([*TREE, ["file", "e/f", "there"]], "n\n", "-i f e|-i f g e|-it e f"),
    (OLDER, "", "-u f g|-u g f|-u f g e|-uv f g e|--update=older g f|-ub f g|--update=none f g e|-un f g"),
    (LOCKED, "", "k/in new|w/free k|k new|n new|w/k new|w/free n/x|w/free w/k|-f w/free k|w/free k/in"),
    (SPECIAL, "", "p new|s new|p s|u new|q new"),
    (SIDE, "", """f \\S|f \\S/new|f \\S/t|d \\S|d \\S/new|-v d \\S|-v d \\S/new|-T d \\S/m|-T d \\S/full|d \\S/m|f h \\S|f \\S/l|lf \\S|dead \\S|ld \\S|x r g \\S|-b f \\S/t|-bv f \\S/t|-n f \\S/t|-v f g \\S
        |\\S/t .|\\S/m .|\\S/m d|\\S/l f|e \\S|-T e \\S/m|d f \\S/m|d \\S/t|\\S/full e|r \\S/t"""),
    ([*LOCKED, ["dir", "\\S/m"]], "", "k \\S/m|w \\S/m|n \\S/m|k/in \\S/m|w/k \\S/m"),
    ([*SPECIAL, ["dir", "\\S/m"], ["dir", "v"], ["file", "v/u", "", 0o000], ["file", "v/z", "ok"]], "", "p \\S/m|s \\S/m|v \\S/m|-v v \\S/new|q \\S/m|-v q \\S/m|u \\S/m|q p \\S/m"),
]
FIXED = {"rm": RM, "cp": CP, "mv": MV}
WITH_ENV = [
    ("mv -b f g", {"VERSION_CONTROL": "simple", "SIMPLE_BACKUP_SUFFIX": ".old"}), ("mv --backup f g", {"VERSION_CONTROL": "numbered"}), ("mv -b f g", {"VERSION_CONTROL": "bad"}),
    ("cp -b f g", {"VERSION_CONTROL": "simple", "SIMPLE_BACKUP_SUFFIX": ".old"}), ("cp --backup f g", {"VERSION_CONTROL": "t"}), ("cp -b f g", {"VERSION_CONTROL": "bad"}),
    ("cp --backup=numbered f g", {"VERSION_CONTROL": "simple"}), ("cp f dead", {"POSIXLY_CORRECT": "1"}), ("cp -S x f g", {"SIMPLE_BACKUP_SUFFIX": "y"}),
]
NAMES = "f f g h lf ld dead d d d/a d/sub d/sub/b d/l e e x r missing new new d/. d/ e/ ./f d//a \\R/in/f \\S \\S/t \\S/m \\S/new \\S/l \\S/full . e/new d/new ld/ lf/ ld/a k k/in w p s q u n".split()
FLAGS = {
    "rm": "-r -r -r -f -f -d -v -i -I --interactive=never ---presume-input-tty --one-file-system -R".split(),
    "cp": """-r -r -r -a -p -d -P -L -H -f -n -i -v -v -u -b -l -s -T -x --parents --remove-destination --backup=numbered --backup=simple --update=none --update=none-fail --attributes-only --preserve=mode
        --preserve=links --preserve=all --no-preserve=mode --no-preserve=links --no-preserve=timestamps --strip-trailing-slashes --copy-contents --reflink=never --sparse=always -te -t\\S/m""".split(),
    "mv": "-f -f -n -i -v -v -u -b -T -h --backup=numbered --backup=simple --update=none --update=none-fail --strip-trailing-slashes -te -t\\S/m".split(),
}


def case(name, words, tree, stdin="", env=None):
    out = {"argv": [name, *words], "tree": tree}
    if stdin:
        out["stdin"] = stdin
    if env:
        out["env"] = env
    return out


def fixed():
    for name, groups in FIXED.items():
        for tree, stdin, lines in groups:
            for line in lines.split("|"):
                yield case(name, line.replace("\\\\", "\\").split(), tree, stdin)
    for line, env in WITH_ENV:
        name, *words = line.split()
        yield case(name, words, TREE, "", env)


def random_case(name):
    tree = [*SIDE, *random.sample([["old", n] for n in ("f", "g", "x", "d/a", "r", "\\S/t")], random.randrange(3))]
    if random.random() < 0.3:
        tree += LOCKED
    if random.random() < 0.3:
        tree += [e for e in SPECIAL if e[0] != "file" or name != "x"]
    flags = random.sample(FLAGS[name], random.choice([0, 1, 1, 2, 2, 3, 4]))
    names = [random.choice(NAMES) for _ in range(random.choice([1, 2, 2, 2, 2, 2, 3, 4]))]
    # A copy of a pipe's contents would wait for a writer.
    if name == "cp" and any(n in ("p", "s", "q", ".") for n in names):
        if "--copy-contents" in flags or not {"-r", "-a", "-l", "-s"} & set(flags) or "p" in names[-1:] or "new" not in names[-1:]:
            names = ["f", "new"]
    # The name of that directory would be in the answer.
    names = [n if n != "\\S" or i == len(names) - 1 else "\\S/m" for i, n in enumerate(names)]
    if "--parents" in flags:
        # The directories above the scratch directory would be in the answer.
        names = [n.replace("\\R/in/f", "f").replace("\\S/", "d/") for n in names]
    if name != "rm" and "p" in names[-1:]:
        names[-1] = "g"
    return case(name, [*flags, *names], tree, random.choice(["", "y\n" * 40, "n\n" * 40, "y\ny\nn\ny\nn\ny\nn\n"]))


def main():
    if len(sys.argv) == 1:
        cases = fixed()
    else:
        random.seed(int(sys.argv[2]))
        names = sys.argv[3:] or list(FLAGS)
        cases = (random_case(random.choice(names)) for _ in range(int(sys.argv[1])))
    for one in cases:
        print(json.dumps(one))


main()
