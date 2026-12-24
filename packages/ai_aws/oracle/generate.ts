/**
 * Makes random calls of upstream's Bedrock provider and of the small functions, for `record-preload.ts`
 * to record.
 *
 *     cd <oh-my-pi checkout>/packages/ai
 *     <omb>/scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s XDG_CACHE_HOME=<scratch>/h SCRATCH=<scratch> RECORD=<file> AWS_EC2_METADATA_DISABLED=true bun --preload <omb>/packages/ai_aws/oracle/record-preload.ts <omb>/packages/ai_aws/oracle/generate.ts <count> [<seed>]
 *     bun <omb>/packages/ai_aws/oracle/calls.ts <file> <omb>/packages/ai_aws/fixtures generated-
 *
 * The answers are event streams, many of them damaged. Nothing is sent anywhere: `fetch` is a function
 * in this file.
 */

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const from = (path: string) => import(`${process.cwd()}/${path}`);
const { streamBedrock } = await from("src/providers/amazon-bedrock.ts");
const { streamKiro } = await from("src/providers/kiro/stream.ts");
const { streamSimple } = await from("src/stream.ts");
const { signRequest, canonicalQuery } = await from("src/providers/aws-sigv4.ts");
const { decodeMessage, crc32 } = await from("src/providers/aws-eventstream.ts");
const { tokenizeCredentialProcessCommand } = await from("src/providers/aws-credentials.ts");
const { getBundledModels } = await from("../catalog/src/models.ts");
const { buildModel } = await from("../catalog/src/build.ts");

const [count = "200", seed = "1"] = process.argv.slice(2);
let state = Number(seed) >>> 0;
const random = () => {
	state = (state + 0x6d2b79f5) | 0;
	let t = Math.imul(state ^ (state >>> 15), 1 | state);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const chance = (p: number) => random() < p;
const int = (n: number) => Math.floor(random() * n);
const pick = <T,>(items: readonly T[]): T => items[int(items.length)]!;
const maybe = <T,>(p: number, make: () => T): T | undefined => (chance(p) ? make() : undefined);

const MODELS = getBundledModels("amazon-bedrock").filter((m: any) => m.api === "bedrock-converse-stream");
const CLAUDE = MODELS.filter((m: any) => m.id.includes("claude"));
function model(): any {
	const base = chance(0.6) ? pick(CLAUDE) : pick(MODELS);
	if (chance(0.75)) return base;
	const { compat: _c, identity: _i, compatConfig, ...rest } = base as any;
	const more = pick<any>([
		{ baseUrl: "https://bedrock-runtime.eu-west-1.amazonaws.com" }, { baseUrl: "https://gateway.example.com/aws" }, { headers: { "X-Team": "omb" } }, { headers: { Host: "other.example", Authorization: "Bearer given", "X-Team": "omb" } },
		{ id: "arn:aws:bedrock:eu-central-1:123456789012:application-inference-profile/abc123" }, { id: `eu.${rest.id.replace(/^(us|eu|global|apac|jp|au)\./, "")}` }, { baseUrl: "" },
	]);
	try { return buildModel({ ...rest, compat: compatConfig, ...more }); } catch { return base; }
}

const WORDS = ["alpha", "Look at", "naïve", "日本語", "line\nbreak", "  spaced  ", "🙂 emoji", "`code`", "</thinking>", "\"quoted\"", "", " ", "tab\there", "a very long sentence that goes on for some time without saying much"];
const words = (n = 1 + int(4)) => Array.from({ length: n }, () => pick(WORDS)).join(" ");
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const image = () => ({ type: "image", data: PNG, mimeType: pick(["image/png", "image/png", "image/jpg", "image/webp", "image/gif", "image/bmp"]) });
const block = () => (chance(0.85) ? { type: "text", text: words() } : image());
const content = () => (chance(0.6) ? words() : Array.from({ length: 1 + int(3) }, block));

const SCHEMAS: any[] = [
	{ type: "object", properties: { path: { type: "string", description: "Where", minLength: 1 }, limit: { type: "integer", minimum: 0, default: 10 } }, required: ["path"], additionalProperties: false },
	{ type: "object", properties: {} },
	{ type: "object", properties: { mode: { enum: ["a", "b"] }, items: { type: "array", items: { type: "object", properties: { x: { type: "number" } }, required: ["x"] }, minItems: 2 } } },
];
const NAMES = ["read", "bash", "edit", "write", "find", "yield", "web_search", "mcp__server__tool", "odd name!", `long_${"x".repeat(70)}`];
const tool = (name: string) => ({ name, description: chance(0.9) ? words() : "", parameters: structuredClone(pick(SCHEMAS)) });

const signature = () => pick(["sig-one", "CAESDgoMMgpjbGF1ZGUtb3B1cw==", "sig-two", ""]);
function assistant(m: any, clock: number): any {
	const own = chance(0.7);
	const calls: any[] = [];
	const blocks: any[] = Array.from({ length: int(5) }, () => {
		const roll = random();
		if (roll < 0.4) return { type: "text", text: words() };
		if (roll < 0.65) return { type: "thinking", thinking: words(), ...(chance(0.7) ? { thinkingSignature: signature() } : {}) };
		if (roll < 0.75) return { type: "redactedThinking", data: "c2VhbGVk" };
		const call = { type: "toolCall", id: pick([`tooluse_${int(1000)}`, `call_${int(1000)}|fc_${int(99)}`, `id with space ${int(100)}`]), name: pick(NAMES), arguments: chance(0.8) ? { path: words(1), n: int(9) } : {} };
		calls.push(call);
		return call;
	});
	const message = {
		role: "assistant", content: blocks, api: own ? m.api : "openai-responses", provider: own ? m.provider : "openai", model: own && chance(0.8) ? m.id : "another-model",
		usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
		stopReason: calls.length ? "toolUse" : pick(["stop", "stop", "length", "aborted", "error"]), timestamp: clock,
	};
	return { message, calls };
}

function context(m: any): any {
	const messages: any[] = [];
	let clock = 1_700_000_000_000;
	const turns = int(7);
	for (let i = 0; i <= turns; i++) {
		const roll = random();
		if (roll < 0.55 || i === 0) messages.push({ role: "user", content: content(), timestamp: clock++, ...(chance(0.1) ? { synthetic: true } : {}) });
		if (roll > 0.9) messages.push({ role: "developer", content: content(), timestamp: clock++, ...(chance(0.3) ? { attribution: "agent" } : {}) });
		if (chance(0.7) && i < turns) {
			const { message, calls } = assistant(m, clock++);
			messages.push(message);
			for (const call of calls) {
				if (chance(0.08)) continue;
				messages.push({ role: "toolResult", toolCallId: call.id, toolName: call.name, content: chance(0.05) ? [] : Array.from({ length: 1 + int(2) }, block), isError: chance(0.15), timestamp: clock++ });
			}
		}
	}
	if (chance(0.7)) messages.push({ role: "user", content: content(), timestamp: clock++ });
	const names = NAMES.filter(() => chance(0.4));
	return { ...(chance(0.8) ? { systemPrompt: Array.from({ length: 1 + int(3) }, () => words()) } : {}), messages, ...(chance(0.8) ? { tools: names.map(tool) } : {}) };
}

const options = (): any => JSON.parse(JSON.stringify({
	bearerToken: maybe(0.6, () => "test-token"),
	apiKey: maybe(0.1, () => pick(["<authenticated>", "test-key"])),
	region: maybe(0.3, () => pick(["us-west-2", "eu-west-1", "ap-southeast-2", "us-gov-west-1"])),
	maxTokens: maybe(0.6, () => pick([16, 1024, 4096, 20000, 64000, 200000])),
	temperature: maybe(0.3, () => pick([0, 0.7, 1])), topP: maybe(0.2, () => 0.9),
	stopSequences: maybe(0.1, () => ["STOP"]),
	reasoning: maybe(0.6, () => pick(["minimal", "low", "medium", "high", "xhigh", "max"])),
	disableReasoning: maybe(0.05, () => true),
	thinkingBudgets: maybe(0.15, () => ({ low: 3000, high: 9000 })),
	thinkingDisplay: maybe(0.2, () => pick(["summarized", "omitted"])),
	interleavedThinking: maybe(0.3, () => chance(0.6)),
	toolChoice: maybe(0.35, () => pick(["auto", "none", "any", "required", { type: "tool", name: pick(NAMES) }])),
	cacheRetention: maybe(0.5, () => pick(["none", "short", "long"])),
	sessionId: maybe(0.3, () => "167ec5b4-e711-4169-879f-84fa52679d9c"),
	requestMetadata: maybe(0.1, () => ({ team: "a b", owner: "omb" })),
	guardrailIdentifier: maybe(0.1, () => "gr-1"), guardrailVersion: maybe(0.1, () => "2"), guardrailTrace: maybe(0.1, () => pick(["enabled", "disabled", "enabled_full"])),
	taskBudget: maybe(0.1, () => ({ type: "tokens", total: 50000, ...(chance(0.5) ? { remaining: 40000 } : {}) })),
	headers: maybe(0.2, () => pick<any>([{ "X-Extra": "1" }, { "User-Agent": "mine/2" }, { "x-amz-date": "no" }, { "X-Spaced": "  a   b  " }])),
	estimatedPromptTokens: maybe(0.2, () => pick([100, 190_000, 990_000])),
	anthropicPrefixMismatchBehavior: maybe(0.1, () => pick(["error", "drop_block"])),
}));

const encoder = new TextEncoder();
function frame(headers: Record<string, string>, payload: Uint8Array): Uint8Array {
	const heads = Buffer.concat(Object.entries(headers).map(([name, value]) => {
		const n = encoder.encode(name), v = encoder.encode(value);
		const size = Buffer.alloc(3);
		size.writeUInt8(7, 0);
		size.writeUInt16BE(v.length, 1);
		return Buffer.concat([Buffer.from([n.length]), n, size, v]);
	}));
	const start = Buffer.alloc(12);
	start.writeUInt32BE(16 + heads.length + payload.length, 0);
	start.writeUInt32BE(heads.length, 4);
	start.writeUInt32BE(crc32(new Uint8Array(start.subarray(0, 8))), 8);
	const most = Buffer.concat([start, heads, payload]);
	const end = Buffer.alloc(4);
	end.writeUInt32BE(crc32(new Uint8Array(most)), 0);
	return new Uint8Array(Buffer.concat([most, end]));
}
const pieces = (text: string) => { const out: string[] = []; let rest = [...text]; while (rest.length) out.push(rest.splice(0, 1 + int(12)).join("")); return out; };

type Event = [string, any];
function events(): Event[] {
	const out: Event[] = [["messageStart", { role: "assistant" }]];
	const n = 1 + int(4);
	for (let contentBlockIndex = 0; contentBlockIndex < n; contentBlockIndex++) {
		const roll = random();
		const grow = (delta: any) => out.push(["contentBlockDelta", { contentBlockIndex, delta }]);
		if (roll < 0.4) { for (const text of pieces(words(5))) grow({ text }); }
		else if (roll < 0.65) {
			for (const text of pieces(chance(0.15) ? `<thinking>${words(3)}</thinking>` : words(5))) grow({ reasoningContent: { text } });
			if (chance(0.8)) for (const s of pieces(signature())) grow({ reasoningContent: { signature: s } });
		} else if (roll < 0.72) grow({ reasoningContent: { redactedContent: pick(["c2VhbGVk", "", "AQID"]) } });
		else {
			out.push(["contentBlockStart", { contentBlockIndex, start: { toolUse: { toolUseId: `tooluse_${int(1e5)}`, name: pick(NAMES) } } }]);
			let json = JSON.stringify({ path: words(2), nested: { a: [1, 2.5, -3e-7, true, null] } });
			if (chance(0.15)) json = json.slice(0, int(json.length));
			for (const input of chance(0.1) ? [] : pieces(json)) grow({ toolUse: { input } });
		}
		out.push(["contentBlockStop", { contentBlockIndex }]);
	}
	out.push(["messageStop", { stopReason: pick(["end_turn", "end_turn", "tool_use", "tool_use", "max_tokens", "stop_sequence", "model_context_window_exceeded", "guardrail_intervened", "content_filtered", "a_later_reason"]) }]);
	if (chance(0.9)) {
		const inputTokens = int(5000), outputTokens = int(900), cacheReadInputTokens = int(90000), cacheWriteInputTokens = int(3000);
		out.push(["metadata", { usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens, ...(chance(0.6) ? { cacheReadInputTokens, cacheWriteInputTokens } : {}), ...(chance(0.2) ? { cacheDetails: [{ ttl: "5m", inputTokens: 5 }, { ttl: "1h", inputTokens: 7 }] } : {}) }, metrics: { latencyMs: 5 } }]);
	}
	return out;
}

/** Cuts, repeats, drops, reorders or spoils an event. */
function damaged(list: Event[]): Array<Event | Uint8Array> {
	const out: Array<Event | Uint8Array> = [...list];
	for (let i = 0; i < 1 + int(2); i++) {
		const at = int(out.length);
		const roll = random();
		if (roll < 0.15) out.splice(at);
		else if (roll < 0.35) out.splice(at, 1);
		else if (roll < 0.5) out.splice(at, 0, out[at]!);
		else if (roll < 0.6) out.splice(int(out.length), 0, ...out.splice(at, 1));
		else if (roll < 0.68) out.splice(at, 0, frame({ ":message-type": "event", ":event-type": "contentBlockDelta" }, encoder.encode("{\"contentBlockIndex\":0,\"del")));
		else if (roll < 0.78) out.splice(at, 0, frame({ ":message-type": "exception", ":exception-type": pick(["throttlingException", "validationException", "internalServerException"]) }, encoder.encode(pick(["{\"message\":\"Slow down\"}", "{\"message\":\"The model returned the following errors: The provided request is not valid\"}", "", "plain words"]))));
		else if (roll < 0.83) out.splice(at, 0, frame({ ":message-type": "error", ":error-code": "InternalFailure", ":error-message": "It broke" }, new Uint8Array()));
		else if (roll < 0.9) out.splice(at, 0, ["aLaterEvent", { x: 1 }]);
		else if (roll < 0.95) { const bad = frame({ ":event-type": "x" }, new Uint8Array(9)); bad[int(bad.length)]! ^= 1 << int(8); out.splice(at, 0, bad); }
		else out.splice(at, 0, new Uint8Array([0, 0, 0, int(40), 0, 0]));
	}
	return out;
}
const wire = (list: Array<Event | Uint8Array>) => Buffer.concat(list.map(e => (e instanceof Uint8Array ? e : frame({ ":message-type": "event", ":event-type": e[0], ":content-type": "application/json" }, encoder.encode(JSON.stringify({ ...e[1], p: "abcd".slice(0, int(5)) }))))));

const REFUSALS: Array<[number, any, Record<string, string>?]> = [
	[400, { message: "max_tokens: too large" }], [403, { message: "The security token included in the request is invalid." }], [429, { message: "Too many requests" }, { "retry-after": "2" }], [503, ""], [500, "<html>oops</html>"],
	[400, { message: "The model returned the following errors: messages.1.content.0: Invalid `signature` in `thinking` block" }, { "x-amzn-errortype": "ValidationException:http://x" }], [424, { message: "failed", originalStatusCode: 500 }], [404, { Message: "no such model" }],
	[400, { message: "The model returned the following errors: messages.1.content.0: Invalid `signature` in `thinking` block: bound to a different conversation" }], [400, { message: "additionalModelRequestFields.output_config: Extra inputs are not permitted" }],
];

// Without a limit of their own the two requests of a retry would wait in real time.
for (let i = 0; i < Number(count); i++) {
	const m = model();
	const given = options();
	if (!given.bearerToken) process.env.AWS_BEDROCK_SKIP_AUTH = "1";
	else delete process.env.AWS_BEDROCK_SKIP_AUTH;
	const bad = chance(0.12) ? pick(REFUSALS.filter(r => r[0] < 429)) : undefined;
	let n = 0;
	const fetch = async () => {
		if (n++ === 0 && bad) return new Response(typeof bad[1] === "string" ? bad[1] : JSON.stringify(bad[1]), { status: bad[0], headers: { "x-amzn-requestid": "req-1", ...bad[2] } });
		const list = events();
		return new Response(wire(chance(0.35) ? damaged(list) : list), { headers: { "content-type": "application/vnd.amazon.eventstream", "x-amzn-requestid": `req-${n}` } });
	};
	await streamBedrock(m, context(m), { ...given, fetch }).result().catch(() => {});
}

// The same through the general options. Sampling is left out: `streamSimple` drops what a model does not
// take before any provider sees it.
for (let i = 0; i < Number(count) / 2; i++) {
	const m = model();
	const { bearerToken: _b, region: _r, thinkingDisplay: _t, interleavedThinking: _i, temperature: _s, topP: _p, toolChoice, ...rest } = options();
	const simple = JSON.parse(JSON.stringify({ ...rest, apiKey: "test-key", toolChoice, hideThinkingSummary: maybe(0.3, () => true), forceReasoningOff: maybe(0.1, () => true), cacheReplay: maybe(0.1, () => true), maxTokens: maybe(0.7, () => pick([16, 1024, 3000, 9000, 20000, 200000])) }));
	delete process.env.AWS_BEDROCK_SKIP_AUTH;
	(globalThis as any).__simple = simple;
	const fetch = async () => new Response(wire([["messageStart", { role: "assistant" }], ["contentBlockDelta", { contentBlockIndex: 0, delta: { text: "hi" } }], ["contentBlockStop", { contentBlockIndex: 0 }], ["messageStop", { stopReason: "end_turn" }]]), { headers: { "content-type": "application/vnd.amazon.eventstream" } });
	try { await streamSimple(m, { messages: [{ role: "user", content: "hi", timestamp: 1 }] }, { ...simple, fetch }).result(); } catch {}
	(globalThis as any).__simple = undefined;
}

// Kiro, half of them through the general options.
delete process.env.AWS_BEDROCK_SKIP_AUTH;
function kiroModel(): any {
	const thinking = pick<any>([
		undefined,
		{ mode: "anthropic-adaptive", efforts: ["low", "medium", "high", "max"], defaultLevel: "high", supportsDisplay: true, ...(chance(0.5) ? { suppressWhenOff: true } : { requiresEffort: true }) },
		{ mode: "effort", efforts: ["minimal", "low", "high"], defaultLevel: "high", ...(chance(0.5) ? { effortMap: { minimal: "none" } } : {}), ...(chance(0.5) ? { suppressWhenOff: true } : { requiresEffort: true }) },
	]);
	return buildModel({ id: "kiro-test-model", name: "Kiro test model", api: "kiro-api", provider: "kiro", baseUrl: "https://runtime.us-east-1.kiro.dev/", reasoning: !!thinking, ...(thinking ? { thinking } : {}), input: ["text", "image"], cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 }, contextWindow: pick([32_000, 200_000, null]), maxTokens: pick([4_096, 64_000, null]), ...(chance(0.2) ? { headers: { "X-Team": "omb", accept: "no" } } : {}) } as any);
}
function kiroEvents(): Event[] {
	const out: Event[] = [];
	if (chance(0.5)) out.push(["initial-response", { conversationId: "c", ...(chance(0.3) ? { requestId: "r-1" } : {}) }]);
	for (let i = 0; i < 1 + int(4); i++) {
		const roll = random();
		if (roll < 0.35) { for (const text of pieces(words(4))) out.push(["reasoningContentEvent", { text }]); if (chance(0.6)) out.push(["reasoningContentEvent", { signature: signature() }]); }
		else if (roll < 0.75) for (const content of pieces(words(4))) out.push(["assistantResponseEvent", { content }]);
		else {
			const toolUseId = `tooluse_${int(1e5)}`, name = pick(NAMES);
			if (chance(0.2)) out.push(["toolUseEvent", { toolUseId, name, input: { path: words(1) }, stop: true }]);
			else {
				let json = JSON.stringify({ path: words(2), n: [1, 2.5, null] });
				if (chance(0.1)) json = json.slice(0, int(json.length));
				for (const input of pieces(json)) out.push(["toolUseEvent", { toolUseId, name, input }]);
				if (chance(0.85)) out.push(["toolUseEvent", { toolUseId, name, stop: true }]);
			}
		}
	}
	if (chance(0.5)) out.push(["contextUsageEvent", { contextUsagePercentage: pick([0, 12.34, 99.9, 120]) }]);
	if (chance(0.5)) out.push(["meteringEvent", { unit: pick(["credit", "credit", "other"]), usage: pick([0.04, 1.5]) }]);
	const stopReason = pick([undefined, "END_TURN", "TOOL_USE", "MAX_TOKENS", "LENGTH", "CONTENT_FILTERED"]);
	out.push(["metadataEvent", { ...(stopReason ? { stopReason } : {}), ...(chance(0.1) ? { stopDetails: { refusal: { category: pick(["cyber", null]), explanation: pick(["No.", ""]) } } } : {}), ...(chance(0.6) ? { tokenUsage: { uncachedInputTokens: int(900), outputTokens: int(90), cacheReadInputTokens: int(900), cacheWriteInputTokens: int(90), totalTokens: 5 } } : {}) }]);
	return out;
}
const KIRO_REFUSALS: Array<[number, any]> = [
	[400, { __type: "com.amazon#ValidationException", message: "Invalid tool use format." }], [429, { __type: "ThrottlingException", reason: "INSUFFICIENT_MODEL_CAPACITY", message: "I am busy" }], [403, { message: "The bearer token included in the request is invalid." }],
	[400, { message: "Input is too long." }], [413, ""], [400, { reason: "CONTENT_LENGTH_EXCEEDS_THRESHOLD" }], [500, "<html>"], [402, { __type: "ServiceQuotaExceededException", reason: "MONTHLY_REQUEST_COUNT", message: "" }],
];
for (let i = 0; i < Number(count) / 1.5; i++) {
	const m = kiroModel();
	const given = JSON.parse(JSON.stringify({
		apiKey: pick(["ksk_test-key", JSON.stringify({ kind: "oauth", token: "test-token", region: "eu-central-1", loginId: "l", profileArn: "arn:aws:codewhisperer:eu-central-1:123456789012:profile/ABC" }), JSON.stringify({ kind: "api_key", token: "ksk_test-key", region: "us-east-1" }), "nonsense"]),
		sessionId: maybe(0.8, () => "167ec5b4-e711-4169-879f-84fa52679d9c"), maxTokens: maybe(0.6, () => pick([0, 100.5, 9000, 200000])),
		reasoning: maybe(0.6, () => pick(["minimal", "low", "medium", "high", "max"])), disableReasoning: maybe(0.15, () => true), hideThinkingSummary: maybe(0.3, () => true),
		headers: maybe(0.2, () => ({ "X-Extra": "1", authorization: "no" })), acceptEmptyResponse: maybe(0.2, () => true),
	}));
	let n = 0;
	const bad = chance(0.25) ? pick(KIRO_REFUSALS) : undefined;
	const fetch = async () => {
		if (bad && n++ === 0) return new Response(typeof bad[1] === "string" ? bad[1] : JSON.stringify(bad[1]), { status: bad[0], headers: { "x-amzn-requestid": "req-0" } });
		const list = chance(0.05) ? [] : kiroEvents();
		return new Response(wire(chance(0.3) ? damaged(list) : list), { headers: { ...(chance(0.5) ? { "x-amzn-requestid": `req-${++n}` } : {}) } });
	};
	const asked = context(m);
	if (chance(0.1)) asked.messages.push({ role: "user", content: "é".repeat(pick([20_000, 450_000])), timestamp: 1 });
	const more = { ...given, fetch, providerRetryWait: async () => {} };
	if (chance(0.5)) await streamKiro(m, asked, more).result().catch(() => {});
	else {
		(globalThis as any).__simple = given;
		try { await streamSimple(m, asked, more).result(); } catch {}
		(globalThis as any).__simple = undefined;
	}
}

const noise = () => Array.from({ length: int(8) }, () => pick(["a", "Z", "0", "-", "_", ".", "~", "%", "%20", "%2F", "%zz", "/", ":", "+", " ", "é", "日", "🙂", "!", "*", "'", "(", ")", "=", "&", "?", "$"])).join("");
const credentials = () => ({ accessKeyId: "AKIDEXAMPLE", secretAccessKey: pick(["example-secret", "sécret/+="]), ...(chance(0.4) ? { sessionToken: "session/token+=" } : {}) });
for (let i = 0; i < Number(count); i++) {
	const attempt = async (run: () => any) => { try { await run(); } catch {} };
	await attempt(() => canonicalQuery(noise()));
	await attempt(() => tokenizeCredentialProcessCommand(Array.from({ length: int(12) }, () => pick(["a", "b c", "\"", "'", "\\", " ", "\t", "$", "`", "\n", "é", "\\\"", "\\ "])).join(""), "linux"));
	await attempt(() => signRequest({
		method: pick(["GET", "POST", "put"]), host: pick(["bedrock-runtime.us-east-1.amazonaws.com", "Example.COM:8443"]), path: `/${noise()}`, ...(chance(0.5) ? { query: noise() } : {}),
		...(chance(0.7) ? { headers: { "Content-Type": "application/json", ...(chance(0.5) ? { "X-Spaced": `  ${words()}  x   y ` } : {}), ...(chance(0.3) ? { "User-Agent": "no", "sec-x": "no", "proxy-y": "no", Authorization: "no" } : {}), ...(chance(0.2) ? { "x-amz-date": "mine", Host: "mine" } : {}) } } : {}),
		body: encoder.encode(words()), region: pick(["us-east-1", "eu-west-3"]), service: "bedrock", credentials: credentials(), date: new Date(Date.UTC(2015 + int(20), int(12), 1 + int(28), int(24), int(60), int(60))),
	}));
	const good = frame({ ":message-type": "event", x: words(1) }, encoder.encode(words()));
	const spoiled = good.slice(0, chance(0.3) ? int(good.length) : good.length);
	if (chance(0.7) && spoiled.length) spoiled[int(spoiled.length)]! ^= 1 << int(8);
	await attempt(() => decodeMessage(spoiled));
	// Every type of header value, with right checksums.
	const type = int(11), size = int(20);
	const heads = Buffer.concat([Buffer.from([1, 104, type]), Buffer.from(Array.from({ length: size }, () => pick([0, 0, 1, 3, 127, 255])))]);
	const start = Buffer.alloc(12);
	start.writeUInt32BE(16 + heads.length, 0);
	start.writeUInt32BE(heads.length, 4);
	start.writeUInt32BE(crc32(new Uint8Array(start.subarray(0, 8))), 8);
	const end = Buffer.alloc(4);
	end.writeUInt32BE(crc32(new Uint8Array(Buffer.concat([start, heads]))), 0);
	await attempt(() => decodeMessage(new Uint8Array(Buffer.concat([start, heads, end]))));
}
