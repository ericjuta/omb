/**
 * Makes the session files that `record.ts` syncs. Nothing in them is from a real session.
 *
 *     bun packages/stats/oracle/sessions.ts
 *
 * writes, under `fixtures/api/`:
 *
 * - `sessions/`: the session tree before the first sync;
 * - `changes/`: what happens to the tree before the second sync;
 * - `files.json`: in which order the files are made, their mtimes, and the list of changes.
 *
 * The same run always writes the same bytes. `record.ts` runs it first.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";

export const FIXTURES = path.join(import.meta.dir, "../fixtures/api");

/** Large fixtures are kept packed. No time and no name are in the header, so the same text gives the same bytes. */
export const packed = (text: string): Uint8Array => Bun.gzipSync(Buffer.from(text), { level: 9 });

/** The clock of the first sync: 15:20:30.250 in New York, four days after the end of daylight saving time. */
export const NOW = Date.parse("2026-11-05T20:20:30.250Z");
/** The clock of the second sync. Every cache of upstream has expired by then. */
export const LATER = NOW + 60 * 60 * 1000;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const iso = (at: number) => new Date(at).toISOString();
const ms = (text: string) => Date.parse(text);

type Json = Record<string, unknown>;

/** mulberry32, so that generated sessions never change. */
function random(seed: number): () => number {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

interface ModelRef {
	provider: string;
	model: string;
	api: string;
}
const M = {
	opus: { provider: "anthropic", model: "claude-opus-4-5", api: "anthropic-messages" },
	sonnet: { provider: "anthropic", model: "claude-sonnet-4-6", api: "anthropic-messages" },
	haiku: { provider: "anthropic", model: "claude-haiku-5-5", api: "anthropic-messages" },
	gpt: { provider: "openai", model: "gpt-5.4", api: "openai-responses" },
	sol: { provider: "openai", model: "gpt-6-sol", api: "openai-responses" },
	codex: { provider: "openai-codex", model: "gpt-6-sol", api: "openai-codex-responses" },
	copilot: { provider: "github-copilot", model: "claude-opus-4.5", api: "anthropic-messages" },
	argon: { provider: "google", model: "gemini-4-argon", api: "google-generative-ai" },
	antigravity: { provider: "antigravity-cli", model: "gemini-4-argon", api: "google-gemini-cli" },
	deepseek: { provider: "deepseek", model: "deepseek-v4-pro", api: "openai-completions" },
	flash: { provider: "deepseek", model: "deepseek-v4-flash", api: "openai-completions" },
	grok: { provider: "xai-oauth", model: "grok-4.6", api: "openai-responses" },
	grokMulti: { provider: "xai-oauth", model: "grok-4.20-multi-agent-0309", api: "openai-responses" },
	grokUnknown: { provider: "xai-oauth", model: "grok-made-up", api: "openai-responses" },
	custom: { provider: "Zed-custom", model: "house-model", api: "openai-completions" },
	jev: { provider: "typesafe", model: "jev-1.16.0", api: "typesafe" },
	openrouterJudge: { provider: "openrouter", model: "typesafe/jev-latest", api: "openrouter-decisions" },
} satisfies Record<string, ModelRef>;

/** Tokens of one request. `cost`: a total to record, a whole cost object, or `null` for none. */
interface Tokens {
	input?: unknown;
	output?: unknown;
	cacheRead?: unknown;
	cacheWrite?: unknown;
	totalTokens?: unknown;
	cost?: number | Json | null;
	extra?: Json;
}

function usage(tokens: Tokens): Json {
	const { input = 100, output = 50, cacheRead = 0, cacheWrite = 0, extra } = tokens;
	const sum = [input, output, cacheRead, cacheWrite].reduce<number>((a, b) => a + (typeof b === "number" ? b : 0), 0);
	const out: Json = { input, output, cacheRead, cacheWrite, totalTokens: "totalTokens" in tokens ? tokens.totalTokens : sum, ...extra };
	const cost = tokens.cost === undefined ? 0.01 : tokens.cost;
	if (typeof cost === "number") {
		// Eighths and halves, so that the parts add up without rounding.
		out.cost = { input: cost / 4, output: cost / 2, cacheRead: cost / 8, cacheWrite: cost / 8, total: cost };
	} else if (cost !== null) out.cost = cost;
	return out;
}

interface Call {
	name: string;
	args?: unknown;
	id?: string;
}
interface Reply extends Tokens {
	/** Left out of the message when null. */
	at?: number | null;
	id?: string;
	parent?: string | null;
	text?: string;
	calls?: Call[];
	duration?: number | null;
	ttft?: number | null;
	stop?: string | null;
	error?: string;
	tier?: string;
	/** Fields that overwrite those of the message. */
	message?: Json;
}
interface Result {
	at?: number;
	name?: string;
	error?: boolean;
	details?: Json;
	message?: Json;
	parent?: string;
	id?: string;
}

/** Writes one session journal the way omp does. Each entry is a second after the last unless it says otherwise. */
class Session {
	lines: string[] = [];
	last: string | null = null;
	clock: number;
	#next = 0;
	#names = new Map<string, string>();
	constructor(
		readonly tag: string,
		start: number,
		header: Json | null = {},
		title?: string,
	) {
		this.clock = start;
		if (title !== undefined) this.raw({ type: "title", v: 1, title, source: "auto", updatedAt: iso(start), pad: " ".repeat(12) });
		if (header) this.raw({ type: "session", version: 3, id: `${tag}-session`, timestamp: iso(start), cwd: "/work/shop", ...header });
	}
	raw(entry: unknown): this {
		this.lines.push(typeof entry === "string" ? entry : JSON.stringify(entry));
		return this;
	}
	wait(time: number): this {
		this.clock += time;
		return this;
	}
	to(at: number): this {
		this.clock = at;
		return this;
	}
	newId(): string {
		return `${this.tag}${(++this.#next).toString(16).padStart(4, "0")}`;
	}
	entry(type: string, fields: Json = {}, own: { id?: string; parent?: string | null; at?: number } = {}): string {
		this.clock = own.at ?? this.clock + 1000;
		const id = own.id ?? this.newId();
		this.raw({ type, id, parentId: own.parent === undefined ? this.last : own.parent, timestamp: iso(this.clock), ...fields });
		this.last = id;
		return id;
	}
	custom(customType: string, data: unknown): string {
		return this.entry("custom", { customType, data });
	}
	user(content: unknown, extra: Json = {}, own: { id?: string; parent?: string | null; at?: number } = {}): string {
		return this.entry("message", { message: { role: "user", content, timestamp: own.at ?? this.clock + 1000, ...extra } }, own);
	}
	/** An assistant message; returns its entry id. */
	reply(model: ModelRef, reply: Reply = {}): string {
		const at = reply.at === undefined ? this.clock + 1000 : reply.at;
		const content: Json[] = [];
		if (reply.text !== undefined || !reply.calls?.length) content.push({ type: "text", text: reply.text ?? "ok" });
		for (const call of reply.calls ?? []) {
			const id = call.id ?? `call_${this.tag}_${this.#next}_${content.length}`;
			this.#names.set(id, call.name);
			content.push({ type: "toolCall", id, name: call.name, arguments: call.args ?? {} });
		}
		const message: Json = { role: "assistant", content, api: model.api, provider: model.provider, model: model.model, usage: usage(reply) };
		const stop = reply.stop === undefined ? (reply.calls?.length ? "toolUse" : "stop") : reply.stop;
		if (stop !== null) message.stopReason = stop;
		if (reply.error) message.errorMessage = reply.error;
		if (at !== null) message.timestamp = at;
		if (reply.duration !== null) message.duration = reply.duration ?? 4000;
		if (reply.ttft !== null) message.ttft = reply.ttft ?? 350;
		if (reply.tier) message.serviceTier = reply.tier;
		return this.entry("message", { message: { ...message, ...reply.message } }, { id: reply.id, parent: reply.parent, at: at ?? undefined });
	}
	/** Ids of the tool calls in the last reply. */
	get calls(): string[] {
		for (let i = this.lines.length - 1; i >= 0; i--) {
			const entry = JSON.parse(this.lines[i]!);
			if (entry.message?.role === "assistant") return entry.message.content.filter((b: Json) => b.type === "toolCall").map((b: Json) => b.id);
		}
		return [];
	}
	result(callId: string, text: string | Json[], result: Result = {}): string {
		const at = result.at ?? this.clock + 1000;
		return this.entry(
			"message",
			{
				message: {
					role: "toolResult",
					toolCallId: callId,
					toolName: result.name ?? this.#names.get(callId) ?? "tool",
					content: typeof text === "string" ? [{ type: "text", text }] : text,
					...(result.details ? { details: result.details } : {}),
					isError: result.error ?? false,
					timestamp: at,
					...result.message,
				},
			},
			{ at, parent: result.parent, id: result.id },
		);
	}
	sideCall(purpose: unknown, model: ModelRef, fields: Json = {}, tokens: Tokens = {}): string {
		return this.entry("model_usage", { purpose, ...model, usage: usage({ input: 60, output: 6, cost: 0.001, ...tokens }), ...fields });
	}
	text(): string {
		return `${this.lines.join("\n")}\n`;
	}
}

// ---------------------------------------------------------------------------
// The tree

interface FileSpec {
	path: string;
	bytes: Buffer;
	/** Nanoseconds since 1970, as text: a double cannot hold them. */
	mtime: string;
}
const files: FileSpec[] = [];

/** `at` in ms, `nanos` more: real files have mtimes between two milliseconds. */
function add(file: string, content: string | Uint8Array, at: number, nanos = 0): void {
	files.push({ path: file, bytes: Buffer.from(content), mtime: String(BigInt(at) * 1_000_000n + BigInt(nanos)) });
}

const SHOP = "--work--shop--";
const NOTES = "-work-notes";
const LANE = "--work--shop--.worktrees--lane--src";
const TMP = "--tmp--scratch--";
const CAFE = "--work--café--";
const FORKS = "--work--forks--";
const REPO = "--repo--";
const MIXED = "--work--mixed--";
const TRACES = "--work--traces--";

/** Before sessions had versions or entry ids: nothing of it counts except what carries an id. */
function legacySessions(): void {
	const start = ms("2026-07-20T09:00:00.000Z");
	const s = new Session("leg1", start, null);
	s.raw({ type: "session", id: "leg1-session", timestamp: iso(start), cwd: "/work/shop", provider: "anthropic", modelId: "claude-opus-4-5", thinkingLevel: "off" });
	s.raw({ type: "message", timestamp: iso(start + 1000), message: { role: "user", content: "no ids here, fuck", timestamp: start + 1000 } });
	s.raw({ type: "message", timestamp: iso(start + 2000), message: { role: "assistant", content: [{ type: "toolCall", id: "call_leg1", name: "bash", arguments: { command: "ls" } }], ...M.opus, usage: usage({}), stopReason: "stop", timestamp: start + 2000 } });
	// Results need no id of their own.
	s.raw({ type: "message", timestamp: iso(start + 3000), message: { role: "toolResult", toolCallId: "call_leg1", toolName: "bash", content: [{ type: "text", text: "a.txt" }], isError: false, timestamp: start + 3000 } });
	s.raw({ type: "compaction", timestamp: iso(start + 4000), summary: "short", firstKeptEntryIndex: 1, tokensBefore: 9000 });
	add(`${SHOP}/2026-07-20T09-00-00-000Z_leg1.jsonl`, s.text(), start + 4000);

	// Version 2: ids, `hookMessage`, no title slot.
	const v2 = new Session("leg2", ms("2026-08-07T19:00:00.000Z"), { version: 2, title: "A version 2 session" });
	v2.user([{ type: "text", text: "please add " }, { type: "text", text: "a cart" }, { type: "image", data: "", mimeType: "image/png" }]);
	v2.reply(M.sonnet, { cost: 0.25, input: 1200, output: 300, cacheRead: 4000, cacheWrite: 200, calls: [{ name: "read", args: { path: "cart.ts" } }] });
	v2.result(v2.calls[0]!, "export {}");
	v2.entry("message", { message: { role: "hookMessage", customType: "note", content: "hi", display: true, timestamp: v2.clock } });
	// Inside the 90 days by minutes: the cutoff is 2026-08-07T20:20:30.250Z, and the hour is cut in two.
	v2.to(ms("2026-08-07T20:20:29.250Z")).reply(M.sonnet, { cost: 0.5, at: ms("2026-08-07T20:20:30.249Z") });
	v2.reply(M.sonnet, { cost: 0.75, at: ms("2026-08-07T20:20:30.250Z") });
	v2.reply(M.sonnet, { cost: 1, at: ms("2026-08-07T21:00:00.000Z") });
	add(`${SHOP}/2026-08-07T19-00-00-000Z_leg2.jsonl`, v2.text(), v2.clock);
}

/** Ordinary traffic over three months, so that every range, hour of the day and rollup has something in it. */
function traffic(): void {
	const next = random(20261105);
	const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
	const models = [M.opus, M.opus, M.sonnet, M.haiku, M.gpt, M.sol, M.codex, M.copilot, M.argon, M.deepseek, M.grok, M.custom];
	const tools = ["read", "bash", "edit", "grep", "Glob", "web_search", "mcp__tracker_list-issues", "eval", "task"];
	const prompts = ["add a test", "fix the build please", "no, that is not what i meant", "why did you delete it", "ugh", "ok", "run it again", "still broken", "looks good"];
	const folders = [SHOP, NOTES, LANE, TMP, CAFE];
	for (let n = 0; n < 24; n++) {
		const age = n < 6 ? n * 0.7 + 0.05 : n < 14 ? 4 + (n - 6) * 3.1 : 30 + (n - 14) * 7.3;
		const start = Math.floor(NOW - age * DAY - next() * 5 * HOUR);
		const tag = `tr${n.toString().padStart(2, "0")}`;
		const folder = folders[n % folders.length]!;
		const s = new Session(tag, start, { cwd: folder === NOTES ? "/work/notes" : folder === TMP ? "/tmp/scratch" : "/work/shop" }, n % 3 ? `Traffic ${n}` : undefined);
		const requests = 5 + Math.floor(next() * 7);
		for (let r = 0; r < requests && s.clock < NOW - 2 * HOUR; r++) {
			const model = pick(models);
			if (r % 2 === 0) s.user(pick(prompts));
			const calls = Array.from({ length: Math.floor(next() * 4) }, () => ({ name: pick(tools), args: { path: `src/${pick(["a", "b", "c"])}.ts`, i: "look" } }));
			const failed = next() < 0.12;
			s.reply(model, {
				input: Math.floor(next() * 4000),
				output: Math.floor(next() * 900),
				cacheRead: Math.floor(next() * 60_000),
				cacheWrite: Math.floor(next() * 3000),
				cost: next() < 0.5 ? null : Math.floor(next() * 1000) / 1000,
				duration: Math.floor(next() * 20_000),
				ttft: next() < 0.2 ? null : Math.floor(next() * 2000),
				calls: failed ? [] : calls,
				stop: failed ? "error" : undefined,
				error: failed ? "529 overloaded" : undefined,
			});
			if (!failed) for (const id of s.calls) s.result(id, "x".repeat(Math.floor(next() * 300)), { error: next() < 0.1 });
			s.wait(Math.floor(next() * 80 * MINUTE));
		}
		add(`${folder}/${iso(start).replace(/[:.]/g, "-")}_${tag}.jsonl`, s.text(), s.clock, n * 1001 + 7);
	}
}

/** Days on which clocks change: 2026-11-01 in New York, 2026-09-06 in Santiago, where midnight does not exist. */
function clockChanges(): void {
	const s = new Session("dst1", ms("2026-11-01T03:30:00.000Z"), {}, "Night of the clock change");
	s.user("work through the night");
	for (const at of ["03:59:59.999", "04:00:00.000", "05:30:00.000", "06:30:00.000", "07:15:00.000"]) {
		s.reply(M.opus, { at: ms(`2026-11-01T${at}Z`), cost: 0.125, input: 1000, output: 100, calls: [{ name: "bash", args: { command: `date # ${at}` } }] });
		s.result(s.calls[0]!, at);
	}
	s.reply(M.opus, { at: ms("2026-11-02T04:59:59.000Z"), cost: 0.125 });
	s.reply(M.opus, { at: ms("2026-11-02T05:00:00.000Z"), cost: 0.125 });
	add(`${SHOP}/2026-11-01T03-30-00-000Z_dst1.jsonl`, s.text(), s.clock);

	const santiago = new Session("dst2", ms("2026-09-06T02:00:00.000Z"), { cwd: "/work/café" });
	for (const at of ["2026-09-06T03:59:00.000Z", "2026-09-06T04:01:00.000Z", "2026-09-06T18:29:00.000Z", "2026-09-06T18:31:00.000Z", "2026-09-07T03:30:00.000Z"]) {
		santiago.user("weiter");
		santiago.reply(M.gpt, { at: ms(at), cost: 0.0625 });
	}
	add(`${CAFE}/2026-09-06T02-00-00-000Z_dst2.jsonl`, santiago.text(), santiago.clock);
}

/** Every way in which a request's price is found, or is not. */
function prices(): Session {
	const s = new Session("cost", ms("2026-11-04T01:00:00.000Z"), { cwd: "/work/mixed" }, "Prices");
	const none = { cost: null };
	const zero = { cost: 0 };
	s.user("what does it cost");
	// Recorded, absent and zero costs on a flat card.
	s.reply(M.opus, { cost: 1.5, input: 10_000, output: 2000 });
	s.reply(M.opus, { ...none, input: 10_000, output: 2000, cacheRead: 50_000, cacheWrite: 4000 });
	s.reply(M.opus, { ...zero, input: 10_000, output: 2000, cacheRead: 50_000, cacheWrite: 4000 });
	s.reply(M.opus, { ...none, input: 1000, cacheWrite: 4000, extra: { cttl: { ephemeral5m: 1000, ephemeral1h: 3000 } } });
	// Cost objects with parts missing.
	s.reply(M.opus, { cost: { total: 0.5 } });
	s.reply(M.opus, { cost: { input: 0.5, output: 0.25 } });
	s.reply(M.opus, { cost: {} });
	// Below and at the long-context threshold of a model that has one, and of one where it is inclusive.
	s.reply(M.haiku, { ...none, input: 1000, cacheRead: 99_000, output: 10 });
	s.reply(M.haiku, { ...none, input: 1001, cacheRead: 99_000, output: 10 });
	s.reply(M.grok, { ...zero, input: 100_000, cacheRead: 99_999, output: 1000 });
	s.reply(M.grok, { ...zero, input: 100_000, cacheRead: 100_000, output: 1000 });
	s.reply(M.grokMulti, { ...zero, input: 1000, cacheRead: 200, output: 500, totalTokens: 302_700, extra: { orchestration: { input: 300_000, output: 1000 } } });
	s.reply(M.grokMulti, { ...none, input: 1000, output: 500, totalTokens: undefined, extra: { orchestration: { input: 200, output: 10, cacheRead: 30 } } });
	// No price known: free for a custom model, unpriced for a subscription.
	s.reply(M.custom, { ...none, input: 5000 });
	s.reply(M.grokUnknown, { ...none, input: 5000 });
	s.reply(M.grokUnknown, { ...none, input: 0, output: 0 });
	// A subscription priced like the API of the same maker.
	s.reply(M.codex, { ...zero, input: 10_000, output: 1000, cacheRead: 2000 });
	s.reply(M.antigravity, { ...zero, input: 10_000, output: 1000 });
	// A price that depends on the hour (01:00-04:00 and 06:00-10:00 UTC on weekdays cost double) and on the day.
	for (const [at, tokens] of [
		["2026-11-04T03:59:59.999Z", none],
		["2026-11-04T04:00:00.000Z", none],
		["2026-11-04T06:00:00.000Z", none],
		["2026-11-04T07:00:00.000Z", zero],
	] as const) {
		s.reply(M.deepseek, { ...tokens, at: ms(at), input: 10_000, cacheRead: 100_000, output: 1000 });
	}
	// On Saturdays the whole day is cheap.
	s.reply(M.flash, { ...none, at: ms("2026-10-31T02:00:00.000Z"), input: 100_000 });
	s.reply(M.argon, { ...none, at: ms("2026-11-04T08:00:00.000Z"), input: 100_000, output: 5000 });
	// A clock that ran ahead: the price of December, and in every range.
	s.reply(M.argon, { ...none, at: ms("2026-12-02T08:00:00.000Z"), input: 100_000, output: 5000 });
	s.to(ms("2026-11-04T08:10:00.000Z"));
	// Without a time: unpriced on a card that needs one, priced on others. The time of the entry stands in for the message's.
	const undated = (id: string, model: ModelRef, tokens: Tokens, extra: Json = {}) =>
		s.raw({ type: "message", id, parentId: s.last, timestamp: "not a time", message: { role: "assistant", content: [], ...model, usage: usage(tokens), stopReason: "stop", ...extra } });
	undated("costnodate1", M.deepseek, { ...none, input: 10_000 });
	undated("costnodate2", M.deepseek, { ...zero, input: 10_000 }, { timestamp: 0 });
	undated("costnodate3", M.opus, { ...none, input: 10_000 });
	undated("costnodate4", M.argon, { ...none, input: 10_000 }, { timestamp: -5 });
	s.reply(M.deepseek, { ...none, at: null, input: 10_000 });
	s.reply(M.deepseek, { ...none, input: 10_000, message: { timestamp: 0 } });
	// Credits and premium requests.
	s.reply(M.copilot, { cost: 0, input: 3000, extra: { premiumRequests: 3, aiu: { nano: 1_234_567_890 } } });
	s.reply(M.copilot, { cost: 0, input: 3000, extra: { premiumRequests: 0.33, aiu: { nano: 0 } } });
	s.reply(M.copilot, { cost: 0, input: 3000, extra: { aiu: { nano: -4 } } });
	s.reply(M.copilot, { cost: 0, input: 3000, extra: { aiu: { nano: "12" } } });
	add(`${MIXED}/2026-11-04T01-00-00-000Z_cost.jsonl`, s.text(), ms("2026-11-04T08:30:00.000Z"), 123_456);
	return s;
}

function serviceTiers(): void {
	const s = new Session("tier", ms("2026-11-03T12:00:00.000Z"), { cwd: "/work/mixed" }, "Service tiers");
	const all = [M.gpt, M.codex, M.opus, M.argon, M.copilot, M.grok];
	for (const tier of ["priority", null, "flex", "openai-only", "claude-only", { openai: "ultrafast" }, { anthropic: "priority", google: "nonsense" }, "unheard-of"]) {
		s.entry("service_tier_change", { serviceTier: tier });
		for (const model of all) s.reply(model, { cost: 0.001 });
	}
	s.entry("service_tier_change", { serviceTier: null });
	for (const tier of ["priority", "fast", "ultrafast", "default", "flex", "bogus"]) for (const model of all) s.reply(model, { cost: 0.001, tier });
	s.entry("service_tier_change", { serviceTier: "priority" });
	// What the provider served wins over the setting, and a recorded count over both.
	s.reply(M.gpt, { tier: "default" });
	s.reply(M.gpt, { extra: { premiumRequests: 7 } });
	s.reply(M.gpt, { extra: { premiumRequests: 0 } });
	add(`${MIXED}/2026-11-03T12-00-00-000Z_tier.jsonl`, s.text(), s.clock);
}

function sideCalls(): void {
	const s = new Session("side", ms("2026-11-05T13:00:00.000Z"), { cwd: "/work/mixed" }, "Side channels");
	s.user("hello");
	for (const purpose of [
		"title", "title-fork", "title-drift", "job-widget", "job-caption", "task-completion-probe", "judge", "judge_batch", "find", "auto-thinking",
		"auto-graph", "auto-prewalk", "auto-parallel", "unexpected-stop", "memory", "memory-relevance", "ttsr", "composer-prediction", "cache-warm",
		"cache-warm:extension-override", "discarded-turn", "discarded-turn:retry", "Something New", ":odd", "", null, 7,
	]) s.sideCall(purpose, M.haiku);
	s.sideCall("judge", M.jev, { duration: 210, ttft: 200, judgment: { answers: { ok: { type: "yes_no", answer: true, confidence: 0.9 } } } }, { cost: null, input: 9000, output: 0 });
	s.sideCall("find", M.openrouterJudge, { duration: "210", stopReason: "error", errorMessage: "429 slow down", judgment: { answers: "none" } });
	s.sideCall("title", M.haiku, { duration: 900, ttft: 300, completion: { prompt: "Name it", reply: "A greeting" } });
	s.sideCall("title", M.haiku, { completion: { reply: 5 }, judgment: { answers: [1] } });
	s.sideCall("title", { ...M.haiku, model: undefined as unknown as string });
	s.entry("model_usage", { purpose: "title", ...M.haiku });
	s.reply(M.opus, { text: "Hello." });
	add(`${MIXED}/2026-11-05T13-00-00-000Z_side.jsonl`, s.text(), s.clock);
}

/** Lines that are not JSON, not objects, not UTF-8, or whose fields have the wrong type. */
function damaged(): void {
	const s = new Session("dama", ms("2026-11-05T11:00:00.000Z"), { cwd: "/work/mixed" }, "Damaged");
	s.user("start");
	s.raw("{ not json").raw("").raw("   ").raw("null").raw("0").raw("false").raw('""').raw("[]").raw('["type"]').raw("{}").raw('{"type":"message"}').raw('{"type":"message","id":"damax1"}').raw('{"type":"message","id":"damax2","message":null}');
	const bad = (over: Json, tokens: Tokens = {}) => s.reply(M.gpt, { ...tokens, cost: tokens.cost ?? 0.002, message: over });
	bad({}, { input: "10", output: 5 });
	bad({}, { input: null, output: 5, cacheRead: undefined, cacheWrite: {}, totalTokens: "99" });
	bad({}, { totalTokens: 0 });
	bad({}, { totalTokens: 1.5, input: 2.25 });
	bad({ usage: undefined });
	bad({ usage: "many" });
	bad({ usage: { input: 4 } });
	bad({ model: undefined });
	bad({ model: 5 });
	bad({ provider: null });
	bad({ api: undefined });
	bad({ stopReason: undefined });
	bad({ stopReason: undefined, errorMessage: "socket closed" });
	bad({ stopReason: "length", errorMessage: "" });
	bad({ stopReason: "aborted", duration: undefined, ttft: undefined });
	bad({ stopReason: "error", errorMessage: "400 \u001b[31mbad\u001b[0m \"request\"\nsecond line \u2028 ümlaut 🦀" });
	bad({ content: "not blocks" });
	bad({ content: null });
	bad({ content: [null, 5, "x", { type: "toolCall" }, { type: "toolCall", id: 5, name: "read" }, { type: "toolCall", id: "call_dama_noargs", name: "read" }, { type: "text", text: "fine" }] });
	s.result("call_dama_noargs", "ok");
	bad({ duration: 0 });
	bad({ duration: 1500.5, ttft: 0.25 });
	bad({ timestamp: ms("2026-11-05T11:01:00.000Z") + 0.5 });
	// Numbers that JSON may spell and no double holds.
	s.raw(JSON.stringify({ type: "message", id: "damahuge", parentId: s.last, timestamp: iso(s.clock + 500), message: { role: "assistant", content: [], ...M.gpt, usage: { input: 77, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 82 }, stopReason: "stop", timestamp: s.clock + 500 } }).replace('"input":77', '"input":1e999'));
	// The same key twice: the last one counts.
	s.raw(JSON.stringify({ type: "message", id: "damatwice", parentId: s.last, timestamp: iso(s.clock + 600), message: { role: "assistant", content: [], ...M.gpt, usage: usage({}), stopReason: "stop", timestamp: s.clock + 600 } }).replace('"provider":"openai"', '"provider":"nobody","provider":"openai"'));
	s.last = "damatwice";
	s.user("carriage return ahead");
	s.lines[s.lines.length - 1] += "\r";
	s.reply(M.gpt);
	s.lines[s.lines.length - 1] += "\r\r";
	// Empty ids, a wrong role, a user message without a usable time.
	s.raw({ type: "message", id: "", parentId: null, timestamp: iso(s.clock), message: { role: "user", content: "empty id" } });
	s.raw({ type: "message", id: "damarole", parentId: s.last, timestamp: iso(s.clock), message: { role: "developer", content: "x" } });
	s.raw({ type: "message", id: "damausertime", parentId: s.last, timestamp: "yesterday", message: { role: "user", content: "when was this?", timestamp: s.clock } });
	s.raw({ type: "message", id: "damatime2", parentId: s.last, timestamp: "2026-11-05", message: { role: "user", content: "a date alone is midnight in UTC" } });
	s.raw({ type: "message", id: "damatime3", parentId: s.last, timestamp: "2026-11-05T06:00:00", message: { role: "user", content: "without a zone it is local time" } });
	const text = Buffer.from(s.text());
	// A byte order mark ahead of a line, and bytes that are not UTF-8 within a string.
	const marked = Buffer.concat([
		Buffer.from([0xef, 0xbb, 0xbf]),
		Buffer.from(`${JSON.stringify({ type: "message", id: "damabom", parentId: null, timestamp: iso(s.clock + 1000), message: { role: "user", content: "behind a mark" } })}\n`),
	]);
	const line = Buffer.from(`${JSON.stringify({ type: "message", id: "damautf8", parentId: null, timestamp: iso(s.clock + 2000), message: { role: "user", content: "broken ## text ## here" } })}\n`);
	for (let i = line.indexOf("##"); i >= 0; i = line.indexOf("##")) line.set([0xe2, 0x82], i);
	add(`${MIXED}/2026-11-05T11-00-00-000Z_dama.jsonl`, Buffer.concat([text, marked, line]), ms("2026-11-05T11:10:00.000Z"), 1);
	add(`${MIXED}/empty.jsonl`, "", ms("2026-11-05T11:20:00.000Z"));
	add(`${MIXED}/blank.jsonl`, "\n\n\r\n", ms("2026-11-05T11:21:00.000Z"));
	add(`${MIXED}/title-only.jsonl`, `${JSON.stringify({ type: "title", v: 1, title: "Nothing else" })}\n`, ms("2026-11-05T11:22:00.000Z"));
	// Not transcripts, or not where transcripts are.
	add(`${MIXED}/notes.txt`, "text\n", ms("2026-11-05T11:23:00.000Z"));
	add("stray.jsonl", text, ms("2026-11-05T11:24:00.000Z"));
}

/** Names, arguments and results of tool calls. */
function toolCalls(): void {
	const s = new Session("tool", ms("2026-11-05T14:00:00.000Z"), {}, "Tool calls");
	s.user("use the tools");
	s.reply(M.opus, {
		cost: 0.3,
		input: 900,
		output: 90,
		calls: [
			{ name: "read", args: { path: "src/ä🦀.ts", i: "look" } },
			{ name: 'bash command="ls -la"', args: { command: "ls -la" } },
			{ name: "  grep  ", args: { pattern: "x", path: "src" } },
			{ name: "$$$", args: {} },
			{ name: "übung", args: {} },
			{ name: "   ", args: {} },
			{ name: "mcp__tracker.list:open-issues", args: null },
		],
	});
	const [read, bash, grep, garbage, , , mcp] = s.calls;
	s.result(read!, "one\ntwo 🦀\n");
	s.result(bash!, "denied", { error: true });
	s.result(grep!, "skipped", { error: true, details: { __synthetic: true, executed: false } });
	s.result(garbage!, "never stored");
	s.result(mcp!, [{ type: "text", text: "a" }, { type: "image", data: "AAAA", mimeType: "image/png" }, { type: "text", text: "bcd" }, null as unknown as Json, { type: "text", text: 5 }]);
	// The first result counts.
	s.result(read!, "a later result for the same call");
	s.result("", "no call id");
	s.result("call_of_another_session", "no such call");
	s.reply(M.gpt, { cost: 0.02, calls: [{ name: "todo", args: { items: [] } }, { name: "todo", args: { items: [1, 2.5, "x"] }, id: read }] });
	s.result(s.calls[0]!, "x", { error: true, details: { __synthetic: true, executed: true } });
	// Arguments count in the form JSON.stringify gives them: numeric keys first, numbers in their shortest form.
	s.reply(M.gpt, { cost: 0.02, calls: [{ name: "write", args: { b: "SWAP", "10": 1, "2": "\u2028 é 🦀", a: { z: null } }, id: "call_tool_numbers" }] });
	s.lines[s.lines.length - 1] = s.lines[s.lines.length - 1]!.replace('"SWAP"', "[1.0,1e3,1e21,0.1e-6,-0.0,12345678901234567890]");
	s.reply(M.gpt, { cost: 0, input: 0, output: 0, calls: [{ name: "never_answered", args: { x: 1 } }] });
	s.reply(M.grokUnknown, { cost: null, input: 40, calls: [{ name: "read" }, { name: "read" }, { name: "read" }] });
	add(`${SHOP}/2026-11-05T14-00-00-000Z_tool.jsonl`, s.text(), s.clock);
}

function approvals(): void {
	const s = new Session("appr", ms("2026-11-05T15:00:00.000Z"), {}, "Approvals");
	s.user("may i");
	const asked = (data: Json, own: Json = {}) => s.entry("custom", { customType: "tool_approval_requested", data, ...own });
	const answered = (data: Json) => s.entry("custom", { customType: "tool_approval_resolved", data });
	const at = iso(s.clock);
	asked({ toolCallId: "ap1", toolName: "bash", approvalMode: "write", reason: "unmatched command", requestedAt: at });
	answered({ toolCallId: "ap1", toolName: "bash", approved: true, resolvedAt: iso(s.clock + 3500) });
	asked({ toolCallId: "ap2", parentToolCallId: "ev1", toolName: "bash rm -rf", approvalMode: "always", requestedAt: "soon" });
	answered({ toolCallId: "ap2", toolName: "bash", approved: false, reason: "no", resolvedAt: 5 });
	// Only half of a pair; the second half of `ap3` comes with the second sync.
	asked({ toolCallId: " ap3 ", toolName: "edit", reason: "" });
	answered({ toolCallId: "ap4", toolName: "write", approved: true });
	// Asked twice: the later values win within one read.
	asked({ toolCallId: "ap5", toolName: "read", approvalMode: "write", requestedAt: at });
	asked({ toolCallId: "ap5", toolName: "bash", approvalMode: "always" });
	// None of these counts.
	asked({ toolName: "bash" });
	asked({ toolCallId: "ap6", toolName: "" });
	answered({ toolCallId: "ap7", toolName: "bash", approved: "false" });
	s.entry("custom", { customType: "tool_approval_resolved", data: null });
	s.entry("custom", { customType: "tool_approval_resolved", data: [1] });
	s.entry("custom", { customType: "tool_approval_other", data: { toolCallId: "ap8", toolName: "bash" } });
	s.raw({ type: "custom", customType: "tool_approval_requested", id: "apprnotime", data: { toolCallId: "ap9", toolName: "bash" } });
	add(`${SHOP}/2026-11-05T15-00-00-000Z_appr.jsonl`, s.text(), s.clock);
}

/** What a user may write, for each signal at least one text that has it and one that nearly does. */
export const PROMPTS: string[] = [
	"Please rename the variable to total.",
	"WHY DID YOU DELETE THE FILE",
	"WHAT THE HELL IS THIS. STOP IT NOW! ok",
	"CMOOON",
	"NOOO",
	"use JSON",
	"HOME=/tmp make",
	"Follow AGENTS.md and README.MD now",
	"ÄRGER ÜBER ÄÖÜ",
	"ＦＵＬＬ ＷＩＤＴＨ LETTERS",
	"fuck this",
	"what the fucking hell, damn it",
	"the classic assassin passes",
	"Scunthorpe is a town",
	"shit_happens and shit-happens",
	"WTF is that",
	"it sucks, jesus christ",
	"noooo",
	"ahhh ugh argh grrr",
	"stooop whyyy fuuuck wtfff omggg yesss goddd bruhh",
	"dude, really",
	"what???",
	"no!!!111",
	"really?!?1",
	"hmm :( ok",
	"foo:(bar)",
	"done.:-(((",
	"no, that is wrong",
	"no extensions to the page",
	"no-op change",
	"no - not that",
	"nope",
	"nah leave it",
	"nvm",
	"Wrong file",
	"incorrect",
	"nobody asked",
	"nou i meant the other one",
	"  no",
	"no\u2014wait",
	"that's not what i asked",
	"that\u2019s not right",
	"not what i wanted",
	"this makes no sense, makes zero sense",
	"i said blue",
	"like i said, as i told you",
	"i asked the committee",
	"i asked you twice",
	"i already told them",
	"it still doesn't work",
	"it still doesn\u2019t work and still isnt right",
	"still works",
	"still the   same",
	"you didn't read it",
	"you did not run the tests, you broke it, you always do",
	"you can start",
	"why would you do that",
	"why did u do that",
	"why are you slow",
	"stop guessing",
	"Fine. stop guessing",
	"please stop guessing",
	"line one\nstop editing\nline three",
	"line one\nyou broke it",
	"one\ntwo\nfuck",
	"\n\none\n\n\ntwo wtf\n\n",
	"```\nFUCK THIS SHIT\n```\nplease run it",
	"```\nnot closed FUCK",
	"<log>YOU BROKE IT</log> look",
	"<a b=\"c\">wtf</a> <br/> and <open>",
	"`fuck` is a word",
	"see https://example.com/fuck?you=broke now",
	"@src/fuck.ts explain",
	"mail me@fuck.example",
	"> you broke it\nsays he",
	"[Image #1]\n[Image #2] ugh",
	"\u001b[31mERROR FAILED BUILD\u001b[0m",
	"fuck\u00a0off\u2003now",
	"tab\tseparated\u2028words\u2029here",
	"🦀🦀 crab words 🦀",
	"İstanbul ſhit ſtupid \u212aill",
	"éfuck fucké",
	"eff that, frickin heck",
	"why did you do that again",
	"why did you do that again",
	"STOP. DOING. THAT.",
	"v1.2.3 vs Bun.file and foo.bar.baz!",
	"ok 1.",
	"   \n\t ",
	"<only><markup/></only>",
	"\u200bfuck",
];

function userMessages(): void {
	const models = [M.opus, M.gpt, { ...M.gpt, model: "gpt-5.4-mini" }, { ...M.copilot }, M.sol, { ...M.opus, model: "claude-opus-4-5-20251101" }, M.custom, M.flash, { provider: "openrouter", model: "deepseek/deepseek-v4-flash", api: "openai-completions" }, { ...M.custom, model: "gpt-5.4" }];
	const s = new Session("user", ms("2026-11-05T09:00:00.000Z"), { cwd: "/work/notes" }, "What people write");
	PROMPTS.forEach((prompt, i) => {
		s.user(i % 4 === 3 ? [{ type: "text", text: prompt }] : prompt);
		// Every seventh gets no reply before the next one: the reply then belongs to that.
		if (i % 7 !== 6) s.reply(models[i % models.length]!, { cost: 0.001 });
	});
	// Messages that no one typed, or that hold no text.
	s.user("fuck, synthetic", { synthetic: true });
	s.user("fuck, from an agent", { attribution: "agent" });
	s.user("typed by the user, damn", { attribution: "user" });
	s.user([{ type: "image", data: "", mimeType: "image/png" }]);
	s.user([]);
	s.user({ text: "neither text nor blocks" });
	s.user([null, "x", { type: "text" }, { type: "text", text: "joined " }, { type: "text", text: "without a gap" }]);
	// Judged prose ends after 4000 UTF-16 units: here in the middle of a crab.
	s.user(`${"long prose ".repeat(363)}abcdef🦀 and more, damn`);
	s.reply(M.opus, { cost: 0.001 });
	add(`${NOTES}/2026-11-05T09-00-00-000Z_user.jsonl`, s.text(), s.clock);

	// Which reply belongs to which message.
	const r = new Session("repl", ms("2026-11-05T10:30:00.000Z"), { cwd: "/work/notes" }, "Replies");
	const u1 = r.user("why is this still broken");
	r.entry("custom_message", { customType: "fleet-moment", content: "load is fine", display: false });
	r.entry("custom", { customType: "committed-head", data: {} });
	r.entry("thinking_level_change", { thinkingLevel: "high" });
	r.sideCall("title", M.haiku);
	const a1 = r.reply(M.gpt);
	r.user("abandoned");
	r.custom("committed-head", {});
	const a2 = r.reply(M.sonnet, { parent: a1 });
	const u3 = r.user("answered on a branch", {}, { parent: a2 });
	r.entry("message", { message: { role: "bashExecution", command: "ls", output: "" } });
	const a3 = r.reply(M.sol, { parent: u3 });
	r.user("then a skill", {}, { parent: a3 });
	r.entry("custom_message", { customType: "skill-prompt", content: "run", display: true, attribution: "user" });
	r.reply(M.sol);
	r.user("then a clear");
	r.entry("reset_boundary");
	r.reply(M.sol);
	r.user("then a skill of the agent");
	r.entry("custom_message", { customType: "skill-prompt", content: "run", display: true, attribution: "agent" });
	r.reply(M.sol);
	// Two replies to one message: the first in the file names the model.
	const u6 = r.user("two replies");
	r.reply(M.opus, { parent: u6 });
	r.reply(M.gpt, { parent: u6 });
	r.user("a reply without a model");
	r.reply(M.gpt, { message: { model: "" } });
	r.reply(M.opus, { parent: u1 });
	// The reply comes with the second sync.
	r.user("wait for it");
	r.custom("committed-head", {});
	add(`${NOTES}/2026-11-05T10-30-00-000Z_repl.jsonl`, r.text(), r.clock);
}

/** Forks copy entries with their ids: each request counts once, for one of the files. */
function forks(): void {
	const start = ms("2026-11-02T10:00:00.000Z");
	const copied = (from: Session, count: number, header: Json) => [
		JSON.stringify({ type: "title", v: 1, title: "", updatedAt: iso(start), pad: "" }),
		JSON.stringify({ type: "session", version: 3, timestamp: iso(start + HOUR), cwd: "/work/forks", ...header }),
		...from.lines.slice(2, 2 + count),
	];
	const parent = (tag: string) => {
		const p = new Session(tag, start, { cwd: "/work/forks" }, `Parent ${tag}`);
		p.user("copied prompt, damn");
		p.reply(M.gpt, { cost: 0.03, calls: [{ name: "read", args: { path: "a.ts" } }] });
		const call = p.calls[0]!;
		p.custom("tool_approval_requested", { toolCallId: call, toolName: "read", requestedAt: iso(p.clock) });
		p.result(call, "export {}");
		p.entry("compaction", { summary: "s", firstKeptEntryId: p.last, tokensBefore: 100_000, tokensAfter: 20_000, method: "snapcompact" });
		p.reply(M.gpt, { cost: 0.05 });
		return p;
	};
	const own = (s: Session, tag: string) => {
		const f = new Session(tag, start + HOUR, null);
		f.last = s.last;
		f.user("a prompt of the fork");
		f.reply(M.gpt, { cost: 0.07 });
		return f.lines;
	};
	const zeroed = (line: string) => {
		const entry = JSON.parse(line);
		if (entry.message?.usage) entry.message.usage.cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
		return JSON.stringify(entry);
	};
	const text = (lines: string[]) => `${lines.join("\n")}\n`;

	// Both idle: born first, the parent keeps what the fork copied.
	const a = parent("fa");
	add(`${FORKS}/01_fa.jsonl`, a.text(), start + DAY);
	add(`${FORKS}/02_fa-fork.jsonl`, text([...copied(a, 6, { id: "fa-fork", parentSession: "fa-session" }), ...own(a, "fb")]), start + DAY + 1000);
	// The fork was touched today and is read first: it owns the copies, and the parent only what follows them.
	const c = parent("fc");
	add(`${FORKS}/03_fc.jsonl`, c.text(), start + DAY);
	add(`${FORKS}/04_fc-fork.jsonl`, text([...copied(c, 5, { id: "fc-fork", parentSession: "fc-session" }), ...own(c, "fd")]), NOW - 2 * HOUR);
	// A clone with a mark says which entries are copies. Read first all the same, it leaves them to the parent.
	const e = parent("fe");
	add(`${FORKS}/05_fe.jsonl`, e.text(), start + DAY);
	add(
		`${FORKS}/06_fe-tan.jsonl`,
		text([...copied(e, 6, { id: "fe-tan", parentSession: "fe-session", inheritedThroughEntryId: e.last }).map(zeroed), ...own(e, "ff")]),
		NOW - 2 * HOUR + 1000,
	);
	// An older clone has a boundary entry instead.
	const g = parent("fg");
	add(`${FORKS}/07_fg.jsonl`, g.text(), start + DAY);
	add(
		`${FORKS}/08_fg-tan.jsonl`,
		text([
			...copied(g, 6, { id: "fg-tan", parentSession: "fg-session" }).map(zeroed),
			JSON.stringify({ type: "custom", id: "fgbound", parentId: g.last, timestamp: iso(start + HOUR), customType: "tan-fork-boundary", data: "fg-tan" }),
			...own(g, "fh"),
		]),
		NOW - 2 * HOUR + 2000,
	);
	// The mark names an entry that is not there: everything counts.
	const i = parent("fi");
	i.lines[1] = JSON.stringify({ ...JSON.parse(i.lines[1]!), inheritedThroughEntryId: "gone" });
	add(`${FORKS}/09_fi.jsonl`, i.text(), start + DAY + 2000);
}

function compactions(): void {
	const s = new Session("comp", ms("2026-11-04T16:00:00.000Z"), {}, "Compactions");
	const compact = (fields: Json) => s.entry("compaction", { summary: "s", firstKeptEntryId: s.last, ...fields });
	s.user("go on");
	compact({ tokensBefore: 180_000, tokensAfter: 30_500, method: "snapcompact" });
	compact({ tokensBefore: 180_000, tokensAfter: 30_000, method: "summary" });
	compact({ tokensBefore: 180_000, method: "snapcompact" });
	compact({ tokensBefore: 1000, tokensAfter: 1500, method: "snapcompact" });
	compact({ tokensBefore: 999.5, tokensAfter: 1, method: "snapcompact" });
	compact({ tokensBefore: "9", tokensAfter: 1, method: "snapcompact" });
	s.raw({ type: "compaction", id: "compnotime", parentId: s.last, timestamp: "?", tokensBefore: 5000, tokensAfter: 10, method: "snapcompact" });
	s.reply(M.opus);
	add(`${LANE}/2026-11-04T16-00-00-000Z_comp.jsonl`, s.text(), s.clock);
	const t = new Session("comt", ms("2026-10-20T16:00:00.000Z"), { cwd: "/tmp/scratch" });
	t.user("scratch");
	t.entry("compaction", { summary: "s", tokensBefore: 64_000, tokensAfter: 8000, method: "snapcompact" });
	t.reply(M.opus);
	add(`${TMP}/2026-10-20T16-00-00-000Z_comt.jsonl`, t.text(), t.clock);
}

/** A session with everything the trace view draws, and children of every kind. */
function traces(): void {
	const start = ms("2026-11-05T17:00:00.000Z");
	const s = new Session("root", start, { cwd: "/work/traces", title: "Old name" }, "Traces: ünïcode 🦀");
	s.entry("model_change", { model: "anthropic/claude-opus-4-5", role: "default" });
	s.entry("thinking_level_change", { thinkingLevel: "high" });
	s.entry("mode_change", { mode: "plan" });
	s.raw({ type: "model_change", id: "rootnomodel", parentId: s.last, timestamp: iso(s.clock) });
	s.last = "rootnomodel";
	// The label ends after 80 UTF-16 units, here within a crab.
	s.user(`Build   the\n\tthing ${"and ".repeat(15)}zz🦀 then rest`);
	s.reply(M.opus, {
		duration: 8000,
		text: "  I will\nstart.  ",
		calls: [
			{ name: "bash", args: { command: "make  all" }, id: "tr_bash" },
			{ name: "read", args: { path: "a.ts" }, id: "tr_read" },
			{ name: "task", args: { tasks: [{ name: "Worker" }] }, id: "tr_task" },
			{ name: "bash", args: { command: "sleep 100", async: true }, id: "tr_async" },
			{ name: "x".repeat(90), args: { a: "b".repeat(200) }, id: "tr_long" },
		],
	});
	const started = (toolCallId: string, args: unknown, after: number, extra: Json = {}) =>
		s.custom("tool_execution_start", { toolCallId, toolName: "x", startedAt: iso(s.clock + after), args, ...extra });
	started("tr_bash", { command: "make  all" }, 100);
	started("tr_read", { path: "a.ts" }, 150);
	started("tr_task", {}, 200, { intent: "hand  over" });
	s.custom("tool_execution_start", { toolCallId: "tr_async", startedAt: "??", args: { command: "   " }, intent: "wait" });
	s.custom("tool_execution_start", { toolCallId: 7 });
	s.result("tr_bash", "ok", { at: s.clock + 4000 });
	s.result("tr_read", "no such file", { error: true });
	s.result("tr_async", "started", { details: { async: { state: "running", jobId: "bg_1", type: "bash" } } });
	s.result("tr_task", "done", {
		at: s.clock + 60_000,
		details: {
			results: [
				{ id: "Worker", agent: "task", task: "Do   the work", durationMs: 45_000 },
				{ id: "Gone", agent: "scout", durationMs: 1200 },
				{ id: "Unknown" },
				{ agent: "no id" },
				null,
			],
		},
	});
	s.result("tr_long", "x");
	s.wait(30_000).entry("custom_message", { customType: "async-result", content: "finished", display: true, details: { jobs: [{ jobId: "bg_1" }, { jobId: "bg_none" }, 5] } });
	s.reply(M.opus, { duration: null, message: { completedAt: s.clock + 9000 } });
	// Jobs closed by a wait, by a cancel, and never.
	s.user([{ type: "image" }, { type: "text", text: "   " }, { type: "text", text: "second turn" }]);
	s.reply(M.gpt, { calls: ["j1", "j2", "j3", "j1b"].map(id => ({ name: "bash", args: { command: id }, id: `tr_${id}` })) });
	for (const id of ["j1", "j2", "j3"]) s.result(`tr_${id}`, "started", { details: { async: { state: "running", jobId: id } } });
	s.reply(M.gpt, { calls: [{ name: "wait", id: "tr_wait" }, { name: "write", args: { path: "proc://j2/kill" }, id: "tr_kill" }] });
	s.result("tr_wait", "j1 done", { details: { op: "wait", jobs: [{ id: "j1", status: "completed", settledAtMs: s.clock - 500 }, { id: "j3", status: "running" }, { id: 4 }] } });
	s.result("tr_kill", "killed", { details: { proc: { op: "cancel", jobs: [{ id: "j2", status: "cancelled" }] } } });
	// The id of a finished job may come back.
	s.result("tr_j1b", "started", { details: { async: { state: "running", jobId: "j1" } } });
	s.entry("compaction", { summary: "s", tokensBefore: 141_500, tokensAfter: 999 });
	s.entry("compaction", { summary: "s", tokensBefore: "x" });
	s.entry("reset_boundary");
	// A branch that was left: it is not part of the trace, but its requests count in the statistics.
	const fork = s.last;
	s.user("a branch that was left");
	s.reply(M.opus, { cost: 0.4, calls: [{ name: "bash", id: "tr_left" }] });
	s.user("the branch that stayed", {}, { parent: fork });
	s.reply(M.opus, { stop: "error", error: "500", duration: 0 });
	s.reply(M.grokUnknown, { cost: null, input: 5000 });
	s.reply(M.deepseek, { cost: null, input: 500 });
	s.reply(M.opus, { at: null, duration: 3000, cost: null, totalTokens: undefined });
	s.user("a machine wrote this", { synthetic: true });
	s.reply(M.opus, { calls: [{ name: "bash", args: { command: "tail -f" }, id: "tr_pending" }, { name: "bash", id: "tr_lost" }] });
	s.custom("session_exit", { kind: "sigterm", recordedAt: iso(s.clock + 7000), pendingToolCalls: [{ toolCallId: "tr_pending" }, {}, 4] });
	add(`${TRACES}/2026-11-05T17-00-00-000Z_root.jsonl`, s.text(), s.clock + 60_000, 500_000);

	const base = `${TRACES}/2026-11-05T17-00-00-000Z_root`;
	const child = (tag: string, at: number, init: Json | null) => {
		const c = new Session(tag, at, { cwd: "/work/traces" });
		if (init) c.entry("session_init", { systemPrompt: "x", task: "t", tools: [], ...init });
		c.user("do the work");
		c.reply(M.sonnet, { cost: 0.02, calls: [{ name: "grep", args: { pattern: "x" } }] });
		c.result(c.calls[0]!, "found");
		c.reply(M.sonnet, { cost: 0.03 });
		return c;
	};
	add(`${base}/Worker.jsonl`, child("chwo", start + 20_000, { agent: "task", resolvedModel: "anthropic/claude-sonnet-4-6" }).text(), start + 70_000);
	add(`${base}/Worker/Nested.jsonl`, child("chne", start + 24_000, { agent: "scout" }).text(), start + 71_000);
	add(`${base}/Worker/Nested/__advisor.jsonl`, child("chna", start + 25_000, null).text(), start + 72_000);
	add(`${base}/__advisor.jsonl`, child("chad", start + 30_000, null).text(), start + 73_000);
	add(`${base}/__advisor.arch.jsonl`, child("chaa", start + 31_000, null).text(), start + 74_000);
	add(`${base}/__advisor-2.jsonl`, child("cha2", start + 32_000, null).text(), start + 75_000);
	add(`${base}/Silent.jsonl`, `${JSON.stringify({ type: "session", version: 3, id: "silent", timestamp: iso(start), cwd: "/" })}\n`, start + 76_000);
	add(`${base}/Packed.jsonl.gz`, Bun.gzipSync(child("chgz", start + 40_000, { agent: "packed" }).text()), start + 77_000);
	add(`${base}/Worker.jsonl.1.bak`, "backup\n", start + 78_000);
	// Never read: artifacts, packages, and what an interrupted `omp gc` left.
	const stray = child("stra", start, null).text();
	add(`${base}/local/copy.jsonl`, stray, start + 79_000);
	add(`${base}/node_modules/copy.jsonl`, stray, start + 80_000);
	add(`${TRACES}/.omp-gc-compress-ab12/copy.jsonl`, stray, start + 81_000);
	// Compressed sessions are listed and drawn, but not synced.
	const packed = child("pack", ms("2026-10-01T08:00:00.000Z"), null);
	packed.lines.unshift(JSON.stringify({ type: "title", v: 1, title: "Packed away" }));
	add(`${TRACES}/2026-10-01T08-00-00-000Z_pack.jsonl.gz`, Bun.gzipSync(packed.text()), packed.clock);

	// Without spans; and spans without times.
	add(`${TRACES}/2026-11-05T16-00-00-000Z_none.jsonl`, `${JSON.stringify({ type: "session", version: 3, id: "none", timestamp: "2026-11-05T16:00:00.000Z", cwd: "/work/traces", title: "Header only" })}\n`, start - 1000);
	const undated = new Session("unda", start, null);
	undated.raw({ type: "message", id: "un1", parentId: null, message: { role: "user", content: "when?" } });
	undated.raw({ type: "message", id: "un2", parentId: "un1", message: { role: "assistant", content: [], ...M.flash, usage: usage({ cost: null, input: 10_000 }), stopReason: "stop" } });
	undated.raw({ type: "message", id: "un3", parentId: "un2", message: { role: "assistant", content: "x", model: 5, usage: { totalTokens: 5, cost: { total: "1" } }, timestamp: start + 5000 } });
	undated.raw({ type: "message", id: "un4", parentId: "un4", message: { role: "assistant", content: [{ type: "toolCall", id: "un_c", name: "read" }], ...M.opus, completedAt: start + 9000, duration: 2000, usage: usage({}) } });
	add(`${TRACES}/undated.jsonl`, undated.text(), start - 2000);
}

/** Bytes after the last newline that are not yet a whole entry; the second sync finds the rest. */
let unfinishedRest = "";
function unfinished(): void {
	const s = new Session("unfi", ms("2026-11-05T19:30:00.000Z"), {}, "Being written");
	s.user("are you there");
	s.reply(M.opus, { cost: 0.02 });
	s.user("and now?");
	const whole = s.text();
	s.reply(M.opus, { cost: 0.04, text: "half a crab 🦀 and more" });
	const line = Buffer.from(s.lines.at(-1)!);
	const cut = line.indexOf(Buffer.from("🦀")) + 2;
	add(`${SHOP}/2026-11-05T19-30-00-000Z_unfi.jsonl`, Buffer.concat([Buffer.from(whole), line.subarray(0, cut)]), NOW - 30 * MINUTE);
	unfinishedRest = line.subarray(cut).toString("latin1");

	// A last line without a newline that is whole counts at once.
	const t = new Session("nonl", ms("2026-11-05T19:50:00.000Z"), {});
	t.user("no newline at the end");
	t.reply(M.sonnet, { cost: 0.03, duration: 1000 });
	t.to(NOW - 4 * MINUTE).reply(M.sonnet, { cost: 0.03, stop: "error", error: "overloaded", calls: [] });
	add(`${SHOP}/2026-11-05T19-50-00-000Z_nonl.jsonl`, t.text().trimEnd(), NOW - 4 * MINUTE);
}

// ---------------------------------------------------------------------------
// Spotlight

interface Shape {
	inTokens: number;
	outTokens: number;
	plain?: number;
	capped?: number;
	steps?: string[];
	original?: Json;
	cost?: number;
	ms?: number;
	failures?: number;
	causes?: Json;
	holdout?: boolean;
	gated?: boolean;
	scoreFree?: boolean;
	/** Leave out the journal entry, or the details of the result. */
	noEntry?: boolean;
	noDetails?: boolean;
}

class Spotlight extends Session {
	marker(): this {
		this.custom("spotlight:session", { tools: ["read", "bash", "eval", "grep"], model: "whiskers-latest", holdout: 0.1, scoreFree: 0.1 });
		return this;
	}
	fields(shape: Shape, text: string): Json {
		const hidden = shape.holdout || shape.gated || shape.capped !== undefined;
		return {
			steps: shape.steps ?? (shape.original ? ["window"] : ["none"]),
			inChars: shape.inTokens * 4,
			outChars: hidden || !shape.original ? (hidden ? shape.outTokens : shape.inTokens) * 4 : text.length,
			inTokens: shape.inTokens,
			outTokens: shape.outTokens,
			...(shape.plain === undefined ? {} : { plainChars: shape.plain * 4, plainTokens: shape.plain }),
			...(shape.capped === undefined ? {} : { cappedChars: shape.capped * 4, cappedTokens: shape.capped }),
			...(shape.holdout ? { holdout: true } : {}),
			...(shape.gated ? { gated: true } : {}),
			...(shape.scoreFree ? { scoreFree: true } : {}),
		};
	}
	shape(toolCallId: string, tool: string, shape: Shape, text: string): void {
		const failures = shape.failures ?? 0;
		this.custom("spotlight:shape", {
			toolCallId,
			tool,
			...this.fields(shape, text),
			ms: shape.ms ?? 120,
			spotlight: { calls: (shape.cost ? 1 : 0) + failures, failures, ...(shape.causes ? { failureCauses: shape.causes } : {}), ms: shape.ms ?? 90, tokens: shape.inTokens, costUsd: shape.cost ?? 0 },
			stats: {},
		});
	}
	details(tool: string, shape: Shape, text: string): Json {
		return { spotlight: { tool, ...this.fields(shape, text), ...(shape.original ? { original: { start: 1, heat: "", ...shape.original } } : {}) } };
	}
	/** One request with one call and its result. Returns the call's id. */
	call(name: string, args: Json, text = "ok", shape?: Shape, prompt: Tokens = {}): string {
		this.reply(M.opus, { input: 500, cacheRead: 10_000, cacheWrite: 500, output: 200, cost: 0.016, calls: [{ name, args }], ...prompt });
		const id = this.calls[0]!;
		if (shape && !shape.noEntry) this.shape(id, name, shape, text);
		this.result(id, text, shape && !shape.noDetails ? { details: this.details(name, shape, text) } : {});
		return id;
	}
}

/** Lines of an original: `n` of them, with `special` at 1-based positions. */
function original(n: number, special: Record<number, string> = {}): string {
	return Array.from({ length: n }, (_, i) => special[i + 1] ?? `line ${i + 1} of ${n}`).join("\n");
}

const CONTROL = "@@";
/** Rows of the newest edit format. The first characters are apart, so that no tool takes this file for a patch. */
const colon = (rows: string[]) => rows.map(row => row.replace(/^:(?=(?:open|find|repn?|before|after|begin|end)\b)/, `${CONTROL}:`)).join("\n");

function spotlight(): void {
	const start = ms("2026-11-03T09:00:00.000Z");
	const window = (over: Json = {}): Json => ({ url: "local://0.log", lines: 101, start: 100, path: "src/a.ts", kept: [[1, 20], [80, 101]], ...over });
	const cutRead = (s: Spotlight, saved = 2000, over: Json = {}) =>
		s.call("read", { path: "src/a.ts:100-200" }, "100\tconst a = 1;\n… [120-178] (read local://0.log:21-79)\n179\tconst z = 2;", { inTokens: saved + 1000, outTokens: 1000, cost: 0.002, original: window(over) });

	// 1. Recoveries of every kind, edits in every format, lists, held-out and gated reads.
	const s = new Spotlight("spot", start, { cwd: "/repo" }, "Spotlight");
	s.user("go");
	s.call("bash", { command: "before the marker" });
	s.marker();
	s.custom("spotlight:session", { again: true });
	s.entry("title_change", { title: "Spotlight, renamed", source: "auto" });
	const heat = Array.from({ length: 101 }, (_, i) => (i % 13 === 0 ? "-" : String((i * 7) % 10))).join("");
	cutRead(s, 2000, { heat });
	s.call("read", { path: "src/b.ts:120-130" });
	s.call("read", { path: "src/a.ts:100-110" });
	s.call("read", { path: "/repo/src/a.ts:150-160,170+3,:-5" }, "150\tline");
	s.call("read", { path: "src/a.ts:150" }, "150\tline");
	s.call("bash", { command: "cargo test -p tern" }, "running 40 tests\n… [11-50] (read local://1.log:11-50)", { inTokens: 1500, outTokens: 300, original: { url: "local://1.log", lines: 50, kept: [[1, 10]] } });
	s.call("bash", { command: "ls -la" });
	s.call("read", { path: "local://1.log:10-40" }, "x".repeat(400));
	s.call("bash", { command: "cd /repo && cargo test -p tern | grep FAILED" }, "y".repeat(80));
	s.call("bash", { command: "RUST_LOG=x cargo test -p tern --quiet" }, "z".repeat(60));
	s.call("grep", { i: "where", pattern: "fetchBack", path: "src" }, "src/a.ts:12: fetchBack\n… [21-120] (read local://3.log:21-120)", { inTokens: 2400, plain: 2400, outTokens: 400, steps: ["dump"], original: { url: "local://3.log", lines: 120, kept: [[1, 20]] } });
	s.call("grep", { i: "narrow", pattern: "fetchBack", path: "src", glob: "*.ts" }, "x".repeat(200));
	s.call("read", { path: "local://3.log:30-60" }, "y".repeat(400));
	s.call("edit", { input: "*** Edit File: src/a.ts\n*** Find\nconst mid = 1;\n…\nconst end = 3;\n*** Replace\nconst mid = 2;" });
	s.call("read", { path: "src/a.ts:150-160" });
	cutRead(s);
	s.call("edit", { input: colon([":open src/a.ts", ":find", "const mid = 1;", ":rep", "const mid = 2;", ":find", "retrunValue", ":repn", "returnValue"]) });
	cutRead(s);
	s.call("edit", { input: "*** Begin Patch\n*** Update File: src/a.ts\n@@\n-const mid = 1;\n+const mid = 2;\n*** End Patch" });
	cutRead(s);
	s.call("edit", { input: '*** Update File: "src/a.ts"\n*** Replace\n-const mid = 1;\n+const mid = 2;\n*** End Patch' });
	cutRead(s);
	s.call("ast_edit", { paths: ["src/*.ts"], ops: [] });
	cutRead(s);
	s.call("write", { path: "proc://job/kill", content: "" });
	s.call("write", { path: "src/a.ts", content: "x" });
	// A list of reads: one window whole, one cut, one read by selection.
	s.call("read", { path: "a.py;b.py;c.py:5-24" }, "a.py\n…\nb.py\n… [20-40] (read local://4.log:30-50)", {
		inTokens: 3000,
		plain: 2800,
		outTokens: 1000,
		cost: 0.001,
		original: { url: "local://4.log", lines: 80, kept: [[1, 29], [51, 65]], heat: "5".repeat(40) + "9".repeat(40), windows: [{ at: 0, lines: 10, start: 1, path: "a.py", wholeFile: true }, { at: 10, lines: 50, start: 1, path: "b.py", wholeFile: true }, { at: 60, lines: 20, start: 5, path: "c.py" }] },
	});
	s.call("read", { path: "b.py:25-30" });
	s.call("read", { path: "c.py:-3" });
	s.call("read", { path: "b.py:-3" });
	s.call("edit", { input: "*** Edit File: b.py\n*** Find\nneedle\n*** Replace\nthread" });
	// Held out: the model saw everything.
	s.call("read", { path: "src/h.ts" }, "1\tconst whole = true;\n".repeat(60), { inTokens: 4000, outTokens: 1000, cost: 0.001, holdout: true, original: { url: "local://8.log", lines: 60, path: "src/h.ts", kept: [[1, 10]], heat: "3".repeat(60) } });
	s.call("read", { path: "src/h.ts:30-40" }, "30\tx");
	s.call("read", { path: "local://8.log" }, "all of it");
	s.call("read", { path: "src/g.ts" }, "1\tkept\n".repeat(40), { inTokens: 3000, outTokens: 900, gated: true, original: { url: "local://9.log", lines: 40, path: "src/g.ts", kept: [[1, 8]] } });
	s.call("read", { path: "src/g.ts:20-22" }, "20\tkept");
	s.call("bash", { command: "make" }, "built\n… [3-40] (read artifact://5:3-40)", { inTokens: 1200, outTokens: 200, scoreFree: true, original: { url: "artifact://5", lines: 40, kept: [[1, 2]] } });
	s.call("read", { path: "artifact://5:3-40" }, "found in the artifact");
	s.call("eval", { language: "py", code: "print(1)" }, "wide", { inTokens: 700, plain: 500, outTokens: 500, capped: 650, steps: ["window", "plain-cap"] });
	for (const failed of [{ failures: 2, causes: { no_credential: 2 } }, { failures: 2, causes: { timeout: 1, rate_limited: 1 } }, { failures: 1 }, { failures: 1, causes: { timeout: 0, other: "x" } }]) {
		s.call("bash", { command: "ls" }, "ok", { inTokens: 3000, outTokens: 3000, ms: 5000, ...failed });
	}
	s.call("bash", { command: "cat big" }, "head\n… tail", { inTokens: 40_000, outTokens: 500, failures: 1, causes: { timeout: 1 }, original: { url: "local://6.log", lines: 9000, kept: [[1, 5], [8990, 9000]] } });
	s.call("web_search", { query: "jaccard", deep: { list: [{ items: ["a b", 1, null, true] }] } }, "results", { inTokens: 300, plain: 300, outTokens: 300 });
	// Only one of the two halves of a trace.
	s.call("find", { query: "rule", path: "src" }, "src/a.ts:1-40", { inTokens: 900, outTokens: 400, noDetails: true, original: { url: "local://2.log", lines: 30, kept: [[1, 2]] } });
	s.call("find", { query: "rule two", path: "src" }, "src/a.ts:1-40\n… local://2.log", { inTokens: 900, outTokens: 400, noEntry: true, original: { url: "local://2.log", lines: 30, kept: [[1, 2]] } });
	// Two calls of one request: the second cannot recover the first. Then a request that recovers two cuts.
	s.reply(M.opus, { cacheRead: 12_000, cost: 0.02, calls: [{ name: "read", args: { path: "src/p.ts:1-50" } }, { name: "read", args: { path: "src/p.ts:20-22" } }] });
	const [cut, beside] = s.calls;
	const hiding: Shape = { inTokens: 3000, outTokens: 1000, original: { url: "local://7.log", lines: 50, path: "src/p.ts", kept: [[1, 10]] } };
	s.shape(cut!, "read", hiding, "1\ta\n…");
	s.result(cut!, "1\ta\n…", { details: s.details("read", hiding, "1\ta\n…") });
	s.result(beside!, "20\tb");
	s.reply(M.opus, { cacheRead: 13_000, cost: 0.08, calls: [{ name: "read", args: { path: "local://7.log:20-30" } }, { name: "read", args: { path: "src/p.ts" } }] });
	for (const id of s.calls) s.result(id, "z".repeat(44));
	s.sideCall("job-widget", M.haiku);
	s.reply(M.opus, { input: 0, output: 0, cost: 0, stop: "error", error: "overloaded" });
	s.entry("compaction", { summary: "s", tokensBefore: 150_000 });
	s.reply(M.opus, { input: 100, cacheRead: 3000, cacheWrite: 500, cost: 0.004 });
	s.reply(M.opus, { cacheRead: 5000, cost: 0.004 });
	const main = `${REPO}/2026-11-03T09-00-00-000Z_spot`;
	add(`${main}.jsonl`, s.text(), s.clock);
	add(`${main}/local/0.log`, original(101, { 40: "const mid = 1;", 42: "const end = 3;", 60: "  retrunValue();", 61: "x.retrunValues()", 70: "retrunValue" }), s.clock);
	add(`${main}/local/4.log`, original(80, { 5: "needle", 33: "needle", 70: "needle" }), s.clock);
	add(`${main}/5.bash.log`, original(40), s.clock);

	// 2. A subagent, whose artifacts are its parent's.
	const w = new Spotlight("spow", start + HOUR, { cwd: "/repo" }).marker();
	w.user("help");
	cutRead(w, 500);
	w.call("edit", { input: "*** Edit File: src/a.ts\n*** Find\nconst mid = 1;\n*** Replace\nconst mid = 9;" });
	w.call("read", { path: "local://0.log:21-79" }, "x".repeat(900));
	add(`${main}/Helper.jsonl`, w.text(), w.clock);

	// 3. Sessions from when each drew an arm: only `vylv5` counts.
	for (const [tag, arm] of [["spv5", "vylv5"], ["sppl", "plain"]] as const) {
		const l = new Spotlight(tag, start - 4 * DAY, { cwd: "/repo" }, `Arm ${arm}`);
		l.custom("spotlight:assignment", { arm, findRanker: "spotlight", source: "random" });
		l.user("go");
		cutRead(l);
		l.call("read", { path: "src/a.ts:150-160" });
		add(`${REPO}/2026-10-30T09-00-00-000Z_${tag}.jsonl`, l.text(), l.clock);
	}

	// 4. Resumed: the time before the marker is not the experiment's. Its last result comes with the second sync.
	const r = new Spotlight("spor", start - 2 * DAY, { cwd: "/repo" }, "Resumed");
	r.user("before the experiment");
	r.call("bash", { command: "ls" }, "o".repeat(4000), undefined, { cacheRead: 30_000 });
	r.to(NOW - 3 * HOUR).marker();
	r.user("resumed");
	r.call("bash", { command: "pwd" }, "n".repeat(400), undefined, { cacheRead: 40_000 });
	r.reply(M.opus, { cacheRead: 41_000, cost: 0.02, calls: [{ name: "read", args: { path: "src/late.ts" }, id: "call_spor_late" }] });
	r.shape("call_spor_late", "read", LATE, LATE_TEXT);
	add(`${REPO}/2026-11-01T09-00-00-000Z_spor.jsonl`, r.text(), NOW - 3 * HOUR + MINUTE);

	// 5. Enough cuts and held-out results that rates are computed apart and steps get rows of their own.
	const next = random(77);
	for (let n = 0; n < 4; n++) {
		const b = new Spotlight(`spb${n}`, start - 9 * DAY + n * 2 * DAY, { cwd: "/repo" }, `Many cuts ${n}`).marker();
		b.user("many");
		for (let k = 0; k < 40; k++) {
			const saved = Math.floor(10 ** (1.5 + next() * 2.4));
			const capped = next() < 0.5;
			const holdout = next() < 0.45;
			const lines = 40 + Math.floor(next() * 60);
			const file = `src/m${k}.ts`;
			const bash = next() < 0.3;
			const text = `1\tx\n… (read local://${k}.log)`;
			b.call(bash ? "bash" : "read", bash ? { command: `run ${file}` } : { path: file }, text, {
				inTokens: saved + 600 + (capped ? 900 : 0),
				plain: saved + 600,
				outTokens: 600,
				cost: 0.0005,
				ms: Math.floor(next() * 400),
				holdout,
				steps: next() < 0.5 ? ["window"] : ["window", "dedupe"],
				original: { url: `local://${k}.log`, lines, ...(bash ? {} : { path: file }), kept: [[1, 12]], heat: Array.from({ length: lines }, () => String(Math.floor(next() * 10))).join("") },
			});
			if (next() < 0.35) b.call("read", { path: bash ? `local://${k}.log:13-20` : `${file}:${20 + Math.floor(next() * 20)}+6` }, "f".repeat(40 + Math.floor(next() * 200)));
		}
		add(`${REPO}/${iso(start - 9 * DAY + n * 2 * DAY).replace(/[:.]/g, "-")}_spb${n}.jsonl`, b.text(), b.clock);
	}

	// 6. A fork with the entries of the first legacy session.
	const copy = files.find(file => file.path.endsWith("_spv5.jsonl"))!.bytes.toString();
	add(`${REPO}/2026-10-30T10-00-00-000Z_spfk.jsonl`, copy.replace('"spv5-session"', '"spfk-session"'), start - 3 * DAY);
}
const LATE: Shape = { inTokens: 2200, outTokens: 700, cost: 0.003, original: { url: "local://20.log", lines: 90, path: "src/late.ts", kept: [[1, 30]] } };
const LATE_TEXT = "1\tlate\n… [31-90] (read local://20.log:31-90)";

// ---------------------------------------------------------------------------
// What changes before the second sync

type Change = { path: string } & (
	| { op: "append"; mtime: string }
	/** The same file with other content. */
	| { op: "overwrite"; mtime: string }
	/** Another file put in its place, as a rename does. */
	| { op: "replace"; mtime: string }
	| { op: "create"; mtime: string }
	| { op: "touch"; mtime: string }
	| { op: "delete" }
);
const changes: { change: Change; bytes?: Buffer }[] = [];

function change(op: Change["op"], file: string, at: number, content?: string | Buffer): void {
	changes.push({
		change: (op === "delete" ? { op, path: file } : { op, path: file, mtime: String(BigInt(at) * 1_000_000n + 250_000n) }) as Change,
		bytes: content === undefined ? undefined : Buffer.from(content),
	});
}

function secondSync(cost: Session): void {
	const at = LATER - 20 * MINUTE;
	const more = (tag: string, last: string | null, write: (s: Session) => void) => {
		const s = new Session(tag, at, null);
		s.last = last;
		write(s);
		return s.text();
	};
	const find = (suffix: string) => files.find(file => file.path.endsWith(suffix))!;
	const lastId = (file: FileSpec) => JSON.parse(file.bytes.toString().trimEnd().split("\n").at(-1)!).id as string;

	// The rest of the unfinished line, and a new one that is again unfinished.
	const unfi = find("_unfi.jsonl");
	const rest = Buffer.from(unfinishedRest, "latin1");
	change("append", unfi.path, at, Buffer.concat([rest, Buffer.from(`\n${more("unf2", null, s => void s.user("one more"))}{"type":"mess`)]));
	// The missing newline.
	change("append", find("_nonl.jsonl").path, at + 1, `\n${more("non2", lastId(find("_nonl.jsonl")), s => void (s.user("better now"), s.reply(M.sonnet, { cost: 0.06 })))}`);
	change("append", find("_repl.jsonl").path, at + 2, more("rep2", lastId(find("_repl.jsonl")), s => void (s.reply(M.opus), s.user("thanks"))));
	change("append", find("_appr.jsonl").path, at + 3, more("app2", null, s => {
		s.custom("tool_approval_resolved", { toolCallId: "ap3", toolName: "edit", approved: true, reason: "fine", resolvedAt: iso(at) });
		// What is stored already stays.
		s.custom("tool_approval_resolved", { toolCallId: "ap1", toolName: "bash", approved: false, resolvedAt: iso(at) });
	}));
	change("append", find("_tool.jsonl").path, at + 4, more("too2", null, s => {
		const tool = find("_tool.jsonl").bytes.toString().split("\n");
		const id = tool.map(line => /"id":"(call_[^"]+)","name":"never_answered"/.exec(line)?.[1]).find(Boolean)!;
		s.result(id, "at last", { name: "never_answered" });
	}));
	change("append", find("_spor.jsonl").path, at + 5, (() => {
		const s = new Spotlight("spo2", at, null);
		s.last = lastId(find("_spor.jsonl"));
		s.result("call_spor_late", LATE_TEXT, { name: "read", details: s.details("read", LATE, LATE_TEXT) });
		s.call("read", { path: "src/late.ts:40-45" }, "40\tx");
		s.call("read", { path: "local://20.log:31-90" }, "all of it");
		return s.text();
	})());
	change("append", `${TRACES}/2026-11-05T17-00-00-000Z_root/Worker.jsonl`, at + 6, more("chw2", null, s => void s.reply(M.sonnet, { cost: 0.5 })));
	// A tier set before the first sync still holds.
	change("append", find("_tier.jsonl").path, at + 7, more("tie2", null, s => void s.reply(M.gpt, { cost: 0.001 })));

	// Written anew in place, without its second request and with another price for the first: ids start over.
	const lines = [...cost.lines];
	const kept = lines.filter((_, i) => i !== 4 && i < 20).map(line => line.replace('"total":1.5', '"total":2.5'));
	change("overwrite", find("_cost.jsonl").path, at + 8, `${kept.join("\n")}\n`);
	// The parent loses the entries that its fork copied: they move to the fork.
	const parent = find("01_fa.jsonl");
	const parentLines = parent.bytes.toString().trimEnd().split("\n");
	change("overwrite", parent.path, at + 9, `${[...parentLines.slice(0, 3), ...parentLines.slice(-1)].join("\n")}\n`);
	// Another file with the same content and one entry more: the rows stay, with new ids.
	const comp = find("_comp.jsonl");
	change("replace", comp.path, at + 10, comp.bytes.toString() + more("com2", null, s => void s.entry("compaction", { summary: "s", tokensBefore: 90_000, tokensAfter: 9000, method: "snapcompact" })));
	change("touch", find("_side.jsonl").path, at + 11);
	// Statistics keep what a deleted session held.
	const deleted = files.find(file => file.path.includes("_tr02."))!;
	change("delete", deleted.path, 0);
	const fresh = new Session("newf", at, {}, "New");
	fresh.user("hello again");
	fresh.reply(M.opus, { cost: 0.11, calls: [{ name: "bash", args: { command: "true" } }] });
	fresh.result(fresh.calls[0]!, "");
	change("create", `${SHOP}/2026-11-05T21-00-00-000Z_newf.jsonl`, at + 12, fresh.text());
}

export interface Manifest {
	files: { path: string; mtime: string }[];
	changes: Change[];
}

/** Writes the tree and returns its manifest. */
export async function writeSessions(): Promise<Manifest> {
	files.length = changes.length = 0;
	legacySessions();
	clockChanges();
	traffic();
	const cost = prices();
	serviceTiers();
	sideCalls();
	damaged();
	toolCalls();
	approvals();
	userMessages();
	forks();
	compactions();
	traces();
	unfinished();
	spotlight();
	secondSync(cost);

	await fs.rm(path.join(FIXTURES, "sessions"), { recursive: true, force: true });
	await fs.rm(path.join(FIXTURES, "changes"), { recursive: true, force: true });
	const seen = new Set<string>();
	for (const file of files) {
		if (seen.has(file.path)) throw new Error(`written twice: ${file.path}`);
		seen.add(file.path);
		await Bun.write(path.join(FIXTURES, "sessions", file.path), file.bytes);
	}
	for (const { change, bytes } of changes) if (bytes) await Bun.write(path.join(FIXTURES, "changes", change.path), bytes);
	const manifest: Manifest = { files: files.map(({ path, mtime }) => ({ path, mtime })), changes: changes.map(({ change }) => change) };
	const list = (rows: unknown[]) => `[\n${rows.map(row => `\t\t${JSON.stringify(row)}`).join(",\n")}\n\t]`;
	await Bun.write(path.join(FIXTURES, "files.json"), `{\n\t"files": ${list(manifest.files)},\n\t"changes": ${list(manifest.changes)}\n}\n`);
	return manifest;
}

if (import.meta.main) {
	const manifest = await writeSessions();
	console.log(`${manifest.files.length} files, ${manifest.changes.length} changes`);
}
