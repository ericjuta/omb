/**
 * Makes random provider calls with upstream's `streamAnthropic`, for `record-preload.ts` to record.
 *
 *     cd <oh-my-pi checkout>/packages/ai
 *     <omb>/scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s XDG_CACHE_HOME=<scratch>/h SCRATCH=<scratch> PI_REQUEST_COMPRESSION=0 RECORD=<file> bun --preload <omb>/packages/ai_anthropic/oracle/record-preload.ts <omb>/packages/ai_anthropic/oracle/generate.ts <count> [<seed>]
 *     bun <omb>/packages/ai_anthropic/oracle/calls.ts <file> > <omb>/packages/ai_anthropic/fixtures/generated.txt
 *
 * The answers are streams of events, many of them damaged. Nothing is sent anywhere: `fetch` is a
 * function in this file.
 */

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const from = (path: string) => import(`${process.cwd()}/${path}`);
const { streamAnthropic } = await from("src/providers/anthropic.ts");
const { getBundledModel, getBundledModels } = await from("../catalog/src/models.ts");
const { buildModel } = await from("../catalog/src/build.ts");

const [count = "300", seed = "1"] = process.argv.slice(2);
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

const ANTHROPIC = getBundledModels("anthropic").filter((m: any) => m.api === "anthropic-messages");
const OTHERS = ["umans", "zai", "minimax", "kimi-coding", "opencode-zen", "opencode-go", "vercel-ai-gateway", "cloudflare-ai-gateway", "zenmux", "xiaomi", "deepseek", "fireworks", "stencil", "github-copilot", "github-copilot"]
	.flatMap(p => { try { return getBundledModels(p).filter((m: any) => m.api === "anthropic-messages").slice(0, 6); } catch { return []; } });
const spec = (m: any) => { const { compat: _c, identity: _i, compatConfig, ...rest } = m; return { ...rest, compat: compatConfig }; };
const rebuilt = (m: any, more: any) => buildModel({ ...spec(m), ...more });
const COMPATS = [
	{ supportsStrictMode: false }, { disableStrictTools: true }, { replayUnsignedThinking: true }, { replayUnsignedThinking: false }, { supportsLongCacheRetention: false }, { supportsForcedToolChoice: false },
	{ supportsMidConversationSystem: true }, { requiresThinkingEnabled: true }, { escapeBuiltinToolNames: true }, { supportsSamplingParams: false }, { supportsContextManagement: false }, { supportsOutputEffort: true },
	{ disableAdaptiveThinking: true }, { supportsEagerToolInputStreaming: false }, { supportsNoneToolChoice: false }, { bedrockMessagesApi: true }, { stripThinkingHistory: true }, { fastMode: true }, {},
];
function model(): any {
	const base = chance(0.6) || !OTHERS.length ? pick(ANTHROPIC) : pick(OTHERS);
	const roll = random();
	if (roll < 0.55) return base;
	if (roll < 0.7) return rebuilt(base, { provider: "my-gateway", baseUrl: pick(["https://gateway.example.com", "https://gateway.example.com/v1/", "https://proxy.example.org/anthropic", "http://127.0.0.1:8080"]) });
	if (roll < 0.76) return rebuilt(base, { provider: "vertex", baseUrl: "https://us-east5-aiplatform.googleapis.com/v1/projects/p/locations/us-east5/publishers/anthropic/models/m:streamRawPredict" });
	try { return rebuilt(base, { compat: { ...base.compatConfig, ...pick(COMPATS), ...(chance(0.3) ? pick(COMPATS) : {}) }, ...(chance(0.3) ? { headers: { "X-Team": "omb", ...(chance(0.3) ? { Authorization: "Bearer given" } : {}), ...(chance(0.3) ? { "user-agent": "custom/1" } : {}) } } : {}) }); } catch { return base; }
}

const WORDS = ["alpha", "Look at", "naïve", "日本語", "line\nbreak", "  spaced  ", "🙂 emoji", "`code`", "</thinking>", "\"quoted\"", "", " ", "tab\there", "a very long sentence that goes on for some time without saying much"];
const words = (n = 1 + int(4)) => Array.from({ length: n }, () => pick(WORDS)).join(" ");
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const image = () => ({ type: "image", data: PNG, mimeType: pick(["image/png", "image/jpg", "IMAGE/PNG ", "image/webp", "image/bmp"]), ...(chance(0.15) ? { url: "https://img.example.com/x.png" } : {}), ...(chance(0.1) ? { providerFile: { provider: pick(["anthropic", "openai"]), id: "file_1" } } : {}) });
const block = () => (chance(0.8) ? { type: "text", text: words() } : image());
const content = () => (chance(0.6) ? words() : Array.from({ length: 1 + int(3) }, block));

const SCHEMAS: any[] = [
	{ type: "object", properties: { path: { type: "string", description: "Where", minLength: 1 }, limit: { type: "integer", minimum: 0, default: 10 } }, required: ["path"], additionalProperties: false },
	{ type: "object", properties: {} },
	{ type: "object", properties: { mode: { enum: ["a", "b", null] }, items: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: ["string", "null"] } }, required: ["x"] }, minItems: 2 } } },
	{ anyOf: [{ type: "object", properties: { a: { type: "string" } }, required: ["a"] }, { type: "object", properties: { b: { type: "number" } }, required: ["b"] }] },
	{ type: "object", properties: { ref: { $ref: "#/$defs/node" } }, $defs: { node: { type: "object", properties: { next: { $ref: "#/$defs/node" } } } }, required: ["ref"] },
	{ type: "object", properties: { when: { type: "string", format: "date-time" }, pattern: { type: "string", pattern: "^a+$" }, map: { type: "object", additionalProperties: { type: "string" } } } },
	{ type: "object", properties: { u: { oneOf: [{ type: "string" }, { type: "integer", maximum: 5 }] } }, required: [] },
];
const NAMES = ["read", "bash", "edit", "write", "python", "find", "yield", "web_search", "mcp__server__tool"];
const tool = (name: string) => ({ name, description: words(), parameters: structuredClone(pick(SCHEMAS)), ...(chance(0.2) ? { strict: chance(0.5) } : {}), ...(chance(0.1) ? { deferLoading: true } : {}) });

const signature = () => pick(["sig-one", "CAESDgoMMgpjbGF1ZGUtb3B1cw==", "sig-two", ""]);
function assistant(m: any, clock: number): any {
	const own = chance(0.7);
	const calls: any[] = [];
	const blocks: any[] = Array.from({ length: 1 + int(4) }, () => {
		const roll = random();
		if (roll < 0.4) return { type: "text", text: words() };
		if (roll < 0.65) return { type: "thinking", thinking: words(), ...(chance(0.7) ? { thinkingSignature: signature() } : {}) };
		if (roll < 0.72) return { type: "redactedThinking", data: "sealed" };
		if (roll < 0.76) return { type: "fallback", from: { model: "claude-a" }, to: { model: "claude-b" } };
		if (roll < 0.8) return { type: "anthropicServerTool", block: { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "x" } } };
		const call = { type: "toolCall", id: pick([`toolu_${int(1000)}`, `call_${int(1000)}|fc_${int(99)}`, `id with space ${int(100)}`]), name: pick(NAMES), arguments: chance(0.8) ? { path: words(1), n: int(9) } : {} };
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
	const names = NAMES.filter(() => chance(0.45));
	return {
		...(chance(0.8) ? { systemPrompt: Array.from({ length: 1 + int(3) }, () => words()) } : {}), messages, ...(chance(0.8) ? { tools: names.map(tool) } : {}),
	};
}

const SESSION = "167ec5b4-e711-4169-879f-84fa52679d9c";
function options(m: any): any {
	const thinks = chance(0.6);
	return JSON.parse(JSON.stringify({
		apiKey: chance(0.95) ? "sk-ant-api03-test" : "N/A",
		maxTokens: maybe(0.5, () => pick([16, 1024, 4096, 20000, 64000, 200000])),
		thinkingEnabled: maybe(0.85, () => thinks),
		thinkingBudgetTokens: maybe(thinks ? 0.5 : 0.1, () => pick([1024, 4096, 16384, 32768])),
		effort: maybe(thinks ? 0.5 : 0.1, () => pick(["low", "medium", "high", "xhigh", "max", "adaptive"])),
		thinkingDisplay: maybe(0.25, () => pick(["summarized", "omitted", "updates", "titles"])),
		interleavedThinking: maybe(0.1, () => false),
		toolChoice: maybe(0.35, () => pick(["auto", "none", "any", { type: "tool", name: pick(NAMES) }])),
		temperature: maybe(0.3, () => pick([0, 0.7, 1])), topP: maybe(0.2, () => 0.9), topK: maybe(0.2, () => 40),
		stopSequences: maybe(0.2, () => Array.from({ length: int(7) }, (_, i) => `STOP${i}`)),
		cacheRetention: maybe(0.4, () => pick(["none", "short", "long"])),
		sessionId: maybe(0.4, () => SESSION), promptCacheKey: maybe(0.1, () => "cache-key"), parentSessionId: maybe(0.1, () => "parent-session"),
		serviceTier: maybe(0.2, () => pick(["priority", "flex", "default"])),
		taskBudget: maybe(0.1, () => ({ type: "tokens", total: 50000, ...(chance(0.5) ? { remaining: 40000 } : {}) })),
		metadata: maybe(0.1, () => ({ user_id: pick(["user-1", `user_${"a".repeat(64)}_account_${SESSION}_session_${SESSION}`, "bad\u0001id", JSON.stringify({ session_id: SESSION })]) })),
		headers: maybe(0.2, () => pick<any>([{ "X-Extra": "1" }, { "anthropic-beta": "custom-beta" }, { "x-session-id": "mine" }, { "User-Agent": "mine/2" }, { "x-api-key": "other" }])),
		betas: maybe(0.1, () => ["custom-beta-1", " extended-cache-ttl-2025-04-11"]),
		fallbacks: maybe(0.12, () => [{ model: "claude-opus-4-8", ...(chance(0.4) ? { output_config: { effort: "low" } } : {}), ...(chance(0.3) ? { speed: "fast" } : {}) }]),
		omitDemotedReasoning: maybe(0.1, () => true), minimizeEffort: maybe(0.1, () => true), credentialId: maybe(0.1, () => 3), requestModelId: maybe(0.05, () => "wire-id"),
		userProfileId: maybe(0.05, () => "uprof_1"), anthropicCompaction: maybe(0.05, () => (chance(0.5) ? {} : { instructions: "Be brief." })), maxHttpAttempts: maybe(0.3, () => 3),
		waitForTerminalDrain: chance(0.5) ? undefined : true, prewarm: maybe(0.03, () => true),
	}));
}

const usage = () => ({ input_tokens: int(5000), output_tokens: int(900), ...(chance(0.6) ? { cache_read_input_tokens: int(90000), cache_creation_input_tokens: int(3000) } : {}), ...(chance(0.2) ? { cache_creation: { ephemeral_5m_input_tokens: int(3), ephemeral_1h_input_tokens: int(400) } } : {}), ...(chance(0.1) ? { server_tool_use: { web_search_requests: int(3) } } : {}), ...(chance(0.1) ? { output_tokens_details: { thinking_tokens: int(300) } } : {}), ...(chance(0.05) ? { iterations: [{ type: "message", input_tokens: 10, output_tokens: 5, model: "claude-opus-4-8" }, { type: pick(["fallback_message", "compaction"]), input_tokens: 100, output_tokens: 50, model: "claude-opus-4-8" }] } : {}) });
const pieces = (text: string) => { const out: string[] = []; let rest = text; while (rest) { const n = 1 + int(12); out.push([...rest].slice(0, n).join("")); rest = [...rest].slice(n).join(""); } return out; };

function events(): any[] {
	const out: any[] = [{ type: "message_start", message: { id: `msg_${int(1e6)}`, type: "message", role: "assistant", model: "claude", content: [], stop_reason: null, usage: usage(), ...(chance(0.05) ? { input_transformations: [{ type: "dropped", path: "messages.1.content.0", reason: "prefix_binding_mismatch" }] } : {}) } }];
	if (chance(0.3)) out.push({ type: "ping" });
	const n = int(4) + 1;
	for (let index = 0; index < n; index++) {
		const roll = random();
		const open = (content_block: any) => out.push({ type: "content_block_start", index, content_block });
		const grow = (delta: any) => out.push({ type: "content_block_delta", index, delta });
		if (roll < 0.4) { open({ type: "text", text: "" }); for (const text of pieces(words(5))) grow({ type: "text_delta", text }); }
		else if (roll < 0.65) {
			open({ type: "thinking", thinking: chance(0.2) ? "early " : "", signature: chance(0.2) ? "start-sig" : "" });
			for (const thinking of pieces(chance(0.15) ? `<thinking>${words(3)}</thinking>` : words(5))) grow({ type: "thinking_delta", thinking });
			if (chance(0.8)) for (const s of pieces(signature() || "x")) grow({ type: "signature_delta", signature: s });
		} else if (roll < 0.9) {
			open({ type: "tool_use", id: `toolu_${int(1e5)}`, name: pick([...NAMES, "_read"]), input: {} });
			let json = JSON.stringify({ path: words(2), nested: { a: [1, 2.5, -3e-7, true, null] } });
			if (chance(0.15)) json = json.slice(0, int(json.length));
			for (const partial_json of chance(0.1) ? [] : pieces(json)) grow({ type: "input_json_delta", partial_json });
		} else if (roll < 0.94) open({ type: "redacted_thinking", data: "sealed" });
		else if (roll < 0.96) open({ type: "fallback", from: { model: "claude-a" }, to: { model: "claude-opus-4-8" } });
		else if (roll < 0.98) { open({ type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: {} }); grow({ type: "input_json_delta", partial_json: "{\"query\":\"x\"}" }); }
		else open({ type: "a_later_block", x: 1 });
		out.push({ type: "content_block_stop", index });
	}
	const stop_reason = pick(["end_turn", "end_turn", "tool_use", "tool_use", "max_tokens", "stop_sequence", "pause_turn", "model_context_window_exceeded", "refusal", "sensitive", "a_later_reason"]);
	out.push({ type: "message_delta", delta: { stop_reason, stop_sequence: null, ...(stop_reason === "refusal" && chance(0.7) ? { stop_details: { type: "refusal", category: pick(["cyber", null]), explanation: pick(["No.", null, " "]) } } : {}) }, usage: usage() });
	out.push({ type: "message_stop" });
	return out;
}

/** Cuts, repeats, drops, reorders or spoils an event. */
function damaged(list: any[]): any[] {
	const out = [...list];
	for (let i = 0; i < 1 + int(2); i++) {
		const at = int(out.length);
		const roll = random();
		if (roll < 0.2) out.splice(at);
		else if (roll < 0.4) out.splice(at, 1);
		else if (roll < 0.6) out.splice(at, 0, structuredClone(out[at]));
		else if (roll < 0.7) out.splice(int(out.length), 0, ...out.splice(at, 1));
		else if (roll < 0.78) out.splice(at, 0, { raw: "event: content_block_delta\ndata: {\"type\":\"content_block_del\n\n" });
		else if (roll < 0.86) out.splice(at, 0, { raw: `event: error\ndata: ${JSON.stringify({ type: "error", error: { type: pick(["overloaded_error", "api_error", "invalid_request_error", "rate_limit_error"]), message: pick(["Overloaded", "Internal server error", "bad"]) } })}\n\n` });
		else if (roll < 0.94) out.splice(at, 0, { type: "a_later_event", x: 1 });
		else if (out[at]?.index !== undefined) out[at] = { ...out[at], index: out[at].index + 1 };
	}
	return out;
}

const wire = (list: any[]) => list.map(e => e.raw ?? `${chance(0.05) ? ": keep-alive\n\n" : ""}event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
const REFUSALS: Array<[number, any, Record<string, string>?]> = [
	[400, { type: "error", error: { type: "invalid_request_error", message: "max_tokens: too large" } }], [401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }],
	[429, { type: "error", error: { type: "rate_limit_error", message: "Slow down" } }, { "retry-after": "2" }], [529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }], [500, "<html>oops</html>"], [503, ""],
	[400, { type: "error", error: { type: "invalid_request_error", message: "messages.1.content.0: Invalid `signature` in `thinking` block" } }], [413, { error: { message: "Request too large" } }],
	[400, { type: "error", error: { type: "invalid_request_error", message: "Unexpected value(s) `effort-2025-11-24` for the `anthropic-beta` header" } }],
	[400, { type: "error", error: { type: "invalid_request_error", message: "messages.0.content.0.cache_control: Extra inputs are not permitted" } }], [404, { type: "error", error: { type: "not_found_error", message: "model: x" } }],
	[400, { type: "error", error: { type: "invalid_request_error", message: "messages.1.content.0: Invalid `signature` in `thinking` block: bound to a different conversation" } }],
	[400, { type: "error", error: { type: "invalid_request_error", message: "messages.1.content.0: `thinking` or `redacted_thinking` blocks in the latest assistant message cannot be modified." } }],
	[400, { type: "error", error: { type: "invalid_request_error", message: "The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools." } }],
];

for (let i = 0; i < Number(count); i++) {
	const m = model();
	const given = options(m);
	const copilot = m.provider === "github-copilot";
	// A token of its own: what a login learned must not reach the next conversation.
	if (copilot) {
		given.apiKey = pick([`ghu_${i}`, JSON.stringify({ token: `ghu_${i}`, tokenBasedBilling: true }), JSON.stringify({ token: `ghu_${i}`, enterpriseUrl: "ghe.example.com" }), JSON.stringify({ token: `ghu_${i}`, apiEndpoint: "https://api.business.githubcopilot.com" })]);
		if (chance(0.2)) given.initiatorOverride = "agent";
		if (chance(0.2)) given.headers = pick<any>([{ "Copilot-Integration-Id": "vscode-chat" }, { "copilot-integration-id": "bad\nid" }, { "X-Initiator": "agent" }]);
	}
	const denied = copilot && chance(0.4) ? 1 + int(2) : 0;
	const sessions = chance(0.5) ? new Map() : undefined;
	const replies = Array.from({ length: 14 }, (_, n) => {
		const bad = n < 3 && chance(0.12);
		return () => {
			if (n < denied) return chance(0.5) ? new Response("{}", { status: 403 }) : new Response(JSON.stringify({ error: { code: "model_not_supported", message: "The requested model is not supported." } }), { status: 400 });
			if (given.prewarm) return new Response(JSON.stringify({ id: "msg_1", content: [], usage: usage() }), { headers: { "request-id": "req_1" } });
			if (bad) { const [status, body, headers] = pick(REFUSALS); return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers }); }
			const list = events();
			if (copilot && chance(0.7)) list.at(-2).copilot_usage = pick<any>([{ total_nano_aiu: 436590000, token_details: [{ token_type: "input", token_count: 2, cost_per_batch: 200, batch_size: 1000 }, { token_type: "cache_read", token_count: 7, cost_per_batch: 20, batch_size: 3 }] }, { total_nano_aiu: 0 }, { total_nano_aiu: -1 }]);
			return new Response(wire(n < 3 && chance(0.3) ? damaged(list) : list), { headers: { "content-type": "text/event-stream", "request-id": `req_${n}` } });
		};
	});
	let n = 0;
	const fetch = async (_url: unknown, init: any) => {
		// The real one refuses a header with a line break before it sends anything.
		new Headers(init.headers);
		return replies[Math.min(n++, replies.length - 1)]!();
	};
	for (let turn = 0; turn < (sessions ? 2 : 1); turn++) {
		await streamAnthropic(m, context(m), { ...given, fetch, providerSessionState: sessions, providerRetryWait: async () => {}, acceptEmptyResponse: true }).result().catch(() => {});
	}
}
