/**
 * Records what upstream builds from specs that no bundled row has: configured providers, other
 * hosts, partial compat and stated thinking. Each line of `fixtures/policy.txt` is a spec as JSON
 * and the hash of the built model, or `!` and the error.
 *
 *     scripts/offline HOME=<scratch> OMP=<oh-my-pi checkout> bun packages/catalog/oracle/policy.ts [count] [seed] [file]
 */
import * as path from "node:path";
import { canonical, digest, FIXED_NOW, random, upstream } from "./common";
import { withoutClaudeCode } from "./identity";

Date.now = () => FIXED_NOW;
const { getBundledModels, getBundledProviders } = await upstream("models");
const { buildModel } = await upstream("build");

const count = Number(process.argv[2] ?? 1200);
const { next, pick, chance } = random(Number(process.argv[3] ?? 20261223));
const file = process.argv[4] ?? path.join(import.meta.dir, "../fixtures/policy.txt");

const rows = getBundledProviders().flatMap((p: string) => getBundledModels(p)) as any[];
const urls = [...new Set(rows.map(row => row.baseUrl))].filter(Boolean) as string[];
urls.push(
	"http://localhost:8080/v1", "http://127.0.0.1:1234", "http://192.168.1.4:8000/v1", "http://box.local/v1", "https://zz.example/v1", "", "not a url",
	"https://api.anthropic.com.evil.com", "https://API.anthropic.com/v1", "https://chatgpt.com/backend-api/codex/", "https://chatgpt.com/backend-apix",
	"https://gateway.ai.cloudflare.com/v1/acct/gw/anthropic", "https://res.services.ai.azure.com/anthropic", "https://res.openai.azure.com/openai/v1",
	"https://us-east5-aiplatform.googleapis.com/v1/projects/p/locations/us-east5/publishers/anthropic/models/x:rawPredict",
	"https://bedrock-runtime.us-east-1.amazonaws.com", "https://bedrock-runtime.us-east-1.amazonaws.com/anthropic", "https://bedrock-mantle.us-east-1.api.aws/openai/v1",
	"https://api.openai.com:444/v1", "http://api.openai.com/v1",
);
const apis = [...new Set(rows.map(row => row.api)), "openai-images", "azure-openai-responses", "google-vertex", "pi-native"] as string[];
const providers = [...getBundledProviders(), "zz-custom", "azure", "azure-openai", "vllm", "llama.cpp", "bifrost", "litellm", "local"] as string[];
const ids = ["review-alias", "qwen3-next-80b-thinking", "runtime-thinking-model", "gpt-9", "claude-opus-9", "glm-5.2-vision", "mimo-v2.6", "deepseek-v9", "k3", "[weird]"];
const efforts = ["minimal", "low", "medium", "high", "xhigh", "max", "persistent"];
const compats = rows.map(row => row.compat).filter(Boolean) as any[];

function sparse(source: any, percent: number): any {
	const out: any = {};
	for (const key in source) if (key !== "whenThinking" && chance(percent)) out[key] = source[key];
	return out;
}
function thinking(): any {
	const list = efforts.filter(() => chance(45));
	const out: any = { mode: pick(["effort", "budget", "google-level", "anthropic-adaptive", "anthropic-budget-effort"]), efforts: list };
	if (chance(30)) out.effortMap = { [pick(efforts)]: pick([...efforts, "none"]) };
	if (chance(20) && list.length) out.defaultLevel = pick(list);
	if (chance(15)) out.requiresEffort = chance(50);
	if (chance(15)) out.supportsDisplay = chance(50);
	if (chance(10)) out.unverified = true;
	if (chance(10)) out.dialectUnverified = true;
	if (chance(10)) out.effortBudgets = { high: 1000 + next(9) };
	return out;
}
function spec(): any {
	const row = pick(rows);
	const out: any = {
		id: chance(12) ? pick(ids) : row.id, name: row.name, api: chance(55) ? pick(apis) : row.api, provider: chance(55) ? pick(providers) : row.provider,
		baseUrl: chance(55) ? pick(urls) : row.baseUrl, input: row.input,
		cost: chance(25) ? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } : { input: 1.5, output: 6, cacheRead: 0.15, cacheWrite: 2 },
		contextWindow: chance(20) ? null : 32000 + next(900000), maxTokens: chance(20) ? null : 1000 + next(200000),
	};
	if (chance(75)) out.reasoning = chance(60);
	if (chance(25)) out.requestModelId = chance(50) ? pick(rows).id : row.id;
	if (chance(12)) out.providerType = pick(providers);
	if (chance(30)) {
		out.compat = sparse(pick(compats), 12);
		if (chance(20)) out.compat.whenThinking = sparse(pick(compats), 8);
		if (chance(15)) out.compat.extraBody = chance(50) ? { thinking: { type: "enabled" }, a: 1 } : { watermark: false };
		if (chance(20)) out.compat.reasoningEffortMap = { [pick(efforts)]: "low" };
	}
	if (chance(30)) out.thinking = thinking();
	if (chance(10)) out.supportsPersistentThinking = chance(60);
	if (chance(10)) out.supportsComputerUse = chance(50);
	if (chance(6)) out.supportsComputerUseConfig = chance(50) ? chance(50) : undefined;
	if (chance(8)) out.kind = pick(["chat", "tiny", "image"]);
	if (chance(5)) out.kindConfig = pick(["chat", "tiny", "image"]);
	if (chance(6)) out.promptCacheConfig = { short: 60 };
	if (chance(6)) out.pricingStatus = pick(["free", "included", "variable", "unknown", "fixed"]);
	if (chance(5)) out.priorityLane = { id: pick(rows).id, routes: { a: "b" }, cost: { input: 3, output: 12, cacheRead: 0.3, cacheWrite: 4 } };
	return out;
}

const lines: string[] = [];
for (let i = 0; i < count; i++) {
	const input = withoutClaudeCode(JSON.parse(JSON.stringify(spec())));
	let result: string;
	try {
		const built = buildModel(structuredClone(input));
		result = process.env.FULL ? canonical(built) : digest(built);
	} catch (error) {
		result = `!${(error as Error).message}`;
	}
	lines.push(`${JSON.stringify(input)}\t${result}`);
}
await Bun.write(file, `${lines.join("\n")}\n`);
