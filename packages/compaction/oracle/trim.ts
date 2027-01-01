/**
 * Records which results upstream prunes and what its "shake" does to generated sessions.
 *
 *   <omb>/scripts/offline .. bun --no-install packages/compaction/oracle/trim.ts packages/compaction/fixtures/trim.txt
 *
 * Run it like `counter.ts`, with `NODE_ENV=test`. A text `<<L30>>` stands for 30 generated lines, so that the
 * file stays small; `trim_tests.blood` writes the same ones.
 */
import "./scratch_home.ts";
import * as fs from "node:fs";
import { planSupersededToolResults, readToolSupersedeKey } from "@oh-my-pi/pi-agent-core/compaction/pruning";
import { AGGRESSIVE_SHAKE_CONFIG, applyShakeRegions, DEFAULT_SHAKE_CONFIG, planProgressiveShake, RESCUE_SHAKE_CONFIG, collectAllShakeRegions, shakeRegionKey } from "@oh-my-pi/pi-agent-core/compaction/shake";
import { isSkillReadToolResult } from "@oh-my-pi/pi-agent-core/compaction/tool-protection";
import { Tokenizer } from "@oh-my-pi/pi-agent-core/tokenizer";

if (process.env.NODE_ENV !== "test") throw new Error("set NODE_ENV=test");
let state = 4242;
const random = (n: number) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 2147483648) * n); };
const pick = <T>(list: T[]): T => list[random(list.length)]!;
const line = (kind: string, i: number) => {
	if (kind === "P") return `Note ${i} says that the plan holds. `;
	if (kind === "E" && i % 5 === 2) return `error: step ${i} failed at src/a.ts:${i}`;
	return kind === "E" ? `ran step ${i} of the build without a word` : `const value_${i} = compute(${i}, "é");`;
};
const expand = (text: string) => text.replace(/<<([LEP])(\d+)>>/g, (_, kind, n) => Array.from({ length: Number(n) }, (_, i) => line(kind, i)).join(kind === "P" ? "" : "\n"));
const hash = (text: string) => { let h = 2166136261; for (const b of Buffer.from(text)) h = Math.imul(h ^ b, 16777619) >>> 0; return h; };

/** What of a message a shake may change. */
const state_of = (e: any) => {
	const m = e.message ?? e;
	return JSON.stringify([m.content, m.prunedAt ?? null, m.compactedAt ?? null, m.collapsedStub ?? null, m.useless ?? null, m.elidedOutputTokens ?? null, m.shakeRewriteAt ?? null]);
};
/** The key of a region with its place in bytes, as Blood counts, instead of UTF-16 units. */
const byteKey = (r: any): string => {
	if (r.kind !== "block" && r.kind !== "prose") return shakeRegionKey(r);
	const content = (r.entry.message ?? r.entry).content;
	const text: string = r.blockIndex === -1 ? content : content[r.blockIndex].text;
	const bytes = (end: number) => Buffer.byteLength(text.slice(0, end));
	return shakeRegionKey({ ...r, start: bytes(r.start), end: bytes(r.end) });
};
// The same savings in the Blood test: a token for each piece of reasoning with words and one for each four bytes of it.
const thinkingSavings = (m: any) => m.providerPayload ? undefined : m.content.reduce((n: number, b: any) => n + (b.type === "thinking" ? (b.thinking ? 1 : 0) + Math.ceil(Buffer.byteLength(b.thinking) / 4) : b.type === "redactedThinking" ? 40 : 0), 0);

const PNG = { type: "image", data: "iVBORw0KGgoAAAANSUhEUgAABAAAAAMACAIAAAA12IJaAAAAAElFTkSuQmCC", mimeType: "image/png" };
const T0 = 1_760_000_000_000;
const usage = { input: 900, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 910, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const PATHS = ["a.ts", "a.ts", "a.ts:1-9", "a.ts:20-30", "a.ts:raw", "a.ts:raw:1-9", "a.ts:-60", "a.ts:1-9,:-30", "a.ts:img", "notes:-60", "dir/b.ts", "dir/b.ts:5", "local://1.log", "local://notes.md:3", "skill://x", "https://a.b/c", " a.ts "];
const lines: string[] = [];
for (let s = 0; s < 90; s++) {
	const entries: any[] = [];
	const add = (e: any) => entries.push({ id: `e${entries.length}`, parentId: entries.length ? `e${entries.length - 1}` : null, timestamp: new Date(T0 + 1000 * entries.length).toISOString(), ...e });
	const message = (m: any) => add({ type: "message", message: { ...m, timestamp: T0 + 1000 * entries.length } });
	const long = () => pick(["short", "", `<<L${1 + random(60)}>>`, `<<E${1 + random(60)}>>`, `<<P${1 + random(40)}>>`, `Look:\n\`\`\`ts\n<<L${10 + random(40)}>>\n\`\`\`\nand\n<log>\n<<E${10 + random(40)}>>\n</log>\n<<P${random(30)}>>`]);
	for (let turn = 0; turn < 2 + random(5); turn++) {
		message({ role: "user", ...(random(6) ? {} : { shakeRewriteAt: pick([5, 99]) }), content: random(3) ? long() : [{ type: "text", text: long() }, ...(random(3) ? [] : [PNG])] });
		if (!random(5)) message({ role: "developer", content: long() });
		if (!random(5)) add({ type: "custom_message", customType: "note", display: true, content: random(2) ? long() : [{ type: "text", text: long() }] });
		if (!random(8)) add({ type: "branch_summary", fromId: "x", summary: "went away" });
		for (let step = 0; step < random(5); step++) {
			const calls: any[] = Array.from({ length: 1 + random(3) }, (_, i) => {
				const name = pick(["read", "read", "read", "write", "edit", "bash", "skill"]);
				const args =
					name === "read" ? { path: pick(PATHS) }
					: name === "write" ? { path: pick(["a.ts", "dir/b.ts"]), content: `<<L${random(50)}>>` }
					: name === "edit" ? (random(2) ? { path: "a.ts", oldText: "a", newText: `<<L${random(30)}>>` } : { input: `*** Begin Patch\n*** Update File: ${pick(["a.ts", "dir/b.ts"])}\n@@\n-a\n+b\n*** End Patch` })
					: { command: pick(["ls   -la\n  x", `echo <<P${random(12)}>>`, ""]) };
				return { type: "toolCall", id: `c${entries.length}-${i}`, name, arguments: args, ...(random(4) ? {} : { thoughtSignature: "sig" }) };
			});
			const reasoning = random(3) ? [] : [{ type: "thinking", thinking: `<<P${random(20)}>>`, thinkingSignature: "s".repeat(40) }, ...(random(3) ? [] : [{ type: "redactedThinking", data: "r".repeat(30) }])];
			message({ role: "assistant", content: [...reasoning, ...(random(2) ? [{ type: "text", text: long() }] : []), ...calls], api: "mock", provider: "mock", model: "mock", stopReason: "toolUse", usage, ...(random(9) ? {} : { providerPayload: { type: "openaiResponsesHistory", provider: "mock", items: [] } }) });
			for (const c of calls) {
				message({
					role: "toolResult", toolCallId: c.id, toolName: c.name, isError: !random(7),
					content: [{ type: "text", text: long() }, ...(random(7) ? [] : [PNG]), ...(random(9) ? [] : [{ type: "text", text: "more" }])],
					...(random(3) ? { details: { totalLines: 9, ...(random(3) ? {} : { summary: { a: 1 } }), ...(c.arguments.path === "notes:-60" && random(2) ? { readTarget: { path: "notes:-60" } } : {}), ...(random(4) ? {} : { meta: { truncation: { x: 1 } } }) } } : random(4) ? {} : { details: { meta: { source: { type: "internal", value: "local://7.log" } } } }),
					...(random(6) ? {} : { useless: true }), ...(random(15) ? {} : { prunedAt: 5 }), ...(random(25) ? {} : { collapsedAt: 5 }), ...(random(25) ? {} : { collapsedStub: true }),
				});
			}
		}
		if (random(5)) message({ role: "assistant", content: [{ type: "text", text: long() }], api: "mock", provider: "mock", model: "mock", stopReason: "stop", usage });
	}
	const n = entries.length;
	const keepBoundaryId = random(3) ? undefined : `e${random(n)}`;
	const full = () => JSON.parse(JSON.stringify(entries), (_, value) => (typeof value === "string" ? expand(value) : value));
	const tokenizer = new Tokenizer(undefined);
	const prunes = [];
	for (const [reads, useless, limit, lookback, idle] of [[true, false, 200, undefined, false], [true, true, 100000, 20, false], [false, true, 1000, 14, false], [true, true, 0, 20, true]] as const) {
		const plan = planSupersededToolResults(full(), tokenizer, {
			supersedeKey: reads ? readToolSupersedeKey : undefined,
			supersedeComplete: m => { const d: any = m.details; return !!d && !d.summary && !d.truncation?.truncated && !d.meta?.truncation && !d.meta?.limits?.columnTruncated && (d.totalLines !== undefined || m.content.some(b => b.type === "image")); },
			pruneUseless: useless, suffixTokenLimit: limit, cacheLookbackPositions: lookback, keepBoundaryId, now: T0 + 1000 * n + (idle ? 1_800_000 : 0),
			protectedTools: ["skill", isSkillReadToolResult],
		});
		prunes.push({ reads, useless, limit, lookback: lookback ?? null, idle, items: plan.items, saved: plan.tokensSaved });
	}
	const shakes = [];
	const small = { fenceMinTokens: 50, proseMinTokens: 60, toolCallArgMinTokens: 40, keepBoundaryId, thinkingSavings };
	for (const [name, config, targeted] of [
		["automatic", { ...DEFAULT_SHAKE_CONFIG, ...small, protectTokens: 300, minSavings: 100 }, false],
		["aggressive", { ...AGGRESSIVE_SHAKE_CONFIG, ...small, protectTokens: 100 }, false],
		["rescue", { ...RESCUE_SHAKE_CONFIG, ...small }, random(2) === 1],
		["aggressive", { ...AGGRESSIVE_SHAKE_CONFIG, ...small, protectTokens: 400 }, true],
		["automatic", { ...DEFAULT_SHAKE_CONFIG, ...small, protectTokens: 400, minSavings: 0 }, true],
	] as const) {
		const work = full();
		const target = targeted ? pick([0, 200, 800, 2000, 5000]) : undefined;
		const use = { ...config, ...(target !== undefined && { targetTokens: target }) } as any;
		const toolResultsOnly = !random(6);
		const artifactId = random(2) ? "12" : undefined;
		const scores: Record<string, number> = {};
		const given = new Map<string, number>();
		const regions = collectAllShakeRegions(work, tokenizer, use);
		const keys = regions.map(byteKey);
		if (random(2)) for (const region of regions) if (random(4)) given.set(shakeRegionKey(region), (scores[byteKey(region)] = random(100) / 80 - 0.1));
		const plan = planProgressiveShake(work, tokenizer, use, { scores: given, artifactId, toolResultsOnly });
		const { items, artifactRegions: _, ...rest } = plan;
		const planned = items.map(i => [byteKey(i.region), i.level, i.region.turnIndex, i.region.tokens, Math.round(i.score * 1e6), i.replacementTokens, hash(i.replacement), hash(i.region.originalText), (i.region as any).toolArgsSummary ?? ""]);
		applyShakeRegions(items, 77);
		shakes.push({ name, protect: config.protectTokens, least: config.minSavings, target: target ?? null, only: toolResultsOnly, artifact: artifactId ?? null, scores, keys: hash(keys.join(" ")), items: planned, ...rest, after: work.map((e: any) => hash(state_of(e))) });
	}
	lines.push(JSON.stringify({ entries, boundary: keepBoundaryId ?? null, prunes, shakes }));
}
fs.writeFileSync(process.argv[2]!, `${lines.join("\n")}\n`);
const all = lines.map(l => JSON.parse(l));
console.log(`${lines.length} sessions, prunes ${all.map(a => a.prunes.map((p: any) => p.items.length)).flat().reduce((x, y) => x + y, 0)}, stages ${JSON.stringify(all.flatMap(a => a.shakes.map((x: any) => x.stageReached)).reduce((m: any, x: number) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {}))}`);
