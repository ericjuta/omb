// Records what upstream's ModelRegistry makes of the lists that servers answer with: the models, how the
// provider stands, and what was asked. `discovery_tests.blood` replays it. See README.md in this
// directory for the command.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("the home directory must be inside ORACLE_SCRATCH");

const src = "@oh-my-pi/pi-coding-agent";
const { setTransports } = await import("@oh-my-pi/pi-utils/logger");
setTransports({ console: false, file: false });
const { Settings } = await import(`${src}/config/settings`);
await import(`${src}/config/all-settings`);
const { ModelRegistry } = await import(`${src}/config/model-registry`);
const { AuthStorage } = await import(`${src}/session/auth-storage`);

/** What a server answers: JSON, a status, no answer at all, or text that is no JSON. */
type Route = { json: unknown } | { status: number } | { dead: true } | { text: string };
interface Step {
	/** By address; `POST` bodies choose with `address#model`. Anything else is 404. */
	routes: Record<string, Route>;
	strategy: "online" | "offline" | "online-if-uncached";
}
interface Case {
	name: string;
	config: unknown;
	env?: Record<string, string>;
	show: string[];
	/** Each with a new registry on the same models.db. */
	steps: Step[];
	/** Models to ask about again after the last step. */
	late?: string[];
}
const cases: Case[] = [];
const GW = "http://127.0.0.1:9990";
const json = (v: unknown): Route => ({ json: v });
const provider = (baseUrl: string | undefined, discovery: string | object, extra: object = {}) => ({ baseUrl, api: "openai-completions", auth: "none", discovery: typeof discovery === "string" ? { type: discovery } : discovery, ...extra });
const online = (routes: Record<string, Route>): Step => ({ routes, strategy: "online" });
const add = (name: string, providers: unknown, show: string[], steps: Step[], rest: Partial<Case> = {}) => cases.push({ name, config: { providers }, show, steps, ...rest });
/** One gateway `gw` with these rows. */
const gateway = (name: string, type: string | object, rows: unknown[], extra: object = {}) => add(name, { gw: provider(GW, type, extra) }, ["gw"], [online({ [`${GW}/v1/models`]: json({ data: rows }) })]);

const big = Number.MAX_SAFE_INTEGER;
const limitRows = [
	{ id: "context-length", context_length: 16385 }, { id: "no-limits" }, { id: "gemini-4-argon", context_length: 1048576, top_provider: { max_completion_tokens: 32768 } },
	{ id: "limits-win", limits: { max_output_tokens: 16000 }, top_provider: { max_completion_tokens: 32768 } }, { id: "gpt-6.1-sol", limits: { max_input_tokens: 922000, max_output_tokens: 128000 } },
	{ id: "context-priority", context_length: 100000, limits: { max_input_tokens: 922000, max_output_tokens: 128000 } }, { id: "malformed-limits", limits: { max_input_tokens: "invalid", max_output_tokens: "invalid" } },
	{ id: "incomplete-limits", limits: { max_input_tokens: 922000 } }, { id: "overflowing-limits", limits: { max_input_tokens: big, max_output_tokens: 32768 } }, { id: "gpt-6-sol" },
	{ id: "flat-max-tokens", max_tokens: 65536 }, { id: "flat-over-context", context_length: 8192, max_tokens: 65536 }, { id: "flat-window", context_window: 1000000, max_output_tokens: 65536 },
	{ id: "text-numbers", context_length: " 0x4000 ", max_tokens: "4096" }, { id: "metadata-window", metadata: { context_window: 200000 }, context_window: 1000000 }, { id: "bad-window", context_window: "1M" },
	{ id: "fraction", context_window: 0.5, limits: { max_input_tokens: 100000, max_output_tokens: 32768 } }, { id: "zero", context_length: 0, max_model_len: -5, max_tokens: 0 }, { id: "null", context_length: null, limits: null, top_provider: 3 },
	{ id: "huge", max_tokens: 1e30, limits: { max_output_tokens: 1.5 } }, { id: "lists", max_tokens: [1], context_length: { a: 1 } }, { id: "completion-cap", context_length: 200000, max_completion_tokens: 8192 },
	{ id: "vllm-row", max_model_len: 32768 }, { id: "auto/deepseek-v4-flash", context_length: 1000000, max_output_tokens: 384000 }, { id: "" }, { name: "no id" }, { id: "context-length", context_length: 5 },
];
gateway("limits of a list", "openai-models-list", limitRows);
gateway("limits of a proxy", "proxy", limitRows.map(r => ({ supported_endpoint_types: ["openai"], ...r })));
gateway("a list for Anthropic's API", "openai-models-list", [{ id: "claude-3-5-sonnet" }, { id: "claude-opus-4-6" }, { id: "own-model", reasoning: true }], { api: "anthropic-messages" });
const levels = (...all: string[]) => ({ supported_reasoning_levels: all.map(effort => ({ effort })) });
const reasoning = [
	{ id: "nested", metadata: { display_name: " Nested One ", context_window: 272000, input_modalities: ["text", "IMAGE"], ...levels("low", "medium", "high", "xhigh", "max", "ultra", "persistent"), default_reasoning_level: "medium" } },
	{ id: "object", reasoning: { supported_efforts: ["max", "none", "low", "high"], default_effort: "high" } }, { id: "object-nested", metadata: { reasoning: { supported_efforts: [{ effort: "low" }, { effort: "MEDIUM" }], default_effort: "medium" } } },
	{ id: "both", supported_reasoning_levels: ["low", "high"], reasoning: { supported_efforts: ["medium"], default_effort: "medium" } }, { id: "must", reasoning: { supported_efforts: ["low", "high"], mandatory: true } },
	{ id: "must-not", reasoning_required: false, reasoning: { supported_efforts: ["low", "high"], mandatory: true } }, { id: "a-thinking", reasoning: { supported_efforts: ["low"], mandatory: false } }, { id: "only-must", reasoning: { mandatory: true } },
	{ id: "map", ...levels("low", "high", "max"), default_reasoning_level: "high", reasoning_effort_map: { minimal: "high", Medium: "high", xhigh: "max", turbo: "low", persistent: "max", low: "none" }, reasoning_required: true },
	{ id: "says-yes", reasoning: true }, { id: "says-no", reasoning: false, ...levels("low") }, { id: "gpt-5", reasoning: false }, { id: "gpt-5", metadata: { reasoning: false } }, { id: "claude-sonnet-4-6", ...levels("low", "high") },
	{ id: "odd", supported_reasoning_levels: "low", reasoning: "yes" }, { id: "empty", supported_reasoning_levels: [], reasoning_required: true }, { id: "strange", supported_reasoning_levels: [1, null, { effort: 2 }, "off"] }, { id: "kimi-k3", ...levels("low", "high") },
	{ id: "tiers", service_tiers: ["priority", "ultrafast", "priority", " "] }, { id: "gpt-6-astra", metadata: { service_tiers: [{ id: "ultrafast" }] } }, { id: "no-tiers", service_tiers: [] }, { id: "glm-5.3", ...levels("low", "high", "max") },
];
gateway("reasoning in a list", "openai-models-list", reasoning);
gateway("reasoning in a proxy's list", "proxy", reasoning.map((r, i) => ({ supported_endpoint_types: [i % 3 === 0 ? "anthropic" : "openai"], ...r })));
gateway("reasoning that is not asked for", { type: "openai-models-list", advertisedReasoning: false }, reasoning.slice(0, 4));
gateway("what models do", "openai-models-list", [
	{ id: "embed", architecture: { output_modalities: ["embeddings"] }, context_length: 8192, pricing: { prompt: "0.00000002", completion: "0" } }, { id: "embed2", output_modalities: ["embedding"] }, { id: "draw", output: ["image"], context_length: 5 },
	{ id: "both", architecture: { output_modalities: ["text", "image"] } }, { id: "audio", architecture: { output_modalities: ["audio"], modality: "text->audio" } }, { id: "speak", architecture: { modality: "text->speech" } }, { id: "hear", architecture: { modality: "audio->transcription", output_modalities: ["transcription"] } },
	{ id: "see", input: ["text", "image"] }, { id: "see2", architecture: { input_modalities: ["image"] } }, { id: "see3", input_modalities: ["text", "Image", 3] }, { id: "blind", input: ["text"] }, { id: "gpt-5", input: "image" }, { id: "text-embedding-3-small" }, { id: "whisper-1" },
	{ id: "priced", pricing: { prompt: "0.000001", completion: "0.000002", input_cache_read: "0.0000001" } }, { id: "priced2", pricing: { prompt: -1, completion: 3e-6 } }, { id: "priced3", pricing: { unit: "per_million_tokens", prompt: 1, completion: 2 } },
]);
gateway("vendors in ids", "openai-models-list", [{ id: "vertex/gemini-4-carbon@eu", ...levels("low") }, { id: "amazon/openai.gpt-6.1-sol", ...levels("low") }, { id: "mistral/mistral-large-latest" }, { id: "Qwen/Qwen3-32B" }, { id: "[free] gpt-5" }, { id: "claude-opus-4-6-thinking" }, { id: "claude-opus-4-6" }]);
gateway("a proxy's names and APIs", "proxy", [
	{ id: "a", supported_endpoint_types: ["anthropic"], context_length: 200000 }, { id: "b", supported_endpoint_types: ["openai", "anthropic"] }, { id: "c" }, { id: "d", supported_endpoint_types: ["gemini"] }, { id: "act_two", name: "Act Two" }, { id: "gpt-5", name: "gpt-5", context_length: 128000 },
	{ id: "[x] gpt-5", name: 5 }, { id: "[x] own", supported_endpoint_types: ["openai"] }, { id: "seer", architecture: { input_modalities: ["text", "image", "pdf"] }, limits: { max_output_tokens: 32000 } }, { id: "claude-sonnet-4-6", supported_endpoint_types: ["anthropic"], ...levels("low", "high") },
]);
add("an address used as it is", { gw: provider("https://api.example/v3/compat?token=x", { type: "openai-models-list", injectV1: false }) }, ["gw"], [online({ "https://api.example/v3/compat/models": json({ data: [{ id: "m" }] }) })]);
add("settings over a list", { gw: provider(`${GW}/v1/`, "openai-models-list", { headers: { "X-Team": "a" }, compat: { supportsStore: true, extraBody: { a: 1 } }, remoteCompaction: { enabled: true }, modelOverrides: { a: { name: "Mine", contextWindow: 5000 }, "b*": { reasoning: true } }, models: [{ id: "a", maxTokens: 77 }, { id: "own", name: "Own" }] }) }, ["gw"],
	[online({ [`${GW}/v1/models`]: json({ data: [{ id: "a", context_length: 9000 }, { id: "bb" }, { id: "c-low" }, { id: "c-high" }] }) })]);
add("a key for the list", { gw: provider(GW, "openai-models-list", { auth: undefined, apiKey: "test-key", headers: { "X-Team": "a" } }), two: provider("http://127.0.0.1:9991", "proxy", { auth: undefined, apiKey: "test-key", authHeader: true }) }, ["gw", "two"],
	[online({ [`${GW}/v1/models`]: json({ data: [{ id: "a" }] }), "http://127.0.0.1:9991/v1/models": json({ data: [{ id: "b" }] }) })]);
add("a mark that is no key", { vllm: { baseUrl: "http://192.168.5.3:8085/v1", apiKey: "vllm-local", api: "openai-completions", discovery: { type: "openai-models-list" } } }, ["vllm"], [online({ "http://192.168.5.3:8085/v1/models": json({ data: [{ id: "local-model", max_model_len: 262144 }] }) })]);
add("no key", { gw: provider(GW, "openai-models-list", { auth: undefined, apiKey: "!false" }) }, ["gw"], [online({ [`${GW}/v1/models`]: json({ data: [{ id: "a" }] }) })]);
for (const [name, route] of Object.entries({ "a refused key": { status: 401 }, "a server in trouble": { status: 500 }, "no server": { dead: true }, "no JSON": { text: "<html>" }, "no list": json({ models: [] }), "an empty list": json({ data: [] }) }))
	for (const type of ["openai-models-list", "proxy", "litellm", "lm-studio", "llama.cpp", "ollama"]) {
		if (name === "no JSON") continue;
		const root = type === "ollama" ? `${GW}/api/tags` : type === "llama.cpp" ? `${GW}/models` : `${GW}/v1/models`;
		add(`${name}: ${type}`, { gw: provider(GW, type) }, ["gw"], [online({ [root]: route as Route })]);
	}
add("a list, then none", { gw: provider(GW, "openai-models-list") }, ["gw"], [online({ [`${GW}/v1/models`]: json({ data: [{ id: "a", context_length: 5000 }, { id: "gpt-5" }] }) }), { strategy: "offline", routes: {} }, online({ [`${GW}/v1/models`]: { status: 500 } }), { strategy: "online-if-uncached", routes: { [`${GW}/v1/models`]: json({ data: [{ id: "new" }] }) } }]);

const LITE = `${GW}/model_group/info`;
const rich = (rows: unknown[]) => [online({ [LITE]: json({ data: rows }) })];
const modes = ["audio_speech", "embedding", "image_generation", "rerank", "chat", "completion", "responses", "realtime", null, undefined, "future_mode", { a: 1 }, "decisions"];
add("LiteLLM's groups", { gw: provider(`${GW}/v1`, "litellm") }, ["gw"], rich([{ model_group: "gpt-big", providers: ["openai"], max_input_tokens: 262144, max_output_tokens: 16384, supports_vision: true, supports_reasoning: true, supported_openai_params: ["reasoning_effort"] }, { model_group: "gpt-5", supports_reasoning: true }, { model_group: "claude", providers: ["anthropic"], max_input_tokens: -1 }]));
add("LiteLLM's kinds, by group", { gw: provider(`${GW}/v1`, "litellm") }, ["gw"], rich(modes.map((mode, i) => ({ model_group: `m${i}`, mode }))));
add("LiteLLM's kinds, by list", { gw: provider(`${GW}/v1`, "litellm") }, ["gw"], [online({ [`${GW}/v1/models`]: json({ data: modes.map((mode, i) => ({ id: `m${i}`, mode })) }) })]);
add("LiteLLM without an address", { gw: provider(undefined, "litellm") }, ["gw"], [online({ "http://localhost:4000/v1/models": json({ data: [{ id: "plain" }, { id: "openai/gpt-5" }] }) })]);

const tags = (root: string, names: unknown[]) => ({ [`${root}/api/tags`]: json({ models: names }) });
const OLLAMA = "http://127.0.0.1:11434";
const shows: Record<string, unknown> = {
	"qwen3.5:397b-cloud": { parameters: "temperature 0.6\nnum_ctx 123904\n", model_info: { "qwen3.context_length": 262144 }, capabilities: ["completion", "thinking"] }, "gemma3:4b": { model_info: { "gemma3.context_length": 131072 } }, "llama3.2:3b": { capabilities: ["completion", "Tools"] },
	"clef-flash:latest": { capabilities: ["decision", "vision"] }, "old:1b": { capabilities: { vision: true, thinking: false, tools: true }, parameters: "num_ctx 0", model_info: { context_length: "4096" } }, "list:1b": [1],
};
const ollama = { ...tags(OLLAMA, [...Object.keys(shows).map(name => ({ name })), { model: "id:1", name: "Shown" }, { name: 3 }, "x", { model: "gone:1" }]), ...Object.fromEntries(Object.entries(shows).map(([id, v]) => [`${OLLAMA}/api/show#${id}`, json(v)])) };
add("the local Ollama", {}, ["ollama"], [online(ollama)]);
add("the local Ollama with a window for all", {}, ["ollama"], [online(ollama)], { env: { OLLAMA_CONTEXT_LENGTH: "65536" } });
add("Ollama elsewhere", { ollama: provider(`${GW}/v1`, "ollama", { api: "openai-responses" }), other: provider(`${GW}/x/`, "ollama") }, ["ollama", "other"], [online({ ...tags(GW, [{ name: "phi4-mini" }, { name: "clef" }]), [`${GW}/api/show#clef`]: json({ capabilities: ["decision"] }) })]);

const LLAMA = "http://127.0.0.1:8080";
const llama = (rows: unknown, props: unknown, root = LLAMA) => ({ [`${root}/models`]: json({ data: rows }), [`${root}/props`]: json(props) });
const preset = (id: string, status: object) => ({ id, status: { value: "unloaded", ...status } });
add("the local llama.cpp", {}, ["llama.cpp"], [online(llama([{ id: "a" }, { id: "Qwen3-8B", meta: { n_ctx: 4096, n_ctx_train: 9999 } }, { id: "trained", meta: { n_ctx_train: 7000 } }, { id: "seer", architecture: { input_modalities: ["TEXT", "Image"], output_modalities: ["text"] } }, { id: "judge", architecture: { output_modalities: ["decisions"] } }, 4, { id: "" }], { default_generation_settings: { n_ctx: 262144, params: { max_tokens: -1 } }, modalities: { vision: false } }))]);
add("llama.cpp with presets", {}, ["llama.cpp"], [online(llama([
	preset("long", { args: ["--model", "/m.gguf", "--ctx-size", "65536"], preset: "ctx-size = 1" }), preset("short", { args: ["-c", "8192"] }), preset("joined", { args: ["--ctx-size=4096", 5] }), preset("ini", { preset: "[ini]\nmodel = /i.gguf\nctx-size = 32768\n\n" }), preset("zero", { args: ["--ctx-size", "0"] }), preset("cut", { args: ["--ctx-size"] }), preset("odd", { args: "--ctx-size 5", preset: 7 }),
], { role: "router", default_generation_settings: { params: {}, n_ctx: 0 }, n_ctx: "2048" }))]);
add("llama.cpp at its other place", {}, ["llama.cpp"], [online({ [`${LLAMA}/models`]: { status: 500 }, ...llama([{ id: "gemma" }], { default_generation_settings: { n_ctx: 16384 } }, "http://127.0.0.1:9931") })]);
add("llama.cpp with a wrong list and nothing else", {}, ["llama.cpp"], [online({ ...llama([{ unrelated: 1 }], {}), "http://127.0.0.1:9931/models": { dead: true } })]);
add("llama.cpp behind a path", { "llama.cpp": provider(`${LLAMA}/local/v1`, "llama.cpp", { api: "openai-responses" }), gate: provider(`${LLAMA}/gate`, "llama.cpp", { transport: "pi-native" }) }, ["llama.cpp", "gate"],
	[online({ [`${LLAMA}/local/v1/models`]: json({ data: [{ id: "judge", architecture: { output_modalities: ["decisions"] } }, { id: "chat" }, { id: "Qwen3-8B" }] }), [`${LLAMA}/local/props`]: json({ default_generation_settings: { n_ctx: 8192, n_predict: "-1" } }), ...llama([{ id: "g" }], {}, `${LLAMA}/gate`) })]);
add("a llama.cpp model that is loaded now", {}, ["llama.cpp"], [online(llama([{ id: "a", meta: { n_ctx: 3000 }, architecture: { input_modalities: ["image"] } }, { id: "b" }], { n_ctx: 50000 }))], { late: ["llama.cpp/a", "llama.cpp/b", "llama.cpp/gone"] });

const LMS = "http://127.0.0.1:1234";
add("the local LM Studio", {}, ["lm-studio"], [online({ [`${LMS}/v1/models`]: json({ data: [{ id: "vlm", input: ["text"], context_window: 99999 }, { id: "plain", context_length: 5000 }, { id: "judge" }] }), [`${LMS}/api/v0/models`]: json({ data: [{ id: "vlm", type: "vlm", state: "loaded", loaded_context_length: 4096, max_context_length: 131072 }, { id: "plain", type: "llm", max_context_length: 8192 }, { id: "judge", type: "decision" }] }) })], { late: ["lm-studio/vlm"] });
add("no local servers", {}, ["ollama", "llama.cpp", "lm-studio"], [online({ [`${LLAMA}/models`]: { dead: true }, "http://127.0.0.1:9931/models": { dead: true }, [`${OLLAMA}/api/tags`]: { dead: true }, [`${LMS}/v1/models`]: { dead: true } })]);
add("a variable that leads nowhere", {}, ["ollama", "llama.cpp", "lm-studio"], [online({ "http://10.0.0.5:11434/api/tags": { status: 502 }, "http://user:pass@10.0.0.6/models": { status: 500 } })], { env: { OLLAMA_HOST: "10.0.0.5", LLAMA_CPP_BASE_URL: "http://10.0.0.6" } });

const sorted = (v: any): any => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
const lines: string[] = [];
for (const [index, c] of cases.entries()) {
	const dir = path.join(scratch, `list-${index}`);
	fs.mkdirSync(dir, { recursive: true });
	const file = path.join(dir, "models.yml");
	fs.writeFileSync(file, `${JSON.stringify(c.config, null, 2)}\n`);
	// Lists are older than the file unless it is from before them.
	fs.utimesSync(file, 1000, 1000);
	for (const [k, v] of Object.entries(c.env ?? {})) process.env[k] = v;
	const steps: unknown[] = [];
	for (const [at, step] of c.steps.entries()) {
		const asked: string[] = [];
		const routes = structuredClone(step.routes);
		const fetch = async (input: unknown, init?: RequestInit) => {
			const url = String(input);
			const model = typeof init?.body === "string" ? `#${JSON.parse(init.body).model}` : "";
			const route = step.routes[url + model];
			const auth = new Headers(init?.headers).get("authorization");
			const team = new Headers(init?.headers).get("x-team");
			if (/127\.0\.0\.1|localhost|example|192\.168|10\.0\.0/.test(url)) asked.push([init?.method ?? "GET", url + model, auth ?? "-", team ?? "-"].join(" "));
			if (!route) return new Response("", { status: 404 });
			if ("dead" in route) throw Object.assign(new Error("Unable to connect. Is the computer able to access the url?"), { code: "ConnectionRefused" });
			if ("status" in route) return new Response("no", { status: route.status });
			return "text" in route ? new Response(route.text) : Response.json(route.json);
		};
		const auth = await AuthStorage.create(":memory:", { copilotBillingProbe: false });
		const registry = new ModelRegistry(auth, file, { settings: Settings.isolated({}), fetch, cacheDbPath: path.join(dir, "models.db") });
		// A second registry of the same case sees the lists that the first one kept.
		await registry.refreshDiscoverableProviders(c.show, step.strategy);
		const shown = async (m: any) => {
			if (!m) return null;
			const headers = await registry.resolveModelHeaders(m);
			const { resolveHeaders: _r, headers: _h, ...rest } = m;
			return sorted({ ...JSON.parse(JSON.stringify(rest)), ...(headers && { headers }) });
		};
		const models: unknown[] = [];
		const states: unknown[] = [];
		for (const p of c.show) {
			for (const m of registry.getProviderModels(p)) models.push(await shown(m));
			const s = registry.getProviderDiscoveryState(p);
			states.push(s ? [p, s.status, s.optional, s.stale, s.models, s.error ?? null] : null);
		}
		const warnings = registry.drainConfigWarnings();
		const askedBefore = [...new Set(asked)].sort();
		const late: unknown[] = [];
		if (at === c.steps.length - 1) for (const key of c.late ?? []) {
			const slash = key.indexOf("/");
			const m = registry.find(key.slice(0, slash), key.slice(slash + 1)) ?? { ...registry.getProviderModels(c.show[0])[0], id: key.slice(slash + 1) };
			// What the server says now.
			for (const url of Object.keys(step.routes)) {
				const r = step.routes[url] as any;
				if (url.endsWith("/models") && r.json?.data) step.routes[url] = json({ data: r.json.data.map((x: any) => (x.id === "a" ? { ...x, meta: { n_ctx: 2500 }, architecture: undefined } : x.id === "b" ? { ...x, meta: { n_ctx: 777 } } : x.id === "vlm" ? { ...x, loaded_context_length: 2048 } : x)) });
			}
			const now = await registry.refreshSelectedModelMetadata(m);
			late.push([key, now.contextWindow ?? null, now.maxTokens ?? null, now.input]);
		}
		steps.push({ strategy: step.strategy, routes, models, states, warnings, asked: askedBefore, late, lateRoutes: step.routes });
		auth.close();
	}
	for (const k of Object.keys(c.env ?? {})) delete process.env[k];
	lines.push(JSON.stringify({ name: c.name, file: `${JSON.stringify(c.config, null, 2)}\n`, env: c.env ?? {}, show: c.show, steps }));
	fs.rmSync(dir, { recursive: true });
}
fs.writeFileSync(process.argv[2], `${lines.join("\n")}\n`);
console.error(`${lines.length} cases`);
process.exit(0);
