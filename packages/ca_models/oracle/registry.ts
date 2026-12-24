// Records the catalogue that upstream's ModelRegistry makes of a models.yml.
// `registry_tests.blood` replays it. See README.md in this directory for the command.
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

interface Case {
	name: string;
	config: unknown;
	settings?: Record<string, unknown>;
	/** Providers whose models are recorded whole. */
	show?: string[];
	/** Single models, for providers with many. */
	find?: string[];
}
const cases: Case[] = [];
const add = (name: string, config: unknown, rest: Partial<Case> = {}) => cases.push({ name, config, ...rest });
const providers = (p: Record<string, unknown>) => ({ providers: p });
const own = (extra: Record<string, unknown> = {}, ...models: unknown[]) => ({ baseUrl: "https://models.example/v1", apiKey: "TEST_KEY", api: "openai-completions", models, ...extra });
const see = { show: ["own"] };
const claude = ["anthropic/claude-opus-4-6", "anthropic/claude-sonnet-4-5"];

add("no file", undefined, { find: [...claude, "openai/gpt-5", "openai/gpt-5.6", "openai-codex/gpt-5.6", "groq/openai/gpt-oss-120b"] });
add("extended windows", undefined, { settings: { extendedContext: true }, find: [...claude, "openai/gpt-5.6", "openai-codex/gpt-5.6", "google/gemini-2.5-pro"] });
add("a compaction point past the window", undefined, { settings: { "compaction.modelThresholdsEnabled": true, "compaction.modelThresholds": { "openai/gpt-5.6": 400000, "anthropic/*": "80%" } }, find: ["openai/gpt-5.6", ...claude] });
add("a model with defaults", providers({ own: own({}, { id: "plain" }) }), see);
add("a model with everything", providers({ own: own({ headers: { "X-A": "1", "X-B": "provider" }, authHeader: true, compat: { supportsStore: true, reasoningEffortMap: { high: "hi", low: "lo" } }, remoteCompaction: { enabled: true, endpoint: "https://c.example" } },
	{ id: "full", name: "Full", reasoning: true, thinking: { mode: "effort", minLevel: "low", maxLevel: "high" }, input: ["text", "image"], cost: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 0.2 }, contextWindow: 1000, maxContextWindow: 5000, maxTokens: 100, headers: { "X-B": "model" },
		compat: { supportsStore: false, reasoningEffortMap: { high: "HIGH" }, extraBody: { a: { b: 1 } } }, promptCache: { short: 300 }, premiumMultiplier: 2, tokenizer: "o200k", preferWebsockets: true, omitMaxOutputTokens: true, sideTurnCache: "never", remoteCompaction: { model: "other" }, imageCountBudget: 3, snapcompactShape: { variant: "8x8r-bw", frameSize: 512 } }) }), see);
add("a known id at another host", providers({ own: own({}, { id: "gpt-5" }, { id: "claude-opus-4-6" }, { id: "anthropic/claude-opus-4.6:free" }, { id: "qwen3-coder", api: "anthropic-messages" }, { id: "z-ai/glm-4.6:tee" }) }), see);
add("another address for a bundled provider", providers({ anthropic: { baseUrl: "https://proxy.example", headers: { "X-Team": "a" } } }), { find: claude });
add("a key and header for a bundled provider", providers({ openai: { apiKey: "TEST_KEY", authHeader: true } }), { find: ["openai/gpt-5"] });
add("a bundled model declared again", providers({ anthropic: { baseUrl: "https://proxy.example", apiKey: "TEST_KEY", api: "anthropic-messages", models: [{ id: "claude-opus-4-6", name: "Mine", contextWindow: 50000 }, { id: "claude-sonnet-4-5" }, { id: "claude-new" }] } }), { find: [...claude, "anthropic/claude-new", "anthropic/claude-haiku-4-5"] });
add("changes by id", providers({ openai: { modelOverrides: { "gpt-5": { name: "Five", cost: { input: 9 }, maxTokens: 1234, compat: { supportsStore: false } }, "gpt-5*": { headers: { "X-All": "1" }, cost: { output: 8 } }, "*mini": { contextWindow: 7777 } } } }), { find: ["openai/gpt-5", "openai/gpt-5-mini", "openai/gpt-4.1"] });
add("configured windows", providers({ openai: { modelOverrides: { "gpt-5.6": { maxContextWindow: 900000 }, "gpt-5": { contextWindow: 100000, maxContextWindow: 300000 } } }, "openai-codex": { modelOverrides: { "gpt-5.6": { contextWindow: 5000000 } } } }), { find: ["openai/gpt-5.6", "openai/gpt-5", "openai-codex/gpt-5.6"] });
add("configured windows, extended", providers({ openai: { modelOverrides: { "gpt-5.6": { maxContextWindow: 900000 }, "gpt-5": { contextWindow: 100000, maxContextWindow: 300000 } } }, "openai-codex": { modelOverrides: { "gpt-5.6": { contextWindow: 5000000 } } } }), { settings: { extendedContext: true }, find: ["openai/gpt-5.6", "openai/gpt-5", "openai-codex/gpt-5.6"] });
add("a declared largest window", providers({ own: own({}, { id: "wide", contextWindow: 1000, maxContextWindow: 9000 }) }), { ...see, settings: { extendedContext: true } });
add("thinking that replaces the catalogue's", providers({ anthropic: { modelOverrides: { "claude-opus-4-6": { thinking: { mode: "budget", efforts: ["low", "high"], defaultLevel: "low" } }, "claude-sonnet-4-5": { reasoning: false } } } }), { find: claude });
add("another api", providers({ openai: { modelOverrides: { "gpt-5": { api: "openai-completions" }, "gpt-4.1": { api: "openai-images" }, "gpt-4o": { kind: "image" }, "gpt-5-mini": { api: "openai-completions", kind: "image" } } } }), { find: ["openai/gpt-5", "openai/gpt-4.1", "openai/gpt-4o", "openai/gpt-5-mini"] });
add("a gateway of omp", providers({ openrouter: { baseUrl: "http://localhost:4000", apiKey: "TEST_KEY", transport: "pi-native" } }), { find: ["openrouter/openai/gpt-5"] });
add("a gateway with declared models", providers({ own: own({ transport: "pi-native" }, { id: "a", baseUrl: "https://elsewhere.example" }, { id: "b" }) }), see);
add("an address for one api", providers({ openrouter: { baseUrl: "https://proxy.example/v1", api: "openai-completions" } }), { find: ["openrouter/openai/gpt-5", "openrouter/anthropic/claude-opus-4.6"] });
add("guardrails", providers({ "amazon-bedrock": { guardrailIdentifier: "gr-1", guardrailVersion: "2", guardrailTrace: "enabled", requestMetadata: { team: "a" } } }), { find: ["amazon-bedrock/anthropic.claude-opus-4-6-v1"] });
add("no strict tools", providers({ own: own({ disableStrictTools: true }, { id: "loose" }) }), see);
add("an engine by type", providers({ own: own({ type: "vllm", api: undefined }, { id: "Qwen/Qwen3-32B", reasoning: true }), "my-vllm": own({}, { id: "Qwen/Qwen3-32B", reasoning: true }) }), { show: ["own", "my-vllm"] });
add("oauth shape", providers({ own: own({ api: "anthropic-messages" }, { id: "claude-opus-4-6" }), two: own({ api: "anthropic-messages", auth: "oauth", apiKey: undefined }, { id: "x" }), three: own({ api: "anthropic-messages", auth: "apiKey" }, { id: "x" }) }), { show: ["own", "two", "three"] });
add("no key wanted", providers({ own: own({ auth: "none", apiKey: undefined }, { id: "free" }) }), see);
add("speech, images and judges", providers({ own: own({}, { id: "tts", api: "openai-speech", voice: "a", speechFormats: ["mp3", "wav"] }, { id: "img", api: "openai-images" }, { id: "judge", kind: "judge", api: "typesafe" }, { id: "wrong", kind: "judge" }, { id: "tiny", kind: "tiny" }) }), see);
add("a family that differs in effort", providers({ own: own({}, { id: "m-thinking", reasoning: true }, { id: "m" }, { id: "gpt-9-low" }, { id: "gpt-9-high" }) }), see);
add("another image input", providers({ own: own({}, { id: "v", input: ["text", "video", "image"] }, { id: "w", input: ["video"] }), openai: { modelOverrides: { "gpt-5": { input: ["smell", "text"] } } } }), { ...see, find: ["openai/gpt-5"] });
add("values with a typo", providers({ own: own({ type: "vlm", compat: { reasoningDisableMode: "none_effort", whenThinking: { reasoningDisableMode: "whatever" } } }, { id: "m", compat: { reasoningDisableMode: "omitt" } }) }), see);
add("unknown compat keys", providers({ own: own({ compat: { newKey: 1, wireModelIdMode: "raw", extraBody: { any: 1 }, openRouterRouting: { only: ["a"], what: 1 }, whenThinking: { other: 2 } } }, { id: "m", compat: { alsoNew: true } }) }));
add("commands and variables in headers", providers({ own: own({ headers: { "X-C": "!printf hello", "X-V": "PM_TEST_VARIABLE", "X-Empty": "!true" } }, { id: "m" }) }), see);
add("turned off", providers({ own: own({}, { id: "m" }) }), { settings: { disabledProviders: ["own", "openai"] }, show: ["own"], find: ["own/m", "openai/gpt-5"] });

// Entries that make no sense.
add("no address", providers({ own: { apiKey: "TEST_KEY", api: "openai-completions", models: [{ id: "m" }] }, two: own({}, { id: "m" }) }), { show: ["own", "two"] });
add("no key", providers({ own: { baseUrl: "https://models.example", api: "openai-completions", models: [{ id: "m" }] } }), see);
add("no api", providers({ own: { baseUrl: "https://models.example", apiKey: "TEST_KEY", models: [{ id: "m" }, { id: "n", api: "openai-responses" }] } }), see);
add("nothing set", providers({ own: {}, two: own({}, { id: "m" }) }), { show: ["own", "two"] });
add("bad limits", providers({ own: own({}, { id: "a", contextWindow: 0 }, { id: "b", maxTokens: -1 }, { id: "c" }) }), see);
add("kinds that do not fit", providers({ own: own({ modelOverrides: { a: { kind: "image" }, "a*": { api: "openai-images" }, b: { kind: "tts", api: "openai-images" }, zz: { kind: "tts" } } }, { id: "a" }, { id: "b" }, { id: "c", kind: "tts" }) }), see);
add("type against discovery", providers({ own: { type: "vllm", baseUrl: "https://models.example", discovery: { type: "ollama" } }, two: own({}, { id: "m" }) }), { show: ["own", "two"] });
add("discovery without an api", providers({ own: { baseUrl: "https://models.example", discovery: { type: "openai-models-list" } } }), see);

// Files that the schema refuses.
for (const [name, bad] of Object.entries({
	"empty id": own({}, { id: "" }), "empty name": own({}, { id: "a", name: "" }), "no id": own({}, { name: "a" }), "unknown api": own({ api: "nope" }), "unknown kind": own({}, { id: "a", kind: "search" }),
	"empty address": own({ baseUrl: "" }), "empty key": own({ apiKey: "" }), "thinking without efforts": own({}, { id: "a", thinking: { mode: "effort", minLevel: "low" } }), "persistent by default": own({}, { id: "a", thinking: { mode: "effort", efforts: ["low"], defaultLevel: "persistent" } }),
	"frame size": own({}, { id: "a", snapcompactShape: { variant: "8x8r-bw", frameSize: 12 } }), "frame name": own({}, { id: "a", snapcompactShape: { variant: "nope" } }), "image budget": own({}, { id: "a", imageCountBudget: 1.5 }),
	"windows the wrong way": own({}, { id: "a", contextWindow: 10, maxContextWindow: 5 }), "injectV1 elsewhere": own({ discovery: { type: "ollama", injectV1: false } }), "advertisedReasoning elsewhere": own({ discovery: { type: "litellm", advertisedReasoning: false } }),
	"timeout": own({ discovery: { type: "ollama", timeoutMs: 0 } }), "compaction endpoint": own({ remoteCompaction: { endpoint: "" } }), "a number for text": own({ headers: { a: 1 } }), "several": own({ baseUrl: 1, api: 2 }, { id: 3, cost: { input: 1 } }),
	"input that is no list": own({}, { id: "a", input: "text" }), "no object": "text", "tokenizer": own({}, { id: "a", tokenizer: "nope" }), "speech format": own({}, { id: "a", speechFormats: ["ogg"] }), "change without name": own({ modelOverrides: { a: { name: "" } } }),
}))
	add(`refused: ${name}`, providers({ own: bad }), see);
add("refused: image budget of the file", { fallbackImageCountBudget: 0 });
add("refused: providers that are a list", { providers: [] });
add("a file with only a budget", { fallbackImageCountBudget: "off", providerIcons: { own: "cpu" } });

const sorted = (v: any): any => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
const lines: string[] = [];
process.env.PM_TEST_VARIABLE = "from the variable";
for (const [index, c] of cases.entries()) {
	const dir = path.join(scratch, `case-${index}`);
	fs.mkdirSync(dir, { recursive: true });
	const file = path.join(dir, "models.yml");
	const text = c.config === undefined ? undefined : `${JSON.stringify(c.config, null, 2)}\n`;
	if (text !== undefined) fs.writeFileSync(file, text);
	const auth = await AuthStorage.create(":memory:", { copilotBillingProbe: false });
	const registry = new ModelRegistry(auth, file, { settings: Settings.isolated(c.settings ?? {}), fetch: () => Promise.reject(new Error("no network")) });
	const shown = async (m: any) => {
		if (!m) return null;
		const headers = await registry.resolveModelHeaders(m);
		const { resolveHeaders: _r, headers: _h, ...rest } = m;
		return sorted({ ...JSON.parse(JSON.stringify(rest)), ...(headers && { headers }) });
	};
	const models: unknown[] = [];
	for (const p of c.show ?? []) for (const m of registry.getProviderModels(p)) models.push(await shown(m));
	for (const key of c.find ?? []) {
		const slash = key.indexOf("/");
		models.push([key, await shown(registry.find(key.slice(0, slash), key.slice(slash + 1))), registry.contextWindowTiers({ provider: key.slice(0, slash), id: key.slice(slash + 1) }) ?? null]);
	}
	const clean = (s: string) => s.replaceAll(dir, "DIR");
	const error = registry.getError();
	const all = registry.getAll("all");
	lines.push(JSON.stringify({
		name: c.name, file: text ?? null, settings: c.settings ?? {}, show: c.show ?? [], find: c.find ?? [], models,
		error: error ? clean(error.message) : null, warnings: registry.drainConfigWarnings().map(clean), count: all.length, last: all.slice(-3).map((m: any) => `${m.provider}/${m.id}`),
	}));
	auth.close();
	fs.rmSync(dir, { recursive: true });
}
fs.writeFileSync(process.argv[2], `${lines.join("\n")}\n`);
console.error(`${lines.length} cases`);
process.exit(0);
