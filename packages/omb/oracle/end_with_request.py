"""An extension has a request to a model under way when `omb -p` has its answer: omb must end all the same.

    python3 end_with_request.py <empty scratch directory> <omb program or directory of the installed omp> [rounds]

The extension starts requests with the turn and waits for none. Their answers take a while, and in each
round they begin at another moment. Each round has a home of its own.
"""
import os, subprocess, sys, time
import replay

LIMIT = 60  # What hangs, hangs for ever; a busy host may need 20 s to start omb.
ASKS = """
import { streamSimple } from '@oh-my-pi/pi-ai';
import { appendFileSync } from 'node:fs';
export default pi => {
  pi.on('turn_start', (e, ctx) => {
    for (let i = 0; i < 4; i++) (async () => {
      const context = { messages: [{ role: 'user', content: 'late-42', timestamp: Date.now() }] };
      for await (const piece of streamSimple(ctx.model, context, { maxTokens: 100 })) appendFileSync(process.env.HOME + '/pieces', piece.type + '\\n');
    })().catch(e => appendFileSync(process.env.HOME + '/errors', String(e?.stack ?? e) + '\\n'));
  });
};
"""


def main():
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    replay.enclose()
    replay.WORK, program, rounds = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) == 4 else 20
    if os.path.isdir(program):  # An installed omp, to compare.
        replay.OMP, program = program, "omp"
    failed, met, longest = [], 0, 0.0
    for n in range(-1, rounds):
        # The first round has the time for all of it, and shows that the extension gets its answers.
        in_time = n < 0
        late = [{**replay.msg([("text", ["piece "] * 300)]), "when": ["late-42"], "delayMs": max(n, 0) % 10 * 15} for _ in range(4)]
        d = f"{replay.WORK}/{n}"
        began = time.time()
        try:
            r = replay.run(d, program, [*late, {**replay.done, "when": ["!late-42"], "delayMs": 6000 if in_time else 0}], ["-p", *replay.T, *replay.M, "Hi"], {"h/.omp/agent/extensions/late.ts": ASKS}, limit=LIMIT)
            wrong = [what for what, bad in (("status " + str(r["code"]), r["code"] != 0), ("answer " + repr(r["out"]), r["out"].strip() != "Done."), ("left " + str(r["left"]), r["left"] != []), ("stderr " + r["err"][:300], "late.ts" in r["err"])) if bad]
        except subprocess.TimeoutExpired:
            wrong = [f"omb had not ended after {LIMIT} s"]
            replay.left_of(d + "/h")
        took = time.time() - began
        longest = max(longest, took)
        with open(d + "/log.jsonl") as f:
            asked = f.read().count("late-42")
        # omb gives an extension the whole answer of a model of the user's at once, omp piece by piece.
        whole = open(d + "/h/pieces").read().split().count("done") if os.path.exists(d + "/h/pieces") else 0
        errors = open(d + "/h/errors").read() if os.path.exists(d + "/h/errors") else ""
        if in_time:
            if whole < 4:
                wrong.append("the answers did not arrive")
            print("ok" if not wrong else "FAIL", f"with time: {took:.1f} s, {asked} requests, {whole} answers", *wrong, *errors.splitlines()[:1], flush=True)
            failed += wrong
            continue
        # Under way: it was sent, and not all of its answer had come.
        under_way = asked > 0 and whole < 4
        met += under_way
        print("ok" if not wrong else "FAIL", f"round {n}: {took:.1f} s, {asked} requests, {whole} answers", *wrong, *errors.splitlines()[:1], flush=True)
        failed += wrong
    good = met * 2 >= rounds
    print("ok" if good else "FAIL", f"a request was under way in {met} of {rounds} rounds; the longest took {longest:.1f} s")
    print(f"{len(failed) + (not good)} failed")
    raise SystemExit(1 if failed or not good else 0)


if __name__ == "__main__":
    main()
