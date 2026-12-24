// Records what upstream makes of model selectors over the whole bundled catalogue.
// `resolve_tests.blood` replays it. See README.md in this directory for the command.
import * as fs from "node:fs";
import * as os from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("the home directory must be inside ORACLE_SCRATCH");

const src = "@oh-my-pi/pi-coding-agent";
const { setTransports } = await import("@oh-my-pi/pi-utils/logger");
setTransports({ console: false, file: false });
const { Settings } = await import(`${src}/config/settings`);
await import(`${src}/config/all-settings`);
const R = await import(`${src}/config/model-resolver`);
const { getBundledModels, getBundledProviders } = await import("@oh-my-pi/pi-catalog/models");

const every: any[] = getBundledProviders().flatMap((p: string) => getBundledModels(p as any));
const chat = every.filter(m => (m.kind ?? "chat") === "chat");
const runners = every.filter(m => (m.kind ?? "chat") !== "chat");

interface Setup {
	roles?: Record<string, string>;
	order?: string[];
	disabled?: string[];
	usage?: string[];
	enabled?: string[];
	/** Providers with a key; all without it. */
	keys?: string[];
}
const setups: Setup[] = [
	{},
	{ keys: ["anthropic", "openai", "openrouter"], roles: { default: "anthropic/claude-opus-4-6:high", smol: "openai/gpt-5-mini", slow: "@default:xhigh", task: "nothing/here,claude-sonnet-4-5:low", mine: "openrouter/z-ai/glm-4.6@deepinfra" } },
	{ keys: ["google", "openai-codex", "github-copilot", "groq"], order: ["groq", "github-copilot"], roles: { default: "gpt-5:auto", commit: "pi/smol:min", advisor: "@advisor", tiny: "@tiny,@smol" } },
	{ keys: ["anthropic", "openai", "openrouter", "vercel-ai-gateway"], disabled: ["openai", "deepseek"], usage: ["openrouter/openai/gpt-5", "vercel-ai-gateway/anthropic/claude-sonnet-4.5"], roles: { smol: "*", plan: " , " } },
];

const seed = Number(process.argv[3] ?? 20260812);
let state = seed >>> 0;
const random = (n: number) => {
	state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
	return Math.floor((state / 4294967296) * n);
};
const pick = <T>(list: readonly T[]): T => list[random(list.length)];

const fixed = [
	"", " ", "/", "a/", "/b", "@", "@smol", "@nope", "pi/smol", "pi/", "*", "*:high", "@smol:high", "@smol:max", "@smol:auto", "@default", "default", "smol", "@mine", "mine", "mine:low", "@slow", "@advisor", "@tiny", "@memory",
	"@plan", "@task", "@judge", "sonnet", "opus", "haiku", "gpt", "gpt-5", "GPT-5", "gpt-5:high", "gpt-5:HIGH", "gpt-5:bogus", "gpt-5:high:low", "gpt-5:", "gpt-5:none", "gpt-5:off", "gpt-5:max", "gpt-5:auto", "gpt-5:inherit", "gpt-5:persistent",
	"claude-opus-4-6", "claude-opus-4.6", "claude-opus-4-6:max", "anthropic/claude-opus-4-6", "ANTHROPIC/Claude-Opus-4-6:Low", "anthropic/claude-opus-4-6@bedrock", "anthropic/nope", "anthropic/nope:high", "nope/claude-opus-4-6", "nope/nope",
	"openrouter/anthropic/claude-opus-4.6", "anthropic/claude-opus-4.6", "openai/gpt-5", "openrouter/openai/gpt-5@azure", "openrouter/openai/gpt-5@azure:high", "openrouter/openai/gpt-5:high@azure", "openrouter/openai/gpt-5:nitro", "openrouter/openai/gpt-5:nitro:high",
	"openrouter/openai/gpt-5:floor", "openrouter/openai/gpt-5:online", "openrouter/z-ai/glm-4.6@", "z-ai/glm-4.6@z-ai/fp8", "vercel-ai-gateway/anthropic/claude-sonnet-4.5@bedrock", "gpt-5@azure", "@azure", "gpt-5-codex", "gpt 5", "gemini", "gemini-2.5-pro",
	"google/gemini-2.5-pro:high", "llama", "qwen3", "deepseek", "deepseek/deepseek-chat", "kimi", "glm-4.6", "glm", "grok", "mistral", "o3", "o3:high", "o4-mini", "claude", "claude-sonnet", "claude-3", "gpt-5.*", "gpt-5?", "[gpt]", "gpt-5,opus", "opus:high,gpt-5",
	"claude-opus-4-6-thinking", "gpt-5-high", "é", "日本/モデル", "openai/é:high", "a@b@c", "::", ":high", "high", "@:high", "x".repeat(300),
];
const suffixes = ["", "", "", ":high", ":low", ":max", ":auto", ":off", ":bogus", "@azure", ":high@x", "@x:low", ":nitro", ":exacto", ":free", "-fast", "-latest", ":"];
const mutate = (text: string): string => {
	switch (random(6)) {
		case 0: return text.toUpperCase();
		case 1: return text.replace(/\./g, "-");
		case 2: return text.replace(/(\d)-(\d)/g, "$1.$2");
		case 3: return text.slice(0, 1 + random(text.length));
		case 4: return text.slice(random(text.length));
		default: return ` ${text} `;
	}
};
const patterns = () => {
	const out = [...fixed];
	for (let i = 0; i < Number(process.argv[4] ?? 90); i++) {
		const m = pick(chat);
		let text = random(3) === 0 ? m.id : `${m.provider}/${m.id}`;
		if (random(3) === 0) text = mutate(text);
		out.push(text + pick(suffixes));
	}
	return out;
};

const shown = (m: any) => (m ? [R.formatModelStringWithRouting(m), m.requestModelId ?? "", JSON.stringify(m.compatConfig?.openRouterRouting ?? m.compatConfig?.vercelGatewayRouting ?? null)] : null);
const orNull = (v: unknown) => v ?? null;
/** A long list as its length, its start and its end. */
const cutList = (list: unknown[]) => (list.length <= 40 ? list : [list.length, ...list.slice(0, 15), ...list.slice(-15)]);

const lines: string[] = [];
for (const [index, setup] of setups.entries()) {
	const overrides: Record<string, unknown> = { modelRoles: setup.roles ?? {} };
	if (setup.order) overrides.modelProviderOrder = setup.order;
	if (setup.disabled) overrides.disabledProviders = setup.disabled;
	const settings = Settings.isolated(overrides);
	const disabled = new Set(setup.disabled ?? []);
	const usable = (m: any) => !disabled.has(m.provider) && (!setup.keys || setup.keys.includes(m.provider));
	const available = setup.keys || disabled.size ? chat.filter(usable) : chat;
	const usableRunners = runners.filter(usable);
	const preferences = { usageOrder: setup.usage, providerOrder: setup.order };
	const registry = {
		getAll: () => chat,
		getAvailable: (kind?: string) => (kind === "all" ? every.filter(usable) : available),
		hasProvider: (p: string) => every.some(m => m.provider === p),
		getProviderModels: (p: string) => every.filter(m => m.provider.toLowerCase() === p.trim().toLowerCase()),
	};
	lines.push(JSON.stringify({ setup }));
	const all = patterns();
	const add = (op: string, args: unknown[], out: unknown) => lines.push(JSON.stringify([op, args, out]));
	for (const p of all) {
		for (const loose of [true, false]) {
			const r = R.parseModelPattern(p, available, preferences, { allowInvalidThinkingSelectorFallback: loose });
			add("match", [p, loose], [shown(r.model), orNull(r.thinkingLevel), r.explicitThinkingLevel, orNull(r.upstream), orNull(r.warning)]);
		}
		const role = R.resolveModelRoleValue(p, available, { settings, matchPreferences: preferences });
		add("role", [p], [shown(role.model), orNull(role.thinkingLevel), role.explicitThinkingLevel, orNull(role.warning)]);
		add("expand", [p], [R.resolveConfiguredModelPatterns(p, settings), R.expandRoleAlias(p, settings), orNull(R.resolveExplicitModelRole(p, settings))]);
		for (const provider of p.length % 3 === 0 ? [undefined, "openai", "OpenRouter", "nope"] : [undefined]) {
			const c = R.resolveCliModel({ cliProvider: provider, cliModel: p, modelRegistry: registry as any, settings, preferences });
			add("cli", [p, orNull(provider)], [shown(c.model), orNull(c.selector), orNull(c.thinkingLevel), orNull(c.warning), orNull(c.error), orNull(c.disabledProvider)]);
		}
		add("hint", [p], orNull(R.modelSelectorProviderHint(p)));
		const speed = R.splitCliModelSpeed(p, chat);
		add("speed", [p], [speed.base, orNull(speed.speed)]);
		add("identity", [p], shown(R.resolveExactModelIdentity(p, registry as any)));
		add("string", [p], shown(R.resolveModelFromString(p, available, preferences)));
		const exact = R.resolveModelOverride([p], registry as any, settings, { exactOnly: true });
		add("exact", [p], [shown(exact.model), orNull(exact.thinkingLevel), exact.explicitThinkingLevel]);
		const slash = p.indexOf("/");
		if (slash > 0) add("ref", [p.slice(0, slash), p.slice(slash + 1)], shown(R.resolveProviderModelReference(p.slice(0, slash), p.slice(slash + 1), chat)));
	}
	const scopes = [["gpt-5", "opus"], ["anthropic/*"], ["*opus*:high", "gpt-5:low"], ["openai/gpt-5*", "openai/gpt-5"], ["nope", "nope*"], ["@smol", "@slow:low"], ["*sonnet*", "openrouter/openai/gpt-5@azure"], ["claude-*-4-?:auto"], ["openai/tts-1", "*tts*"], ["[cg]*-5"], ["**"]];
	for (const scope of scopes) {
		const found = await R.resolveModelScope(scope, registry as any, preferences, settings);
		add("scope", [scope], cutList(found.map((s: any) => [R.formatModelStringWithRouting(s.model), orNull(s.thinkingLevel), s.explicitThinkingLevel])));
		const limited = Settings.isolated({ ...overrides, enabledModels: scope });
		add("allowed", [scope], cutList((await R.resolveAllowedModels(registry as any, limited, preferences)).map(R.formatModelStringWithRouting)));
	}
	add("default", [], shown(R.pickDefaultAvailableModel(available)));
	for (const role of ["default", "smol", "slow", "task", "advisor", "tiny", "memory", "commit", "mine", "nope"]) {
		add("chain", [role], R.resolveRoleChain(role, settings, available).map((c: any) => [R.formatModelStringWithRouting(c.model), c.explicit, orNull(c.thinkingLevel)]));
	}
	console.error(`setup ${index}: ${lines.length} lines`);
}
fs.writeFileSync(process.argv[2], `${lines.join("\n")}\n`);
process.exit(0);
