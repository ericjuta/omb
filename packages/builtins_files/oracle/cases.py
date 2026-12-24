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
# In the lines below "_" in a word stands for a blank, and "&&" begins the second call.
ROOMY = [*TREE, ["dir", "p"], ["dir", "p/q"], ["dir", "p/q/r"], ["dir", "s", 0o2775], ["file", "u", ""], ["file", "long", "0123456789abcdefghijklmnopqrstuvwxyz"], ["file", "it's", "q"], ["link", "d/up", "."], ["link", "loop", "loop"]]
TIMES = "&& stat -c %n:%X.%x:%Y.%y"
CHMOD = [
    (ROOMY, "", """u=g,o=u f|a=rX d f|-v +t,g-s,u+w s|-v =755 s|-v +111 f|-v -022 f|-v 7777 f|-v 0755 s|-v 00755 s|-v 755 s|-v u=rwx,go= s|-v g= s|-v = s|-v a-s s|-v g=s s|-v u+s f|-v o+s f|-v +s f|-v u+t f|-v +t f|-v +w r|-v a+w r|-v =rw r|-v +X f|-v +X x|-v u+x+X f
        |-v u+rwx-w+s f|-v u=o f|-v g+u f|-v o-g f|-v u=gr f|-v uu+x f|-v u f|-v +r+w,-x f|-v u+ f|-v u+x,, f|-v 8 f|-v 77777 f|-v 1000000 f|-v +x- f|-v +x7 f|-v +7x f|-w f|-x x|-rwx f|-v -x x|-v -w -x x|-v -w,+x x|-v -7 x|-v -u f|-v -r f|-Rv -w p|-vR -w d|-v x -x|-v x f -w|-v -s f|-v -- -w f|-v -- -w
        |-vw f|-v f|-v||-|-v - f|644 -v f|f 644|-g f|-t d|-v -X x|-=r f|--reference=x -v f|--reference x f|--reference=lf f|--reference=dead f|--reference=x|--reference=x u+x f|--reference=x -v s|--reference=s -v f|-w --reference=x f|-v 700 lf|-v 700 ld|-v 700 dead|-h -v 700 lf|-h -v 700 dead|-h -c 700 lf|--dereference -v 700 lf
        |-Rv go-w d|-Rc go-w d|-Rv 700 ld|-RHv 700 ld|-RLv 700 ld|-RPv 700 ld|-RLv 700 d|-Rhv 700 d|-RLhv 700 d|-R --dereference -v 700 d|-R -P --dereference 1 f|-RHv --dereference 700 ld|-Rv 700 f|-Rv 000 d|-Rv 700 lf|-Rv 700 dead|-Rfv 700 dead|-Rv 700 .|-v 755 missing f|-f 755 missing f|-fv 755 missing|-c 755 missing
        |-v 755 f f|-c 644 f|-v 644 f|--silent 755 missing|-cv 755 f|-vc 644 f|-v 755 f/|-v 755 f/x|-z f|--bad f|--ref=x f|--version|--help|-h|-Hv 700 ld|-RHPv 700 ld|-RPLv 700 d|-Rv -h --dereference 700 d|-Rv --dereference -h 700 d|-v -rv f|-a+w f|-v -+x f|-v -xR d|-v ,+x f|-v x+r f|-v +- f|-v _755 f|-v 755_ f
        |-v 2755 e|-v 0 s|-v 00000 s|-v +0 s|-v =00 s|-v a=u f|-v =u f|-v a+st f|755,u+x f|-v u+x,755 f|-v +7+x f|-v 1 f -- -x|-- 755 -x|-v 700 loop|--no-preserve-root -v 700 e|-v 700 it's|-v 700 s/"""),
    (LOCKED, "", "-R 755 n|-Rv u+rwx n w|-Rv 000 w|-Rv 755 k|-Rv a-r w|-v 755 n/x|-Rf 755 n/x|-v 700 k|644 \\S|-v 600 /dev/null|-f 600 /dev/null"),
]
RMDIR = [
    (ROOMY, "", """e|-v e|p|-p p/q/r|-pv p/q/r|-pv ./p/q/r|-pv p//q/r/|-p e/|-v e/|e/.|e/..|.|..|missing|-v missing|f|f/|f/x|lf|lf/|ld|ld/|dead|dead/|-pv d/sub|-pv --ignore-fail-on-non-empty p/q/r d|--ignore-fail-on-non-empty d|-v --ignore-fail-on-non-empty d e|--ignore-fail-on-non-empty f|--ign d|-p missing/x|-p e/missing|e e
        |e p/q/r p/q p||--|-x|-p \\R/in/p/q/r|e/ -v|--parents --verbose p/q/r|-p p/q|-p e/../p/q/r|-pv ./e|-|ld/.|p/q/r/../r|-p p/q/r/.|loop|loop/|--version|--help|it's|-pv e//"""),
    (LOCKED, "", "k/in|n|n/x|k|-p w/k|--ignore-fail-on-non-empty w/k|--ignore-fail-on-non-empty w n"),
]
DD_FILES = [["file", "f", "0123456789abcdefghijklmnopqrstuvwxyz"], ["file", "g", "0123456789"], ["file", "big", "x" * 10000], ["file", "r", "ro", 0o444], ["dir", "d"], ["link", "l", "f"], ["file", "u", "", 0], ["file", "o", ""], ["file", "all", "".join(map(chr, range(256))).replace("\x1f", "")], ["file", "t", "ab\nabcdefg\nx  \n   y\n\nlast"]]
DD = [
    (DD_FILES, "Hello\nWorld, this is dd\n", """|if=f of=n|if=f of=n bs=7|if=f of=n ibs=7 obs=5|if=f of=n ibs=7 obs=5 count=2|if=big of=n|if=big of=n bs=1M|if=big of=n bs=3|if=f bs=1 skip=10 count=5|if=f skip=1 iseek=2 bs=2|if=f of=g seek=1 bs=4|if=f of=g oseek=2 bs=4 count=1|if=f of=g seek=2 bs=4 count=1 conv=notrunc|if=f of=g seek=20 bs=1 count=2
        |if=f of=g oflag=append|if=f of=g oflag=append conv=notrunc|if=f of=g count=0|if=f of=g count=0 seek=3 bs=1|if=f of=g count=0 conv=notrunc seek=30 bs=1|if=f skip=100|if=f skip=100 bs=1|if=f bs=5 count=3B|if=f bs=5 skip=3B count=2|if=f of=g seek=3B bs=5|if=f iflag=count_bytes count=3 bs=2|if=f iflag=skip_bytes skip=3 bs=2 count=2|if=f of=g oflag=seek_bytes seek=3 bs=2
        |if=missing|if=d|of=d|if=u|of=r|if=f of=n conv=nocreat|if=f of=g conv=nocreat|if=f of=g conv=excl|if=f of=n conv=excl|if=f of=missing/x|if=l of=n|if=l iflag=nofollow|of=l oflag=nofollow|if=f iflag=directory|if=d iflag=directory
        |if=f of=n conv=fsync|if=f of=n conv=fdatasync|if=f of=n oflag=sync|if=f of=n oflag=dsync,nonblock|if=f iflag=noatime,noctty|if=f iflag=nocache|if=f iflag=append|if=f iflag=nolinks|if=f iflag=binary|if=f conv=ucase|if=f conv=ucase,swab bs=5|if=f conv=swab ibs=3 obs=2|if=f conv=sync bs=10|if=f conv=sync ibs=10|if=f conv=sync,noerror bs=10 of=n|if=t conv=block cbs=4|if=t conv=block cbs=8|if=t conv=block cbs=8 bs=3
        |if=t conv=unblock cbs=4|if=t conv=unblock cbs=3 bs=7|if=t conv=block|if=t conv=unblock|if=t cbs=10|if=t conv=ascii cbs=10|if=t conv=ebcdic cbs=5|if=t conv=ibm cbs=5|if=all conv=ibm|if=all conv=ascii|if=all conv=ebcdic|if=all conv=ucase|if=all conv=lcase|if=all conv=ebcdic,lcase|if=all conv=ascii,ucase|if=f conv=block,unblock cbs=4|if=f conv=block,unblock|if=f conv=ascii,block|if=f conv=ascii,block cbs=4|if=f conv=sync,swab,ucase bs=7
        |if=f conv=ebcdic,ibm|if=f conv=lcase conv=ucase|if=f conv=|if=f conv=,|if=f conv=ucase,|if=f conv=bad|if=f iflag=|if=f oflag=fullblock|if=f oflag=count_bytes|if=f iflag=seek_bytes|if=f status=|bs=|bs=0|ibs=0|obs=0|cbs=0 if=f|count=|count=x|count=1x|count=1b if=f|count=2xk if=f|bs=1kB if=f|bs=1c if=f count=2|bs=1w if=f count=2|bs=-1|bs=99999999999999999999|bs=9223372036854775807 count=0|bs=9223372036854775806 count=0
        |bs=2305843009213693952 if=f|obs=2305843009213693952 if=f|bs=1G if=f|bs=1T if=f count=1|skip=-1|skip=9223372036854775807 bs=2 if=f|seek=9223372036854775807 bs=2 of=n if=f|count=9223372036854775807 if=f|bs=1.5|bs=0x10 if=f|count=0x5 if=f|count=2x0x3 if=f|bs=10 bs=7 if=f|if=f if=g|IF=f|=x|a=b=c|--if=f|-f|-- if=f|if=f -- of=n|if=f extra|of= if=f|if= |if=f skip=2 count=0
        |files=1|if=f ibs=4 skip=1 count=2 obs=3|if=f bs=8 ibs=2|if=f of=f conv=notrunc bs=3|if=f of=f|if=f conv=fsync|if=f of=/dev/full|if=f of=/dev/full bs=4|if=f of=/dev/full obs=7|if=f of=/dev/null seek=2|bs=3 conv=ucase|ibs=3 obs=7 conv=block cbs=8|ibs=3 obs=7 conv=unblock cbs=8|skip=1 bs=4 count=2|skip=6 bs=4|skip=7 bs=4|skip=3B bs=4 count=1|skip=24B|skip=25B|seek=1|of=n seek=2 bs=3 count=1
        |if=o skip=1|if=/dev/zero count=3 bs=5|if=/dev/zero count=2 bs=4 skip=9 of=n|if=f bs=4 skip=1bB count=1|if=f bs=4 count=1kB|if=f bs=4 count=2x3B|iflag=direct,nocache if=f|conv=sync,block cbs=4 bs=4 if=t|conv=unblock,sync cbs=4 bs=5 if=t|conv=swab,block cbs=4 if=t|if=d of=n skip=1|if=d conv=sync|bs=5 count=7 iflag=count_bytes,fullblock|if=f of=d/x bs=5 count=1|if=f of=n seek=1 obs=4 ibs=3"""),
    ([["file", "z", "\0" * 2048], ["file", "g", "0123456789"]], "", "if=z of=n conv=sparse|if=z of=n conv=sparse,notrunc bs=1024|if=z of=g conv=sparse,notrunc bs=8|if=z of=g conv=sparse bs=8 count=1 seek=2"),
]
DF = [(SIDE, "", """missing|missing/x|f/x|-t bad|-t bad .|-t a -t b -x b -x a|-z|-B 0 .|-B x .|-B 1KiBx .|-B 1Y .|--output=bad .|--output= .|--output=size, .|-i --output .|-T --output .|-P --output .|--output -i .|--output=size,size .|--output=size --output=used,size .|--total=1|-B|--help|--version|--output=file f d/a|--output=file missing f|--output=file -t xfs -t ext4 -t btrfs -t tmpfs -t overlay f
    |mem://x|--output=target,file /proc|/proc|-h /proc|-i /proc|-P /proc|-PT /proc|-B KiB /proc|-B 5 /proc|-B 1024000 /proc|-B 1536 /proc|-B MB /proc|-P -B1536 /proc|--total /proc|--total --output=pcent,target,fstype /proc|--total --output=file,size /proc|-hk /proc|-kh /proc|-H /proc|--output /proc|-x proc /proc|-l /proc|--sync /proc|-v --no-sync /proc""")]
LN = [
    (ROOMY, "", """f new|-s f new|-s missing new|missing new|f g|-f f g|-s f g|-sf f g|d new|-s d new|f e|-s f e|-s f d/a e|f g e|f g new|-t e f g|-t missing f|-t f g|-T f e|-sT f e|-sfT f e|-sn f ld|-sfn f ld|-sf f ld|-sfT f ld|-s ../f e|f|d/a|-s d/a|-s \\R/in/d/a|\\R/in/d/a|-v f new|-sv f new|-svf f g|-sr d/a e/x|-sr f e|-sr \\R/in/f d/new|-r f new|-srf d/a g|-s f f|f f|-sf f f|-f f h
        |-b f g|-sb f g|-sbf f g|--backup=numbered f g|--backup=simple -S .bak f g|--backup=none f g|--backup=bad f g|-S .old f g|-sbv f g|-L lf new|-P lf new|lf new|-L dead new|dead new|-s '' new||-s|-x f|-T f|-T f g e|-t e -T f|-s f f e|f ./f e|-f f ./f e|-s . new|-s .. e|-s d/ e|-s d/sub/ .|-s f new/|-s f missing/new|f d/|-i f g|--symbolic --force f g|--rel -s f e/new|--help|--version
        |-sr missing e/new|-sr ld/a new|-sr d/up/a new|-s it's new|-v it's g|loop new|-L loop new|-f d g|-sf d g"""),
    (ROOMY, "y\n", "-i f g|-si f g|-si f ld|-sin f ld|-i f e"),
    (ROOMY, "n\n", "-i f g|-si f g|-si f ld|-sin f ld|-si f new"),
    (LOCKED, "", "w/free k/new|-s w/free k/new|w/free n/new|-f w/free k/in|-s x w/new"),
]
MKDIR = [
    (ROOMY, "", """new|new/a|-p new/a/b|-pv new/a/b|-v new|e|-p e|-pv e|f|-p f|-p f/x|f/x|-m 700 new|-m 0 new|-m 7777 new|-m u+s new|-m a=rx new|-m go-rwx new|-m +t new|-m 8 new|-m x new|-m '' new|-pm 700 new/a|-pm 0 new/a|-m 777 new|-m o+w new|new new|new/|new//|new/.|-p new/.|-p new/./x|-p new/../x|-p e/../x|-p missing/../x|./new|lf|dead|-p dead|ld/new|-p ld/new/x||--|-x|new x/y z
        |-pv new/a/ new/b|--parents --verbose --mode=711 new/x|--mode 711 new|-Z new|--context=x new|--help|--version|it's/x|-p it's|-pv ./new//a|loop/x|-p loop"""),
    (LOCKED, "", "k/new|-p k/new|n/new|-p n/x/y|w/new|-m 000 w/new|-pv w/a/b k/x"),
]
MKTEMP = [(ROOMY, "", """tooXX|tooX|x|X|--suffix=.t aXXX.b|--suffix=a/b XXX|-t a/XXX|-p missing XXXX|-p missing -d XXXX|-d missing/XXXX|missing/XXXX|-q missing/XXXX|-qd missing/XXXX|XXX YYY|-x|--tmpdir=missing XXX|/XXX -p e|--tmpdir=e /abc/XXX|XXXa/b|--help|--version|-t /x/XXX|-u missing/XX""")]
READLINK = [(ROOMY, "", """lf|ld|dead|f|missing|d|lf ld|-n lf|-n lf ld|-z lf ld|-f lf|-f ld/a|-f dead|-f missing|-f missing/x|-e dead|-e lf|-e missing|-m missing/x/y|-m dead|-f .|-f ..|-f ld/..|-f ld/sub/../l|-v f|-v missing|-q f|-s f|-vq f|-qv f||--|-x|-f loop|-e loop|-m loop|-v loop|loop|-f lf -e|-e dead -f|lf/|-v lf/|ld/|-v ld/|-f lf/|-f f/|-m f/x|-f f/x|-fn lf|-fz lf f|--canonicalize lf|--no-newline lf|--zero lf|d/l|-f d/l
        |-f \\R/in/lf|-v '' lf|-f -v missing/x|--help|--version|-f d/up/up/a|-f it's""")]
REALPATH = [(ROOMY, "", """lf|ld|dead|f|missing|missing/x|d lf|-e dead|-e missing|-m missing/x/y|-s lf|-s ld/..|-L ld/..|-P ld/..|ld/..|-z f g|-q missing/x f|-e -q missing|.|..|/|//|./d//sub/|--relative-to=d f|--relative-to=d d/a|--relative-to=missing f|--relative-to=missing/x f|--relative-to=f g|--relative-base=d d/a f|--relative-base=. f /|--relative-to=e --relative-base=. d/a|--relative-to=/ --relative-base=. d/a|--relative-to=e --relative-base=d d/a|--relative-to=. .
        |-e --relative-to=f g||--|-x|loop|-m loop|-e loop|-s loop|f/|-e f/|-m f/x|f/x|--strip lf|--no-symlinks lf|--logical ld/..|--help|--version|d/up/up|-L d/up/up|it's|--relative-to=d ld/a|-s --relative-to=d ld/a|-e e""")]
TRUNCATE = [
    (ROOMY, "", """-s 5 long|-s +5 long|-s -5 long|-s -99 long|-s <5 long|-s <99 long|-s >5 long|-s >50 long|-s /10 long|-s %10 long|-s %36 long|-s /0 long|-s %0 long|-s 0 long f|-s 5 new|-c -s 5 new|-cs 5 long new|-s x long|-s '' long|-s 1y long|-s 1K long|-s 1KB u|-s 1KiB u|-s 1b u|-s 1k u|-s =5 long|-s _5 long|-s +_5 long|-s 5B u|-s 1kB u|-r f long|-r long new|-r missing long|-r f -s +2 long|-r f -s 2 long|-r long -s /5 f
        |-r long -s <5 f|long|-s 5|-o -s 0 long|-o long|-o -r f long|-s 99999999999999999999 long|-s 18446744073709551615 long|-s 5 d|-s 5 e/|-s 5 r|-s 5 missing/x|-s 5 dead|-s 5 lf|-s 5 r long|-s 5 long -s 6|--size=5 long|--size 5 long|--no-create --size=5 new|--reference=f long|-x long|--help|--version|-s --5 long|-s 0x10 long|-s 010 long|-s 1.5 long|-s + long|-s - long|-s % long|-s < long|-s 5 it's|-s 5 loop|-s 5 ld"""),
]
TOUCH = [
    (ROOMY, "", f"""new|new f|-c new|-c f|-h dead|-h missing|-hc missing|dead|new/|missing/x|e/|d/sub|-r d/a f {TIMES} f|-r g f {TIMES} f|-r missing f|-r dead f|-hr dead f {TIMES} f|-t 202401020304 f {TIMES} f|-t 202401020304.05 f {TIMES} f|-t 2401020304 f {TIMES} f|-t 6901020304 f {TIMES} f|-t 6801020304.59 f {TIMES} f|-t 202401020304.60 f {TIMES} f|-t 202401020304.61 f|-t 1 f|-t 202413020304 f|-t 20240102030x f
        |-t x401020304 f|-t '' f|-a -t 202401020304 g {TIMES} g|-m -t 202401020304 g {TIMES} g|-am -t 202401020304 g {TIMES} g|--time=atime -t 202401020304 g {TIMES} g|--time=access -t 202401020304 g {TIMES} g|--time=use -t 202401020304 g {TIMES} g|--time=mtime -t 202401020304 g {TIMES} g|--time=modify -t 202401020304 g {TIMES} g|--time=a -t 202401020304 g {TIMES} g|--time=bad g|--time=mtime -a -t 202401020304 g {TIMES} g|-t 202401020304 -d now f|-t 202401020304 -r g f
        |-d 2024-01-02 f {TIMES} f|-d 2024-01-02_03:04 f {TIMES} f|-d 2024-01-02_03:04:05 f {TIMES} f|-d 2024-01-02_03:04:05.678 f {TIMES} f|-d 2024-01-02T03:04:05 f {TIMES} f|-d 2024-01-02T03:04:05Z f {TIMES} f|-d 2024-01-02_03:04_+0530 f {TIMES} f|-d 2024-01-02_03:04:05_-0800 f {TIMES} f|-d 202401020304 f {TIMES} f|-d 20240102 f {TIMES} f|-d @1234567890 f {TIMES} f|-d @1234567890.5 f {TIMES} f|-d @-5 f {TIMES} f|-d @x f|-d bad f|-d '' f
        |-d Tue_Jan__2_03:04:05_2024 f {TIMES} f|-d Jan_2_2024 f {TIMES} f|-d 2_Jan_2024_10:00 f {TIMES} f|-r g -d +1_day f {TIMES} f|-r g -d -1_hour f {TIMES} f|-r g -d 2_days_ago f {TIMES} f|-r g -d tomorrow f {TIMES} f|-r g -d 10:30 f {TIMES} f|-r g -d monday f {TIMES} f|-r g -d now f {TIMES} f|-a -r g -d 2_hours_ago f {TIMES} f|-d 1969-12-31_23:59:58.5 f {TIMES} f|-d 1900-01-01 f {TIMES} f|-d 9999-12-31 f {TIMES} f|-d 10000-01-01 f|-d 2024-02-30 f
        |-d 2024-01-02_03:04:05.123456789 f {TIMES} f|-d 2024-01-02_3:4 f {TIMES} f|-d 01/02/2024 f {TIMES} f|-d 2024-01-02_03:04:05_UTC f {TIMES} f|-d 2024-01-02_10:30_EDT f {TIMES} f|||--|-x f|-f f|--help|--version|-t 202401020304 lf {TIMES} lf f|-ht 202401020304 lf {TIMES} lf f|-t 202401020304 d {TIMES} d|-t 202401020304 -- f g {TIMES} f g|-ct 202401020304 new|--no-create new|--reference=g f {TIMES} f|--date=2024-01-02 f {TIMES} f|-t 202401020304 new {TIMES} new|0102030424 f|01020304 f|-t 202401020304 r {TIMES} r|loop|it's"""),
    (LOCKED, "", f"k/new|k/in|n/x|n|-t 202401020304 n|w/k/deep|-d 2024-01-02 n/x w/free {TIMES} w/free"),
    (SPECIAL, "", f"-t 202401020304 p {TIMES} p|-t 202401020304 s {TIMES} s|-t 202401020304 u {TIMES} u"),
]
STAT = [
    (ROOMY, "", """-c %n f|-c %N f lf d dead|-c %N it's|-c %s:%F f lf dead u|-c %a:%A:%f f x d s r|-c %#a:%04a:%6a:%-6a: f|-c %n:%h f g|-c %B:%C f|-c %%|-c %% f|-c %10n|-c %10n:%-10n: f|-c %.2n: it's|-c %.1F: f|-c %+s:%_s:% s:%010s:%-10s:%'s: long|-c %.5s:%.s:%8.5s: long|-c %Y f|-c %.Y:%.3Y:%.12Y:%20.3Y:%-20.3Y:%020.3Y:%+Y f|-c %X:%y:%x f|-c %.Y d|-c %q f|-c %5 f|-c %5% f|-c %. f|-c %.5 f|-c % f|-c %# f|-c %5.3 f|-c a\\nb f|--printf a\\nb f|--printf %n\\n f d
        |--printf \\101\\x41\\e\\q\\0\\377 f|--printf %n\\ f|--printf \\x f|--printf \\\\\\a\\b\\f\\r\\t\\v\\"\\' f|--printf=%n f|--format=%n f|-L -c %F:%N lf ld|-L -c %N dead|missing|-c %n missing f|-c %n '' f||--|-z f|-c '' f/x|-c %n f/|-c %n lf/|-c %n ld/|-c %n loop|-L -c %n loop|--help|--version|-f -c %n f|-f -c %n missing|-f -|-c %F -|-L -c %F -|-c %Hd%Ld%H f|-c %Hx f|-c %99999999999999999999s f|-c %.99999999999s f|-c %u:%U:%g:%G /|-c %t:%T:%r:%Hr:%Lr:%R:%F /dev/null
        |-c %A /dev/null|-c %m /proc /proc/self/status|-c %w:%W /proc|-c %é f|-c é%5né f|-c %'#+-0_s f|-c %I5s f|-c %05n: f|-t -c %n f|-c %n -t f|-c %0a:%#x f|-c %#f:%.8f:%#.8f f|-c %s\\t f|-f missing|-f|-f %n missing|-f %z f|-f %N%n f g|-f _x f
        |-f %N:%z f lf|-f %Sp:%p:%Op:%Lp:%Mp:%Hp:%SHp:%SMp:%SLp f x d s lf|-f %Sm f|-f %Sm -t %Y-%m-%d f|-t %F_%T -f %Sm f|-f %Sm -t %n%p%R%r%S%s%T%t%U%u%V%v%W%w%X%x%Y%y%Z%z%+%% f|-f %Sm -t %-d%_d%0e%Ed%Od%EEd%--d%q%E% f|-f %m:%Fm:%.3Fm:%.0Fm:%20.3Fm:%.12Fm f|-f %a:%Dm:%Um:%Xm f|-f %HT:%LT:%T:%MT f x d lf dead|-f %Y:%SY lf ld f dead|-f %R:%SR d/up f|-f %N%T f x d lf
        |-f %10N:%-10N:%.2N:%010N: f|-f %5z:%-5z:%05z:%.5z:%8.5z:%+z:%Dz:%+Dz:%_Dz:%Oz:%#Oz:%Xz:%#Xz: long u|-f %@ f g|-f %n%t%% f|-f %l:%Sf:%f:%#Xf:%v f|-f %q f|-f %Sz f|-f %Hz f|-f %5 f|-f % f|-f %z%q%z f g|-f %99999999999z f|-f %.99999999999z f|-f %Fz f|-f %SN%N f|-f %Hm f|-n -f %N f g|-q -f %N missing f|-f %N missing f|-f %L -L f|-Lf %N:%HT lf ld dead|-lf %N f|-lr f|-F -r f|-xs f|-f|-t|-f %N -t|-lz f|-f %Sr:%Sd f|-f %Hr,%Lr:%Z /dev/null /dev/zero f|-f %Z:%5Z:%05Z /dev/null
        |-f %Sm:%Sa:%B missing|-f %N -- f|-f %N f -L|-nqf %N f|-L -f %N:%Y dead"""),
    (LOCKED, "", "-c %n:%a k n w k/in n/x w/k/deep|-f %N:%Lp n n/x|-c %N n/x"),
    (SPECIAL, "", "-c %F:%A:%f p s u q|-f %HT:%T:%Sp p s u|-c %F:%n - "),
]
DU = [
    (ROOMY, "", """-b|-b d|-ab d|-sb d|-cb d f|-b f|-b missing|-b missing f|-sb d d|-sb d d/sub|-lsb f h|-sb f h|-csb f h|-lcsb f h|-Sb d|-cSb d|-b -d 1 d|-b -d0 d|-ab -d 1 d|-b --max-depth=0x1 d|-b -d 01 d|-b -d x d|-b -d -1 d|-b -d '' d|-sab d|-s -d0 -b d|-s -d1 -b d|--inodes d|--inodes -s . d|--inodes -a d|--inodes -b d|--inodes -h d|--inodes -A -c d|-0b d|-0cb d f|-bL ld|-bD ld|-bH ld|-b ld|-bP ld|-bLP ld|-bPL ld|-bL dead|-bD dead|-bL d|-abL d|-ab -t 5 d|-ab -t -5 d|-ab -t -0 d|-ab -t 0 d
        |-ab -t x d|-ab -t 5x d|-ab -t 99Q d|-ab --threshold=1K d|-ab --exclude=a d|-ab --exclude=d/a d|-ab --exclude=*b d|-ab --exclude=[a d|-ab --exclude=sub --exclude=l d|-ab --exclude=d d|-ab -X missing d|-ab -X g d|-A d|-aA d|-aAk d|-aAm d|-aAh long d|-aA --si long d|-aA -B1 long|-aA -B 5 long|-aA -BK long|-aA -BKB long|-aA -B KiB long|-aA -B '1 long|-aA -B 0 long|-aA -B x long|-aA -B 5x long|-aA -B 99Y long|-aA -hk long|-aA -kh long|-aA -bk long|-b --files0-from=missing|-b --files0-from=d|-b --files0-from=f|-b --files0-from=u|-b --files0-from=g d
        |-b --time f|-b --time --time-style=full-iso f|-b --time --time-style=iso f|-b --time --time-style=long f|-b --time --time-style=l f|-b --time --time-style= f|-b --time --time-style=bad f|-b --time --time-style=+%Y f|-b --time --time-style=+%q f|-b --time --time-style=+ f|-b --time=atime f|-b --time=ac --time-style=+%F f|-b --time=bad f|-b --time-style=bad f|--time -ab d|-bx d|-xsb . d|-z d|-b '' f|-b --help|--version|--apparent f|-b e//|-b ./d/|-b d//sub|-ab .//d|-b loop|-bL loop|-b it's|-b -- f|-b f/|-b f/x|-b lf/"""),
    (ROOMY, "d\0f\0", "-b --files0-from=-|-sb --files0-from=-|-b -X - d|-cb --files0-from=- f"),
    (ROOMY, "d\0-\0\0f", "-sb --files0-from=-"),
    (ROOMY, "a\n\n  \nsub/*\n*b  \n", "-ab -X - d"),
    (LOCKED, "", "-b k|-ab w|-b n|-b n w/k|-ab .|-sb n/x"),
]
MORE_ENV = [
    ("du -A long", {"DU_BLOCK_SIZE": "1"}), ("du -A long", {"BLOCK_SIZE": "human-readable"}), ("du -A long", {"BLOCKSIZE": "5x"}), ("du -A long", {"POSIXLY_CORRECT": ""}), ("du -Ak long", {"DU_BLOCK_SIZE": "1"}),
    ("du -b --time f", {"TIME_STYLE": "iso"}), ("du -b --time f", {"TIME_STYLE": "posix-long-iso"}), ("du -b --time f", {"TIME_STYLE": "+%Y\n%m"}), ("du -b --time f", {"TIME_STYLE": "bad"}), ("du -b --time f", {"TZ": "America/New_York"}),
    ("df -h -t a", {"DF_BLOCK_SIZE": "0"}), ("df /proc", {"DF_BLOCK_SIZE": "1M"}), ("df -P /proc", {"DF_BLOCK_SIZE": "1M"}), ("df -P /proc", {"POSIXLY_CORRECT": "1"}), ("df /proc", {"POSIXLY_CORRECT": "1"}),
    ("stat -c %N f lf it's", {"QUOTING_STYLE": "locale"}), ("stat -c %N f it's", {"QUOTING_STYLE": "shell"}), ("stat -c %N it's", {"QUOTING_STYLE": "shell-escape-always"}), ("stat -c %N f", {"QUOTING_STYLE": "bad"}), ("stat -c %y f", {"TZ": "Asia/Kolkata"}), ("stat -f %Sm f", {"TZ": "Europe/Berlin"}), ("stat -c %y f", {"TZ": "bad"}),
    ("touch -t 202403100230 f && stat -c %Y f", {"TZ": "America/New_York"}), ("touch -t 202411030130 f && stat -c %Y f", {"TZ": "America/New_York"}), ("touch -d 2024-07-01 f && stat -c %Y f", {"TZ": "Europe/Berlin"}), ("touch -d 2024-01-02_10:30_EDT f && stat -c %Y f", {"TZ": "Europe/Berlin"}),
    ("touch 0102030499 f && stat -c %Y f", {"_POSIX2_VERSION": "199209"}), ("touch 0102030424 f", {"_POSIX2_VERSION": "199209"}),
    ("readlink -v f", {"POSIXLY_CORRECT": "1"}), ("readlink missing", {"POSIXLY_CORRECT": "1"}), ("mktemp XXX x", {"POSIXLY_CORRECT": "1"}), ("mktemp -t x/XXX", {"TMPDIR": "missing"}), ("mktemp", {"TMPDIR": "missing"}),
]
FIXED |= {"chmod": CHMOD, "rmdir": RMDIR, "dd": DD, "df": DF, "ln": LN, "mkdir": MKDIR, "mktemp": MKTEMP, "readlink": READLINK, "realpath": REALPATH, "truncate": TRUNCATE, "touch": TOUCH, "stat": STAT, "du": DU}
# What upstream's own tests of these utilities do (`#[test]` in `crates/builtins/src/<utility>.rs`).
CHMOD_TREE = [["file", "f", "", 0o664], ["dir", "d", 0o2775], ["file", "d/x", "", 0o666], ["link", "d/dl", "nope"], ["file", "g", "", 0o600]]
DU_TREE = [
    ["dir", "a"], ["dir", "a/b"], ["dir", "a/b/c"], ["dir", "d"], ["dir", "e"], ["file", "a/f1.txt", "hello"], ["holes", "a/b/big", 307200, 307195, "11111"], ["holes", "a/sparse", 5242880, 5242879, "1"],
    ["file", "a/b/x.log", "log\n"], ["file", "d/y.log", "log2\n"], ["hard", "d/hard", "a/f1.txt"], ["link", "e/linkdir", "../a"], ["link", "e/dangling", "nowhere"], ["link", "a/flink", "f1.txt"],
    ["file", "list", "d\0"], ["dir", "locked", 0], ["old", "d"], ["old", "d/y.log"],
]
STAT_TREE = [["file", "data.bin", "hello world!"], ["link", "link", "data.bin"], ["link", "broken", "missing"], ["dir", "dir"], ["file", "tool", "x", 0o755], ["fifo", "pipe"], ["file", "suid", "x", 0o4755]]
DD_TREE = [["file", "f", "0123456789abcdefghijklmnopqrstuvwxyz"], ["file", "g", "0123456789"], ["file", "k", "x" * 1000]]
TOUCHED = [["file", "f", "x"]]
UPSTREAM = {
    "chmod": [(CHMOD_TREE, "", """-v 5237 d/.|-c 5237 d/.|5237 d/.|-vf 5237 d/.|644 f|-v 0755 d|-v 00755 d|-v 0755 d && chmod -v 00755 d|-v u+x f && chmod -v u+x f|-v u+x f && chmod -c u+x f|u=g,o=u f|a=rX d f && chmod +t,g-s,u+w d|-R -v go-w d|-v 755 d/dl|-w f|-v -- a-w f|--reference=f g|--reference=nope g|--reference=f -w g
        |999 f|u+7 f|u+x, f|,u+x f|_755 f|+x|-w|u+x missing|-f u+x missing|-R -P --dereference 1 f""")],
    "rmdir": [
        ([["dir", "e"], ["dir", "n"], ["dir", "n/x"], ["dir", "a"], ["dir", "a/b"], ["dir", "a/b/c"], ["dir", "p"], ["dir", "p/q"], ["dir", "p/q/r"], ["dir", "p/s"], ["file", "f", ""], ["dir", "d"], ["link", "l", "d"]], "", """e|n|--ignore-fail-on-non-empty n|-p a//b/c/|-pv p/q/r
        |-p --ignore-fail-on-non-empty p/q/r|x f e|l|l/|e/.|x/..|e/..|--ignore-fail-on-non-empty e/.."""),
    ],
    "ln": [
        ([["dir", "dir_a"], ["dir", "dir_b"], ["link", "cur", "dir_a"], ["file", "link", "old"], ["file", "a", "payload"], ["dir", "d"], ["dir", "sub"], ["file", "target", "x"]], "", """-s ../a b|-sfh dir_b cur|a b|-s target link|-sf target link|-sv target new|-sr target sub/link|-s -t d x|-T only"""),
        ([["file", "link", "old"]], "n\n", "-si target link"),
        ([["file", "link", "old"]], "y\n", "-si target link"),
    ],
    "mkdir": [([["dir", "exists"], ["link", "link", "missing"]], "", "child|-p a/b/c|-v shown|exists created|link|-p -m 000 parent/leaf")],
    "mktemp": [([["dir", "e"]], "", "foo.XX|prefix|-q -p missing-dir foo.XXXX|-p missing-dir foo.XXXX|one.XXXX two.XXXX")],
    "readlink": [([["link", "link", "target"], ["file", "target", "x"], ["link", "l1", "a"], ["link", "l2", "b"]], "", "link|-f link|-m missing/sub|-e missing|target|-v target|-n l1 l2|-z l1|-n l1")],
    "realpath": [([["file", "target", "x"], ["link", "link", "target"], ["dir", "sub"], ["file", "sub/file", "x"]], "", "link|-m missing/sub|--relative-to sub sub/file|-z target|missing/x target|-q missing/x|-s link|''")],
    "truncate": [
        ([["file", "f", "12345678"], ["file", "big", "x" * 20], ["file", "small", "abc"], ["file", "ref", "123456"]], "", """-s 5 f|-s +3 f|-s <10 big small|-c -s 5 missing|-s 9 fresh|-r ref f|-r nope f|-s bogus f|-r ref -s 5 f|-s 10 f|-s -5 f|-s >10 f|-s /3 f|-s %3 f|-s =10 f|-s 1kB f|-s 2b f|-s =100 f|-o -r ref f|-s %0 missing|-s /0 missing"""),
    ],
    "touch": [
        ([["file", "ref", "x"], ["old", "ref"], ["file", "f", "x"]], "", f"""new.txt|-c missing.txt|-r ref new {TIMES} new|-d 2001-02-03_04:05:06 f {TIMES} f|-m -d @981173106 f {TIMES} f|-a -m --time modify -d @981173106 f {TIMES} f|--time access -d @981173106 f {TIMES} f|-h -d @0 f {TIMES} f"""),
    ],
    "du": [
        (DU_TREE, "", """--inodes a d e|--inodes a//|--inodes -s d|--inodes -s a d|--inodes -s -l a d|--inodes a a/b|-sb a|-A -a -BK a/b|-b -d1 a|-b -a -t 1K a|-b -a -t -5 a|-b -S a|-b -S -c a|-0 -c --inodes -s d|-ab --exclude=*.log a|--inodes --exclude=b a|--inodes --exclude=a/b a|--inodes --exclude=a a|--inodes -X missing a|--inodes --files0-from=list|--files0-from=list a
        |--files0-from=nope|-d x|-d -1|-as|-s -d1|-t -0|-t x|-B 5x|--block-size=0|--threshold=5Q|--time --time-style=bogus|--time=bogus|-z|-B|--all=3|--inodes -d 0x0 a|-h -k -A -s a|-k -h -A -s a|-BK -A -s a|-- -a|--inodes missing d ''|--inodes -s e/linkdir|--inodes -s -D e/linkdir|--inodes -s e/linkdir/|--inodes -L e|--inodes -s -LP e|--inodes locked|-s --he
        |--time --inodes -s d|--time --time-style=full-iso --inodes -s d"""),
        (DU_TREE, "b \n\n*.txt\n", "-ab -X - a"),
        (DU_TREE, "d\0-\0\0d", "--inodes -s --files0-from=-"),
    ],
    "stat": [
        (STAT_TREE, "", """-c %s data.bin|-c %n data.bin|-c %F link|-L -c %F link|missing|--printf %s data.bin|--printf %s\\t%n\\n data.bin|-f %N:_%z_(%m) data.bin|-Lnf %z link|-f %Xz:%#Xz data.bin
        |-f %Xz:%#Xz:%#Oz:%08.3z:%-5z:%+Dz:%Fm:%.3Fm:%Sp:%SHp:%Lp:%Hp:%HT:%T:%f:%Sf:%v:%N%SY data.bin|-f %N%SY:%Y:%Z:%T:%HT link|-L -f %HT%SY broken|-f %Z:%HT /dev/null|-F -s data.bin|-f abc%Q data.bin link|-f %HN data.bin|-l -Z data.bin|-l -s data.bin|-f %z missing data.bin|-q -f %z missing data.bin|-nf %@:%N_ data.bin link
        |-f %N%T data.bin dir tool link pipe|-f %Mp%03OA suid|-f %z_bytes data.bin|-f %Sm -t %Y data.bin|-f no_percent_here data.bin|-c %.3Y data.bin|-c %.Y data.bin"""),
    ],
    "dd": [
        (DD_TREE, "", """if=f bs=1 skip=10 count=20|if=k of=n|if=k of=n bs=300|if=f of=n count=1 bs=1|if=f iflag=skip_bytes,count_bytes skip=5 count=13 bs=4|if=f skip=5B count=13B bs=4|if=missing of=out|of=missing conv=nocreat|foo|foo=bar|-|-- x|conv=sync,|iflag=fullblock,foo|oflag=fullblock|status=loud|bs=1m|bs=0|count=-1|conv=lcase,ucase|conv=excl,nocreat|conv=ascii,ibm|bs=1Z|-x|--foo|--he|--version|--help|if=."""),
        (DD_TREE, "Hello, World! \xe9", "conv=ucase|conv=lcase"),
        (DD_TREE, "A\n ", "conv=ebcdic|conv=ascii"),
        (DD_TREE, "\x1e\x1f\x20", "conv=ebcdic|conv=ascii|conv=ibm|if=k bs=2 count=1kDB of=n|if=k bs=2 count=1wB of=n|if=k bs=2 count=1cB of=n|if=k bs=2 count=2Bx3 of=n|if=f of=g bs=1P|if=f of=g obs=1E|if=f of=g seek=9223372036854775807|if=f of=g skip=9223372036854775807"),
        (DD_TREE, "AB", "of=g conv=notrunc seek=2 bs=3|of=g seek=2 bs=3|of=g seek=3 oflag=seek_bytes|of=g conv=excl"),
        (DD_TREE, "abcdefg", "bs=4 count=2 iflag=fullblock|ibs=4 obs=3|bs=4 conv=sync|bs=3 conv=swab"),
        (DD_TREE, "ab\n", "bs=4 cbs=8 conv=sync,block"),
        (DD_TREE, "ab\nabcdefg\nxyz", "cbs=4 conv=block"),
        (DD_TREE, "AB  CD  EF    GH", "cbs=4 conv=unblock"),
        (DD_TREE, "hi", "status=none|status=noxfer|status=none,noxfer|bs=1M count=0|bs=1E count=0|count=0x0x3|seek=1"),
        (DD_TREE, "0123456789", "bs=4 skip=3"),
        # When it warns of short reads, and what an offset of bytes does.
        (DD_TREE, "some text of 23 letters", """ibs=4 skip=7B count=2|bs=4 skip=7B|bs=4 skip=3B|bs=4 skip=3B count=2|bs=4 skip=3B count=5B|bs=4 skip=3B count=0|bs=4 skip=3B seek=1 of=n|bs=4 skip=3B count=2 conv=ucase|bs=4 skip=7B conv=sync|bs=4 skip=3B count=2 iflag=fullblock|bs=4 skip=7B status=none|skip=3 status=none|skip=7B of=n
            |seek=7B of=g|seek=9B bs=4 of=g|seek=9B bs=4 of=g oflag=append|seek=7B of=g oflag=append|seek=2 bs=4 of=g conv=notrunc|seek=20B of=g conv=notrunc|seek=0x5 of=g"""),
        (DD_TREE, "", "seek=7B of=g|seek=7B of=n|seek=1 bs=7 of=n|seek=9B bs=4 of=g|skip=9 if=f status=none|skip=2 seek=7B of=g if=f"),
    ],
    "df": [([["dir", "e"]], "", """--output=size,bogus|--output -T|--bogus|--block-size=x|-B1KiBx|/nonexistent-df-operand|''|--output=target /nonexistent-df-operand /|mem://df-probe|-t no-such-fs-type|--output=target /|--total --output=target /|--total --output=source,target /proc|--output=file,target /proc /|--output=size -B KiB /proc|-k -h /proc|-h -k /proc|-B 1KB /proc|-B 1KiB /proc|-B 0x10 /proc|-B 1M /proc|-B 1000 /proc|-B 1024 /proc|-B 512 /proc""")],
}
FIXED["mv"] = [*FIXED["mv"], (SIDE, "", "d/. \\S/m|-t\\S/m --backup=numbered d/sub d/.|\\S/m dead|-T \\S/m ld|\\S/m/d e/new|d/sub/. \\S/new")]
for name, groups in UPSTREAM.items():
    FIXED[name] = [*FIXED[name], *groups]
MORE_ENV_IN = [
    *((TOUCHED, f"touch -d {date} f && stat -c %Y f", {"TZ": "Asia/Tokyo"}) for date in ("2024-01-02_03:04 2024-01-02_03:04:05 2024-01-02_03:04:05.5 2024-01-02_03:04_+0530 2024-01-02_03:04_-08 2024-01-02_03:04:05_+0530 Tue_Jan__2_03:04:05_2024 2024-01-02T03:04:05 2024-01-02T03:04 202401020304 2024-01-02_03:04+05:30 2024-01-02 @5.25 Wed_Jan_2_03:04:05_2024 2024-07-02_03:04_EDT 2024-01-02_3:4:5".split())),
    (STAT_TREE, "stat -f %Sm_%N data.bin", {"TZ": "Asia/Tokyo"}), (STAT_TREE, "stat -t %c;%+;%-d;%_H;%j;%Z;%z;%E;%q;% -f %Sm data.bin", {"TZ": "Asia/Tokyo"}), (STAT_TREE, "stat -f %Sm -t %H:%M:%S data.bin", {"TZ": "Asia/Tokyo"}), (STAT_TREE, "stat -c %x\\n%y data.bin", {"TZ": "Asia/Tokyo"}),
    *((DU_TREE, "du -s -A a", env) for env in ({"DU_BLOCK_SIZE": "1"}, {"DU_BLOCK_SIZE": "5x"}, {"DU_BLOCK_SIZE": "", "BLOCK_SIZE": "1"}, {"BLOCKSIZE": "1"}, {"POSIXLY_CORRECT": ""}, {"BLOCK_SIZE": "human-readable"})),
    (DU_TREE, "du -s -A -k a", {"DU_BLOCK_SIZE": "1"}), (DU_TREE, "du --inodes --time=mod --time-style=f -s d", {"TZ": "UTC"}), (DU_TREE, "du --time --inodes -s d", {"TIME_STYLE": "+%s"}), (DU_TREE, "du --time --inodes -s d", {"TZ": "Asia/Tokyo"}),
    ([["dir", "e"]], "touch -d 2001-02-03 date && stat -c %Y date", {"TZ": "Asia/Tokyo"}), ([["dir", "e"]], "touch -t 200102030405.06 stamp && stat -c %Y stamp", {"TZ": "Asia/Tokyo"}), ([["dir", "e"]], "mktemp foo.XXXX -d", {"POSIXLY_CORRECT": "1"}),
    *(([["dir", "e"]], "df /proc", env) for env in ({"BLOCK_SIZE": "2K"}, {"BLOCKSIZE": "1000"}, {"DF_BLOCK_SIZE": "0"})), ([["dir", "e"]], "df -k /proc", {"DF_BLOCK_SIZE": "1M"}),
]
NAMES = "f f g h lf ld dead d d d/a d/sub d/sub/b d/l e e x r missing new new d/. d/ e/ ./f d//a \\R/in/f \\S \\S/t \\S/m \\S/new \\S/l \\S/full . e/new d/new ld/ lf/ ld/a k k/in w p s q u n".split()
FLAGS = {
    "rm": "-r -r -r -f -f -d -v -i -I --interactive=never ---presume-input-tty --one-file-system -R".split(),
    "cp": """-r -r -r -a -p -d -P -L -H -f -n -i -v -v -u -b -l -s -T -x --parents --remove-destination --backup=numbered --backup=simple --update=none --update=none-fail --attributes-only --preserve=mode
        --preserve=links --preserve=all --no-preserve=mode --no-preserve=links --no-preserve=timestamps --strip-trailing-slashes --copy-contents --reflink=never --sparse=always -te -t\\S/m""".split(),
    "mv": "-f -f -n -i -v -v -u -b -T -h --backup=numbered --backup=simple --update=none --update=none-fail --strip-trailing-slashes -te -t\\S/m".split(),
}
# These go through `random_call`. Names below the scratch directory only, because some of them print or cut the whole name.
INSIDE = [n for n in NAMES if not n.startswith("\\") and n != "."]
MORE_FLAGS = {
    "chmod": "-R -R -v -v -c -f -h --dereference -H -L -P".split(),
    "rmdir": "-p -p -v --ignore-fail-on-non-empty".split(),
    "ln": "-s -s -s -f -f -i -v -v -n -T -L -P -r -b -te --backup=numbered --backup=simple -S.o".split(),
    "mkdir": "-p -p -v -m700 -m0 -mu+s -m1777 -mg-w,o= -mu=rx".split(),
    "readlink": "-f -e -m -n -z -v -q -s".split(),
    "realpath": "-e -m -s -L -P -q -z --relative-to=d --relative-to=missing --relative-to=e/new --relative-base=d --relative-base=. --relative-base=e".split(),
    "truncate": "-c -s5 -s+3 -s-2 -s<3 -s>3 -s/2 -s%3 -s0 -s1K -rf -rx -rmissing -s=4 -s%0 -sx".split(),
    "touch": "-a -m -c -h --time=atime --time=mtime".split(),
    "du": "-a -a -c -s -S -l -L -D -P -x -0 --inodes -d1 -d0 -t2 -t-4 --exclude=a --exclude=*b -A -B3 -k -h --si --time".split(),
    "stat": "-L -L -t".split(),
    "dd": "".split(),
}
WHEN = ("-t202401020304", "-t202401020304.05", "-t6912312359", "-d2024-01-02", "-d@1234567890", "-d2024-01-02 03:04:05.25", "-d2024-01-02T03:04Z", "-rg", "-rd", "-rmissing", "-dbad")
GNU_PARTS = "%n %N %F %a %A %f %h %u %x %X %y %Y %.3Y %.Y %t %T %r %R %Hr %Lr %10n %-10n: %.2n %05a %#a %#x %+u %'u %% %q %5 x \\n".split()
BSD_PARTS = "%N %Sp %p %OLp %Mp %SHp %SMp %SLp %HT %T %LT %Y %SY %u %5u %-5u: %05u %.3u %Xu %#Xu %#Ou %Dm %Fm %.2Fa %Sm %Sa %R %n %t %% %@ %l %f %Sf %v %Hr %Lr %q %SN %5N %-5N: %.2N x".split()
DD_PARTS = {
    "bs": "1 2 3 5 7 16 1k 0 x".split(), "ibs": "1 3 4 10".split(), "obs": "1 3 4 10".split(), "cbs": "1 3 8 20".split(), "count": "0 1 2 3 5B 2x2 -1".split(), "skip": "0 1 2 5 7B 100".split(), "seek": "0 1 2 5 7B 30".split(),
    "conv": "ucase lcase swab sync block unblock notrunc noerror sparse excl nocreat ascii ebcdic ibm fsync ucase,swab sync,block block,ucase unblock,swab ascii,lcase notrunc,sync".split(),
    "iflag": "fullblock count_bytes skip_bytes count_bytes,skip_bytes nofollow".split(), "oflag": "append seek_bytes append,seek_bytes nofollow".split(), "status": "none noxfer".split(),
}


def random_mode():
    if random.random() < 0.3:
        return "".join(random.choice("01234567") for _ in range(random.choice([1, 3, 3, 4, 5])))
    clause = lambda: "".join(random.sample("ugoa", random.choice([0, 1, 1, 2]))) + "".join(random.choice("+-=") + random.choice(["".join(random.sample("rwxXst", random.randrange(4))), random.choice("ugo")]) for _ in range(random.choice([1, 1, 2])))
    return ",".join(clause() for _ in range(random.choice([1, 1, 2, 3])))


def random_call(name):
    tree = [*ROOMY, *(LOCKED if random.random() < 0.3 else [])]
    flags = random.sample(MORE_FLAGS[name], min(len(MORE_FLAGS[name]), random.choice([0, 1, 1, 2, 2, 3])))
    names = [random.choice([*INSIDE, "p/q/r", "s", "long", "u", "it's", "d/up", "loop"]) for _ in range(random.choice([1, 1, 2, 2, 3]))]
    stdin, then = "", None
    if name == "dd":
        words = [f"{key}={random.choice(DD_PARTS[key])}" for key in random.sample(list(DD_PARTS), random.choice([1, 2, 3, 4, 5]))]
        if random.random() < 0.6:
            words.append("if=" + random.choice(["f", "t", "big", "all", "d", "missing", "l"]))
        if random.random() < 0.6:
            words.append("of=" + random.choice(["g", "g", "n", "l", "r", "o"]))
        tree = [e for e in DD_FILES if e[1] != "big"] + [["file", "big", "x\0y " * 40]]
        # Upstream reads what it writes, or what it cannot read, without an end.
        if "if=f" in words or "if=l" in words:
            words = [w for w in words if w != "of=l"]
        if "if=d" in words:
            words = [w for w in words if "noerror" not in w]
        if not any(w.startswith("status=") for w in words):
            words.insert(0, "status=noxfer")
        return case(name, words, tree, random.choice(["", "some text\nof a few lines\n\nEND"]))
    if name == "chmod":
        flags.append(random_mode())
    if name == "du":
        flags.insert(0, "-b" if "-A" not in flags and "--inodes" not in flags else "-c")
    if name == "stat":
        if "-t" in flags or random.random() < 0.5:
            flags = [f for f in flags if f != "-t"] + [random.choice(["-c", "--printf"]), "|".join(random.choice(GNU_PARTS) for _ in range(random.choice([1, 2, 3])))]
        else:
            flags += ["-f", "|".join(random.choice(BSD_PARTS) for _ in range(random.choice([1, 2, 3])))]
    if name == "touch":
        names = [n for n in names if n in ("f", "g", "x", "d", "d/a", "lf", "ld", "r", "long", "e")] or ["f"]
        flags.append(random.choice(WHEN))
        then = ["stat", "-c", "%n:%X.%x:%Y.%y", *names]
    if name == "truncate" and "d" in names:
        names = ["long"]
    return case(name, [*flags, *names], tree, "y\nn\ny\n" if "-i" in flags else "", None, then)


def words_of(line):
    """The words of a line and of its second call. A blank is "_", and nothing is two quotes."""
    first, _, then = line.partition("&&")
    return [["" if w == "''" else w.replace("_", " ") for w in part.split()] for part in (first, then)]


def case(name, words, tree, stdin="", env=None, then=None):
    out = {"argv": [name, *words], "tree": tree}
    if then:
        out["then"] = then
    if stdin:
        out["stdin"] = stdin
    if env:
        out["env"] = env
    return out


def fixed():
    for name, groups in FIXED.items():
        for tree, stdin, lines in groups:
            for line in lines.split("|"):
                if name in ("rm", "cp", "mv"):
                    yield case(name, line.replace("\\\\", "\\").split(), tree, stdin)
                    continue
                words, then = words_of(line)
                # The time and the rate would be in the answer.
                if name == "dd" and not any(w.startswith("status=") for w in words):
                    words.insert(0, "status=noxfer")
                yield case(name, words, tree, stdin, None, then)
    for line, env in WITH_ENV:
        name, *words = line.split()
        yield case(name, words, TREE, "", env)
    for line, env in MORE_ENV:
        words, then = words_of(line)
        yield case(words[0], words[1:], ROOMY, "", env, then)
    for tree, line, env in MORE_ENV_IN:
        words, then = words_of(line)
        yield case(words[0], words[1:], tree, "", env, then)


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


# Every letter as an option finds those that no help text has.
LETTERS = {
    "chmod": "600 f", "df": "/proc", "rmdir": "e", "du": "--inodes d", "ln": "f new", "mkdir": "new", "mktemp": "missing/XXXX", "readlink": "lf", "realpath": "lf", "stat": "-c %n f", "touch": "f", "truncate": "-s 3 f", "dd": "if=f status=noxfer",
}
LETTERS_NOT = {("df", "x"), ("mktemp", "u")}
LETTERS_TREE = [["file", "f", "0123456789"], ["dir", "d"], ["file", "d/a", "x"], ["link", "lf", "f"], ["dir", "e"]]


def letters():
    for name, rest in LETTERS.items():
        for letter in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@%":
            # These print every file system, and a name made by chance.
            if (name, letter) in LETTERS_NOT:
                continue
            yield case(name, ["-" + letter, *rest.split()], LETTERS_TREE)


def main():
    if len(sys.argv) == 1:
        cases = [*fixed(), *letters()]
    else:
        random.seed(int(sys.argv[2]))
        names = sys.argv[3:] or [*FLAGS, *MORE_FLAGS]
        cases = (random_case(name) if name in FLAGS else random_call(name) for name in random.choices(names, k=int(sys.argv[1])))
    for one in cases:
        print(json.dumps(one))


main()
