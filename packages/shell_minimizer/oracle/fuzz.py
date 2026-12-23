"""Make changed copies of the recorded calls: `fuzz.py RECORDS COUNT SEED > cases.jsonl`.

Each case is one input that a filter got in upstream's tests, with lines dropped, repeated, moved, cut or
taken from another input, and the command of the same or, now and then, another filter. The commands are
changed word by word for `plan` and `detect`. The inputs of the tests in `defs` go through `apply`, repeated
until they are long enough to be shortened, and so do some of the others. The program `mini` (see record.py) answers them.
"""
import gzip, json, pathlib, random, re, sys, tomllib

path, count, seed = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
rows = [json.loads(line) for line in sorted(gzip.open(path, "rt"))]
random.seed(seed)
calls, commands = [], set()
for _, name, args, _ in rows:
    if name.endswith(".filter") and args and isinstance(args[0], list) and len(args[0]) == 4:
        calls.append(args)
        commands.add(args[0][2])
    elif name in ("plan.analyze", "detect.detect", "engine.apply"):
        commands.add(args[0])
commands = sorted(commands)
inputs = [a[1] for a in calls]
words = sorted({w for c in commands for w in c.split()} | {"&&", "||", ";", "|", "(", ")", "{", "}", "'", '"', "$(", "`", "\\", "<<E", "\n", "&", ">", "2>&1", "é"})
odd = ["", " ", "\t", "\r", "é", "\u2028", "\x1b[31m", "|", ":", "0", "error", "{", "}"]


def example(pattern):
    """A word that a pattern such as `^(npm|pnpm)$` matches, or nothing."""
    text = re.sub(r"\(\?i?:?|[()^$]|\\b", "", pattern or "").split("|")[0].replace("\\", "")
    return text if re.fullmatch(r"[\w.:-]*", text) and re.search(pattern or "", text) else None


pipelines = []
for file in sorted((pathlib.Path(__file__).resolve().parent.parent / "defs").glob("*.toml")):
    doc = tomllib.loads(file.read_text())
    for name, d in doc["filters"].items():
        program, sub = example(d["match_command"]), example(d.get("match_subcommand"))
        if program and sub is not None:
            for t in doc.get("tests", {}).get(name, []):
                pipelines.append((f"{program} {sub}".strip(), t["input"], t.get("exit", 0)))


def change(text):
    lines = text.split("\n")
    for _ in range(random.randint(1, 6)):
        if not lines:
            break
        i, how = random.randrange(len(lines)), random.randrange(8)
        if how == 0:
            del lines[i : i + random.randint(1, 4)]
        elif how == 1:
            lines[i:i] = [lines[i]] * random.choice([1, 2, 15, 60])
        elif how == 2:
            lines.insert(random.randrange(len(lines)), lines.pop(i))
        elif how == 3:
            lines[i] = lines[i][: random.randint(0, len(lines[i]))]
        elif how == 4:
            lines[i] = lines[i][random.randint(0, len(lines[i])) :]
        elif how == 5:
            at = random.randint(0, len(lines[i]))
            lines[i] = lines[i][:at] + random.choice(odd) + lines[i][at:]
        elif how == 6:
            lines[i:i] = random.choice(inputs).split("\n")[:12]
        else:
            lines = lines * 2 if len(lines) < 200 else lines[: len(lines) // 2]
    return "\n".join(lines)


for _ in range(count):
    if random.random() < 0.25:
        parts = random.choice(commands).split(" ")
        for _ in range(random.randint(1, 4)):
            i = random.randint(0, len(parts))
            if random.random() < 0.3 and i < len(parts):
                del parts[i]
            else:
                parts.insert(i, random.choice(words))
        print(json.dumps(["plan", " ".join(parts)]))
        continue
    whole = random.random() < 0.5
    if whole and random.random() < 0.7:
        command, text, code = random.choice(pipelines)
        text = text * (1100 // max(len(text), 1) + 1) if len(text) < 1100 else text
    else:
        context, text, code = random.choice(calls)
        command = context[2]
    if random.random() < 0.1:
        text = random.choice(inputs)
    if random.random() < 0.2:
        code = random.choice([0, 1, 2])
    text = change(text)
    if len(text) >= 20000:
        continue
    if whole:
        print(json.dumps(["apply", command, text, code]))
    else:
        print(json.dumps(["filter", context[:3] + [{"enabled": True}], text, code]))
