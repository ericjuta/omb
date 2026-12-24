/**
 * Records whole compactions of upstream by OpenAI's servers: each request that `compact` sends, the answer it got
 * from here, and what came of it.
 *
 *   bun --no-install packages/compaction_remote/oracle/requests.ts packages/compaction_remote/fixtures/requests.txt
 *
 * Run it like `packages/compaction/oracle/counter.ts`, but without `NODE_ENV=test`, so that the window is measured
 * with the real vocabulary. No request leaves the process.
 */
import "./scratch_home.ts";
import * as fs from "node:fs";
import { compact, DEFAULT_COMPACTION_SETTINGS, defaultConvertToLlm } from "@oh-my-pi/pi-agent-core/compaction";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import { streamSimple } from "@oh-my-pi/pi-ai";
import * as snapcompact from "@oh-my-pi/snapcompact";

let state = 777;
const random = (n: number) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 2147483648) * n); };
const pick = <T>(list: T[]): T => list[random(list.length)]!;
const maybe = (o: object, times = 2) => (random(times) ? {} : o);
// Waits between tries are not recorded.
(Bun as any).sleep = async () => {};

/** Says nothing but its account. */
const TOKEN = `aaa.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "acc_test" } })).toString("base64")}.bbb`;
const V2 = { enabled: true, v2StreamingEnabled: true };
const spec = (o: object) => buildModel({
	id: "gpt-5.4", name: "GPT", api: "openai-responses", provider: "openai", baseUrl: "https://api.openai.com/v1", reasoning: true, input: ["text", "image"],
	cost: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 0 }, contextWindow: 400000, maxTokens: 128000, ...o,
} as any);
const models: Record<string, any> = {
	openai: spec({ remoteCompaction: V2 }),
	small: spec({ remoteCompaction: V2, contextWindow: 1500 }),
	endpoint: spec({}),
	azure: spec({ id: "deployment", provider: "azure-openai", api: "azure-openai-responses", baseUrl: "https://me.openai.azure.com/openai/v1/", remoteCompaction: V2 }),
	codex: spec({ provider: "openai-codex", api: "openai-codex-responses", baseUrl: "https://chatgpt.example/backend-api", remoteCompaction: V2 }),
	codexOwn: spec({ provider: "openai-codex", api: "openai-codex-responses", baseUrl: "https://chatgpt.example/backend-api", remoteCompaction: { ...V2, v2Endpoint: "https://compact.example/v1/responses", endpoint: "https://compact.example/v1/responses/compact" } }),
	gateway: spec({ provider: "litellm", baseUrl: "http://localhost:4000/v1", headers: { "X-Team": "one" }, remoteCompaction: V2 }),
	otherModel: spec({ provider: "acme", baseUrl: "https://acme.example", remoteCompaction: { ...V2, model: "gpt-compact", streamingEndpoint: "https://acme.example/stream" } }),
	asCodex: spec({ provider: "acme", baseUrl: "https://acme.example/", remoteCompaction: { ...V2, api: "openai-codex-responses" } }),
	opencode: spec({ provider: "opencode-go", baseUrl: "https://opencode.ai/zen/go/v1", remoteCompaction: V2 }),
	mantle: spec({ provider: "bedrock-mantle", id: "openai.gpt-5.4", baseUrl: "https://bedrock-mantle.{region}.api.aws/openai/v1" }),
	claude: spec({ provider: "acme", id: "claude-sonnet-4-5", api: "anthropic-messages", baseUrl: "https://acme.example" }),
	chat: spec({ provider: "acme", id: "local", api: "openai-completions", baseUrl: "https://acme.example", headers: { "X-Team": "one" }, requestModelId: "wire-id" }),
};
const words = () => pick(["short", "añb 🩸", "line\n\"quoted\"", "word ".repeat(1 + random(40)), "<|end|> x", "</conversation>"]);
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAoAAAAHgCAYAAAA10dzkAAAAAElFTkSuQmCC";
let time = 1000;
let calls = 0;
function turn(model: any): any[] {
	const own = random(4) > 0;
	const zero = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
	const from = own ? { api: model.api, provider: model.provider, model: model.id } : { api: "anthropic-messages", provider: "anthropic", model: "claude-opus-4-1" };
	const user = { role: "user", content: random(3) ? words() : [{ type: "text", text: words() }, ...(random(2) ? [] : [{ type: "image", mimeType: "image/png", data: PNG }])], timestamp: ++time };
	const say = { role: "assistant", content: [{ type: "text", text: words(), ...maybe({ textSignature: JSON.stringify({ v: 1, id: `msg_${++calls}` }) }) }], ...from, usage: zero, stopReason: "stop", timestamp: ++time };
	if (random(2)) return [user, say];
	const id = `call_${++calls}|fc_${calls}`;
	const call = { ...say, content: [{ type: "thinking", thinking: "hm", ...maybe({ thinkingSignature: JSON.stringify({ type: "reasoning", id: `rs_${calls}`, summary: [], encrypted_content: "sealed" }) }) }, { type: "toolCall", id, name: "read", arguments: { path: "a.ts" } }], stopReason: "toolUse", timestamp: ++time };
	return [user, call, { role: "toolResult", toolCallId: id, toolName: "read", content: [{ type: "text", text: words().repeat(random(4) ? 1 : 40) }], isError: !random(6), timestamp: ++time }, ...(random(2) ? [say] : [])];
}
const tool = { name: "read", description: "Reads a file", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } };

const usage = { input_tokens: 900, output_tokens: 20, total_tokens: 920, input_tokens_details: { cached_tokens: 800 } };
const events = (list: any[]) => ({ status: 200, statusText: "OK", type: "text/event-stream", text: list.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("") });
const json = (status: number, statusText: string, body: unknown) => ({ status, statusText, type: "application/json", text: JSON.stringify(body) });
const sealed = { type: "compaction", id: "cmp_1", encrypted_content: "sealed", status: "completed" };
const failures = [
	json(400, "Bad Request", { error: { message: "no", code: "invalid_request_error" } }), json(503, "Service Unavailable", { error: { message: "busy" } }), json(401, "Unauthorized", { error: { message: "who" } }),
	json(400, "Bad Request", { error: { message: "Your input exceeds the context window of this model.", code: "context_length_exceeded" } }),
];
const streamed = () => (random(3) ? events([{ type: "response.output_item.done", item: sealed }, { type: "response.completed", response: { id: "r", status: "completed", usage } }])
	: pick([...failures, events([{ type: "response.failed", response: { error: { code: "server_error", message: "oops" } } }]), events([{ type: "response.output_item.done", item: sealed }])]));
const atEndpoint = () => (random(3) ? json(200, "OK", { output: [{ type: "message", role: "user", content: [{ type: "input_text", text: "kept" }] }, { type: "reasoning", id: "x" }, { ...sealed, type: pick(["compaction", "compaction_summary"]) }], ...maybe({ usage }) })
	: pick([...failures, json(200, "OK", { output: [] })]));
const summary = (url: string) => (random(4) ? json(200, "OK", url.includes("/chat/completions") ? { choices: [{ message: { content: pick<any>(["from the endpoint", [{ type: "text", text: "in " }, { type: "text", text: "parts" }]]) } }] } : { summary: "from the endpoint" })
	: pick([...failures, json(200, "OK", {}), json(200, "OK", { choices: [{ message: { content: "" } }] })]));

const spoken = (id: string) => {
	const item = { type: "message", id: `msg_${id}`, role: "assistant" };
	const text = { type: "output_text", text: "well", annotations: [] };
	return events([
		{ type: "response.created", response: { id: `resp_${id}` } }, { type: "response.output_item.added", output_index: 0, item: { ...item, status: "in_progress", content: [] } },
		{ type: "response.content_part.added", output_index: 0, content_index: 0, part: { ...text, text: "" } }, { type: "response.output_text.delta", output_index: 0, content_index: 0, delta: "well" },
		{ type: "response.output_item.done", output_index: 0, item: { ...item, status: "completed", content: [text] } },
		{ type: "response.completed", response: { id: `resp_${id}`, status: "completed", usage } },
	]);
};

const lines: string[] = Object.entries(models).map(([name, model]) => JSON.stringify({ model, name }));
const seen: Record<string, number> = {};
const env = { AWS_REGION: "us-west-2", AWS_BEARER_TOKEN_BEDROCK: "bedrock-token" };
Object.assign(Bun.env, env);
Object.assign(process.env, env);
for (let i = 0; i < 260; i++) {
	const name = pick(Object.keys(models));
	const model = models[name];
	const live = !random(3);
	const recent = turn(model);
	const covered = Array.from({ length: 1 + random(3) }, () => turn(model)).flat();
	const prefix = random(3) ? [] : turn(model).slice(0, 1);
	const provider = pick([model.provider, model.provider, "other"]);
	const previous = pick<any>([{}, {}, { previousSummary: "said before" }, {
		previousSummary: "Remote compaction preserved", previousSummaryTimestamp: "2026-01-02T03:04:05.000Z",
		previousPreserveData: { openaiRemoteCompaction: random(2) ? { version: "v2", provider, replacementHistory: [{ type: "message", role: "user", content: [{ type: "input_text", text: "kept before" }] }, sealed], usedTokens: 5 } : { provider, replacementHistory: [sealed], compactionItem: sealed }, other: 1 },
	}]);
	// Without a native way, or when it fails with an endpoint at hand, upstream would summarize the placeholder. omb refuses.
	if (previous.previousPreserveData && name === "claude") continue;
	const remoteEndpoint = name === "claude" || name === "chat" || (!previous.previousPreserveData && !random(6)) ? pick(["https://sum.example/run", "http://localhost:8080/v1/chat/completions", "https://sum.example/chat/completions/?x=1"]) : undefined;
	if (previous.previousPreserveData && name === "chat") continue;
	const settings = { remoteStreamingV2Enabled: random(5) > 0, ...(remoteEndpoint ? { remoteEndpoint } : {}) };
	const preparation = { firstKeptEntryId: "kept", messagesToSummarize: covered, turnPrefixMessages: prefix, recentMessages: recent, ...maybe({ lastSummarizedEntryId: "covered" }, 3), isSplitTurn: prefix.length > 0, tokensBefore: 100000, ...previous };
	if (previous.previousPreserveData && name === "codex" && !settings.remoteStreamingV2Enabled) continue;
	const options = {
		...maybe({ sessionId: `session-${i}` }), ...maybe({ promptCacheKey: "family" }, 3), ...maybe({ remotePromptCacheKey: "remote" }, 5), ...maybe({ thinkingLevel: pick(["off", "low", "xhigh", "inherit"]) }), ...maybe({ forceReasoningOff: true }, 6),
		...maybe({ textVerbosity: "low" }, 3), ...maybe({ tools: [tool] }), ...maybe({ remoteSystemPrompt: ["be a coder", "in this place"] }), ...maybe({ liveEffort: pick<any>([{}, { effort: "medium" }]) }, 4),
		// Without it omb says in Codex' own transport when the "turn" began, and upstream doesn't. A session always has it.
		...(name === "codex" || random(2) ? { codexCompaction: { operationId: "op", trigger: "auto", reason: "context_limit", phase: "mid_turn", strategy: "memento" } } : {}),
	};
	// A turn of the session before it, whose request the compaction repeats.
	const before = ["openai", "gateway", "codex", "endpoint"].includes(name) && random(3) ? {
		context: { systemPrompt: ["live system"], messages: turn(model).slice(0, 1), ...maybe({ tools: [tool] }) },
		options: { ...maybe({ reasoning: pick(["low", "high"]) }), sessionId: (options as any).sessionId ?? "other", promptCacheKey: (options as any).promptCacheKey, ...maybe({ textVerbosity: "medium" }) },
	} : undefined;
	const lite = name.startsWith("codex") && !random(3);
	if (lite) Bun.env.PI_CODEX_RESPONSES_LITE = "1";
	else delete Bun.env.PI_CODEX_RESPONSES_LITE;
	const exchanges: any[] = [];
	let speaking = false;
	const fetch = async (input: unknown, init: any) => {
		const url = String(input);
		const answer = speaking ? spoken(`${i}`) : url.includes("sum.example") || url.includes("chat/completions") ? summary(url) : url.includes("/responses/compact") ? atEndpoint() : streamed();
		const headers = Object.fromEntries([...new Headers(init.headers)].map(([k, v]) => [k, v.replaceAll(TOKEN, "KEY")]));
		// The whole program puts this one on, not the provider.
		if (speaking && !name.startsWith("codex")) delete headers["user-agent"];
		exchanges.push({ url, headers, body: JSON.parse(init.body), ...answer });
		return new Response(answer.text, { status: answer.status, statusText: answer.statusText, headers: { "content-type": answer.type } });
	};
	const spent: any[] = [];
	let result: unknown;
	const given = JSON.parse(JSON.stringify({ preparation, options, before }));
	const providerSessionState = new Map();
	const apiKey = name.startsWith("codex") ? TOKEN : name === "mantle" ? "<authenticated>" : "test-key";
	if (before) {
		speaking = true;
		const said = await streamSimple(model, before.context as any, { ...before.options, apiKey, fetch, preferWebsockets: false, providerSessionState } as any).result();
		if (said.stopReason !== "stop") throw new Error(`the turn failed: ${said.errorMessage}`);
		speaking = false;
	}
	try {
		const r = await compact({ ...preparation, fileOps: snapcompact.createFileOps(), settings: { ...DEFAULT_COMPACTION_SETTINGS, ...settings } } as any, model, apiKey, undefined, undefined, {
			...options, fetch, preferWebsockets: false, providerSessionState, onRemoteUsage: (m: any) => spent.push({ ...m, timestamp: 0, duration: 0 }),
			completeImpl: async () => ({ role: "assistant", content: [{ type: "text", text: "in words" }], usage: { input: 0, output: 0 }, stopReason: "stop" }),
			...(live ? { buildProviderContext: async (messages: any[]) => ({ systemPrompt: ["live system"], messages: defaultConvertToLlm(messages), tools: options.tools }) } : {}),
		} as any);
		result = { summary: r.summary, shortSummary: r.shortSummary, preserveData: r.preserveData, through: r.providerReplayThroughEntryId };
	} catch (e: any) {
		result = { error: e.message, name: e.name, retried: e.transportRetried, status: e.status ?? e.cause?.status };
	}
	const how = (result as any).error ? "failed" : (result as any).preserveData?.openaiRemoteCompaction ? "native" : "words";
	for (const key of [how, ...(before ? ["after a turn"] : []), ...(lite ? ["lite"] : []), `${name}: ${exchanges.length} requests`]) seen[key] = (seen[key] ?? 0) + 1;
	lines.push(JSON.stringify({ name, live, lite, ...given, settings, exchanges, spent, result }));
}
fs.writeFileSync(process.argv[2]!, `${lines.join("\n")}\n`);
console.log(`${lines.length} lines, ${new Set(lines).size} distinct`, seen);
