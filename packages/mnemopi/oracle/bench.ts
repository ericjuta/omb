/**
 * Times upstream on a large bank of made-up memories. `bench_tests.blood` does the same steps in the same order. A line has the step, its processor time and its
 * wall time in milliseconds, and an answer that both sides agree on.
 */
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const [upstream, home] = process.argv.slice(2);
const { Mnemopi } = await import(path.join(upstream, "packages/mnemopi/src/index.ts"));
const { withMnemopiRuntimeOptions } = await import(path.join(upstream, "packages/mnemopi/src/core/runtime-options.ts"));

const ROWS = Number(process.env.BENCH_ROWS || 50000);
let seed = 7;
const random = (below: number) => {
	seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
	return (seed >>> 8) % below;
};
const word = (n: number) => {
	let text = "";
	for (let i = 0; i < 3; i++, n = Math.floor(n / 100)) text += "bdfgklmnprstvzchjqwx"[n % 20] + "aeiou"[Math.floor((n % 100) / 20)];
	return text;
};
const sentence = (words: number) => Array.from({ length: words }, () => word(Math.floor((random(3000) * random(1000)) / 1000))).join(" ");
const fold = (text: string) => {
	let hash = 7;
	for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) >>> 0;
	return hash;
};
/** The sum of a vector for each word, so that texts with the same words are close. */
const vector = (text: string) => {
	const sum = new Array<number>(64).fill(0);
	for (const w of text.split(" ")) {
		let state = fold(w);
		for (let i = 0; i < 64; i++) {
			state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
			sum[i] += ((state >>> 8) % 2001) - 1000;
		}
	}
	return sum;
};
const embeddings = {
	model: "made-up",
	provider: async function* (texts: readonly string[]) {
		yield texts.map(vector);
	},
};
const time = async (name: string, step: () => unknown) => {
	const used = process.cpuUsage();
	const since = performance.now();
	const answer = await step();
	const wall = performance.now() - since;
	const { user, system } = process.cpuUsage(used);
	console.log(`${name}\t${((user + system) / 1000).toFixed(1)}\t${wall.toFixed(1)}\t${answer}`);
};

const dbPath = path.join(home, "bank.db");
let m = new Mnemopi({ dbPath, embeddings, llm: false });
const contents: string[] = [];
for (let i = 0; i < ROWS; i++) contents.push(`${sentence(12)} ${i}`);
const from = Date.UTC(2026, 0, 1);
const ids: string[] = [];
await time("remember_batch", () => {
	for (let at = 0; at < ROWS; at += 1000)
		// The batch has no method on `Mnemopi`, which would set the provider.
		ids.push(...withMnemopiRuntimeOptions(m.runtimeOptions, () => m.beam.rememberBatch(
			contents.slice(at, at + 1000).map((content, k) => ({ content, source: "made-up", importance: ((at + k) % 10) / 10, timestamp: new Date(from + (at + k) * 60000).toISOString() })),
		)));
	return m.flushExtractions().then(() => m.beam.db.query("SELECT COUNT(*) AS n FROM memory_embeddings").get().n);
});
await time("open", () => { m.close(); m = new Mnemopi({ dbPath, embeddings, llm: false }); return 0; });
await time("remember", () => {
	for (let i = 0; i < 200; i++) m.remember(`${sentence(12)} new ${i}`);
	return m.flushExtractions().then(() => 200);
});
const queries = Array.from({ length: 20 }, () => contents[random(ROWS)].split(" ").slice(2, 6).join(" "));
/** The sum of the scores. It varies a little from run to run, for among equals the random ids decide. */
const ask = async (run: (query: string) => Promise<{ score: number }[]>) => {
	const found: number[] = [];
	for (const query of queries) for (const r of await run(query)) found.push(r.score);
	return `${found.length} ${found.reduce((a, b) => a + b, 0).toFixed(3)}`;
};
await time("recall_words", () => ask(q => m.recall(q, 10, { queryEmbedding: null })));
await time("recall", () => ask(q => m.recall(q, 10)));
await time("recall_enhanced", () => ask(q => m.recallEnhanced(q, 10)));
await time("update", () => {
	let done = 0;
	for (let i = 0; i < 100; i++) if (m.update(ids[i * 7], `${sentence(12)} changed ${i}`)) done++;
	return m.flushExtractions().then(() => done);
});
await time("forget", () => {
	let done = 0;
	for (let i = 0; i < 100; i++) if (m.forget(ids[i * 7 + 1])) done++;
	return done;
});
await time("stats", () => { for (let i = 0; i < 5; i++) m.getStats(); return 0; });
await time("sleep", () => { m.sleep(); return m.beam.db.query("SELECT COUNT(*) AS n FROM episodic_memory").get().n; });
m.close();
