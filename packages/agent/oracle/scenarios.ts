/** The scenarios that `loop.ts` records: some for what upstream's tests check, and generated ones. */

import { type Dialect, getDialectDefinition } from "@oh-my-pi/pi-ai/dialect";

/** What a tool does. It is the call's arguments. */
export interface ToolScript {
	/** Starts (`s:<id>`) and ends (`e:<id>`) of calls that must have been reported first, and calls whose tool must have been entered (`x:<id>`). */
	wait?: string[];
	/** Waits for its signal before that. */
	untilAborted?: boolean;
	updates?: number;
	/** Puts messages into the steering queue. */
	steer?: string[];
	text?: string;
	fail?: string;
	flags?: { isError?: boolean; useless?: boolean; noop?: boolean };
}
export interface CallScript { id: string; name: string; args: ToolScript & Record<string, unknown> }
/** What a response reports beside its content. */
export interface ReportScript {
	usage?: Record<string, unknown>;
	/** Response headers, names in lower case. */
	headers?: Record<string, string>;
	/** The model that answered instead of the one asked. */
	served?: string;
	upstreamModel?: string;
	upstreamProvider?: string;
	responseId?: string;
	serviceTier?: string;
}
/** Telemetry with an answer for each hook. Hooks named in `fails` throw. */
export interface TelemetryScript {
	agent?: { id?: string; name?: string; description?: string };
	userId?: string;
	sessionId?: string;
	conversationId?: string;
	attributes?: Record<string, unknown>;
	capture?: boolean | "summary";
	resolve?: Record<string, unknown>;
	start?: Record<string, unknown>;
	end?: Record<string, unknown>;
	cost?: { usd: number; inputUsd?: number; outputUsd?: number } | { unavailable: string };
	provider?: string;
	/** Taken off the front of the agent's name. */
	prefix?: string;
	fails?: string[];
}
export interface ResponseScript extends ReportScript {
	content?: (string | CallScript)[];
	stop?: "stop" | "length" | "toolUse" | "error" | "aborted";
	stopDetails?: { type: string; category?: string | null };
	error?: string;
	/** Ends without a last event. */
	ends?: boolean;
	/** Fails without a message. */
	fail?: string;
	/** Breaks off once `after` events were reported: the run is stopped, or the response fails. */
	cut?: { after: number; abort?: boolean; error?: string };
}
export interface HookAnswer { block?: boolean; reason?: string; args?: Record<string, unknown>; additionalContext?: string; fail?: string; content?: unknown[]; isError?: boolean }
export interface Scenario {
	name: string;
	/** Without prompts the run continues `history`. */
	prompts?: string[];
	history?: unknown[];
	responses: ResponseScript[];
	/** With a `schema` the arguments are checked; other tools take what they get. */
	tools: { name: string; interruptible?: boolean; handles?: boolean; schema?: object }[];
	queue?: string[];
	/** Steering that arrives when the host is asked for the nth time: `{"yield:1": ["wait"]}`. */
	steerAt?: Record<string, string[]>;
	failAt?: Record<string, string>;
	followUps?: string[];
	asides?: { work?: string[]; stop?: string[] };
	/** `reason` is a text, `terminal` or `scoped`. */
	abort?: { at: string; reason?: string };
	interruptMode?: "immediate" | "wait";
	undelivered?: boolean;
	telemetry?: boolean | TelemetryScript;
	model?: { id: string; provider: string; baseUrl: string };
	/** Options of every request. */
	options?: Record<string, unknown>;
	/** Tools and calls are text in this dialect. */
	dialect?: Dialect;
	/** With `dialect`: go on reading after a made-up result. */
	readsOn?: boolean;
	/** The model is one that is checked for leaked Harmony text. */
	leaks?: boolean;
	gate?: Record<string, string>;
	choice?: ({ hard?: string; soft?: { id: string; tool: string } } | null)[];
	before?: Record<string, HookAnswer>;
	after?: Record<string, HookAnswer>;
}

const call = (id: string, name = "work", args: ToolScript & Record<string, unknown> = {}): CallScript => ({ id, name, args });
const tools = [{ name: "work" }, { name: "wait", interruptible: true }, { name: "collect", interruptible: true, handles: true }];
const go = { prompts: ["go"], tools };
const said = (...calls: CallScript[]) => ({ role: "assistant", content: calls.map(c => ({ type: "toolCall", id: c.id, name: c.name, arguments: c.args })), api: "mock", provider: "mock", model: "mock-model", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "toolUse", timestamp: 0 });
const user = (content: string) => ({ role: "user", content, timestamp: 0 });
const pause = { type: "pause_turn" };

/** Two turns that use most of the host: the scenario that is stopped at every point. */
const busy: Scenario = {
	name: "busy",
	...go,
	responses: [
		{ content: ["Working.", call("c1", "work", { updates: 1, wait: ["s:c2", "x:c2"] }), call("c2", "work", { wait: ["e:c1"], fail: "broken" })] },
		{ content: [call("c3")] },
		{ content: ["Done."] },
		{ content: ["Also done."] },
	],
	steerAt: { "after_tool:1": ["steered"] },
	followUps: ["next"],
	asides: { work: ["by the way"] },
	undelivered: true,
};

/** A tool whose arguments are checked. */
const checked = [{
	name: "checked",
	schema: {
		type: "object",
		properties: { path: { type: "string" }, limit: { type: "number", minimum: 1 }, mode: { enum: ["a", "b"] }, fail: { type: "string" } },
		required: ["path"],
		additionalProperties: false,
	},
}];
const checkedCall = (args: object) => ({ id: "c1", name: "checked", args: args as never });

/** Calls as text, as a model writes them. */
const DIALECTS: Dialect[] = ["glm", "hermes", "kimi", "xml", "anthropic", "deepseek", "harmony", "qwen3", "gemini", "gemma", "minimax"];
const dialects = DIALECTS.flatMap((dialect): Scenario[] => {
	const d = getDialectDefinition(dialect);
	const written = (args: ToolScript) => d.renderAssistantToolCalls([{ type: "toolCall", id: "c1", name: "work", arguments: args as Record<string, unknown> }]);
	const result = d.renderToolResults([{ id: "c1", name: "work", index: 0, text: "made up", isError: false }]);
	const base = { ...go, dialect };
	return [
		{ ...base, name: `${dialect}: call`, prompts: ["go <tool_call> <think> <|channel|>"], responses: [{ content: [`Working.\n${written({ text: "a <b> & \"c\"" })}`] }, { content: ["Done. < tool_call>"] }] },
		{ ...base, name: `${dialect}: made-up result`, responses: [{ content: [`Working.\n${written({})}\n${result}\nMore.`] }, { content: ["Done."] }] },
		{ ...base, name: `${dialect}: made-up result, read on`, readsOn: true, responses: [{ content: [`${written({})}\n${result}\nMore.`] }, { content: ["Done."] }] },
		{ ...base, name: `${dialect}: history, a choice and steering`, choice: [{ hard: "work" }], history: [user("go"), said(call("c1", "work", { text: "x" })), { role: "toolResult", toolCallId: "c1", toolName: "work", content: [{ type: "text", text: "y" }], isError: false, timestamp: 0 }], prompts: undefined, steerAt: { "turn_end:1": ["also"] }, responses: [{ content: ["a"] }, { content: ["b"] }] },
	];
});
/** Control text of its protocol in what the model writes. */
const leak = "ok <|channel|>commentary to=functions.work code\n";
const evalCall = (id: string, input: string) => call(id, "eval", { input });
const leaking = { prompts: ["go"], tools: [...tools, { name: "eval" }], leaks: true };
const leaks: Scenario[] = [
	{ ...leaking, name: "leak: asked again", responses: [{ content: [leak] }, { content: ["fine"] }] },
	{ ...leaking, name: "leak: gives up", responses: [{ content: [leak] }, { content: [leak] }, { content: [leak] }, { content: ["fine"] }] },
	{ ...leaking, name: "leak: with a hard choice", choice: [{ hard: "work" }, null], responses: [{ content: [leak] }, { content: [call("c1")] }, { content: ["fine"] }] },
	{ ...leaking, name: "leak: a call is cut off before it", responses: [{ content: ["a", evalCall("c1", `x = 1\ny = 2\n${leak}`)] }, { content: ["fine"] }] },
	{ ...leaking, name: "leak: cut off three times", responses: Array.from({ length: 3 }, (_, i) => ({ content: [evalCall(`c${i}`, `x = 1\n${leak}`)] })) },
	{ ...leaking, name: "leak: cut off, then asked again", responses: [{ content: [evalCall("c1", `x = 1\n${leak}`)] }, { content: [leak] }, { content: [evalCall("c1", `x = 1\n${leak}`)] }, { content: ["fine"] }] },
	{ ...leaking, name: "leak: another model's text", leaks: undefined, responses: [{ content: [leak] }] },
	{ ...leaking, name: "leak: the soft requirement is missed", choice: [{ soft: { id: "r", tool: "work" } }], responses: [{ content: [evalCall("c1", `x = 1\n${leak}`)] }, { content: [call("c2")] }, {}] },
];

export const scripted: Scenario[] = [
	...dialects,
	...leaks,
	...([
		{ path: "a", limit: 2 }, {}, { path: 7 }, { path: "a", limit: "3" }, { path: "a", limit: "many" }, { path: "a", limit: 0 }, { path: "a", mode: "c" }, { path: "a", extra: true },
		{ path: null }, { path: ["a"] }, { path: { a: 1 } }, { path: "a", limit: null }, { limit: 2, mode: "b" }, { __parseError: "JSON Parse error", __rawJson: "{\"path\": " },
	] as object[]).map((args, i): Scenario => ({ name: `checked arguments ${i + 1}`, prompts: ["go"], tools: checked, responses: [{ content: [checkedCall(args)] }, {}] })),
	{ name: "a hook makes the arguments wrong", prompts: ["go"], tools: checked, before: { c1: { args: { limit: 1 } } }, responses: [{ content: [checkedCall({ path: "a" })] }, {}] },
	{ name: "a hook makes other arguments", prompts: ["go"], tools: checked, before: { c1: { args: { path: "b", limit: "4" } } }, responses: [{ content: [checkedCall({ path: "a" })] }, {}] },
	{ name: "text", ...go, responses: [{ content: ["Hi there!"] }] },
	{ name: "telemetry", ...go, telemetry: true, responses: [{ content: [call("c1", "work", { wait: ["e:c3"] }), call("c2", "work", { wait: ["e:c1"], fail: "no" }), call("c3", "missing")] }, { content: ["ok"] }] },
	...([
		{ name: "identity", telemetry: { agent: { id: "a1", name: "researcher", description: "finds things" }, userId: "u1", sessionId: "root", attributes: { env: "prod", ratio: 0.5, list: ["a", "b"] } }, options: { sessionId: "child" } },
		{ name: "session of the loop", telemetry: {}, options: { sessionId: "solo" } },
		{ name: "own conversation", telemetry: { conversationId: "talk" }, options: { sessionId: "solo" } },
		{ name: "request options", telemetry: {}, options: { temperature: 0.7, topP: 0.95, topK: 40, maxTokens: 1024, presencePenalty: 0.1, reasoning: "high" } },
		{ name: "service tier", telemetry: {}, model: { id: "gpt-mock", provider: "openai", baseUrl: "https://api.example/v1" }, options: { serviceTier: "priority" } },
		{ name: "provider label", telemetry: {}, model: { id: "gemini-mock", provider: "google", baseUrl: "" } },
		{ name: "content", telemetry: { capture: true } },
		{ name: "short content", telemetry: { capture: "summary" } },
		{ name: "hooks", telemetry: { agent: { name: "prefix.worker" }, prefix: "prefix.", provider: "own", resolve: { tenant: "t1" }, start: { began: true }, end: { ended: 1 }, cost: { usd: 0.25, inputUsd: 0.1, outputUsd: 0.15 } } },
		{ name: "no price", telemetry: { cost: { unavailable: "unsupported_tier" } } },
		{ name: "failing hooks", telemetry: { agent: { name: "x" }, fails: ["resolve", "start", "end", "cost", "usage", "run_end", "agent_name", "provider"] } },
		{ name: "failing delta", telemetry: { cost: { usd: 1 }, fails: ["delta"] } },
	] as const).map(({ name, ...rest }): Scenario => ({
		...go,
		...(rest as Partial<Scenario>),
		name: `spans: ${name}`,
		responses: [
			{ content: ["Working.", call("c1"), call("c2", "work", { wait: ["e:c1"], fail: "broken" })], usage: { input: 12, output: 34, cacheRead: 5, cacheWrite: 7, totalTokens: 58, reasoningTokens: 11 }, responseId: "r1" },
			{ content: ["Done."], usage: { input: 100, output: 50, totalTokens: 150, cost: { input: 0.11, output: 0.22, cacheRead: 0, cacheWrite: 0, total: 0.33 } } },
		],
	})),
	...([
		{ "x-litellm-call-id": "call-abc", "x-litellm-model-id": "anthropic/claude", "x-litellm-version": "1.59.2" }, { "x-litellm-call-id": "call-xyz", "x-litellm-model-group": "fast" },
		{ "helicone-id": "req_42", "helicone-target-provider": "openai" }, { "x-portkey-trace-id": "trace_99", "x-portkey-llm-provider": "anthropic" }, { "x-portkey-request-id": "rq_1" },
		{ "x-generation-id": "gen-123" }, { "x-generation-id": "123" }, { "x-litellm-call-id": "ll-1", "helicone-id": "he-1" }, { "content-type": "application/json" },
		{ "cf-aig-cache-status": "HIT", "cf-ray": "abc" }, { "cf-aig-cache-status": " miss " }, { "cf-aig-cache-status": "ByPaSs" }, { "cf-aig-cache-status": "EXPIRED" }, { "cf-aig-cache-status": "" },
		{ "helicone-id": "gen-cf", "cf-aig-cache-status": "HIT" },
	] as Record<string, string>[]).map((headers, i): Scenario => ({ ...go, name: `gateway ${i + 1}`, telemetry: { sessionId: "g" }, model: { id: "m", provider: "p", baseUrl: "https://gate.example/v1" }, responses: [{ content: ["ok"], headers }] })),
	...([{ upstreamModel: "kimi" }, { served: "fallback", upstreamModel: "primary-0915" }, { upstreamProvider: "deep" }, { serviceTier: "default" }] as ReportScript[])
		.flatMap((report, i) => ["mock", "stencil"].map((provider): Scenario => ({
			...go, name: `served ${i + 1} ${provider}`, telemetry: { cost: { usd: 1 } }, model: { id: "group/fast", provider, baseUrl: "" }, options: { serviceTier: "priority" }, responses: [{ content: ["ok"], ...report }],
		}))),
	busy,
	{ name: "call and answer", ...go, responses: [{ content: [call("c1", "work", { updates: 2 })] }, { content: ["ok"] }] },
	{ name: "results in call order", ...go, responses: [{ content: [call("c1", "work", { wait: ["e:c2"] }), call("c2", "work", { wait: ["e:c3"] }), call("c3", "work", { wait: ["s:c3"] })] }, {}] },
	...["mcp_wrok", "other_work", "x"].map((name): Scenario => ({ name: `unknown tool ${name}`, ...go, responses: [{ content: [call("c1", name), call("c2", "work", { wait: ["e:c1"] })] }, {}] })),
	{ name: "calls under stop", ...go, responses: [{ content: [call("c1")], stop: "stop" }, {}] },
	{ name: "cut off at its length", ...go, responses: [{ content: ["a", call("c1"), call("c2", "work", { wait: ["e:c1"] })], stop: "length" }, { content: ["b"], stop: "length" }] },
	{ name: "pause turn", ...go, responses: [{ content: ["a"], stopDetails: pause }, { content: [call("c1")], stopDetails: pause }, { content: ["b"] }] },
	{ name: "pause turn without end", ...go, responses: Array.from({ length: 12 }, () => ({ content: ["more"], stopDetails: pause })) },
	{ name: "error with a call", ...go, responses: [{ content: ["a", call("c1")], stop: "error", error: "overloaded" }] },
	{ name: "refused", ...go, responses: [{ content: [call("c1")], stop: "error", error: "stream_read_error", stopDetails: { type: "refusal" } }] },
	{ name: "recovered after a stream error", ...go, responses: [{ content: ["a", call("c1"), call("c2", "work", { wait: ["e:c1"] })], cut: { after: 7, error: "stream_read_error: closed" } }, {}] },
	{ name: "not recovered: unknown tool", ...go, responses: [{ content: [call("c1", "x"), call("c2", "work", { wait: ["e:c1"] })], cut: { after: 5, error: "stream_read_error: closed" } }] },
	{ name: "ends without an event", ...go, responses: [{ content: ["a", call("c1")], ends: true }, { ends: true }] },
	{ name: "fails without a message", ...go, responses: [{ content: [call("c1")] }, { fail: "no key" }] },
	{ name: "nothing said", ...go, responses: [{}] },
	{ name: "bad results", ...go, responses: [{ content: [call("c1", "work", { text: "  ", flags: { isError: true } }), call("c2", "work", { wait: ["e:c1"], flags: { useless: true, noop: true } }), call("c3", "work", { wait: ["e:c2"], flags: { useless: true, isError: true } }), call("c4", "work", { wait: ["e:c3"], text: "\u001b[1mbold\u001b[0m\r\nline" })] }, {}] },
	{ name: "unreadable arguments", ...go, responses: [{ content: [{ id: "c1", name: "work", args: { __parseError: "JSON Parse error", __rawJson: "{" } as never }, call("c2", "work", { wait: ["e:c1"] })] }, {}] },
	...([{ block: true }, { block: true, reason: "not now", additionalContext: "lost" }, { fail: "hook broke" }] as HookAnswer[]).map((c1, i): Scenario => ({ name: `blocked ${i + 1}`, ...go, before: { c1, c2: { args: { text: "revised", wait: ["e:c1"] }, additionalContext: "kept" } }, responses: [{ content: [call("c1"), call("c2")] }, {}] })),
	{ name: "changed results", ...go, after: { c1: { content: [{ type: "text", text: "instead" }], additionalContext: "note" }, c2: { isError: true }, c3: { isError: false, additionalContext: " note" }, c4: { fail: "hook broke" } }, responses: [{ content: [call("c1"), call("c2", "work", { wait: ["e:c1"] }), call("c3", "work", { wait: ["e:c2"], fail: "bad" }), call("c4", "work", { wait: ["e:c3"] })] }, {}] },
	{ name: "steered between tools", ...go, responses: [{ content: [call("c1", "work", { steer: ["stop that"], wait: ["x:c2", "x:c3"] }), call("c2", "wait", { untilAborted: true, wait: ["e:c1"], fail: "cut" }), call("c3", "work", { wait: ["e:c2"] })] }, { content: ["ok"] }] },
	{ name: "steered, collected", ...go, responses: [{ content: [call("c1", "work", { steer: ["stop that"], wait: ["x:c2"] }), call("c2", "collect", { untilAborted: true, wait: ["e:c1"], text: "half" })] }, {}] },
	{ name: "steered in wait mode", ...go, interruptMode: "wait", responses: [{ content: [call("c1", "work", { steer: ["a", "b"], wait: ["x:c2"] }), call("c2", "wait", { untilAborted: true, wait: ["e:c1"], fail: "cut" })] }, {}] },
	{ name: "queued at the start", ...go, queue: ["first", "second"], responses: [{ content: ["a"] }] },
	{ name: "steered before the end", ...go, steerAt: { "yield:1": ["one more"] }, responses: [{ content: ["a"] }, { content: ["b"] }] },
	{ name: "steered after the last turn", ...go, steerAt: { "turn_end:1": ["one more"] }, responses: [{ content: ["a"] }, { content: ["b"] }] },
	{ name: "follow-ups", ...go, followUps: ["2", "3"], asides: { stop: ["x"] }, responses: [{ content: ["a"] }, { content: ["b"] }, { content: ["c"] }] },
	{ name: "asides", ...go, asides: { work: ["1"], stop: ["2"] }, responses: [{ content: [call("c1")] }, { content: ["b"] }, { content: ["c"] }] },
	{ name: "gate", ...go, gate: { 1: "not yet" }, responses: [] },
	{ name: "gate in the second turn", ...go, gate: { 2: "" }, responses: [{ content: [call("c1")] }] },
	{ name: "gate returns a hard choice", ...go, gate: { 1: "no" }, choice: [{ hard: "work" }], responses: [] },
	{ name: "hard choice", ...go, choice: [{ hard: "work" }], responses: [{ content: [call("c1")] }, {}] },
	{ name: "soft requirement met", ...go, choice: [{ soft: { id: "r", tool: "work" } }], responses: [{ content: [call("c1")] }, {}] },
	{ name: "soft requirement missed", ...go, choice: [{ soft: { id: "r", tool: "work" } }, { soft: { id: "r", tool: "work" } }], responses: [{ content: [call("c1", "wait"), call("c2", "work", { wait: ["e:c1"] })] }, { content: [call("c3")] }, {}] },
	{ name: "soft requirement never met", ...go, choice: Array.from({ length: 6 }, () => ({ soft: { id: "r", tool: "work" } })), responses: Array.from({ length: 6 }, () => ({ content: ["no"] })) },
	{ name: "continue", tools, history: [user("go")], responses: [{ content: ["a"] }] },
	{ name: "continue with calls", tools, history: [user("go"), said(call("c1"), call("c2", "work", { wait: ["e:c1"], fail: "again" }))], queue: ["later"], before: { c1: { additionalContext: "hint" } }, responses: [{ content: ["a"] }] },
	{ name: "continue, stopped by a result", tools, history: [user("go"), said(call("c1"))], abort: { at: "exec:c1", reason: "terminal" }, responses: [] },
	...["sync", "convert", "before_model", "steering", "follow_up", "aside", "yield", "turn_end"].map((hook): Scenario => ({ ...busy, name: `${hook} fails`, failAt: { [`${hook}:1`]: `${hook} broke` } })),
	...["sync", "before_model"].map((hook): Scenario => ({ ...busy, name: `${hook} fails later`, failAt: { [`${hook}:2`]: `${hook} broke` } })),
];

/** Mulberry32: the same scenarios on every run. */
function random(seed: number): () => number {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function generated(): Scenario[] {
	const all: Scenario[] = [];
	// `busy` stopped at every call of the host and of its tools, for each kind of reason.
	const points = ["convert", "sync", "before_model", "dispatch", "choice", "steering", "follow_up", "aside", "yield", "turn_end", "turn_end_emitted", "before_tool", "after_tool"]
		.flatMap(hook => [1, 2, 3, 4, 5].map(n => `${hook}:${n}`))
		.concat("exec:c1", "exec:c2", "exec:c3");
	const reasons = [undefined, "stop it", "terminal", "scoped"];
	points.forEach((at, i) => {
		for (const undelivered of [true, false]) all.push({ ...busy, name: `stopped at ${at}${undelivered ? "" : ", plain host"}`, undelivered, abort: { at, reason: reasons[(i + (undelivered ? 0 : 1)) % 4] } });
	});
	for (const reason of reasons) all.push({ ...busy, name: `stopped in a tool: ${reason}`, abort: { at: "exec:c1", reason } });
	// A response stopped or broken after each of its events.
	for (let after = 1; after <= 10; after++) {
		const content = ["Working.", call("c1"), call("c2", "work", { wait: ["e:c1"] })];
		for (const reason of reasons) all.push({ name: `response stopped after ${after}: ${reason}`, ...go, abort: { at: "", reason }, responses: [{ content, cut: { after, abort: true } }] });
		for (const error of ["overloaded", "stream_read_error", "JSON Parse error: Unterminated string"]) all.push({ name: `response broken after ${after}: ${error}`, ...go, responses: [{ content, cut: { after, error } }, { content: ["ok"] }] });
	}
	// Batches that end in every order, with failures, hooks, interrupts and stops.
	const next = random(7);
	const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
	for (let i = 0; i < 240; i++) {
		const s: Scenario = { name: `generated ${i}`, ...go, responses: [], before: {}, after: {}, undelivered: next() < 0.5, interruptMode: pick(["immediate", "wait"]), telemetry: next() < 0.3 };
		let id = 0;
		const turns = 1 + Math.floor(next() * 4);
		for (let t = 0; t < turns; t++) {
			const size = 1 + Math.floor(next() * 6);
			// One call of a batch at most never gets to its tool: nothing could order the ends of two.
			let missing = false;
			const calls = Array.from({ length: size }, () => {
				const none = next() < 0.08 && !missing;
				missing ||= none;
				return call(`c${++id}`, none ? "nothing" : "work");
			});
			const order = calls.filter(c => c.name === "work");
			for (let j = order.length - 1; j > 0; j--) {
				const k = Math.floor(next() * (j + 1));
				[order[j], order[k]] = [order[k]!, order[j]!];
			}
			order.forEach(c => {
				if (next() < 0.3) c.args.updates = 1 + Math.floor(next() * 3);
				if (next() < 0.2) c.args.fail = "failed";
				if (next() < 0.1) c.args.flags = { [pick(["isError", "useless", "noop"])]: true };
				if (next() < 0.1) {
					const answer: HookAnswer = pick([{ block: true, reason: "blocked" }, { fail: "hook failed" }, { additionalContext: `about ${c.id}` }]);
					const stops = answer.additionalContext === undefined;
					if (!stops || !missing) s.before![c.id] = answer;
					missing ||= stops;
				}
				if (next() < 0.1) s.after![c.id] = pick([{ isError: true }, { fail: "hook failed" }, { additionalContext: `after ${c.id}` }, { content: [{ type: "text", text: "changed" }] }]);
				if (next() < 0.15) c.args.steer = [`steer ${c.id}`];
			});
			// A wait ends only when it is cut short, so somebody before it must steer.
			const j = 1 + order.findIndex(c => c.args.steer);
			const cut = order[j];
			if (j > 0 && cut && s.before![order[j - 1]!.id] === undefined && s.before![cut.id] === undefined && next() < 0.7) {
				cut.name = pick(["wait", "collect"]);
				cut.args.untilAborted = true;
				if (next() < 0.5) cut.args.fail = "cut";
			}
			// Every call waits for all starts, until every tool was entered, for the call without one, and for
			// the one that ends before it.
			const enters = order.filter(c => !s.before![c.id]?.block && !s.before![c.id]?.fail);
			const first = [...calls.map(c => `s:${c.id}`), ...enters.map(c => `x:${c.id}`), ...calls.filter(c => !enters.includes(c)).map(c => `e:${c.id}`)];
			enters.forEach((c, j) => { c.args.wait = j === 0 ? first : [...first, `e:${enters[j - 1]!.id}`]; });
			const content: ResponseScript["content"] = next() < 0.5 ? ["text", ...calls] : calls;
			s.responses.push({ content, stop: next() < 0.1 ? pick(["length", "stop"]) : undefined, stopDetails: next() < 0.1 ? pause : undefined });
		}
		s.responses.push({ content: ["done"] });
		if (next() < 0.3) s.followUps = ["more"];
		if (next() < 0.3) s.asides = { work: ["aside"], stop: next() < 0.5 ? ["late aside"] : [] };
		if (next() < 0.4) {
			const target = `c${1 + Math.floor(next() * id)}`;
			const works = s.responses.some(r => r.content?.some(c => typeof c !== "string" && c.id === target && c.name === "work"));
			const at = works && next() < 0.6 ? `exec:${target}` : `${pick(["convert", "dispatch", "steering", "turn_end", "sync"])}:${1 + Math.floor(next() * turns)}`;
			s.abort = { at, reason: pick(reasons) };
		}
		all.push(s);
	}
	return all;
}
