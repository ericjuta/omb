#!/usr/bin/env python3
"""Records what bash answers to arithmetic expressions, for `arith_tests.blood`.

    python3 packages/shell_base/oracle/arith.py BASH [COUNT [SEED]] > packages/shell_base/fixtures/arith.txt

BASH is a bash 5.3. A line has five fields, separated by tabs: the expression, `=VALUE` or `!MESSAGE`,
and `x`, `n` and the elements of `a` afterwards. Only the output of the program is used.
"""
import os
import random
import subprocess
import sys
import tempfile

SETUP = 'a=(3 4 5); x=6; n=0; s="1+"; r="1/0"; e="x+1"; o=010; m=" -4 "; z=; w="n+=2"'
FIXED = r"""
1+2*3|(1+2)*3|2**10|2**3**2|0x1f + 010 + 2#101 + 64#_|9223372036854775807 + 1|-7 / 2|-7 % 2|5 > 3 && 0 || 7, 9
!0 + ~0|10 - 2 - 3, 2 << 3 >> 1, 7 & 3 ^ 1 $ 8|1/(1-1) + 2|2 ** (0-1) + 3|x/=0 + 1|r|r+1|s|e*2|o|m|z|w+w|1<<64|1<<-1|1>>70
-9223372036854775808/-1|-9223372036854775808%-1|9223372036854775808|99999999999999999999|a[1]|a[ 1|a[9]|a[-1]|a[x=1]+x|a++
a[1]++|n = 0, (a[n] = ++n), n|a[n++]++ + (a[n++] += 5), n|n = = 3|x---x|x+++x|x ++ + 1|!|()|(1|1)|(1,2|1,|1,,2|1 2|x?1:2:3
1?2|1?2:|1?|0?1:n=4|1?n:x=4|(x)=1|-x=1|x=y=2|x+=n+=1|x**=2|2***2|@|#1|1#1|65#1|64#@|36#Z|16#g|16#|0#4|0xg|0x|09|1.5|1e3
"1"|1 "2"|$x|1;2|++1|--5|++(x)|(x)++|++x++|--x++|x++ ++|7++|7 ++x|7 ++ x|++x=2|x++=2|-2**2|!0**2|0 && 1/0|0 && r|0 && 08
0 && a[|0 && x=1|1 && x=1|1/0 +|1/0 08|0 && 1/0 +|x = 5, 1 +|x += x++|r += 1|r = 1|r++|-r=1|a[r]|a[a[0]-2]|a[1]]|64#zz 37#a
"""

# The expressions of upstream's own tests.
UPSTREAM = [
    '1 + 2 * 3',
    '(1+2)*3',
    '2**10',
    '2**3**2',
    '0x1f + 010 + 2#101 + 64#_',
    '9223372036854775807 + 1',
    '-7 / 2',
    '-7 % 2',
    '5 > 3 && 0 || 7, 9',
    '1 ? 2 : 3',
    '!0 + ~0',
    '10 - 2 - 3, 2 << 3 >> 1, 7 & 3 ^ 1 | 8',
    'i=5, i++ + ++i',
    'i += 3, i <<= 1',
    '0 && (j=1), j',
    '1 || (j=1), 0 ? (j=2) : j',
    ' 1 + ',
    '1/0',
    '08',
    '2 ** -1 ',
    '1 ? 2 ',
    '3=4 ',
    '1 @ 2 ',
    '64#zz 37#a ',
    ' 3425#56 ',
    ' 2# ',
    '0#4',
    '1 + 08 + 2',
    '0x',
    '4 ? : 3 + 5 ',
    '4 ? 20 : ',
    '1 ? 20 : x+=2',
    '1 ? 2, 3 : 4',
    '0 - ""',
    '1/0 + ',
    '0 && 1/0 + ',
    '0 && 08',
    'x = 5, 1 + ',
    '7++ ',
    '7 ++x ',
    '7 ++ x ',
    'x++ ++',
    'j=',
    '--x++ ',
    '--5',
    '++5',
    '1 --2',
    'x = 4, ++x + x++',
]


def random_expression(rng, depth):
    if rng.random() < 0.12:
        return " ".join(rng.choice(SOUP) for _ in range(rng.randint(1, 7)))
    if depth == 0 or rng.random() < 0.25:
        return rng.choice(ATOMS)
    kind = rng.random()
    if kind < 0.55:
        gap = rng.choice(["", "", " "])
        return random_expression(rng, depth - 1) + gap + rng.choice(BINARY) + gap + random_expression(rng, depth - 1)
    if kind < 0.7:
        return "(" + random_expression(rng, depth - 1) + ")"
    if kind < 0.8:
        return rng.choice(["-", "+", "!", "~", "- ", "++", "--"]) + random_expression(rng, depth - 1)
    if kind < 0.88:
        return "?".join(random_expression(rng, depth - 1) for _ in range(2)) + ":" + random_expression(rng, depth - 1)
    if kind < 0.95:
        return rng.choice(["x", "n", "a[n]", "a[1]", "a[x-5]", "e"]) + rng.choice(ASSIGN) + random_expression(rng, depth - 1)
    return "a[" + random_expression(rng, depth - 1) + "]"


ATOMS = ["0", "1", "2", "3", "7", "x", "n", "a", "a[1]", "a[n]", "e", "o", "m", "z", "w", "x++", "n--", "++n", "--x", "010", "0x1F",
         "2#101", "r", "s", "a[2]++", "unset", "08", "16#fG", "$x", "3#12", "9223372036854775807", "4294967296", "a[$n]", "a[$x-4]"]
BINARY = ["+", "-", "*", "/", "%", "**", "<<", ">>", "<", "<=", ">", ">=", "==", "!=", "&", "^", "|", "&&", "||", ","]
ASSIGN = ["=", "+=", "-=", "*=", "/=", "%=", "<<=", ">>=", "&=", "^=", "|="]
SOUP = ["1", "0", "x", "n", "+", "-", "++", "--", "*", "**", "/", "(", ")", "?", ":", "=", "+=", "==", "<", "<<", "!", "~", ",",
        "&&", "||", "|", "&", "a[0]", "a", "[", "]", "#", "@", "2#", "09", ".", "{", "r", '"', "<<=", "%"]


def answers(bash, expressions):
    with tempfile.NamedTemporaryFile() as f:
        f.write(b"".join(e.encode() + b"\0" for e in expressions))
        f.flush()
        script = (
            'while IFS= read -r -d "" T; do ( ' + SETUP + '; trap \'printf "\\t%s\\t%s\\t%s" "$x" "$n" "${a[*]}"\' EXIT; exec 2>&1; '
            'v=$(($T)) && printf "=%s" "$v" ); printf "\\0"; done < ' + f.name)
        out = subprocess.run([bash, "--norc", "-c", script], capture_output=True, env={"LC_ALL": "C.UTF-8"}).stdout
    return out.decode().split("\0")[:-1]


def main():
    bash = sys.argv[1]
    count = int(sys.argv[2]) if len(sys.argv) > 2 else 1200
    rng = random.Random(int(sys.argv[3]) if len(sys.argv) > 3 else 1)
    fixed = [e.replace(" $ ", " | ") for line in FIXED.strip().split("\n") for e in line.split("|")]
    expressions = list(dict.fromkeys(fixed + UPSTREAM + [random_expression(rng, 3) for _ in range(count)]))
    for expression, answer in zip(expressions, answers(bash, expressions)):
        result, state = answer.split("\t", 1)
        if not result.startswith("="):
            lines = result.strip("\n").split("\n")
            # What the shell itself says about an element belongs to its variables, not to arithmetic.
            if len(lines) != 1 or "error token" not in lines[0]:
                continue
            result = "!" + lines[0].split(": line ", 1)[1].split(": ", 1)[1]
        print(expression, result, state, sep="\t")


main()
