// Records the requests of the providers that change a request before its API sees it, or that serve two APIs.
//   <omb>/scripts/offline bun --no-install oracle/own_way.ts OUT      (in upstream's packages/ai)
// One line per case: provider, model, key, variables, options, then the requests (address, headers, body) or the
// error when there is none. The network is a function that refuses everything.
import "./offline_only";
import { writeFileSync } from "node:fs";
import { streamSimple } from "@oh-my-pi/pi-ai";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";

const SESSION = "11111111-2222-4333-8444-555555555555";
const VERTEX = { GOOGLE_CLOUD_ACCESS_TOKEN: "google-token", GOOGLE_CLOUD_PROJECT: "my project", GOOGLE_CLOUD_LOCATION: "europe-west1" };
const AWS = { AWS_ACCESS_KEY_ID: "AKIDEXAMPLE", AWS_SECRET_ACCESS_KEY: "secret", AWS_REGION: "eu-west-2" };
const CF = JSON.stringify({ token: "cf-token", accountId: "acc", gatewayId: "gate" });
const SNOW = JSON.stringify({ token: "snow-token", enterpriseUrl: "https://myorg-acct.snowflakecomputing.com" });
const MUSE = JSON.stringify({ oauthAccessToken: "meta-account", apiKey: "LLM|key" });
const TOOL = { name: "set_title", description: "Set title", parameters: { type: "object", properties: { title: { type: "string" } }, required: ["title"], additionalProperties: false } };

const OPTIONS: object[] = [
	{},
	{ reasoning: "high" },
	{ reasoning: "low", temperature: 0.5, topP: 0.9, maxTokens: 5000 },
	{ reasoning: "max", serviceTier: "priority" },
	{ reasoning: "high", disableReasoning: true },
	{ disableReasoning: true, toolChoice: "required" },
	{ reasoning: "high", toolChoice: { type: "tool", name: "set_title" } },
	{ toolChoice: "none", stopSequences: ["END"], frequencyPenalty: 0.4, presencePenalty: 0.3, topK: 5 },
	{ promptCacheKey: "cache-key", metadata: { user_id: "caller" }, headers: { "X-Mine": "1", "x-api-version": "2" } },
	{ cacheRetention: "none", hideThinkingSummary: true, reasoning: "medium" },
	{ reasoning: "persistent" },
];
const TWO = [{ kimiApiFormat: "openai", syntheticApiFormat: "anthropic" }, { kimiApiFormat: "anthropic", syntheticApiFormat: "openai" }];
// Provider, model, key, variables, options beside those above.
const MODELS: [string, string, string, Record<string, string>, object[]][] = [
	["cloudflare-ai-gateway", "alibaba/qwen3.7-max", CF, {}, []],
	["cloudflare-ai-gateway", "anthropic/claude-sonnet-4.5", CF, {}, []],
	["cloudflare-ai-gateway", "openai/gpt-5.4", CF, {}, []],
	["cloudflare-ai-gateway", "workers-ai/@cf/deepseek-ai/deepseek-v4.1-flash-1017", CF, {}, []],
	["synthetic", "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214", "key", {}, TWO],
	["synthetic", "hf:Qwen/Qwen3.8-27B", "key", {}, TWO],
	["snowflake", "claude-opus-4-6", SNOW, {}, []],
	["snowflake", "openai-gpt-5", SNOW, {}, []],
	["bedrock-mantle", "openai.gpt-5.4", "", AWS, []],
	["bedrock-mantle", "openai.gpt-5.6-luna", "mantle-key", AWS, []],
	["muse-code", "muse-spark-1.1", MUSE, {}, []],
	["google-vertex", "claude-opus-4-6@default", "<authenticated>", VERTEX, []],
	["google-vertex", "claude-haiku-4-5@20251001", "<authenticated>", VERTEX, []],
	["google-vertex", "codestral-2", "<authenticated>", VERTEX, []],
	["google-vertex", "deepseek-ai/deepseek-v4.1-flash-1017-maas", "<authenticated>", VERTEX, []],
	["google-vertex", "gemini-3-flash-preview", "<authenticated>", VERTEX, []],
	["google-vertex", "gemini-3.1-pro-preview", "google-key", {}, []],
	["amazon-bedrock", "anthropic.claude-3-5-haiku-20241022-v1:0", "", AWS, []],
	["amazon-bedrock", "us.anthropic.claude-opus-4-6-v1", "", AWS, []],
	["amazon-bedrock", "us.anthropic.claude-sonnet-4-5-20250929-v1:0", "bedrock-key", AWS, []],
	["amazon-bedrock", "us.amazon.nova-pro-v1:0", "", AWS, []],
	["kiro", "us.anthropic.claude-sonnet-4-5-20250929-v1:0", "ksk_test-key", {}, []],
	["kimi-code", "k3", "key", {}, TWO],
	["kimi-code", "kimi-for-coding", "key", {}, TWO],
	["kimi-code-global", "k3", "key", {}, TWO],
];
// Logins and addresses. Upstream keeps a login of AWS for each region, so another one needs another region.
const OTHERS: [string, string, string, Record<string, string>, object, string?][] = [
	["cloudflare-ai-gateway", "openai/gpt-5.4", "plain", {}, {}],
	["cloudflare-ai-gateway", "openai/gpt-5.4", "plain", { CLOUDFLARE_ACCOUNT_ID: "env-acc" }, {}],
	["cloudflare-ai-gateway", "openai/gpt-5.4", "plain", { CLOUDFLARE_ACCOUNT_ID: "env-acc", CLOUDFLARE_GATEWAY_ID: "env-gate" }, {}],
	["cloudflare-ai-gateway", "anthropic/claude-sonnet-4.5", "plain", {}, {}, "https://gateway.ai.cloudflare.com/v1/old/gate/anthropic"],
	["snowflake", "openai-gpt-5", "pat", {}, {}],
	["snowflake", "openai-gpt-5", "pat", { SNOWFLAKE_ACCOUNT: "MyOrg-My_Acct" }, {}],
	["snowflake", "openai-gpt-5", "pat", {}, {}, "https://gateway.example.test/custom/v1"],
	["snowflake", "claude-opus-4-6", SNOW, { SNOWFLAKE_ACCOUNT: "other" }, {}],
	["snowflake", "claude-opus-4-6", SNOW, {}, {}, "https://other.snowflakecomputing.com/api/v2/cortex"],
	["snowflake", "claude-opus-4-6", SNOW, {}, {}, "https://myorg-acct.snowflakecomputing.com:8443/api"],
	["snowflake", "claude-opus-4-6", SNOW, {}, {}, "https://myorg-acct.snowflakecomputing.com:443/api"],
	["snowflake", "claude-opus-4-6", '{"token":"tok"}', {}, {}],
	["snowflake", "claude-opus-4-6", '{"token":"tok","enterpriseUrl":"https://acct.snowflakecomputing.cn"}', {}, {}],
	["bedrock-mantle", "openai.gpt-5.4", "", { ...AWS, AWS_BEARER_TOKEN_BEDROCK: "env-token" }, {}],
	["bedrock-mantle", "openai.gpt-5.4", "", AWS, { providerOptions: { region: "us-east-2" } }],
	["bedrock-mantle", "openai.gpt-5.4", "", AWS, { providerOptions: { bearerToken: "own-token" } }],
	["bedrock-mantle", "openai.gpt-5.4", "N/A", { ...AWS, AWS_REGION: "us-west-1", AWS_SESSION_TOKEN: "session-token" }, {}],
	["muse-code", "muse-spark-1.1", "no-json", {}, {}],
	["google-vertex", "claude-opus-4-6@default", "<authenticated>", { ...VERTEX, GOOGLE_CLOUD_LOCATION: "global" }, {}],
	["google-vertex", "claude-opus-4-6@default", "<authenticated>", { ...VERTEX, GOOGLE_CLOUD_LOCATION: "eu" }, {}],
	["google-vertex", "claude-opus-4-6@default", "<authenticated>", { GOOGLE_CLOUD_ACCESS_TOKEN: "google-token" }, {}],
	["google-vertex", "claude-opus-4-6@default", "key", VERTEX, {}, "https://claude.example/v1"],
	["kimi-code", "k3", "key", {}, {}, "https://api.kimi.com/coding/v1/"],
	["google-vertex", "gemini-3-flash-preview", "google-key", VERTEX, {}],
	["google-vertex", "gemini-3-flash-preview", "<authenticated>", { GOOGLE_CLOUD_API_KEY: "env-key" }, {}],
	["google-vertex", "gemini-3-flash-preview", "<authenticated>", { ...VERTEX, GOOGLE_CLOUD_LOCATION: "us" }, {}],
	["google-vertex", "gemini-3-flash-preview", "<authenticated>", { GOOGLE_CLOUD_ACCESS_TOKEN: "google-token" }, {}],
	["google-vertex", "gemini-3-flash-preview", "<authenticated>", { GOOGLE_CLOUD_ACCESS_TOKEN: "google-token", GOOGLE_CLOUD_PROJECT: "p" }, {}],
	["amazon-bedrock", "us.anthropic.claude-opus-4-6-v1", "", { ...AWS, AWS_BEARER_TOKEN_BEDROCK: "env-token" }, {}],
	["amazon-bedrock", "anthropic.claude-3-5-haiku-20241022-v1:0", "", { ...AWS, AWS_REGION: "ap-southeast-2", AWS_SESSION_TOKEN: "session-token" }, {}],
	["amazon-bedrock", "us.anthropic.claude-opus-4-6-v1", "", AWS, {}, "https://proxy.example/bedrock"],
];

const hidden = (name: string, value: string) => {
	if (/^x-msh-(device|os)/.test(name)) return "made-up";
	if (name === "x-amz-date") return "<date>";
	return value.replace(/^(AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/)\d+(.*Signature=).*$/, "$1<date>$2<signature>");
};
/** Random ids, numbered as they appear in a request. The session's stays. */
const numbered = (text: string) => {
	const ids = new Set(text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g) ?? []);
	ids.delete(SESSION);
	let n = 0;
	for (const id of ids) text = text.replaceAll(id, `<uuid ${++n}>`);
	return text;
};
const lines: string[] = [];
async function record(provider: string, id: string, key: string, vars: Record<string, string>, options: object, baseUrl?: string) {
	// Kiro's models are only known after a login, so one of Bedrock's goes by its name.
	const kiro = provider === "kiro" ? { ...(getBundledModel("amazon-bedrock", id as never) as object), provider: "kiro", api: "kiro-api", baseUrl: "https://q.us-east-1.amazonaws.com" } : undefined;
	const bundled = kiro ?? getBundledModel(provider as never, id as never);
	if (!bundled) throw new Error(`no model ${provider}/${id}`);
	for (const [name, value] of Object.entries(vars)) process.env[name] = value;
	const sent: unknown[] = [];
	const fetch = async (input: string | URL | Request, init?: RequestInit) => {
		const headers = [...new Headers(init?.headers)].map(([name, value]) => numbered(`${name}: ${hidden(name, value)}`)).sort();
		const body = init?.body;
		sent.push([String(input instanceof Request ? input.url : input), headers, numbered(typeof body === "string" ? body : new TextDecoder().decode(body as Uint8Array))]);
		return Response.json({ error: { type: "invalid_request_error", message: "no" } }, { status: 400 });
	};
	let end = "";
	try {
		const context = { systemPrompt: ["Be brief."], messages: [{ role: "user", content: "hi", timestamp: 1 }], tools: [TOOL] };
		const message = await streamSimple({ ...bundled, ...(baseUrl ? { baseUrl } : {}) } as never, context as never, { ...(key ? { apiKey: key } : {}), maxHttpAttempts: 1, sessionId: SESSION, fetch, ...options } as never).result();
		end = message.errorMessage ?? "ok";
	} catch (error) { end = (error as Error).message; }
	for (const name of Object.keys(vars)) delete process.env[name];
	lines.push(JSON.stringify([provider, id, key, vars, options, baseUrl ?? "", sent.length ? sent : end]));
}
for (const [provider, id, key, vars, more] of MODELS) for (const o of [...OPTIONS, ...more, ...more.map(x => ({ ...x, reasoning: "high", toolChoice: "required", stopSequences: ["END"] }))]) await record(provider, id, key, vars, o);
for (const x of OTHERS) await record(...x);
writeFileSync(process.argv[2], `${lines.join("\n")}\n`);
console.log(`${lines.length} cases, ${lines.filter(l => !JSON.parse(l)[6].push).length} without a request`);
process.exit(0);
