/**
 * Calls that upstream's tests of single functions stand for: how each kind of server is asked to reason or not
 * (`openai-compat-policy`), conversations whose effort changes (`openai-configuration-update`), long call ids and
 * calls without results (`openai-codex`, `openai-codex-call-id-length`). Run it like `generate.ts`, without
 * arguments and `FIXTURES`.
 */

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const root = process.cwd();
const { buildModel } = await import(`${root}/../catalog/src/build.ts`);
const { getBundledModel } = await import(`${root}/../catalog/src/models.ts`);
const { createCodexModel } = await import(`${root}/test/helpers/index.ts`);
const { streamOpenAICompletions } = await import(`${root}/src/providers/openai-completions.ts`);
const { streamOpenAIResponses } = await import(`${root}/src/providers/openai-responses.ts`);
const { streamOpenAICodexResponses } = await import(`${root}/src/providers/openai-codex-responses.ts`);

const sse = (events: unknown[]) => new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
const chat = async () => sse([{ id: "c", choices: [{ index: 0, delta: { content: "Hi" }, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } }]);
let answers = 0;
const said = async () => {
	const id = `resp_${(answers += 1)}`;
	const item = { type: "message", id: `msg_${id}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: "Hi" }] };
	return sse([{ type: "response.created", response: { id } }, { type: "response.output_item.done", item }, { type: "response.completed", response: { id, status: "completed", usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 } } }]);
};
const user = (content: string, timestamp = 1) => ({ role: "user", content, timestamp });
const TOOL = { name: "search", description: "Searches", parameters: { type: "object", properties: { q: { type: "string" } }, required: ["q"] } };
const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const base = { reasoning: true, input: ["text"], cost: zero, contextWindow: 131_072, maxTokens: 8192 };

const chatModel = (id: string, spec: object) => buildModel({ id, name: id, api: "openai-completions", ...base, ...spec } as any);
const local = { provider: "llama.cpp", baseUrl: "http://127.0.0.1:8080/v1" };
const alibaba = { provider: "alibaba", baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1" };
const hosted = { provider: "hosted-deepseek", baseUrl: "https://llm.example.com/acme/deepseek/v1" };
const engine = { provider: "custom-engine", baseUrl: "https://engine.example.com/v1" };
const openrouter = { thinkingFormat: "openrouter", reasoningDisableMode: "openrouter-enabled-false" };
const plain = { provider: "test-provider", baseUrl: "https://example.com/v1" };

const chatModels = [
	chatModel("qwen3.8-27b", local),
	chatModel("qwen3.8-27b", { provider: "vllm", baseUrl: "http://127.0.0.1:8000/v1" }),
	chatModel("qwen3.8-27b", { ...local, compat: { qwenTemplateReasoningEffort: false } }),
	chatModel("qwen-3.6-27b", local),
	chatModel("qwen-3.6-27b", { ...local, reasoning: false }),
	chatModel("qwen-3.6-27b", { ...local, compat: { qwenPreserveThinking: false } }),
	chatModel("qwen-3.6-27b", alibaba),
	chatModel("qwen-3.6-27b", { ...alibaba, compat: { qwenPreserveThinking: true } }),
	chatModel("qwen-3.6-27b", { provider: "nvidia", baseUrl: "http://localhost:8000/v1" }),
	chatModel("qwen-3.6-27b", { provider: "lm-studio", baseUrl: "http://127.0.0.1:1234/v1" }),
	chatModel("deepseek-r1-32b", local),
	chatModel("deepseek-v4.1-flash", hosted),
	...["sglang", "tensorrt-llm", "mistral.rs", "koboldcpp", "xinference", "dynamo", "lmdeploy", "mlx-lm", "tabbyapi", "localai", "vllm"].map(providerType => chatModel("deepseek-v4.1-flash", { ...hosted, providerType })),
	...["vllm", "sglang"].map(providerType => chatModel("gpt-oss-120b", { ...engine, providerType })),
	chatModel("my-finetune", { ...engine, providerType: "koboldcpp" }),
	chatModel("compat-reasoner", { ...plain, compat: openrouter }),
	chatModel("compat-reasoner", { ...plain, compat: { ...openrouter, disableReasoningOnForcedToolChoice: true } }),
	chatModel("compat-reasoner", { ...plain, compat: { omitReasoningEffort: true } }),
	getBundledModel("alibaba-token-plan", "qwen3.8-max"),
	getBundledModel("alibaba-token-plan", "qwen3.8-max-preview"),
];
// This one has a form of its own.
const key = (model: any) => (model.provider === "alibaba-token-plan" ? "sk-test" : "test-key");
const settings = (model: any): any[] => [{}, { disableReasoning: true }, ...(model.thinking?.efforts ?? []).map((reasoning: string) => ({ reasoning }))];
const history = [
	user("one"),
	{ role: "assistant", content: [{ type: "thinking", thinking: "Hm.", thinkingSignature: "reasoning_content" }, { type: "text", text: "two" }], api: "openai-completions", provider: "x", model: "y", stopReason: "stop", usage: { ...zero, totalTokens: 0, cost: { ...zero, total: 0 } }, timestamp: 2 },
	user("three", 3),
];
for (const model of chatModels) {
	for (const options of settings(model)) await streamOpenAICompletions(model, { messages: options.disableReasoning ? history : [user("Hi")] }, { apiKey: key(model), fetch: chat, ...options }).result();
	const reasoning = model.thinking?.efforts?.at(-1);
	await streamOpenAICompletions(model, { messages: [user("Hi")], tools: [TOOL] }, { apiKey: key(model), fetch: chat, reasoning, toolChoice: { type: "function", name: "search" } }).result();
}

const responsesModel = (id: string, spec: object) => buildModel({ id, name: id, api: "openai-responses", ...base, ...spec } as any);
for (const compat of [openrouter, { ...openrouter, disableReasoningOnForcedToolChoice: true }, { omitReasoningEffort: true }, {}]) {
	const model = responsesModel("compat-reasoner", { ...plain, compat });
	for (const options of settings(model)) await streamOpenAIResponses(model, { messages: [user("Hi")] }, { apiKey: "test-key", fetch: said, ...options }).result();
	await streamOpenAIResponses(model, { messages: [user("Hi")], tools: [TOOL] }, { apiKey: "test-key", fetch: said, reasoning: "high", toolChoice: { type: "function", name: "search" } }).result();
}

const TOKEN = "aaa.eyJodHRwczovL2FwaS5vcGVuYWkuY29tL2F1dGgiOnsiY2hhdGdwdF9hY2NvdW50X2lkIjoiYWNjX3Rlc3QifX0.bbb";
/** Conversations with one effort for each turn. A turn named `side` is a request beside the conversation. */
async function converse(stream: any, model: any, extra: any, efforts: any[]) {
	const messages: any[] = [];
	const providerSessionState = new Map();
	for (const [turn, effort] of efforts.entries()) {
		const { side, ...options } = typeof effort === "string" ? { reasoning: effort } as any : effort;
		messages.push(user(`turn ${turn}`, turn * 2 + 1));
		const aside = side ? { sessionId: "main:side:1", parentSessionId: "main" } : {};
		const result = await stream(model, { systemPrompt: ["Be brief."], messages: [...messages] }, { sessionId: "main", providerSessionState, fetch: said, preferWebsockets: false, ...extra, ...options, ...aside }).result();
		if (side) messages.pop();
		else messages.push(result);
	}
}
const turns = [
	["low", "low", "high", "high", "medium"], ["high", "medium", { side: true, reasoning: "medium" }, { side: true, reasoning: "medium", minimizeEffort: true }, "medium", "high"], [{ side: true, reasoning: "high", minimizeEffort: true }],
	["high", { disableReasoning: true }, "low"], ["medium", {}, "medium"],
];
const thinking = { mode: "effort", efforts: ["low", "high", "persistent"], effortMap: { persistent: "disabled" } };
for (const efforts of turns) {
	for (const model of [createCodexModel("gpt-6-astra"), createCodexModel("gpt-5.6-sol"), createCodexModel("gpt-6-astra", { provider: "cc-switch", baseUrl: "http://127.0.0.1:8080/v1", compat: { supportsConfigurationUpdate: false } })]) await converse(streamOpenAICodexResponses, model, { apiKey: TOKEN }, efforts);
	const platform = { provider: "openai", baseUrl: "https://api.openai.com/v1", contextWindow: 272_000, maxTokens: 128_000 };
	const proxy = { ...platform, provider: "astra-proxy", baseUrl: "https://proxy.example.com/v1" };
	for (const model of [responsesModel("gpt-6-astra", platform), responsesModel("gpt-6-astra", proxy), responsesModel("gpt-6-astra", { ...proxy, compat: { supportsConfigurationUpdate: false } }), { ...responsesModel("gpt-6-astra", proxy), reasoningMode: "pro" }]) await converse(streamOpenAIResponses, model, { apiKey: "test-key" }, efforts);
}
await converse(streamOpenAICodexResponses, createCodexModel("gpt-6.3-astra", { compat: { supportsConfigurationUpdate: true }, thinking }), { apiKey: TOKEN }, ["high", "persistent", "high"]);

for (const [id, efforts] of [["gpt-5.1", ["xhigh", "persistent", "low"]], ["gpt-5.1-codex-mini", ["low", "xhigh", "high"]], ["gpt-5.6-sol", ["minimal", "low", "medium", "high", "xhigh", "max"]], ["gpt-5.5", ["xhigh"]]] as const) {
	for (const reasoning of efforts) await streamOpenAICodexResponses(createCodexModel(id), { messages: [user("Hi")] }, { apiKey: TOKEN, fetch: said, preferWebsockets: false, reasoning }).result();
}

const long = (letter: string) => `call_${letter.repeat(75)}`;
const ids: Array<[string, string | undefined]> = [
	[long("x"), long("x")], ["call-3beb4b63-da41-43be-9d9e-ab6de73d451a-1532\nfc_7f6f19ef-e181-98a1-a109-b0be3568bf60_0", undefined], [long("m"), `${long("m")}|fc_result_1`], ["call:a", "call:a"], ["call/a", "call/a"], ["|fc_123", "|fc_123"],
	["...", "..."], ["call_12345|fc_67890", "call_12345|fc_67890"],
];
for (const model of [createCodexModel("gpt-5.5"), responsesModel("gpt-6-astra", { provider: "openai", baseUrl: "https://api.openai.com/v1" }), chatModel("compat-reasoner", plain)]) {
	const stream: any = model.api === "openai-codex-responses" ? streamOpenAICodexResponses : model.api === "openai-responses" ? streamOpenAIResponses : streamOpenAICompletions;
	for (const own of [true, false]) {
		const turn = (id: string, name: string) => ({ ...history[1], content: [{ type: "toolCall", id, name, arguments: name === "apply_patch" ? { input: "x" } : { q: "a" }, ...(name === "apply_patch" ? { customWireName: "apply_patch" } : {}) }], stopReason: "toolUse", ...(own ? { api: model.api, provider: model.provider, model: model.id } : {}) });
		const result = (toolCallId: string, toolName: string) => ({ role: "toolResult", toolCallId, toolName, content: [{ type: "text", text: "done" }], isError: false, timestamp: 4 });
		// Chat Completions of upstream loses the result of a call whose id is empty before the `|`; omb keeps it.
		const all = ids.filter(([call]) => model.api !== "openai-completions" || !call.startsWith("|")).flatMap(([call, answer]) => [turn(call, "search"), result(answer ?? call, "search")]);
		const contexts = [[user("Hi"), ...all, user("next", 9)], [user("Hi"), turn("call_orphan", "search"), user("next", 9)], [user("Hi"), turn("call_orphan", "apply_patch"), user("next", 9)], [user("Hi"), result("call_lost", "search")], [user("Hi"), result("call_lost", "apply_patch"), user("next", 9)]];
		for (const messages of contexts) await stream(model, { messages, tools: [TOOL] }, { apiKey: model.api === "openai-codex-responses" ? TOKEN : "test-key", fetch: model.api === "openai-completions" ? chat : said, preferWebsockets: false }).result();
	}
}
process.exit(0);
