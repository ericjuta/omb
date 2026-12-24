/**
 * Makes random calls with upstream's Google providers, for `record-preload.ts` to record.
 *
 *     cd <scratch>/upstream/packages/ai
 *     <omb>/scripts/offline <as in record-preload.ts> RECORD=<file> bun --preload <omb>/packages/ai_google/oracle/record-preload.ts <omb>/packages/ai_google/oracle/generate.ts <count> [<seed> [ollama]]
 *     bun <omb>/packages/ai_google/oracle/calls.ts <file> > <omb>/packages/ai_google/fixtures/generated.txt
 *
 * A third argument `ollama` makes calls to Ollama instead, for `generated_ollama.txt`.
 *
 * Many answers are damaged. Nothing is sent anywhere: `fetch` is a function in this file.
 */

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const from = (path: string) => import(`${process.cwd()}/${path}`);
const { streamGoogle } = await from("src/providers/google.ts");
const { streamGoogleVertex } = await from("src/providers/google-vertex.ts");
const { streamOllama } = await from("src/providers/ollama.ts");
const { getBundledModels } = await from("../catalog/src/models.ts");
const { buildModel } = await from("../catalog/src/build.ts");

const [count = "300", seed = "1", kind = "google"] = process.argv.slice(2);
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
const undefinedFree = (value: any) => JSON.parse(JSON.stringify(value));

const GEMINI = getBundledModels("google").filter((m: any) => m.api === "google-generative-ai");
const VERTEX = getBundledModels("google-vertex").filter((m: any) => m.api === "google-vertex");
const spec = (m: any) => { const { compat: _c, identity: _i, compatConfig, ...rest } = m; return { ...rest, compat: compatConfig }; };
const COMPATS = [
	{ supportsSamplingParams: false }, { samplingParameters: ["temperature"] }, { requiresSkipThoughtSignature: true }, { requiresSkipThoughtSignatureOnFirstFunctionCall: true }, { base64SkipThoughtSignature: true },
	{ supportsFunctionPartId: true }, { multimodalFunctionResponse: true }, { streamFunctionCallArguments: true }, {},
];
function model(vertex: boolean): any {
	const base = pick(vertex ? VERTEX : GEMINI);
	if (chance(0.6)) return base;
	try {
		return buildModel({
			...spec(base), compat: { ...base.compatConfig, ...pick(COMPATS), ...pick(COMPATS) }, ...(chance(0.3) ? { headers: { "X-Team": "omb" } } : {}),
			...(!vertex && chance(0.4) ? { provider: "my-gateway", baseUrl: pick(["https://gateway.example.com/v1beta", " http://127.0.0.1:8080/v1 "]) } : {}), ...(chance(0.3) ? { input: ["text"] } : {}),
		});
	} catch { return base; }
}

const WORDS = ["alpha", "Look at", "naïve", "日本語", "line\nbreak", "  spaced  ", "🙂 emoji", "`code`", "</thinking>", "\"quoted\"", "", " ", "tab\there", "```thinking\n", "\n```thinking\nmore", "```rs\nfn main() {}\n```\n", "a very long sentence that goes on for some time without saying much"];
const words = (n = 1 + int(4)) => Array.from({ length: n }, () => pick(WORDS)).join(" ");
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const image = () => ({ type: "image", data: PNG, mimeType: pick(["image/png", "image/webp"]), ...(chance(0.2) ? { url: "https://img.example.com/x.png" } : {}), ...(chance(0.2) ? { providerFile: { provider: pick(["google", "openai"]), id: "file_1", ...(chance(0.7) ? { uri: "https://files.example.com/f1" } : {}) } } : {}) });
const block = () => (chance(0.75) ? { type: "text", text: words() } : image());
const content = () => (chance(0.6) ? words() : Array.from({ length: 1 + int(3) }, block));

const SCHEMAS: any[] = [
	{ type: "object", properties: { path: { type: "string", description: "Where", minLength: 1 }, limit: { type: "integer", minimum: 0, default: 10 } }, required: ["path"], additionalProperties: false },
	{ type: "object", properties: {} },
	{ type: "object", properties: { mode: { enum: ["a", "b", null] }, items: { type: "array", items: { type: "object", properties: { x: { type: "number" }, y: { type: ["string", "null"] } }, required: ["x"] }, minItems: 2 } } },
	{ anyOf: [{ type: "object", properties: { a: { type: "string" } }, required: ["a"] }, { type: "object", properties: { b: { type: "number" } }, required: ["b"] }] },
	{ type: "object", properties: { ref: { $ref: "#/$defs/node" } }, $defs: { node: { type: "object", properties: { next: { type: "string" } } } }, required: ["ref"] },
	{ type: "object", properties: { when: { type: "string", format: "date-time" }, pattern: { type: "string", pattern: "^a+$" }, map: { type: "object", additionalProperties: { type: "string" } }, one: { const: 1 } } },
];
const NAMES = ["read", "bash", "edit", "write", "python"];
const tool = (name: string) => ({ name, description: words(), parameters: structuredClone(pick(SCHEMAS)) });

const SIGNATURES = ["c2lnbmF0dXJl", "QUJD", "bm90IGJhc2U2NA", "", "AAAA====", "xx=x"];
function assistant(m: any, clock: number): any {
	const own = chance(0.7);
	const calls: any[] = [];
	const signature = (key: string) => (chance(0.5) ? { [key]: pick(SIGNATURES) } : {});
	const blocks: any[] = Array.from({ length: 1 + int(4) }, () => {
		const roll = random();
		if (roll < 0.35) return { type: "text", text: words(), ...signature("textSignature") };
		if (roll < 0.6) return { type: "thinking", thinking: words(), ...signature("thinkingSignature") };
		const call = { type: "toolCall", id: pick([`read_${int(1000)}`, `call_${int(1000)}|fc_${int(99)}`, `id with space ${int(100)}`]), name: pick(NAMES), arguments: chance(0.8) ? { path: words(1), n: int(9) } : {}, ...signature("thoughtSignature") };
		calls.push(call);
		return call;
	});
	const message = {
		role: "assistant", content: blocks, api: own ? m.api : "openai-responses", provider: own ? m.provider : "openai", model: own && chance(0.85) ? m.id : "another-model",
		usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
		stopReason: calls.length ? "toolUse" : pick(["stop", "stop", "length", "aborted", "error"]), timestamp: clock,
	};
	return { message, calls };
}

function context(m: any): any {
	const messages: any[] = [];
	let clock = 1_700_000_000_000;
	const turns = int(6);
	for (let i = 0; i <= turns; i++) {
		if (chance(0.6) || i === 0) messages.push({ role: "user", content: content(), timestamp: clock++ });
		if (chance(0.1)) messages.push({ role: "developer", content: content(), timestamp: clock++ });
		if (chance(0.75) && i < turns) {
			const { message, calls } = assistant(m, clock++);
			messages.push(message);
			for (const call of chance(0.3) ? calls.reverse() : calls) {
				if (chance(0.08)) continue;
				messages.push({ role: "toolResult", toolCallId: call.id, toolName: call.name, content: chance(0.05) ? [] : Array.from({ length: 1 + int(2) }, block), isError: chance(0.15), timestamp: clock++ });
			}
		}
	}
	if (chance(0.7)) messages.push({ role: "user", content: content(), timestamp: clock++ });
	return { ...(chance(0.7) ? { systemPrompt: Array.from({ length: 1 + int(3) }, () => words()) } : {}), messages, ...(chance(0.7) ? { tools: NAMES.filter(() => chance(kind === "ollama" ? 0.8 : 0.5)).map(tool) } : {}) };
}

const options = (vertex: boolean) => undefinedFree({
	apiKey: vertex ? pick(["test-key", "<authenticated>", "N/A"]) : "test-key",
	maxTokens: maybe(0.5, () => pick([16, 1024, 65536])),
	thinking: maybe(0.7, () => ({ enabled: chance(0.7), ...(chance(0.4) ? { budgetTokens: pick([0, -1, 4096]) } : {}), ...(chance(0.4) ? { level: pick(["MINIMAL", "LOW", "HIGH", "xhigh"]) } : {}) })),
	hideThinkingSummary: maybe(0.2, () => true),
	toolChoice: maybe(0.4, () => pick<any>(["auto", "none", "any", { mode: "ANY", allowedFunctionNames: [pick(NAMES)] }])),
	streamFunctionCallArguments: maybe(0.4, () => true),
	temperature: maybe(0.3, () => pick([0, 0.7, 1])), topP: maybe(0.2, () => 0.9), topK: maybe(0.2, () => 40), presencePenalty: maybe(0.2, () => 0.5),
	sessionId: maybe(0.4, () => "167ec5b4-e711-4169-879f-84fa52679d9c"), promptCacheKey: maybe(0.1, () => "cache-key"), parentSessionId: maybe(0.1, () => "parent-session"),
	serviceTier: maybe(0.3, () => pick(["priority", "flex", "default", "auto"])),
	headers: maybe(0.2, () => pick<any>([{ "X-Extra": "1" }, { "x-session-id": "mine" }, { "User-Agent": "mine/2" }, { "x-goog-api-key": "other" }])),
	cachedContent: maybe(0.05, () => pick(["cachedContents/abc", " "])),
	project: vertex ? maybe(0.7, () => "my-project") : undefined, location: vertex ? maybe(0.5, () => pick(["us-central1", "global", "eu", "us"])) : undefined,
});

const pieces = (text: string) => { const all = [...text]; const out: string[] = []; for (let i = 0; i < all.length; ) { const n = 1 + int(12); out.push(all.slice(i, i + n).join("")); i += n; } return out; };
const signed = () => (chance(0.2) ? { thoughtSignature: pick(SIGNATURES) } : {});
const usage = () => undefinedFree({ promptTokenCount: maybe(0.9, () => int(5000)), candidatesTokenCount: maybe(0.8, () => int(900)), thoughtsTokenCount: maybe(0.5, () => int(300)), totalTokenCount: maybe(0.9, () => int(9000)), cachedContentTokenCount: maybe(0.3, () => int(6000)) });

/** The pieces in which Vertex streams the arguments of a call. */
function partial(value: any, path: string): any[] {
	if (typeof value === "string") { const all = pieces(value); return (all.length ? all : [""]).map((stringValue, i) => ({ jsonPath: path, stringValue, ...(i < all.length - 1 ? { willContinue: true } : {}) })); }
	if (typeof value === "number") return [{ jsonPath: path, numberValue: value }];
	if (typeof value === "boolean") return [{ jsonPath: path, boolValue: value }];
	if (value === null) return [{ jsonPath: path, nullValue: null }];
	if (Array.isArray(value)) return value.length ? value.flatMap((v, i) => partial(v, `${path}[${i}]`)) : [{ jsonPath: `${path}[]` }];
	const names = Object.keys(value);
	return names.length ? names.flatMap(k => partial(value[k], /^\w+$/.test(k) ? `${path}.${k}` : `${path}['${k.replace(/['\\]/g, "\\$&")}']`)) : [{ jsonPath: `${path}{}` }];
}
const ARGS = () => pick<any>([{}, { path: words(1) }, { path: "a.ts", edits: [{ text: words(2), n: 1 }, { text: "x", on: true }], none: null }, { "a.b": [1, 2.5, []], "it's": {}, deep: { a: { b: [[1], [2]] } } }]);

function chunks(): any[] {
	const parts: any[] = [];
	for (let i = 0; i < 1 + int(5); i++) {
		const roll = random();
		if (roll < 0.35) for (const text of pieces(words(4))) parts.push({ text, ...signed() });
		else if (roll < 0.65) for (const text of pieces(words(5))) parts.push({ text, thought: true, ...signed() });
		else if (roll < 0.72) parts.push({ text: "", thoughtSignature: "QUJD", ...(chance(0.4) ? { thought: true } : {}) });
		else if (roll < 0.88) parts.push({ functionCall: { name: pick(NAMES), ...(chance(0.9) ? { args: ARGS() } : {}), ...(chance(0.4) ? { id: `call_${int(4)}` } : {}) }, ...signed(), ...(chance(0.1) ? { text: "" } : {}) });
		else {
			const all = partial(ARGS(), "$");
			parts.push({ functionCall: { name: pick(NAMES), willContinue: true, ...(chance(0.3) ? { id: "call_s" } : {}) }, ...signed() });
			while (all.length) parts.push({ functionCall: { partialArgs: all.splice(0, 1 + int(3)), willContinue: true } });
			if (chance(0.2)) parts.push({ functionCall: { partialArgs: [{ jsonPath: pick(["$.path", "bad", "$.x[3]", "$.a..b", "$[", "$"]), numberValue: 1 }], willContinue: true } });
			if (chance(0.85)) parts.push({ functionCall: {} });
		}
	}
	const out: any[] = [];
	while (parts.length) out.push({ candidates: [{ content: { role: "model", parts: parts.splice(0, 1 + int(3)) }, index: 0 }], ...(chance(0.3) ? { usageMetadata: usage() } : {}), modelVersion: "m" });
	const finishReason = chance(0.75) ? "STOP" : pick(["MAX_TOKENS", "SAFETY", "MALFORMED_FUNCTION_CALL", "CONTINUATION", "A_LATER_REASON", "OTHER"]);
	if (!out.length || chance(0.5)) out.push({ candidates: [{ finishReason }], usageMetadata: usage() });
	else { out.at(-1).candidates[0].finishReason = finishReason; out.at(-1).usageMetadata = usage(); }
	return out;
}

/** Cuts, repeats, drops or spoils a chunk. */
function damaged(list: any[]): any[] {
	const out = [...list];
	const at = int(out.length);
	const roll = random();
	if (roll < 0.2) out.splice(at);
	else if (roll < 0.35) out.splice(at, 1);
	else if (roll < 0.5) out.splice(at, 0, structuredClone(out[at]));
	else if (roll < 0.6) out.splice(at, 0, { raw: "data: {\"candidates\":[{\"con\n\n" });
	else if (roll < 0.65) out.splice(out.length, 0, { raw: "data: {\"candidates\":[{\"con" });
	else if (roll < 0.8) out.splice(at, 0, { error: pick<any>([{ code: 503, message: "The model is overloaded.", status: "UNAVAILABLE" }, { code: 429, message: "Resource has been exhausted", status: "RESOURCE_EXHAUSTED", details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "RATE_LIMIT_EXCEEDED" }] }, { message: "odd" }, {}]) });
	else if (roll < 0.9) out.splice(at, 1, { promptFeedback: { blockReason: "SAFETY", ...(chance(0.5) ? { blockReasonMessage: "No." } : {}) } });
	else out.splice(at, 0, { candidates: [] }, { raw: "data: [DONE]\n\n" });
	return out;
}
const wire = (list: any[]) => list.map(e => e.raw ?? `${chance(0.05) ? ": keep-alive\n\n" : ""}data: ${JSON.stringify(e)}${chance(0.3) ? "\r\n\r\n" : "\n\n"}`).join("");

const rpc = (code: number, message: string, status: string, details?: any[]) => JSON.stringify({ error: { code, message, status, ...(details ? { details } : {}) } });
const REFUSALS: Array<[number, string, Record<string, string>?]> = [
	[400, rpc(400, "Invalid argument", "INVALID_ARGUMENT")], [401, rpc(401, "Request had invalid authentication credentials", "UNAUTHENTICATED")], [403, rpc(403, "Permission denied", "PERMISSION_DENIED")],
	[404, rpc(404, "models/x is not found", "NOT_FOUND")], [429, rpc(429, "You exceeded your current quota", "RESOURCE_EXHAUSTED", [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "3s" }])],
	[429, "Too many", { "retry-after": "2" }], [500, "<html><title>Oops</title></html>", { "content-type": "text/html" }], [503, ""], [503, rpc(503, "The model is overloaded", "UNAVAILABLE")], [500, "{}"], [500, rpc(500, "Internal", "INTERNAL"), { "x-should-retry": "false" }],
];

// Ollama

/** Calls and thoughts as models write them into their text, and pieces of such. */
const MARKUP = [
	"<think>hidden</think>", "<think>open", "</think>", '<｜DSML｜tool_calls>\n<｜DSML｜invoke name="read">\n<｜DSML｜parameter name="path" string="true">a.ts</｜DSML｜parameter>\n</｜DSML｜invoke>\n</｜DSML｜tool_calls>',
	'<|tool_calls_section_begin|><|tool_call_begin|>functions.read:0<|tool_call_argument_begin|>{"path":"a.ts"}<|tool_call_end|><|tool_calls_section_end|>',
	"<tool_call>\n<function=bash>\n<parameter=path>\nls\n</parameter>\n</function>\n</tool_call>", "<tool_call>\n<function=nothing>\n</function>\n</tool_call>", "<|tool_call_begin|>", "<｜DSML｜invoke name=\"read\">", "<function=read>", "@@:open a.ts",
];
/** Markup in the text of a history or a reply, now and then. */
const spiced = (text: string, p: number) => (chance(p) ? `${text}${pick(["", "\n"])}${pick(MARKUP)}${pick(["", "\nand then"])}` : text);
const spice = (value: any): any =>
	Array.isArray(value) ? value.map(spice) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, ["text", "thinking", "path"].includes(k) && typeof v === "string" ? spiced(v, 0.15) : spice(v)])) : value;

const OLLAMA = getBundledModels("ollama-cloud").filter((m: any) => m.api === "ollama-chat");
const HEALING = ["dsml", "kimi", "qwen", "thinking"];
function ollamaModel(): any {
	const base = pick(OLLAMA);
	if (chance(0.3)) return base;
	return buildModel({
		...spec(base),
		compat: { ...base.compatConfig, ...(chance(0.7) ? { streamMarkupHealingPattern: pick(HEALING) } : {}), ...(chance(0.3) ? { stripThinkingHistory: false } : {}), ...(chance(0.2) ? { neutralizeDeepSeekSpecialTokens: true } : {}), ...(chance(0.2) ? { supportsSamplingParams: false } : {}) },
		...(chance(0.5) ? { provider: "ollama", baseUrl: pick(["http://127.0.0.1:11434", "http://127.0.0.1:11434/", "http://box.local/api"]) } : {}), ...(chance(0.3) ? { input: ["text"] } : { input: ["text", "image"] }), ...(chance(0.2) ? { omitMaxOutputTokens: true } : {}),
	});
}
const ollamaOptions = () => undefinedFree({
	apiKey: "test-key", maxTokens: maybe(0.6, () => pick([16, 1024, 131072])), reasoning: maybe(0.5, () => pick(["minimal", "low", "medium", "high", "xhigh", "max"])), disableReasoning: maybe(0.2, () => true),
	toolChoice: maybe(0.4, () => pick<any>(["auto", "none", "any", "required", { type: "tool", name: pick(NAMES) }, { type: "function", name: pick(NAMES) }])), textToolCalls: maybe(0.2, () => chance(0.5)),
	temperature: maybe(0.3, () => 0.7), topP: maybe(0.2, () => 0.9), topK: maybe(0.2, () => 40), headers: maybe(0.2, () => ({ "X-Extra": "1" })),
});
/** A call in the text as `m` writes it, whole or cut. */
function written(m: any): string {
	const pattern = m.compat?.streamMarkupHealingPattern;
	const call = pattern === "dsml" ? MARKUP[3]! : pattern === "kimi" ? MARKUP[4]! : pattern === "qwen" ? MARKUP[5]! : MARKUP[0]!;
	return chance(0.15) ? call.slice(0, int(call.length)) : call;
}
function ollamaReply(m: any): string {
	const out: any[] = [];
	const say = (message: any) => out.push({ model: "m", message: { role: "assistant", content: "", ...message }, done: false });
	for (let i = 0; i < (chance(0.05) ? 0 : 1 + int(4)); i++) {
		const roll = random();
		if (roll < 0.3) for (const thinking of pieces(words(4))) say({ thinking });
		else if (roll < 0.75) for (const content of pieces(chance(0.4) ? `${words(2)}\n${written(m)}${chance(0.3) ? words(1) : ""}` : spiced(words(4), 0.3))) say({ content });
		else say({ ...(chance(0.2) ? { content: words(1) } : {}), tool_calls: Array.from({ length: 1 + int(2) }, () => ({ function: { ...(chance(0.95) ? { name: pick(NAMES) } : {}), ...(chance(0.9) ? { arguments: chance(0.8) ? spice(ARGS()) : pick(['{"path":"a.ts"}', '{"path":', "nonsense"]) } : {}) } })) });
	}
	const end = undefinedFree({ model: "m", message: { role: "assistant", content: "" }, done: true, done_reason: maybe(0.85, () => pick(["stop", "stop", "stop", "stop", "stop", "stop", "length", "load", "tool_calls"])), prompt_eval_count: maybe(0.9, () => int(900)), prompt_eval_cached_count: maybe(0.3, () => int(90)), eval_count: maybe(0.9, () => int(99)) });
	const roll = random();
	if (roll < 0.9) out.push(end);
	if (roll > 0.85 && roll < 0.95) out.splice(int(out.length + 1), 0, { error: pick(["model runner has unexpectedly stopped", "unauthorized", "context deadline exceeded"]) });
	const text = out.map(x => JSON.stringify(x)).join("\n");
	return chance(0.04) ? text.slice(0, int(text.length)) : chance(0.7) ? `${text}\n` : text;
}
const OLLAMA_REFUSALS: Array<[number, string]> = [[400, '{"error":"does not support tools"}'], [401, '{"error":"unauthorized"}'], [404, '{"error":"model \'x\' not found"}'], [429, '{"error":"too many concurrent requests"}'], [500, '{"error":"error parsing tool call: raw=\'{\' err=unexpected end of JSON input"}'], [500, "oops"], [503, ""]];

for (let i = 0; kind === "ollama" && i < Number(count); i++) {
	const m = ollamaModel();
	const refuse = chance(0.12) ? 1 + int(3) : 0;
	let n = 0;
	const fetch = async () => {
		if (n++ < refuse) { const [status, body] = pick(OLLAMA_REFUSALS); return new Response(body, { status }); }
		return new Response(ollamaReply(m), { headers: { "content-type": "application/x-ndjson" } });
	};
	const c = spice(context(m));
	if (c.tools && chance(0.2)) c.tools = c.tools.map((t: any) => (t.name === "edit" ? { ...t, editPayload: true } : t));
	try {
		await streamOllama(m, c, { ...ollamaOptions(), fetch, providerRetryWait: async () => {} }).result();
	} catch {}
}

for (let i = 0; kind === "google" && i < Number(count); i++) {
	const vertex = chance(0.35);
	const m = model(vertex);
	for (const name of ["GOOGLE_CLOUD_ACCESS_TOKEN", "GOOGLE_CLOUD_PROJECT", "GOOGLE_CLOUD_LOCATION"]) delete process.env[name];
	if (vertex) {
		process.env.GOOGLE_CLOUD_ACCESS_TOKEN = "test-token";
		if (chance(0.5)) process.env.GOOGLE_CLOUD_PROJECT = "ambient-project";
		if (chance(0.5)) process.env.GOOGLE_CLOUD_LOCATION = "us-east1";
	}
	const segments = chance(0.15) ? 1 + int(3) : 0;
	const bad = chance(0.25);
	const empty = chance(0.08);
	let n = 0;
	const fetch = async () => {
		const at = n++;
		if (chance(at < 3 && bad ? 0.5 : 0)) { const [status, body, headers] = pick(REFUSALS); return new Response(body, { status, headers }); }
		if (empty && at < 1 + int(3)) return new Response(wire([{ candidates: [{ content: { parts: [{ text: pick(["", " "]) }] }, finishReason: "STOP" }], usageMetadata: usage() }]));
		let list = chunks();
		if (at < segments) { const last = list.at(-1); last.candidates[0].finishReason = "CONTINUATION"; last.candidates[0].continuationToken = `token-${at}`; }
		if (chance(0.15)) list = damaged(list);
		return new Response(wire(list), { headers: { "content-type": "text/event-stream", [pick(["x-goog-request-id", "x-request-id", "x-other"])]: `req_${at}` } });
	};
	try {
		await (vertex ? streamGoogleVertex : streamGoogle)(m, context(m), { ...options(vertex), fetch, providerRetryWait: async () => {} }).result();
	} catch {}
}
