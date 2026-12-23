"""Writes ../fixtures/programs.jsonl: programs, inputs and what upstream's jaq makes of them.

    python3 generate.py path/to/jaq-oracle > ../fixtures/programs.jsonl
"""
import json, random, select, subprocess, sys

R = random.Random(20261223)
pick = R.choice

NUMBERS = ["0", "1", "2", "-1", "3", "0.5", "-0.0", "1e3", "100000000000000000000", "1.10", "1e1000", "-2.5", "9007199254740993", "10", "nan", "infinite"]
STRINGS = ['""', '"a"', '"b"', '"abc"', '"a,b, c"', '"x\\ny"', '"é😀"', '"1"', '"1.50"', '"0x1"', '" pad "', '"aXbxc"', '"\\u0000"', '"2015-03-05T23:51:47Z"', '"[1,{\\"a\\":2}]"', '"YWJj"', '"%41b"']
KEYS = ["a", "b", "c", "d"]


def value(d=3):
    k = R.random()
    if d == 0 or k < 0.45:
        return pick(["null", "true", "false"] + [n for n in NUMBERS if n not in ("nan", "infinite")] + STRINGS)
    if k < 0.75:
        return "[" + ",".join(value(d - 1) for _ in range(R.randrange(5))) + "]"
    return "{" + ",".join(f'"{pick(KEYS)}":{value(d - 1)}' for _ in range(R.randrange(4))) + "}"


INPUTS = ['{"a":1,"b":[1,2,3],"c":{"d":null,"a":"x"}}', '[3,1,2]', '[{"a":1,"b":2},{"a":3,"b":1},{"a":1,"b":0}]', "null", '[[1,2],[3,[4]],[]]', '["a","b","a"]', '{"a":[{"b":1},{"b":[2]}],"b":{"c":3}}', "5", '"abc"']
NULLARY = """length utf8bytelength not keys keys_unsorted values add any all flatten floor sqrt tostring tonumber type infinite nan isinfinite isnan
isnormal sort unique min max reverse explode implode ltrim rtrim trim ascii_downcase ascii_upcase to_entries from_entries tojson fromjson todate
fromdate gmtime mktime transpose first last paths tostream arrays objects iterables booleans numbers normals finites strings nulls scalars abs
toboolean isvalid recurse env halt input inputs combinations ascii @text @json @csv @tsv @html @uri @urid @sh @base64 @base64d @base32 @nope
error empty true false null have_decnum isfinite tostring debug""".split()
UNARY_F = "map map_values select sort_by group_by unique_by min_by max_by path del paths with_entries recurse first last add any all isempty walk pick error to_entries repeat20 limit3 skip1 until10 try_".split()
UNARY_V = "has contains inside in index rindex indices startswith endswith split join ltrimstr rtrimstr trimstr flatten range nth getpath delpaths bsearch test match capture scan splits strftime strptime tojson format error implode truncate_stream halt_error combinations IN".split()
MATH = """acos acosh asin asinh atan atanh cbrt ceil cos cosh erf erfc exp exp10 exp2 expm1 fabs floor gamma j0 j1 lgamma log log10 log1p log2 logb
nearbyint rint round significand sin sinh sqrt tan tanh tgamma trunc y0 y1 frexp modf lgamma_r""".split()
MATH2 = "atan2 copysign drem fdim fmax fmin fmod hypot jn ldexp nextafter nexttoward pow remainder scalb scalbln yn".split()


class Scope:
    """Names in scope: variables, filters without and with a parameter, and labels."""
    def __init__(s, v=(), f=(), g=(), l=()): s.v, s.f, s.g, s.l = tuple(v), tuple(f), tuple(g), tuple(l)
    def plus(s, v=(), f=(), g=(), l=()): return Scope(s.v + tuple(v), s.f + tuple(f), s.g + tuple(g), s.l + tuple(l))


def pattern(s, d=2):
    k = R.random()
    if d == 0 or k < 0.4:
        v = pick(["$x", "$y", "$z"])
        return v, [v]
    if k < 0.7:
        parts = [pattern(s, d - 1) for _ in range(R.randrange(1, 3))]
        return "[" + ",".join(p for p, _ in parts) + "]", sum((v for _, v in parts), [])
    out, names = [], []
    for _ in range(R.randrange(1, 3)):
        c = R.random()
        if c < 0.3:
            v = pick(["$a", "$b"])
            out.append(v); names.append(v)
        else:
            p, v = pattern(s, d - 1)
            key = pick(["a", "b", '"c"', '("a","b")', "$a"])
            if key == "$a": names.append("$a")
            out.append(f"{key}:{p}"); names += v
    return "{" + ",".join(out) + "}", names


def path(s, d):
    """A term that mostly is a path expression."""
    k = R.random()
    if d <= 0: return pick([".", ".a", ".[0]", ".b", ".[]?", ".[]", "..", ".a.b", ".[1:]", ".[-1]"])
    if k < 0.35:
        base = path(s, d - 1)
        if not base.endswith(("]", "?", "a", "b", "..")) or " " in base or base == "..": base = f"({base})"
        return base + pick([".a", ".b", "[0]", "[]", "[]?", "[1:]", "[:-1]", "[-1]", ".a?", "[1,0]", f"[{expr(s, d - 1)}]", f"[{expr(s, d - 1)}]?", f"[{expr(s, d - 2)}:{expr(s, d - 2)}]", ".[\"b\"]"])
    if k < 0.45: return f"({path(s, d - 1)} | {path(s, d - 1)})"
    if k < 0.52: return f"({path(s, d - 1)}, {path(s, d - 1)})"
    if k < 0.57: return f"({path(s, d - 1)} // {path(s, d - 1)})"
    if k < 0.62: return f"(if {expr(s, d - 1)} then {path(s, d - 1)} else {path(s, d - 1)} end)"
    if k < 0.66: return f"first({path(s, d - 1)})"
    if k < 0.69: return f"last({path(s, d - 1)})"
    if k < 0.72: return f"limit({pick(['0', '1', '2', '-1'])}; {path(s, d - 1)})"
    if k < 0.74: return f"skip({pick(['0', '1', '2', '-1'])}; {path(s, d - 1)})"
    if k < 0.78: return f"({path(s, d - 1)} | select({expr(s, d - 1)}))"
    if k < 0.80: return f"recurse({pick(['.[]?', '.a?', 'empty'])})"
    if k < 0.83: return f"(try {path(s, d - 1)} catch {expr(s, d - 2)})"
    if k < 0.86: return f"getpath({pick(['[]', '[\"a\"]', '[\"b\",0]', '[0]'])})"
    if k < 0.89:
        p, names = pattern(s, 1)
        return f"({expr(s, d - 1)} as {p} | {path(s.plus(v=names), d - 1)})"
    if k < 0.92: return f"(reduce {pick(['(0,1)', '.[]?', 'range(2)'])} as $x (.; {path(s.plus(v=['$x']), d - 1)}))"
    if k < 0.94: return f"(foreach (0,1) as $x (.; {path(s.plus(v=['$x']), d - 1)}))"
    if k < 0.96: return f"(label $l | {path(s.plus(l=['l']), d - 1)})"
    if s.f and k < 0.98: return pick(s.f)
    return pick(["empty", "error", ".", "to_entries", "1", "$__loc__", "input"])


def expr(s, d):
    k = R.random()
    if d <= 0:
        if s.v and k < 0.3: return pick(s.v)
        if s.f and k < 0.4: return pick(s.f)
        return pick([".", ".a", ".[]?", ".b"] + NUMBERS + STRINGS + ["null", "true", "false", "[]", "{}", "empty", "length", "tostring"])
    if k < 0.14: return path(s, d)
    if k < 0.24: return f"({expr(s, d - 1)} {pick(['+', '-', '*', '/', '%', '==', '!=', '<', '<=', '>', '>='])} {expr(s, d - 1)})"
    if k < 0.32: return f"({expr(s, d - 1)} | {expr(s, d - 1)})"
    if k < 0.36: return f"({expr(s, d - 1)}, {expr(s, d - 1)})"
    if k < 0.39: return f"({expr(s, d - 1)} {pick(['and', 'or', '//'])} {expr(s, d - 1)})"
    if k < 0.44: return f"[{expr(s, d - 1)}]"
    if k < 0.49:
        fields = [pick(["a", '"b"', "(" + expr(s, d - 2) + ")", '"k\\(1)"', "@base64 \"x\""]) + ":" + "(" + expr(s, d - 1) + ")" for _ in range(R.randrange(1, 3))]
        if R.random() < 0.3: fields.append(pick(["a", '"c"', "$__loc__"] + list(s.v)))
        return "{" + ", ".join(fields) + "}"
    if k < 0.55: return f"({path(s, d - 1)} {pick(['=', '|=', '+=', '-=', '*=', '/=', '%=', '//='])} {expr(s, d - 1)})"
    if k < 0.61: return pick(NULLARY)
    if k < 0.68: return unary_f(s, d)
    if k < 0.73: return f"{pick(UNARY_V)}({expr(s, d - 1)})"
    if k < 0.76: return f"(if {expr(s, d - 1)} then {expr(s, d - 1)}" + pick(["", f" elif {expr(s, d - 2)} then {expr(s, d - 2)}", ""]) + pick(["", f" else {expr(s, d - 1)}"]) + " end)"
    if k < 0.80: return f"(try {expr(s, d - 1)}" + pick(["", f" catch {expr(s, d - 1)}"]) + ")"
    if k < 0.82: return f"({expr(s, d - 1)})?"
    if k < 0.86:
        p, names = pattern(s)
        if R.random() < 0.25:
            q, more = pattern(s)
            return f"({expr(s, d - 1)} as {p} ?// {q} | {expr(s.plus(v=names + more), d - 1)})"
        return f"({expr(s, d - 1)} as {p} | {expr(s.plus(v=names), d - 1)})"
    if k < 0.89:
        p, names = pattern(s, 1)
        t = s.plus(v=names)
        return f"(reduce {expr(s, d - 1)} as {p} ({expr(s, d - 2)}; {expr(t, d - 1)}))"
    if k < 0.92:
        p, names = pattern(s, 1)
        t = s.plus(v=names)
        return f"[limit(20; foreach {expr(s, d - 1)} as {p} ({expr(s, d - 2)}; {expr(t, d - 1)}" + pick(["", f"; {expr(t, d - 1)}"]) + "))]"
    if k < 0.935: return f"(label $l | {expr(s.plus(l=['l']), d - 1)})"
    if k < 0.945 and s.l: return "break $l"
    if k < 0.96: return f"\"x\\({expr(s, d - 1)})y\"" if R.random() < 0.6 else f"@{pick(['json', 'sh', 'csv', 'html', 'uri', 'base64', 'text'])} \"x\\({expr(s, d - 1)})y\""
    if k < 0.975: return f"def f: {expr(s, d - 1)}; {expr(s.plus(f=['f']), d - 1)}"
    if k < 0.985: return f"def g(h): {expr(s.plus(f=['h']), d - 1)}; {expr(s.plus(g=['g']), d - 1)}"
    if k < 0.99: return f"def k($p; q): {expr(s.plus(v=['$p'], f=['p', 'q']), d - 1)}; k({expr(s, d - 1)}; {expr(s, d - 1)})"
    if s.g: return f"{pick(s.g)}({expr(s, d - 1)})"
    return f"-({expr(s, d - 1)})"


def unary_f(s, d):
    f, e = pick(UNARY_F), expr(s, d - 1)
    if f in ("path", "del", "pick", "paths"): e = path(s, d - 1)
    special = {"repeat20": f"[limit(20; repeat({e}))]", "limit3": f"[limit(3; {e})]", "skip1": f"[skip(1; {e})]",
               "until10": f"[limit(5; .[]? | while(. != null and (tojson | length) < 40; [., 1]))]", "try_": f"try ({e}) catch .", "recurse": f"[limit(20; recurse({e}))]",
               "any": f"any({pick(['', '.[]?; '])}{e})", "all": f"all({pick(['', '.[]?; '])}{e})"}
    return special.get(f, f"{f}({e})")


def fixed():
    values = ["null", "true", "0", "-1", "2.5", "1e1000", "100000000000000000000000", '""', '"abc"', '"é,b"', "[]", "[1,[2]]", '["b","a",null]', "{}", '{"a":1,"b":[2]}', '[["a",1],["b",2]]', '[{"key":"x","value":1}]', "[2024,1,10,12,30,45.5,6,40]", "1425599621.678", '"10:20 5 Mar 2015"']
    for f in sorted(set(NULLARY)):
        if f in ("env", "debug", "halt"): continue
        for v in values: yield f, v
    for f in sorted(set(UNARY_V)):
        for a in ["null", "1", "-1", '"a"', '"b,"', "[1]", '["a"]', '[["a"]]', "{}"]:
            for v in R.sample(values, 5): yield f"{f}({a})", v
    for f in MATH:
        for x in ["0", "-0.0", "1", "-1", "0.3", "-0.7", "1.5", "2.4", "3.7", "-4.2", "7.9", "11.5", "35", "171.3", "-171.5", "1e-10", "1e10", "1e22", "1e300", "1e-310", "123456.789", "-20.25", "infinite", "-infinite", "nan"]:
            yield f"{x} | {f}", "null"
    for f in MATH2:
        for x in ["0", "1", "-1", "2.5", "-3.7", "1e10", "infinite", "nan", "1e-310"]:
            for y in ["0", "1", "-2", "3", "0.3", "50", "1e300", "nan", "-infinite"]:
                if R.random() < 0.5: yield f"{f}({x}; {y})", "null"
    for y in ["1", "0.1", "1e308"]:
        yield f"fma({y}; 3; -0.1), fma({y}; {y}; {y})", "null"
    for flags in ["null", '""', '"g"', '"gi"', '"x"', '"n"', '"gs"', '"l"', '"p"', '"q"', "1"]:
        for re in ['"a"', '"(a)|b"', '"(?<n>[a-c])(?<m>x)?"', '""', '"^"', '"("', '"[é😀]"', '"\\\\bc"']:
            for v in ['"abcabc"', '"é😀aéb"', '""', "1"]:
                yield f"[match({re}; {flags})], test({re}; {flags}), [splits({re}; {flags})]", v
                if flags in ("null", '"g"'): yield f'sub({re}; "<\\(.n?)>"; {flags}), [scan({re})], capture({re}; {flags})', v
    for f in "aAbBcCdDeFgGhHIjklmMnprRsStTuUVvwWxXyYzZ+%Q":
        for t in ["0", "1425599621", "-1e9", "951782400", "253402300800", "-62135596800", "1704067199.9"]:
            yield f'strftime("%{f}|%-{f}|%_{f}|%0{f}")', t
    for s, f in [("2015-03-05T23:51:47Z", "%Y-%m-%dT%H:%M:%SZ"), ("Thu, 05 Mar 2015 23:51:47 +0100", "%a, %d %b %Y %H:%M:%S %z"), ("10:20 PM", "%I:%M %p"), ("2015 64", "%Y %j"), ("2015 10 4", "%Y %U %w"), ("2015 10 4", "%Y %W %u"), ("99", "%y"), ("20 15", "%C %y"), ("1425599621", "%s"), ("GMT", "%Z"), ("UTC", "%Z"), ("CET", "%Z"), ("  7", "%e"), (" 7", "%d"), ("2015-13-01", "%F"), ("03/05/15 rest", "%D"), ("+5", "%Y"), ("12 march", "%d %B"), ("a", "b"), ("%", "%%"), ("Thu Mar  5 23:51:47 2015", "%c"), ("2024-02-29", "%F"), ("2023 366", "%Y %j")]:
        yield f'strptime("{f}"), (strptime("{f}") | mktime)', json.dumps(s)
    for p in ["def f: 1; def f: 2; f", "def f(a; b): a, b; f(1; 2)", "def f: def g: 3; g; f", "[.[] as [$a, $b] | {a: $a, b: $b}]", "[limit(5; range(1; infinite))]", "[range(5; 0; -2)]", "[range(0, 1; 3, 4)]",
              "def fac: if . <= 1 then 1 else . * (. - 1 | fac) end; [range(10) | fac]", "[limit(10; def f(x): x | (., f(x * 2)); 1 | f(.))]", "def f: if . < 100000 then . + 1 | f else . end; 0 | f", "last(range(100000))", "[splits(\"a+\"; null)]?",
              "reduce range(1000) as $i (\"\"; . + ($i | tostring)) | length", "[foreach range(5) as $i (0; . + $i; select(. % 2 == 0))]", "reduce (1, 2) as $x (0, 10; (. + $x, . * $x))", "foreach (1, 2, 3) as $x (0, 10; (. + $x, empty, . * $x); [$x, .])", "limit(3; repeat(1))",
              "def f: f; try f catch .", "def f: 1 + f; try f catch .", "def f: [f]; f", "def f(x): f(x | x); f(.)", "def r: r | r; r", "try (def f: f, f; f) catch .", "input, input, input", "[inputs]", "first(inputs)", "try input catch ., input", "ltrimstr(1, \"a\")", "getpath([\"a\", \"b\"]) = 5", "@json \"a\\(1 + 1)b\\(\"x\")\"",
              "$__loc__", "try error(null) catch .", "try error catch .", "error({a: 1})", "{} | .a.b.c = 1", "null | .[2] = 1", "[1, 2, 3] | .[1:] = [9]", "[1, 2, 3] | .[0:2] |= map(. * 2)", "[1, 2, 3, 4] | del(.[0, 2])", "[[1, 2], [3]] | .[][0] += 10", "tojson", "getpath([\"a\", 0, \"b\"])?", "\"\\(1; 2)\"", ". as [$a, [$b]] | $b", ". as {a: $x, b: [$y]} | $x, $y"]:
        for v in ["null"] + R.sample(INPUTS, 2): yield p, v


def broken(p):
    """A program with a character or two changed, for the parser's messages."""
    p = list(p)
    for _ in range(R.randrange(1, 3)):
        i = R.randrange(len(p) + 1)
        k = R.random()
        if k < 0.4 and i < len(p): del p[i]
        elif k < 0.8: p.insert(i, pick(list("()[]{}|,.;:$\"?/=+-*@#\\ax1é ") + [" as ", " then ", " end ", " def ", "\n"]))
        elif i < len(p): p = p[:i]
    return "".join(p)


def jobs():
    yield from fixed()
    for i in range(12000): yield expr(Scope(), pick([1, 2, 2, 3, 3, 4])), pick(INPUTS) if R.random() < 0.6 else value()
    for i in range(1500): yield broken(expr(Scope(), pick([1, 2, 3]))), pick(INPUTS)


def main():
    start = lambda: subprocess.Popen([sys.argv[1]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env={"TZ": "UTC", "HOME": "/nonexistent"})
    p, seen, dropped = start(), set(), 0
    for program, value_ in jobs():
        if (program, value_) in seen: continue
        seen.add((program, value_))
        job = f"[{json.dumps(program, ensure_ascii=False)},{value_}]"
        p.stdin.write(job.encode() + b"\n")
        p.stdin.flush()
        # Some programs never end and others print more than is worth keeping.
        if not select.select([p.stdout], [], [], 4)[0]:
            p.kill(); p, dropped = start(), dropped + 1
            continue
        out = p.stdout.readline().decode()
        if not out: p, dropped = start(), dropped + 1; continue
        if len(out) > 3000: dropped += 1; continue
        print(f"[{json.dumps(program, ensure_ascii=False)},{json.dumps(value_, ensure_ascii=False)},{out.strip()}]")
    print(f"{len(seen)} programs, {dropped} dropped", file=sys.stderr)


main()
