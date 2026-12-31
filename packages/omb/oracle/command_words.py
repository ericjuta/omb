"""Gives a built omb the words that omp takes as commands. At one that omb does not have it must end with status 2 and say how to send the
word as a prompt, before it writes a file or sends a request. What it says must be true: behind `--` the same word reaches the model.
It ends the same way at a slash command of the screen, which would be a paid prompt otherwise. A path is a prompt.

    python3 command_words.py <empty scratch directory> <omb program>

Prints a line that begins with `ok` or `FAIL` for each check, and ends with status 1 when one failed.
"""
import glob, json, os, sys

import replay

MODEL = ["--model", "anthropic/claude-sonnet-4-5"]
LACKS = "omb does not have the command `%s` of omp yet. To send it as a prompt, put -- before it: omb -- %s"
failed = []


def check(name, ok, seen=""):
    print("ok" if ok else "FAIL", name, flush=True)
    if not ok:
        failed.append(name)
        print("   ", str(seen)[:2000].replace("\n", "\n    "), flush=True)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, program = (os.path.realpath(a) for a in sys.argv[1:])

    def play(words, piped=None):
        """The run, the files that it left in its home and its project, and the last prompts of its requests."""
        d = f"{replay.WORK}/run"
        r = replay.run(d, program, [replay.said("Noted.") for _ in range(4)], words, {}, piped=piped)
        files = [f for part in "hw" for f in glob.glob(f"{d}/{part}/**", recursive=True, include_hidden=True) if os.path.isfile(f)]
        with open(d + "/log.jsonl") as f:
            bodies = [json.dumps(json.loads(line)["body"]["messages"]) for line in f if '"messages"' in line]
        return r, files, bodies

    def stops(words, says):
        r, files, bodies = play(words)
        name = "omb " + " ".join(words)
        check(f"{name}: status 2, and one line says why", r["code"] == 2 and r["out"] == "" and says in r["err"] and r["err"].strip().count("\n") == 0, r)
        check(f"{name}: no file, no request, no process", files == [] and bodies == [] and r["left"] == [], (files, bodies, r["left"]))

    for words, name in ((["search", "door"], "search"), ([*MODEL, "-p", "commit"], "commit"), (["--profile", "work", "update"], "update")):
        stops(words, LACKS % (name, name))
    stops(["list"], "omb has no commands for plugins yet, so not `list` either.")
    stops(["-p", "ps"], "`ps` goes first: omb ps.")
    stops(["-p", "stats"], "`stats` goes first: omb stats.")
    stops([*MODEL, "-p", "/usage"], "omb runs /usage only when you type it on the screen, and did not send it to the model")
    stops([*MODEL, "-p", "/share"], "omb does not have the command /share yet, and did not send it to the model")
    # The first prompt is not sent either.
    stops([*MODEL, "-p", "Look around", "/compact now"], "omb runs /compact only when you type it on the screen, and did not send it to the model")

    r, files, bodies = play(["stats", "--summary"])
    check("omb stats --summary: local report ends without a model request or process", r["code"] == 0 and "Syncing session files" in r["err"] and bool(r["out"].strip()) and bodies == [] and r["left"] == [], (r, bodies))

    for words, prompt in ((["-p", "--", "stats"], "stats"), (["-p", "stats for today"], "stats for today"), (["-p", "list", "all files"], "all files"), (["launch", "-p", "login"], "login"), (["-p", "/etc/hosts what is this"], "/etc/hosts what is this")):
        r, files, bodies = play([*words[:1], *MODEL, *words[1:]])
        there = any(json.dumps(prompt)[1:-1] in b for b in bodies)
        check(f"omb {' '.join(words)}: the model gets the prompt and answers", r["code"] == 0 and "Noted." in r["out"] and there, (r, bodies))
    r, files, bodies = play(["stats", "--help"])
    check("omb stats --help: command options, and no request or process", r["code"] == 0 and "--summary" in r["out"] and "--predictions" in r["out"] and bodies == [] and r["left"] == [], r)
    # omb currently routes help <command> to its general help.
    r, files, bodies = play(["help", "stats"])
    check("omb help stats: the help, and no request", r["code"] == 0 and "--model" in r["out"] and bodies == [], r)
    print(f"{len(failed)} failed" if failed else "all ok")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
