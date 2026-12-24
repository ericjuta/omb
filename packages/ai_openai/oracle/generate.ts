/**
 * Makes random calls of the OpenAI family, with random answers: whole, cut, damaged or refused. The models are
 * those of the fixtures of upstream's own tests. Run it under `record-preload.ts`, which writes down what
 * upstream does:
 *
 *     cd <oh-my-pi checkout>/packages/ai
 *     <omb>/scripts/offline ... RECORD=<file> FIXTURES=<omb>/packages/ai_openai/fixtures bun --preload <omb>/packages/ai_openai/oracle/record-preload.ts <omb>/packages/ai_openai/oracle/generate.ts [<seed> [<calls>]]
 *
 * and then `calls.ts` for each API.
 */

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const [seed = "1", count = "240"] = process.argv.slice(2);
let state = Number(seed) >>> 0;
const random = () => {
	state = (state + 0x6d2b79f5) >>> 0;
	let t = state;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const chance = (p: number) => random() < p;
const int = (n: number) => Math.floor(random() * n);
const pick = <T>(list: readonly T[]): T => list[int(list.length)]!;
const WORDS = ["alpha", "Größe", "日本", "🙂", "<|end|>", "\\n", "\"quoted\"", "line\nbreak", "tab\t", "x = 1;", "", " ", "<think>", "</think>", "{\"a\":1}", "zero\u0000", "\u2028"];
const words = (most = 5) => Array.from({ length: 1 + int(most) }, () => pick(WORDS)).join(pick([" ", "", " "]));

const root = process.cwd();
const providers = {
	"openai-completions": (await import(`${root}/src/providers/openai-completions.ts`)).streamOpenAICompletions,
	"openai-responses": (await import(`${root}/src/providers/openai-responses.ts`)).streamOpenAIResponses,
	"azure-openai-responses": (await import(`${root}/src/providers/azure-openai-responses.ts`)).streamAzureOpenAIResponses,
	"openai-codex-responses": (await import(`${root}/src/providers/openai-codex-responses.ts`)).streamOpenAICodexResponses,
} as Record<string, (model: any, context: any, options: any) => any>;

const models: Record<string, any[]> = {};
for (const file of ["completions", "responses", "azure", "codex"]) {
	for (const line of (await Bun.file(`${process.env.FIXTURES}/${file}.txt`).text()).split("\n")) {
		if (!line.startsWith('{"model":{')) continue;
		const { model } = JSON.parse(line);
		// These need a real device, account or a special key.
		if (/kimi|alibaba|otari|cline|coreweave|github-copilot/.test(model.provider)) continue;
		(models[model.api] ??= []).push(model);
	}
}

const TOOLS = [
	{ name: "read", description: "Reads a file", parameters: { type: "object", properties: { path: { type: "string" }, limit: { type: "integer", minimum: 1 } }, required: ["path"] } },
	{ name: "edit", description: "Edits", parameters: { type: "object", properties: { path: { type: "string" }, edits: { type: "array", items: { type: "object", properties: { old: { type: "string" }, new: { type: ["string", "null"] } }, required: ["old"] } } }, required: ["path", "edits"], additionalProperties: false }, strict: true },
	{ name: "list", description: "", parameters: { type: "object", properties: {} }, strict: false },
	{ name: "patch", description: "Applies a patch", parameters: { type: "object", properties: { input: { type: "string" } }, required: ["input"] }, customFormat: { type: "grammar", syntax: "lark", definition: "start: /.+/" }, customWireName: "apply_patch" },
];
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const text = (value: string) => ({ type: "text", text: value });
const image = () => ({ type: "image", data: PNG, mimeType: "image/png" });
const blocks = () => Array.from({ length: 1 + int(3) }, () => (chance(0.2) ? image() : text(words())));

function conversation(model: any): any[] {
	const out: any[] = [];
	let time = 1_700_000_000_000;
	const turns = 1 + int(3);
	for (let turn = 0; turn < turns; turn += 1) {
		out.push({ role: chance(0.1) ? "developer" : "user", content: chance(0.6) ? words() || "hi" : blocks(), timestamp: (time += 1000) });
		if (turn === turns - 1) break;
		const own = chance(0.7);
		const content: any[] = [];
		if (chance(0.5)) content.push({ type: "thinking", thinking: words(), ...(chance(0.5) ? { thinkingSignature: pick(["reasoning_content", "reasoning", JSON.stringify({ type: "reasoning", id: "rs_1", summary: [], encrypted_content: "sealed" })]) } : {}) });
		if (chance(0.7)) content.push({ type: "text", text: words(), ...(chance(0.4) ? { textSignature: JSON.stringify({ v: 1, id: `msg_${turn}`, phase: pick(["commentary", "final_answer"]) }) } : {}) });
		const calls = chance(0.5) ? 1 + int(2) : 0;
		for (let i = 0; i < calls; i += 1) {
			content.push({ type: "toolCall", id: pick([`call_${turn}${i}`, `call_${turn}${i}|fc_${turn}${i}`, `toolu ${turn}/${i}`, `${"long".repeat(20)}${turn}${i}`]), name: pick(["read", "edit", "patch"]), arguments: chance(0.8) ? { path: words(2) } : {} });
		}
		const stopReason = calls ? "toolUse" : chance(0.1) ? "error" : "stop";
		out.push({
			role: "assistant", content, api: own ? model.api : "anthropic-messages", provider: own ? model.provider : "anthropic", model: own ? model.id : "claude", stopReason, timestamp: (time += 1000),
			usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
		});
		for (const call of content.filter(block => block.type === "toolCall")) {
			if (chance(0.15)) continue;
			out.push({ role: "toolResult", toolCallId: call.id, toolName: call.name, content: chance(0.7) ? [text(words())] : blocks(), isError: chance(0.2), timestamp: (time += 1000) });
		}
	}
	return out;
}

function pieces(value: string): string[] {
	const out: string[] = [];
	for (let rest = [...value]; rest.length; ) out.push(rest.splice(0, 1 + int(6)).join(""));
	return out;
}

const usage = () => ({ prompt_tokens: 10 + int(90), completion_tokens: int(50), total_tokens: 100, ...(chance(0.5) ? { prompt_tokens_details: { cached_tokens: int(10) } } : {}), ...(chance(0.3) ? { completion_tokens_details: { reasoning_tokens: int(9) } } : {}) });

function completionsEvents(): any[] {
	const out: any[] = [];
	const chunk = (delta: any, more: any = {}) => out.push({ id: "chatcmpl-1", object: "chat.completion.chunk", model: "served", choices: [{ index: 0, delta, finish_reason: null, ...more }] });
	if (chance(0.7)) chunk({ role: "assistant", content: "" });
	const field = pick(["reasoning_content", "reasoning", "reasoning_text"]);
	if (chance(0.5)) for (const piece of pieces(words())) chunk({ [field]: piece, ...(chance(0.1) ? { reasoning: piece } : {}) });
	if (chance(0.2)) chunk({ reasoning_details: [{ type: "reasoning.text", text: words(), format: "x", index: 0 }, { type: "reasoning.encrypted", data: "sealed", id: "call_a", index: 1 }] });
	if (chance(0.8)) for (const piece of pieces(words(8))) chunk({ content: piece });
	const calls = chance(0.5) ? 1 + int(3) : 0;
	const indexed = chance(0.8);
	for (let i = 0; i < calls; i += 1) {
		const args = pick(['{"path":"a.txt","limit":3}', "{}", '{"path":"b', "", '{"edits":[{"old":"x","new":null}]}']);
		const at = indexed ? { index: i } : {};
		chunk({ tool_calls: [{ ...at, id: `call_${"abc"[i]}`, type: "function", function: { name: pick(["read", "edit"]), arguments: "" } }] });
		for (const piece of pieces(args)) chunk({ tool_calls: [{ ...at, function: { arguments: piece } }] });
	}
	if (chance(0.9)) chunk({}, { finish_reason: calls ? pick(["tool_calls", "stop"]) : pick(["stop", "stop", "length", "content_filter", "eos"]) });
	if (chance(0.8)) out.push({ id: "chatcmpl-1", choices: [], usage: usage() });
	return out;
}

function responsesEvents(): any[] {
	const out: any[] = [{ type: "response.created", response: { id: "resp_1", status: "in_progress" } }];
	const items = 1 + int(4);
	const output: any[] = [];
	let closed: any[] = [];
	for (let i = 0; i < items; i += 1) {
		const kind = pick(["reasoning", "message", "function_call", "custom_tool_call", "message", "function_call", "web_search_call"]);
		const key = chance(0.9) ? { output_index: i } : {};
		const id = chance(0.9) ? `${kind.slice(0, 2)}_${i}` : undefined;
		const named = { ...key, ...(id ? { item_id: id } : {}) };
		const end = (item: any) => {
			output.push(item);
			const done = { type: "response.output_item.done", ...key, item };
			// Sometimes items end out of order.
			if (chance(0.2)) closed.push(done);
			else out.push(done);
		};
		if (kind === "reasoning") {
			const summary = words();
			out.push({ type: "response.output_item.added", ...key, item: { type: kind, id, summary: [] } });
			if (chance(0.9)) out.push({ type: "response.reasoning_summary_part.added", ...named, summary_index: 0, part: { type: "summary_text", text: "" } });
			for (const piece of pieces(summary)) out.push({ type: "response.reasoning_summary_text.delta", ...named, summary_index: 0, delta: piece });
			if (chance(0.7)) out.push({ type: "response.reasoning_summary_text.done", ...named, summary_index: 0, text: summary });
			if (chance(0.7)) out.push({ type: "response.reasoning_summary_part.done", ...named, summary_index: 0, part: { type: "summary_text", text: summary } });
			end({ type: kind, id, summary: chance(0.8) ? [{ type: "summary_text", text: summary }] : [], encrypted_content: "sealed" });
		} else if (kind === "message") {
			const said = words(8);
			const refused = chance(0.1);
			const part = refused ? { type: "refusal", refusal: "" } : { type: "output_text", text: "", annotations: [] };
			out.push({ type: "response.output_item.added", ...key, item: { type: kind, id, role: "assistant", content: [], status: "in_progress" } });
			if (chance(0.9)) out.push({ type: "response.content_part.added", ...named, content_index: 0, part });
			for (const piece of pieces(said)) out.push({ type: refused ? "response.refusal.delta" : "response.output_text.delta", ...named, content_index: 0, delta: piece });
			end({ type: kind, id, role: "assistant", status: "completed", content: [refused ? { type: "refusal", refusal: said } : { type: "output_text", text: said, annotations: [] }], ...(chance(0.3) ? { phase: pick(["commentary", "final_answer"]) } : {}) });
		} else if (kind === "function_call") {
			const args = pick(['{"path":"a.txt"}', "{}", '{"path":"b', "", '{"path":"c","limit":2,}']);
			const call = { type: kind, id, call_id: `call_${i}`, name: pick(["read", "edit"]) };
			out.push({ type: "response.output_item.added", ...key, item: { ...call, arguments: "" } });
			for (const piece of pieces(args)) out.push({ type: "response.function_call_arguments.delta", ...named, delta: piece });
			if (chance(0.7)) out.push({ type: "response.function_call_arguments.done", ...named, arguments: args });
			end({ ...call, arguments: chance(0.9) ? args : "", status: "completed" });
		} else if (kind === "custom_tool_call") {
			const input = words();
			const call = { type: kind, id, call_id: `call_${i}`, name: "apply_patch" };
			out.push({ type: "response.output_item.added", ...key, item: { ...call, input: "" } });
			for (const piece of pieces(input)) out.push({ type: "response.custom_tool_call_input.delta", ...named, delta: piece });
			if (chance(0.7)) out.push({ type: "response.custom_tool_call_input.done", ...named, input });
			end({ ...call, input, status: "completed" });
		} else {
			out.push({ type: "response.output_item.added", ...key, item: { type: kind, id, status: "in_progress" } });
			end({ type: kind, id, status: "completed", action: { type: "search", query: "x" } });
		}
	}
	out.push(...closed);
	closed = [];
	const counts = { input_tokens: 10 + int(90), output_tokens: int(50), total_tokens: 100, input_tokens_details: { cached_tokens: int(10), ...(chance(0.3) ? { cache_write_tokens: int(9) } : {}) }, output_tokens_details: { reasoning_tokens: int(9) } };
	const response = { id: "resp_1", output: chance(0.5) ? output : undefined, usage: chance(0.9) ? counts : undefined, ...(chance(0.3) ? { service_tier: pick(["default", "priority", "flex"]) } : {}) };
	const how = random();
	if (how < 0.75) out.push({ type: "response.completed", response: { ...response, status: "completed", ...(chance(0.1) ? { end_turn: false } : {}) } });
	else if (how < 0.88) out.push({ type: "response.incomplete", response: { ...response, status: "incomplete", incomplete_details: { reason: pick(["max_output_tokens", "content_filter"]) } } });
	else if (how < 0.95) out.push({ type: "response.failed", response: { ...response, status: "failed", error: { code: "invalid_prompt", message: "It was refused." } } });
	else out.push({ type: "error", code: "invalid_request_error", message: "Something was wrong." });
	return out;
}

function answer(api: string): Response {
	if (chance(0.12)) {
		const status = pick([400, 401, 403, 404, 422]);
		const body = pick([JSON.stringify({ error: { message: words(), type: "invalid_request_error", code: "bad" } }), JSON.stringify({ message: "flat" }), "<html><title>Denied</title></html>", ""]);
		return new Response(body, { status, headers: { "content-type": body.startsWith("<") ? "text/html" : "application/json" } });
	}
	const events = api === "openai-completions" ? completionsEvents() : responsesEvents();
	const separator = pick(["\n\n", "\r\n\r\n"]);
	let body = events.map(event => (chance(0.1) && event.type ? `event: ${event.type}\n` : "") + `data: ${JSON.stringify(event)}${separator}`).join("");
	if (chance(0.7)) body += `data: [DONE]${separator}`;
	const damage = random();
	if (damage < 0.08) body = body.slice(0, int(body.length));
	else if (damage < 0.12) body = body.replace("data: {", "data: {{");
	else if (damage < 0.16) body = `: ping${separator}${body}`;
	return new Response(body, { status: 200, headers: { "content-type": "text/event-stream", ...(chance(0.3) ? { "x-request-id": "req_1" } : {}) } });
}

const apis = Object.keys(providers);
for (let i = 0; i < Number(count); i += 1) {
	const api = apis[i % apis.length]!;
	const model = pick(models[api]!);
	const options: any = {
		apiKey: api === "openai-codex-responses" ? "aaa.eyJodHRwczovL2FwaS5vcGVuYWkuY29tL2F1dGgiOnsiY2hhdGdwdF9hY2NvdW50X2lkIjoiYWNjX3Rlc3QifX0.bbb" : "test-key",
		maxHttpAttempts: 1, codexSseMaxAttempts: 1, preferWebsockets: false, fetch: async () => answer(api),
	};
	const levels = model.thinking?.efforts ?? [];
	if (model.reasoning && levels.length && chance(0.6)) options.reasoning = pick(levels);
	else if (model.reasoning && chance(0.2)) options.disableReasoning = true;
	if (chance(0.4)) options.maxTokens = 100 + int(4000);
	if (chance(0.3)) options.temperature = pick([0, 0.5, 1]);
	if (chance(0.4)) options.sessionId = pick(["session-1", "s".repeat(80)]);
	if (chance(0.2)) options.cacheRetention = pick(["none", "short", "long"]);
	if (chance(0.2)) options.serviceTier = pick(["priority", "flex", "default"]);
	if (chance(0.2)) options.headers = { "X-Own": "1" };
	const tools = chance(0.6) ? TOOLS.filter(() => chance(0.7)) : undefined;
	if (tools?.length && chance(0.3)) options.toolChoice = pick(["auto", "none", "required", { type: "function", name: tools[0]!.name }]);
	const context = { systemPrompt: chance(0.7) ? Array.from({ length: 1 + int(2) }, () => words() || "Be brief.") : undefined, messages: conversation(model), tools };
	try {
		await providers[api]!(model, context, options).result();
	} catch (error) {
		console.error(`call ${i}: ${error}`);
	}
}
process.exit(0);
