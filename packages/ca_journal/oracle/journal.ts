// Runs upstream's ChangeJournal.
//
//   scripts/offline [NAME=value ..] bun --no-install packages/ca_journal/oracle/journal.ts <directory of the installed omp 19.8.11> record packages/ca_journal/fixtures/journal.json <scratch directory>
//   scripts/offline [NAME=value ..] bun --no-install packages/ca_journal/oracle/journal.ts <directory of the installed omp 19.8.11> read packages/ca_journal/fixtures/reading.json <scratch directory>
//   scripts/offline [NAME=value ..] bun --no-install packages/ca_journal/oracle/journal.ts <directory of the installed omp 19.8.11> replay <artifacts directory that omb wrote>
//
// `record` writes down made-up writes and the lines upstream makes of them; the dice are seeded. `read` makes
// small journals, damages some of them, and writes down what upstream puts together again. `replay` lets upstream
// read a journal and says for each file how many of its writes it can put together again.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
const [omp, mode, target, scratch] = process.argv.slice(2);
execFileSync(`${import.meta.dir}/../../../scripts/offline`, ["--check"], { stdio: "inherit" });
const { ChangeJournal } = await import(`${omp}/node_modules/@oh-my-pi/pi-coding-agent/src/commit/selective/journal.ts`);

if (mode === "replay") {
	const journal = new ChangeJournal(target);
	const records = await journal.read();
	for (const file of new Set(records.map((r: { path: string }) => r.path))) {
		const own = records.filter((r: { path: string }) => r.path === file);
		const writes = await journal.snapshots(own);
		console.log(`${file}: ${writes?.length ?? 0} of ${own.length}`);
	}
	process.exit(0);
}

let seed = mode === "read" ? 20261225 : 20261224;
const dice = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
type Step = { restart?: true; path?: string; before?: string | null; after?: string | null; tool?: string; agent?: string; parent?: string };
const steps: Step[] = [];
const write = (file: string, before: string | null, after: string | null, more: Partial<Step> = {}) => steps.push({ path: file, before, after, tool: "edit", agent: "Main", ...more });
const lines = (word: string, n: number) => `${Array.from({ length: n }, (_, i) => `${word} ${i}`).join("\n")}\n`;

// The writes of upstream's own test (`commit-selective-journal.test.ts`), and its restart.
const A = "/repo/src/a.ts";
const [old, rewritten] = [lines("old", 1100), lines("new", 1100)];
write(A, null, "a\nb\nc\n");
write(A, "a\nb\nc\n", "a\nB\nc\n");
write(A, "a\nB\nc\nextra", "a\nB\nextra");
write(A, old, rewritten);
write(A, rewritten, rewritten.replace("new 500\n", "new 500 edited\n").replace("new 7\n", ""));
write(A, "\uFEFFx\r\ny\r\n", "\uFEFFx\r\nz\r\n");
write(A, "\uFEFFx\r\nz\r\n", null);
write(A, null, "");
write(A, "same", "same");
write(A, "", "\n");
steps.push({ restart: true });
write(A, "one\nuser\n", "one\nuser\ntwo\n", { agent: "Child", parent: "Main", tool: "write" });
write("/repo/zero", "a\0b", "c");
write("/repo/zero", "c", "d");
write("/repo/quote\"é😀.ts", "\t\"\\\u0001\u2028\n", "é😀\u007f\n</x>");

// Small files whose lines repeat, so that there are many ways to say what changed.
const WORDS = ["a", "b", "c", "", "}", "a"];
const files = new Map<string, string | null>();
for (let n = 0; n < 400; n++) {
	if (dice(60) === 0) steps.push({ restart: true });
	const file = `/repo/f${dice(6)}`;
	let before = files.get(file) ?? null;
	if (before !== null && dice(6) === 0) before = `${before}${WORDS[dice(6)]}\n`;
	const now = before === null ? [] : before.split("\n");
	for (let k = 1 + dice(4); k > 0; k--) {
		if (dice(3) === 0) now.splice(dice(now.length + 1), dice(3));
		else now.splice(dice(now.length + 1), dice(2), ...Array.from({ length: 1 + dice(3) }, () => WORDS[dice(6)]));
	}
	const after = dice(25) === 0 ? null : now.slice(0, 30).join("\n");
	write(file, before, after, dice(3) === 0 ? { agent: "Child", parent: "Main" } : {});
	files.set(file, after);
}

if (mode === "read") {
	const cases: unknown[] = [];
	const damaged = new Map<number, number>();
	for (let n = 0; n < 70; n++) {
		const dir = fs.mkdtempSync(path.join(scratch, "journal-"));
		let journal = new ChangeJournal(dir);
		const now = new Map<string, string | null>();
		for (let k = 4 + dice(10); k > 0; k--) {
			if (dice(8) === 0) { await journal.flush(); journal = new ChangeJournal(dir); }
			const file = `/repo/${dice(2)}`;
			const start = now.get(file) ?? null;
			const before = start !== null && dice(4) === 0 ? `${WORDS[dice(6)]}\n${start}` : start;
			const text = before === null ? [] : before.split("\n").filter(l => l.length < 1000);
			text.splice(dice(text.length + 1), dice(3), ...Array.from({ length: 1 + dice(3) }, () => WORDS[dice(6)]));
			// Changes that are too long for the line, contents that nobody stores, files that are gone.
			if (dice(30) === 0) text.push("é😀\"\t".repeat(600));
			const after = dice(12) === 0 ? null : dice(25) === 0 ? "a\0" : text.join("\n");
			journal.recordChange({ path: file, before, after, tool: "edit", agent: dice(2) ? "Main" : "Child", ...(dice(2) ? { parent: "Main" } : {}) });
			now.set(file, after);
		}
		await journal.flush();
		const file = `${dir}/changes.jsonl`;
		const all = fs.readFileSync(file, "utf8").trimEnd().split("\n").map(l => l.replace(/"at":\d+/, '"at":7'));
		const blobs = fs.existsSync(`${dir}/blobs`) ? fs.readdirSync(`${dir}/blobs`).sort() : [];
		const damage = dice(9), at = dice(all.length);
		damaged.set(damage, (damaged.get(damage) ?? 0) + 1);
		if (damage === 0) all.splice(at, 1);
		if (damage === 1) all[at] = all[at].slice(0, 5 + dice(all[at].length - 5));
		if (damage === 2) all.splice(at, 0, '{"type":"commit","at":1,"agent":"Main","path":"/repo/0"}', "", "null", "[1]");
		if (damage === 3) all[at] = all[at].replace(/"sum":"[^"]*"/, '"sum":"-"');
		if (damage === 4) all[at] = all[at].replace(/"edit":\[\[\d+/, '"edit":[[99');
		if (damage === 5 && blobs.length > 0) fs.rmSync(`${dir}/blobs/${blobs.splice(dice(blobs.length), 1)[0]}`);
		fs.writeFileSync(file, all.join("\n") + (dice(5) === 0 ? "" : "\n"));
		const reader = new ChangeJournal(dir);
		const records = await reader.read();
		const writes: Record<string, unknown> = {};
		for (const p of ["/repo/0", "/repo/1"]) {
			writes[p] = ((await reader.snapshots(records.filter((r: { path: string }) => r.path === p))) ?? []).map((w: { agent: string; before: string | null; after: string | null }) => [w.agent, w.before, w.after]);
		}
		cases.push({
			journal: fs.readFileSync(file, "utf8"),
			blobs: blobs.map(b => [b, Buffer.from(Bun.gunzipSync(fs.readFileSync(`${dir}/blobs/${b}`))).toString("utf8")]),
			records: records.map((r: { agent: string; parent?: string; path: string; at: number }) => `${r.at} ${r.agent} ${r.parent ?? "-"} ${r.path}`),
			writes,
		});
		fs.rmSync(dir, { recursive: true });
	}
	fs.writeFileSync(target, `${JSON.stringify(cases)}\n`);
	console.log(`${cases.length} journals, damage ${JSON.stringify([...damaged].sort())}, ${fs.statSync(target).size} bytes`);
	process.exit(0);
}

const dir = fs.mkdtempSync(path.join(scratch, "journal-"));
let clock = 1_800_000_000_000;
Date.now = () => ++clock;
let journal = new ChangeJournal(dir);
for (const s of steps) {
	if (s.restart) {
		await journal.flush();
		journal = new ChangeJournal(dir);
	} else journal.recordChange(s);
}
await journal.flush();
const written = fs.readFileSync(`${dir}/changes.jsonl`, "utf8").trimEnd().split("\n").map(l => l.replace(/"at":\d+/, '"at":0'));
fs.writeFileSync(target, `${JSON.stringify({ steps, lines: written, blobs: fs.readdirSync(`${dir}/blobs`).sort() })}\n`);
fs.rmSync(dir, { recursive: true });
console.log(`${steps.length} steps, ${written.length} lines, ${fs.statSync(target).size} bytes`);
