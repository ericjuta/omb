/**
 * Records what upstream's cache warmer and its capture of raw responses do: single functions, and whole lives of a
 * warmer under a clock of its own, with every refresh it sends and every one it does not.
 *
 * <omb>/scripts/offline .. bun warmer_and_sse.ts <fixtures directory> [times]
 */
import "./scratch_only";
import type { AssistantMessage, AssistantMessageEvent, SimpleStreamOptions, Usage } from "@oh-my-pi/pi-ai";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import type { Api, Model, ModelSpec } from "@oh-my-pi/pi-catalog/types";
import { RawSseDebugBuffer } from "@oh-my-pi/pi-coding-agent/debug/raw-sse-buffer";
import * as warming from "@oh-my-pi/pi-coding-agent/session/cache-warmer";
import { Calls, Dice } from "./calls";

const out = process.argv[2]!;
const times = Number(process.argv[3] ?? 1);
delete process.env.PI_CACHE_RETENTION;

// ---- a clock -------------------------------------------------------------------------------------
const START = 1_800_000_000_000;
let now = START;
let timers: { id: number; at: number; run: () => void }[] = [];
let lastTimer = 0;
function fakeClock(): void {
	Date.now = () => now;
	globalThis.setTimeout = ((run: (x: unknown) => void, ms: number, value: unknown) => {
		const id = ++lastTimer;
		timers.push({ id, at: now + Math.trunc(ms), run: () => run(value) });
		return { id, unref() {} };
	}) as never;
	globalThis.clearTimeout = ((t?: { id: number }) => {
		timers = timers.filter(x => x.id !== t?.id);
	}) as never;
}
async function drain(): Promise<void> {
	for (let i = 0; i < 60; i++) await Promise.resolve();
}
async function advance(ms: number): Promise<void> {
	const end = now + ms;
	for (;;) {
		const next = timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
		if (!next) break;
		now = Math.max(now, next.at);
		timers = timers.filter(t => t !== next);
		next.run();
		await drain();
	}
	now = end;
}

// ---- models --------------------------------------------------------------------------------------
const base = { id: "claude-sonnet-5", name: "Claude", api: "anthropic-messages", provider: "anthropic", baseUrl: "https://api.anthropic.com", reasoning: true, input: ["text"], cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 }, promptCache: { short: 300, long: 3600 }, contextWindow: 200_000, maxTokens: 8192 };
const converse = { ...base, id: "us.anthropic.claude-sonnet-4-6", api: "bedrock-converse-stream", provider: "amazon-bedrock", baseUrl: "https://bedrock-runtime.us-east-1.amazonaws.com" };
const thinking = (mode: string, more: object = {}) => ({ thinking: { mode, efforts: ["high"], ...more } });
const specs: object[] = [
	base,
	{ ...base, ...thinking("anthropic-adaptive") },
	{ ...base, ...thinking("budget", { requiresEffort: true }) },
	{ ...base, ...thinking("anthropic-budget-effort") },
	{ ...base, reasoning: false, cost: { input: 15, output: 75, cacheRead: 1.5, cacheWrite: 0 } },
	{ ...base, id: "claude-opus-4-5", cost: { input: 3, output: 15, cacheRead: 0.5, cacheWrite: 7.5 } },
	{ ...base, baseUrl: "https://claude-gateway.example.com" },
	{ ...base, promptCache: undefined },
	{ ...converse, ...thinking("anthropic-adaptive") },
	{ ...converse, ...thinking("budget", { requiresEffort: true }) },
	{ ...converse, ...thinking("effort"), promptCache: { short: 60 } },
	{ ...converse, reasoning: false },
	{ ...converse, compat: { promptCacheMode: "explicit", supportsLongPromptCacheRetention: true, promptCacheMinimumTokens: 0, promptCacheMaximumCheckpoints: 2 } },
	{ ...base, id: "gpt-5.4", api: "openai-responses", provider: "openai", baseUrl: "https://api.openai.com/v1", promptCache: undefined },
	{ ...base, id: "anthropic.claude-opus-5-5", provider: "amazon-bedrock", baseUrl: "https://bedrock-runtime.us-east-1.amazonaws.com/anthropic", promptCache: { short: 300 }, compat: { supportsLongCacheRetention: false } },
];
const model = (n: number) => buildModel(structuredClone(specs[n]) as ModelSpec<Api>) as Model<Api>;

const usageOf = (read: number, write: number, output: number, total: number, long: number | null): Usage => ({
	input: 1, output, cacheRead: read, cacheWrite: write, totalTokens: 1 + output + read + write, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total },
	...(long === null ? {} : { cttl: long ? { ephemeral1h: write } : { ephemeral5m: write } }),
});

type Options = { cacheRetention?: "none" | "short" | "long"; reasoning?: "high"; toolChoice?: string; disableReasoning?: boolean; forceReasoningOff?: boolean; key?: string; maxTokens?: number };
const optionsOf = ({ key, ...o }: Options): SimpleStreamOptions => ({ ...o, ...(key === undefined ? {} : { apiKey: key === "host" ? () => "later" : key }) }) as never;
const someOptions = (dice: Dice): Options => ({
	...(dice.below(3) ? {} : { cacheRetention: dice.pick(["none", "short", "long", "long"] as const) }), ...(dice.below(3) ? {} : { reasoning: "high" }),
	...(dice.below(8) ? {} : { toolChoice: dice.pick(["auto", "none", "any", "required"]) }), ...(dice.below(8) ? {} : { disableReasoning: true }), ...(dice.below(8) ? {} : { forceReasoningOff: true }),
	...(dice.below(3) ? {} : { key: dice.pick(["host", "sk-ant-oat01-test", "sk-ant-api03-test"]) }), ...(dice.below(2) ? {} : { maxTokens: 4096 }),
});

// ---- one warmer ----------------------------------------------------------------------------------
/** [cache read, cache write, output, dollars, stop reason, HTTP status, how it goes] */
type Script = [number, number, number, number, "stop" | "length" | "error", number | null, "at once" | "held" | "queued" | "thrown" | "broken"];
type Bridge = { strategy: "auto" | "keepalive" | "compact"; threshold: number; summary: number; kept: number; estimates: boolean; outcome: warming.CacheBridgeOutcome | "thrown" };
type Setup = { mode: warming.CacheWarmingMode; tokens: number; bridge: Bridge | null; decide: "warm" | "compact" | "stop" | "slow" | "fail" | null; script: Script };
type Op = [string, ...unknown[]];

async function life(setup: Setup, ops: Op[]): Promise<unknown[]> {
	now = START;
	timers = [];
	const state = structuredClone(setup);
	let log: unknown[] = [];
	const starts: { changed: boolean; dispatch: () => void; model: Model<Api> }[] = [];
	let gates: (() => void)[] = [];
	const warmer = new warming.CacheWarmer({
		getMode: () => state.mode,
		getPromptTokens: () => state.tokens,
		stream: async (m, _context, options) => {
			const [read, write, output, dollars, stopReason, status, how] = state.script;
			log.push(["send", m.id, options?.prewarm ?? null, options?.maxTokens ?? null, options?.cacheReplay ?? null, options?.acceptEmptyResponse ?? null]);
			const signal = options!.signal!;
			const abort = Promise.withResolvers<void>();
			if (signal.aborted) abort.resolve();
			signal.addEventListener("abort", () => abort.resolve());
			const aborted = abort.promise;
			const { promise: gate, resolve } = Promise.withResolvers<void>();
			gates.push(resolve);
			if (how === "thrown") throw new Error("network down");
			if (how === "queued") {
				await Promise.race([gate, aborted]);
				if (signal.aborted) throw new Error("aborted");
			}
			await options?.onPayload?.({}, m as never);
			const message = { role: "assistant", content: [], api: m.api, provider: m.provider, model: m.id, usage: usageOf(read, write, output, dollars, null), stopReason, timestamp: 0, ...(status === null ? {} : { errorStatus: status }) } as unknown as AssistantMessage;
			async function* events(): AsyncGenerator<AssistantMessageEvent> {
				yield { type: "start", partial: message };
				if (how === "held") await Promise.race([gate, aborted]);
				if (how === "broken") throw new Error("connection reset");
				if (signal.aborted) return;
				if (stopReason === "error") yield { type: "error", reason: "error", error: message };
				else yield { type: "done", reason: stopReason, message };
			}
			return { [Symbol.asyncIterator]: events, result: async () => message };
		},
		...(state.decide === null
			? {}
			: {
					decide: (event: warming.CacheWarmingDecisionEvent) => {
						const { type: _type, ...rest } = event as unknown as Record<string, unknown>;
						log.push(["ask", ...["method", "warmCost", "missCost", "compactCost", "spentCost", "continuationProbability", "action"].map(k => rest[k] ?? null)]);
						if (state.decide === "slow") return Promise.withResolvers<never>().promise;
						if (state.decide === "fail") return Promise.reject(new Error("extension"));
						return Promise.resolve(state.decide as warming.CacheWarmingAction);
					},
				}),
		...(state.bridge === null
			? {}
			: {
					bridge: {
						strategy: () => state.bridge!.strategy,
						thresholdTokens: () => state.bridge!.threshold,
						estimate: () => (state.bridge!.estimates ? { summaryTokens: state.bridge!.summary, keptTokens: state.bridge!.kept } : undefined),
						compact: async () => {
							log.push(["compact", now - START]);
							if (state.bridge!.outcome === "thrown") throw new Error("compaction");
							return state.bridge!.outcome;
						},
					},
				}),
	});
	warmer.onWarmed = (message, forced, refresh) => log.push(["billed", message.usage.cost.total, message.stopReason, forced, refresh ? [refresh.sentAt - START, refresh.hit] : null]);
	warmer.onRefreshStart = r => log.push(["start", r.phase, r.method, r.provider, r.model]);
	warmer.onRefreshEnd = r => log.push(["end", r.phase, r.method, r.outcome, r.usage?.cacheRead ?? null, r.warmingStopReason ?? null]);
	const at = (t: number | undefined) => (t === undefined ? null : t - START);
	const decision = (d: warming.CacheWarmingDecision | undefined) =>
		d ? [d.phase, d.method ?? null, d.warmCost, d.missCost, d.compactCost ?? null, d.spentCost, d.continuationProbability, d.expectedSavings, d.economicsAvailable, d.action] : null;
	const seen: unknown[] = [];
	for (const [op, a, b] of ops) {
		log = [];
		if (op === "start") {
			const own = { changed: false, dispatch: () => {}, model: model(a as number) };
			for (const s of starts) s.changed = own.model.id !== s.model.id;
			starts.push(own);
			own.dispatch = warmer.start({ model: own.model, context: { messages: [] }, options: optionsOf(b as Options) }, () => (own.changed ? { kind: "history" } : undefined));
		} else if (op === "sent") starts.at(-1)?.dispatch();
		else if (op === "answer") {
			const [read, write, long, stopReason, other] = a as [number, number, number | null, string, string | null];
			const m = starts.at(-1)?.model;
			if (m) {
				warmer.onResponse({
					role: "assistant", api: m.api, provider: other === "provider" ? "elsewhere" : m.provider, model: other ? "served" : m.id, timestamp: now, usage: usageOf(read, write, 5, 0, long), stopReason,
					content: other === "fallback" ? [{ type: "fallback", from: { model: m.id }, to: { model: "served" } }] : other === "second" ? [{ type: "fallback", from: { model: "x" }, to: { model: "served" } }, { type: "fallback", from: { model: m.id }, to: { model: "served" } }] : [],
				} as unknown as AssistantMessage);
			}
		} else if (op === "wait") await advance(a as number);
		else if (op === "settle") warmer.onAgentSettled();
		else if (op === "mode") {
			state.mode = a as warming.CacheWarmingMode;
			if (b) warmer.onModeChanged();
		} else if (op === "changed") {
			for (const s of starts) s.changed = a as boolean;
		} else if (op === "cancel") warmer.cancel();
		else if (op === "script") state.script = a as Script;
		else if (op === "tokens") state.tokens = a as number;
		else if (op === "finish") {
			const open = gates;
			gates = [];
			for (const g of open) g();
		} else if (op === "sleep") {
			// The machine slept: the time went on, the timers did not.
			now += a as number;
			for (const t of timers) t.at = Math.max(t.at, now);
		}
		await drain();
		const view = warmer.confirmedView;
		const s = view.warming;
		const e = view.entry;
		const same = JSON.stringify(s) === JSON.stringify(warmer.status);
		seen.push([
			log, same ? s.state : "differs", s.reason ?? null, at(s.nextWarmAt), at(s.sentAt), at(s.stopsAt), decision(s.decision), s.extensionOverride ?? null,
			e ? [e.model.id, e.tier, at(e.touchedAt), e.ttlMs, e.promptTokens, e.change?.kind ?? null, e.refreshMissed, warmer.cacheEntry !== undefined] : null,
		]);
	}
	log = [];
	warmer.cancel();
	await drain();
	return seen;
}

function randomLife(dice: Dice): [Setup, Op[]] {
	const script = (): Script => {
		const tokens = dice.pick([100_000, 100_000, 100_000, 40_000]);
		const [read, write] = dice.pick([[tokens, 0], [tokens, 0], [tokens, 0], [tokens, 0], [0, tokens], [tokens, 500], [0, 0]]) as [number, number];
		return [read, write, dice.pick([0, 1, 1, 300]), dice.pick([0, 0.03, 0.1, 0.1, 0.4]), dice.pick(["stop", "stop", "length", "stop", "stop", "error"] as const), dice.pick([null, null, null, 400, 529]), dice.pick(["at once", "at once", "at once", "at once", "held", "queued", "thrown", "broken"] as const)];
	};
	const outcome = () => dice.pick(["armed", "armed", "failed-accepted", "failed-unaccepted", "failed-unaccepted", "thrown"] as const);
	const setup: Setup = {
		mode: dice.pick(["idle", "idle", "idle", "idle", "idle", "streaming", "streaming", "off"] as const), tokens: dice.pick([100_000, 100_000, 100_000, 100_000, 100_000, 100_000, 400_000, 1000, 0]),
		bridge: dice.below(2) ? null : { strategy: dice.pick(["auto", "auto", "keepalive", "compact"] as const), threshold: dice.pick([50_000, 50_000, 150_000]), summary: dice.pick([1000, 5000]), kept: dice.pick([20_000, 200_000]), estimates: dice.below(6) !== 0, outcome: outcome() },
		decide: dice.below(2) ? null : dice.pick(["warm", "warm", "compact", "stop", "slow", "fail"] as const), script: script(),
	};
	const most = dice.pick([0, 0, 1, 5, 5, 8, 11, 12]);
	const start = (): Op => ["start", dice.below(5) ? most : dice.below(specs.length), dice.below(4) ? {} : someOptions(dice)];
	const answer = (): Op => ["answer", [...(dice.pick([[0, 100_000], [100_000, 0], [90_000, 10_000], [90_000, 10_000], [90_000, 10_000], [0, 0]]) as number[]), dice.pick([null, null, 0, 0, 1]), dice.pick(["stop", "toolUse", "stop", "stop", "error", "aborted"]), dice.pick([null, null, null, null, null, "provider", "fallback", "second", "model"])]];
	const ops: Op[] = [start()];
	if (dice.below(3)) ops.push(answer());
	for (let n = 3 + dice.below(8); n > 0; n--) {
		ops.push(
			dice.pick<() => Op>([
				() => ["wait", dice.pick([1000, 30_000, 60_000, 240_000, 269_999, 270_000, 270_000, 270_000, 540_000, 1_100_000, 3_240_000, 13_000_000])],
				() => ["wait", dice.pick([2000, 240_000, 270_000, 270_000, 810_000, 3_240_000])], () => ["wait", 270_000],
				start, answer, () => ["wait", 270_000], () => ["sent"], () => ["settle"], () => ["mode", dice.pick(["off", "streaming", "idle", "idle"]), dice.below(3) !== 0], () => ["changed", dice.below(3) === 0],
				() => ["script", script()], () => ["finish"], () => ["finish"], () => ["tokens", dice.pick([1000, 100_000, 60_000])], () => ["sleep", dice.pick([5000, 20_000, 25_000, 600_000])], () => (dice.below(3) ? ["wait", 270_000] : ["cancel"]),
			])(),
		);
	}
	return [setup, ops];
}

fakeClock();
{
	const calls = new Calls();
	const dice = new Dice(11);
	specs.forEach((spec, n) => calls.add("model", [n], spec));
	for (const mode of warming.CACHE_WARMING_MODES) for (const cap of warming.CACHE_WARMING_MODES) calls.call("cap", warming.capCacheWarmingMode, mode, cap);
	for (const ttl of [-1, 0, 9999, 10_000, 10_001, 10_001.5, 11_111, 60_000, 99_999, 100_000, 100_001, 300_000, 3_600_000, 86_400_000]) calls.call("delay", (t: number) => warming.getCacheWarmingDelayMs(t) ?? null, ttl);
	for (const window of [-1, 0, 8191, 200_000, 1_000_000]) for (const percent of [0, 33.3, 60, 100]) for (const tokens of [0, 5000, 150_000]) calls.call("threshold", warming.resolveBridgeCompactionThreshold, window, percent, tokens);
	for (let n = 0; n < specs.length; n++) {
		const m = model(n);
		for (let i = 0; i < 12; i++) {
			const o = i === 0 ? {} : someOptions(dice);
			const oauth = dice.below(2) === 0;
			const tier = warming.resolvePromptCacheTier(m, optionsOf(o), oauth);
			calls.add("request", [n, o, oauth], [tier ?? null, tier ? warming.promptCacheTtlMs(m, tier) : null, warming.isReplayable(m, optionsOf(o))]);
		}
	}
	for (const cttl of [null, {}, { ephemeral5m: 0 }, { ephemeral5m: 1 }, { ephemeral1h: 1 }, { ephemeral5m: 3, ephemeral1h: 2 }, { ephemeral5m: 3, ephemeral1h: 0 }]) {
		const u = { ...usageOf(5, 6, 7, 0, null), ...(cttl ? { cttl } : {}) };
		calls.add("usage", [u], [warming.observedPromptCacheTier(u) ?? null, warming.promptTokensOf(u)]);
	}
	const lives = 170 * times;
	for (let i = 0; i < lives; i++) {
		const [setup, ops] = randomLife(dice);
		calls.add("life", [setup, ops], await life(setup, ops));
	}
	await calls.write(`${out}/cache_warmer.txt`);
}

// ---- raw responses -------------------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(12);
	/** A line is given as pieces with how often each comes. */
	type Line = [string, number][];
	const lineOf = (l: Line) => l.map(([text, n]) => text.repeat(n)).join("");
	const hash = (text: string) => Bun.hash(text.toWellFormed()).toString();
	const x = ["a", "ab", "é", "日", "\\n", "x y "];
	const long = () => dice.pick([0, 3, 90, 199, 200, 201, 700, 9000]);
	const tool = (): Line => dice.pick<() => Line>([
		() => [['{"name":"n","description":"', 1], [dice.pick(x), long()], ['","parameters":{"type":"object","properties":{"q":{"description":"', 1], [dice.pick(x), long()], ['"}},"n":1.50,"m":[1e3,null,true]}}', 1]],
		() => [['{"type":"function","function":{"description":"', 1], [dice.pick(x), long()], ['","parameters":"', 1], [dice.pick(x), long()], ['"}}', 1]],
		() => [['{"input_schema":{"2":1,"1":"', 1], [dice.pick(x), long()], ['"},"description":7}', 1]], () => [["null", 1]], () => [['["a"]', 1]],
	])();
	const line = (): Line => dice.pick<() => Line>([
		() => [["event: response.created", 1]], () => [["data: ", 1], [dice.pick(["z", "é", "😀", "日本", "a😀"]), dice.pick([1, 50, 9000, 31_000, 40_000])], [dice.pick(["", "end"]), 1]], () => [["", 1]],
		() => {
			const tools = Array.from({ length: dice.below(12) }, tool);
			const l: Line = [[dice.pick(["data: ", "data:"]), 1], ['{"id":"r","response":{"tools":[', 1]];
			tools.forEach((t, n) => l.push(...(n ? [[",", 1] as [string, number]] : []), ...t));
			l.push(['],"deep":[{"tools":{"tools":[', 1], ...tool(), [']}}]},"pad":"', 1], [dice.pick(["p", "é", "😀"]), dice.pick([0, 0, 40, 30_000, 66_000])], [dice.pick(['"}', '"}', '"']), 1]);
			return l;
		},
	])();
	const models = [null, { provider: "p", id: "m", api: "a" }, { provider: "p2", id: "m", api: "" }];
	const count = 130 * times;
	for (let i = 0; i < count; i++) {
		const lines = Array.from({ length: 1 + dice.below(4) }, line);
		const b = new RawSseDebugBuffer();
		b.recordEvent({ event: null, data: "", raw: lines.map(lineOf) });
		const [r] = b.snapshot().records;
		if (r?.kind !== "event") throw new Error("no event");
		calls.add("trim", [lines], [r.raw.length, r.raw.reduce((n, l) => n + l.length, 0), r.truncated, r.originalChars, r.raw.filter(l => l.startsWith(": omp")), hash(r.raw.join("\n"))]);
	}
	for (let i = 0; i < 14 * times; i++) {
		const b = new RawSseDebugBuffer();
		const mirror = new RawSseDebugBuffer();
		let mirrored = 0;
		const ops: unknown[][] = [];
		const seen: unknown[] = [];
		now = START + dice.below(1e9);
		const at = now;
		for (let n = 5 + dice.below(25); n > 0; n--) {
			const op = dice.pick<() => unknown[]>([
				() => ["event", dice.pick([1, 3, 40, 990]), dice.below(3), dice.pick([null, "r1", "r2"]), [dice.pick(["data: x", "data: é😀"]), dice.pick([1, 1, 800, 3000])]],
				() => ["event", dice.pick([1, 3]), dice.below(3), dice.pick([null, "r1", "r2"]), ["data: long ", dice.pick([1, 5000, 6000])]],
				() => ["response", dice.pick([200, 429, 101]), dice.below(3), dice.pick([null, "", "r1", "r2"]), dice.pick([null, "websocket", 4])], () => ["mirror"], () => ["clear"].concat(dice.below(4) ? ["not"] : []),
			])();
			ops.push(op);
			const [kind, a, m, id, last] = op as [string, number, number, string | null, never];
			const who = models[m as number] as never;
			now += 7;
			if (kind === "event") for (let k = 0; k < a; k++) b.recordEvent({ event: "e", data: "", raw: [lineOf([last])], ...(id ? { requestId: id } : {}) }, who ?? undefined);
			else if (kind === "response") b.recordResponse({ status: a, headers: {}, ...(id === null ? {} : { requestId: id }), ...(last === null ? {} : { metadata: { lastTransport: last } }) }, who ?? undefined);
			else if (kind === "clear" && op.length === 1) b.clear();
			else if (kind === "mirror") {
				const delta = b.since(mirrored);
				mirror.apply(delta);
				mirrored = delta.records.at(-1)?.sequence ?? mirrored;
			}
			const show = (x: RawSseDebugBuffer) => {
				const s = x.snapshot();
				return [s.records.length, s.records[0]?.sequence ?? null, s.droppedRecords, s.droppedChars, s.totalEvents, s.lastUpdatedAt === undefined ? null : s.lastUpdatedAt - at, x.revision, hash(x.toRawText())];
			};
			const request = b.toRequestText("p", "r1");
			seen.push([show(b), kind === "mirror" ? show(mirror) : null, request === undefined ? null : hash(request)]);
		}
		calls.add("buffer", [at, ops], seen);
	}
	await calls.write(`${out}/raw_sse.txt`);
}
process.exit(0);
