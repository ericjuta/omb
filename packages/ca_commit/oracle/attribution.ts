// Records what upstream makes of made-up histories of a file: who wrote which line, what is whose, and what a commit of it holds.
//
//   scripts/offline [NAME=value ..] bun --no-install <this file, inside of the installed omp 19.8.11> <file to write>
//
// The dice are seeded. The scratch directory needs the package in `node_modules`, see `packages/ca_models/oracle/README.md`.
import * as fs from "node:fs";
import { attribute, buildContent, changedRegions, classify, fromLines, historySteps, toLines } from "@oh-my-pi/pi-coding-agent/commit/selective/attribution";
import { formatTextPatch } from "@oh-my-pi/pi-coding-agent/commit/selective/patch";

let seed = 20261226;
const dice = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
const WORDS = ["a", "b", "c", "", "}", "return;", "x", "y"];
/** Changes some places: adds, removes, replaces, moves, or puts something back that was there before. */
function change(lines: string[], past: string[][]): string[] {
	const out = [...lines];
	for (let n = 1 + dice(3); n > 0; n--) {
		const at = dice(out.length + 1);
		const kind = dice(7);
		if (kind <= 1) out.splice(at, 0, ...Array.from({ length: 1 + dice(3) }, () => WORDS[dice(WORDS.length)]));
		else if (kind === 2) out.splice(at, 1 + dice(3));
		else if (kind <= 4) out.splice(at, 1 + dice(2), ...Array.from({ length: 1 + dice(2) }, () => WORDS[dice(WORDS.length)]));
		else if (kind === 5) out.splice(dice(out.length + 1), 0, ...out.splice(at, 1 + dice(2)));
		else {
			const old = past[dice(past.length)];
			const from = dice(old.length + 1);
			out.splice(at, dice(3), ...old.slice(from, from + 1 + dice(3)));
		}
	}
	return out;
}
const actors = ["Main", "A", "B"];
const cases: unknown[] = [];
const short = (ops: readonly { kind: string; text: string; by: string; over: readonly string[]; placementDependencies?: readonly string[] }[]) => ops.map(o => [o.kind, o.text, o.by, o.over, o.placementDependencies ?? null]);
let failed = 0;
for (let n = 0; n < 1200; n++) {
	const past: string[][] = [n % 40 === 0 ? [] : Array.from({ length: 1 + dice(n % 3 === 0 ? 14 : 6) }, () => WORDS[dice(WORDS.length)])];
	let now = past[0];
	const edits: { actor: string; before: string[]; after: string[] }[] = [];
	for (let k = dice(5); k > 0; k--) {
		// Somebody without a record comes in between now and then.
		if (dice(4) === 0) past.push((now = change(now, past)));
		const next = change(now, past);
		edits.push({ actor: actors[dice(3)], before: now, after: next });
		past.push((now = next));
	}
	if (dice(4) === 0) past.push((now = change(now, past)));
	// HEAD is mostly where it all began. Sometimes a part was committed, or something else.
	const head = [past[0], past[0], past[dice(past.length)], change(past[dice(past.length)], past)][dice(4)];
	const headMoved = head !== past[0] || dice(3) === 0;
	const scope = [["Main"], ["Main", "A"], ["B"], ["Main", "A", "B"]][dice(4)];
	const steps = historySteps(head, edits, now);
	const given = { head, edits: edits.map(e => [e.actor, e.before, e.after]), work: now, headMoved, scope };
	try {
		const a = attribute(head, steps, now, headMoved);
		const { status, reasons } = classify(a, new Set(scope));
		const own = new Set(a.ops.filter(op => status[op.id] === "own").map(op => op.id));
		const some = new Set(a.ops.filter(op => (op.id * 7 + n) % 3 === 0).map(op => op.id));
		const why = a.ops.map(op => { const r = reasons.get(op.id); return r ? [r.kind, ...("with" in r ? r.with : "by" in r ? [r.by] : [])].join(" ") : null; });
		cases.push({
			...given, steps: steps.map(s => s.actor), regions: changedRegions(head, now).map(r => [r.i1, r.i2, r.j1, r.j2]), ops: short(a.ops),
			hunks: a.hunks.map(h => [h.ops[0].id, h.ops.length, h.headStart, h.headCount, h.workStart, h.workCount]), status, why, own: buildContent(a, own), some: buildContent(a, some),
		});
	} catch (error) {
		failed++;
		cases.push({ ...given, steps: steps.map(s => s.actor), error: (error as Error).message });
	}
}
// Long files, for the limits and the short ways.
const long: unknown[] = [];
const many = (word: string, count: number) => Array.from({ length: count }, (_, i) => `${word} ${i}`);
const base = many("line", 6000);
for (const next of [base.map((l, i) => (i % 997 === 5 ? `new ${i}` : l)), base.map((l, i) => (i % 2 ? `new ${i}` : l)), [...base.slice(0, 10), ...base.slice(300, 5000), "tail"], many("other", 5000), [...base, ...base.slice(0, 50)]]) {
	const regions = changedRegions(base, next);
	long.push({ count: regions.length, first: regions.slice(0, 3).map(r => [r.i1, r.i2, r.j1, r.j2]), last: regions.slice(-2).map(r => [r.i1, r.i2, r.j1, r.j2]) });
}
const patches: unknown[] = [];
const texts = [null, "", "a", "a\n", "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl\n", "a\nB\nc\nd\ne\nf\ng\nh\ni\nj\nK\nl\n", "a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nk\nl", "\r\nx\r\n"];
for (const file of ["src/a.ts", "with space.txt", "quote\"tab\tä.md"]) for (const before of texts) for (const after of texts) {
	const [b, a] = [before, after].map((text, i) => (text === null ? null : { text, mode: i && dice(5) === 0 ? "100755" : "100644" }));
	patches.push({ file, before: b, after: a, patch: formatTextPatch(file, b as never, a as never) });
}
void fromLines; void toLines;
fs.writeFileSync(process.argv[2], `${JSON.stringify({ cases, long, patches })}\n`);
console.log(cases.length, "histories,", failed, "refused");
process.exit(0);
