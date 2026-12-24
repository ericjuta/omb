// Records the heads of the requests that upstream's providers send, as a proxy on loopback receives them.
//   <omb>/scripts/offline bun --no-install oracle/wire.ts OUT      (in upstream's packages/ai)
// One line per case: its name, provider and id of the model, base URL, a header of the caller, the heads.
// The last is the key, when it is not the usual one. The session, the made-up login, dates and signatures and random ids and this machine are written as names.
// Plain HTTP with the real host names: rules that go by the host apply, and nothing leaves this machine.
import "./offline_only";
import * as net from "node:net";
import { writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { streamSimple } from "@oh-my-pi/pi-ai";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";

const SESSION = "11111111-2222-4333-8444-555555555555";
const REFUSAL = '{"error":{"type":"invalid_request_error","message":"no"}}';
let heads: string[] = [];
const proxy = net.createServer(socket => {
	let buffer = Buffer.alloc(0);
	socket.on("error", () => {});
	socket.on("data", chunk => {
		buffer = Buffer.concat([buffer, chunk]);
		const end = buffer.indexOf("\r\n\r\n");
		if (end < 0) return;
		const head = buffer.subarray(0, end).toString("latin1");
		const length = Number(/^content-length: (\d+)/im.exec(head)?.[1] ?? 0);
		if (buffer.length < end + 4 + length) return;
		buffer = Buffer.alloc(0);
		heads.push(head);
		socket.end(`HTTP/1.1 400 Bad Request\r\nContent-Type: application/json\r\nContent-Length: ${REFUSAL.length}\r\nConnection: close\r\n\r\n${REFUSAL}`);
	});
});
await new Promise<void>(r => proxy.listen(0, "127.0.0.1", () => r()));
// Upstream looks for a newer Codex in the background unless the version is given. What does not go by the proxy
// for providers ends at a closed port.
process.env.PI_AI_CODEX_CLIENT_VERSION = "0.172.0";
process.env.HTTPS_PROXY = process.env.HTTP_PROXY = "http://127.0.0.1:9";
process.env.PI_PROXY = `http://127.0.0.1:${(proxy.address() as net.AddressInfo).port}`;

const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const LOGIN = `${part({ alg: "none" })}.${part({ "https://api.openai.com/auth": { chatgpt_account_id: "acc-made-up" } })}.c2ln`;

// Logins of AWS and Google, as `wire_tests` has them.
Object.assign(process.env, { AWS_ACCESS_KEY_ID: "AKIDEXAMPLE", AWS_SECRET_ACCESS_KEY: "secret", AWS_REGION: "us-east-1", GOOGLE_CLOUD_ACCESS_TOKEN: "google-token", GOOGLE_CLOUD_PROJECT: "my-project", GOOGLE_CLOUD_LOCATION: "europe-west1" });

// Name, provider, model, base URL, header of the caller, key.
const CASES: [string, string, string, string, string[], string?][] = [
	["openai responses", "openai", "gpt-5", "http://api.openai.com/v1", []],
	["openai responses elsewhere", "openai", "gpt-5", "http://models.example/v1", []],
	["openai own agent", "openai", "gpt-5", "http://api.openai.com/v1", ["uSeR-aGeNt", "caller/1"]],
	["copilot responses", "github-copilot", "gpt-5", "http://api.githubcopilot.com", []],
	["copilot chat", "github-copilot", "gemini-2.5-pro", "http://api.githubcopilot.com", []],
	["xai", "xai", "grok-2", "http://api.x.ai/v1", []],
	["opencode zen", "opencode-zen", "gpt-5", "http://opencode.ai/inference/v1", []],
	["opencode go chat", "opencode-go", "beam-contributor", "http://opencode.ai/inference/go/v1", []],
	["stencil", "stencil", "openai/gpt-6-astra", "http://cloud.stencil.so/v1", []],
	["deepseek", "deepseek", "deepseek-flash", "http://api.deepseek.com", []],
	["groq", "groq", "deepseek-r1-distill-llama-70b", "http://api.groq.com/openai/v1", []],
	["fireworks", "fireworks", "deepseek-v4-flash", "http://api.fireworks.ai/inference/v1", []],
	["mistral", "mistral", "codestral-2508", "http://api.mistral.ai/v1", []],
	["openrouter", "openrouter", "aion-labs/aion-2.0", "http://openrouter.ai/api/v1", []],
	["azure", "azure", "codex-mini", "http://made-up.openai.azure.com/openai/v1", []],
	["codex", "openai-codex", "gpt-5.6-luna", "http://chatgpt.com/backend-api", []],
	["google", "google", "gemini-2.5-flash", "http://generativelanguage.googleapis.com/v1beta", []],
	["google own agent", "google", "gemini-2.5-flash", "http://generativelanguage.googleapis.com/v1beta", ["User-Agent", "caller/1"]],
	["google at opencode", "opencode-zen", "gemini-3-flash", "http://opencode.ai/inference/google/v1beta", []],
	["interactions", "google-ai-ultra", "gemini-3.5-flash-lite", "http://generativelanguage.googleapis.com/v1beta", []],
	["ollama", "ollama-cloud", "beam", "http://ollama.com", []],
	["bedrock", "amazon-bedrock", "anthropic.claude-3-5-haiku-20241022-v1:0", "http://bedrock-runtime.us-east-1.amazonaws.com", []],
	["bedrock own agent", "amazon-bedrock", "anthropic.claude-3-5-haiku-20241022-v1:0", "http://bedrock-runtime.us-east-1.amazonaws.com", ["User-Agent", "caller/1"]],
	["bedrock signed", "amazon-bedrock", "anthropic.claude-3-5-haiku-20241022-v1:0", "http://bedrock-runtime.us-east-1.amazonaws.com", [], ""],
	["mantle signed", "bedrock-mantle", "openai.gpt-5.4", "http://bedrock-mantle.us-east-1.api.aws/openai/v1", [], ""],
	["kiro", "kiro", "us.anthropic.claude-sonnet-4-5-20250929-v1:0", "http://q.us-east-1.amazonaws.com", [], "ksk_test"],
	["vertex", "google-vertex", "gemini-3-flash-preview", "http://europe-west1-aiplatform.googleapis.com", [], "<authenticated>"],
	["vertex claude", "google-vertex", "claude-opus-4-6@default", "http://europe-west1-aiplatform.googleapis.com/v1/projects/my-project/locations/europe-west1/publishers/anthropic/models/claude-opus-4-6@default:streamRawPredict", [], "<authenticated>"],
	["anthropic elsewhere", "zai", "glm-5", "http://api.z.ai/api/anthropic", []],
	["copilot claude", "github-copilot", "claude-sonnet-4.5", "http://api.githubcopilot.com", []],
	["devin", "devin", "swe-1-6", "http://server.codeium.com", []],
	["gitlab agent", "gitlab-duo-agent", "claude_sonnet_4_6_vertex", "http://gitlab.example", []],
	["gateway", "zai", "glm-4.6", "http://gateway.example", []],
];

function named(head: string): string[] {
	let text = head.replaceAll(LOGIN, "<login>").replaceAll(SESSION, "<session>").replaceAll(hostname(), "<host>")
		.replace(/^(x-amz-date: )\S+/im, "$1<date>").replace(/(Credential=AKIDEXAMPLE\/)\d{8}/, "$1<date>").replace(/Signature=[0-9a-f]+/, "Signature=<signature>");
	const ids = new Set(text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g) ?? []);
	let n = 0;
	for (const id of ids) text = text.replaceAll(id, `<uuid ${++n}>`);
	return text.split("\r\n");
}

const lines: string[] = [];
for (const [name, provider, id, baseUrl, header, key] of CASES) {
	heads = [];
	// Kiro's models are only known after a login, so one of Bedrock's goes by its name.
	const bundled = provider === "kiro" ? { ...(getBundledModel("amazon-bedrock", id as never) as object), provider, api: "kiro-api" } : getBundledModel(provider as never, id as never);
	if (!bundled) { console.log(`-- no model ${provider}/${id}`); continue; }
	// omp's own gateway is a way to reach any model.
	const model = { ...bundled, baseUrl, ...(name === "gateway" ? { transport: "pi-native" } : {}) } as never;
	let end = "";
	try {
		const message = await streamSimple(model, { messages: [{ role: "user", content: "hi", timestamp: 1 }] }, {
			...(key === "" ? {} : { apiKey: key ?? (provider === "openai-codex" ? LOGIN : "test-key") }), maxHttpAttempts: 1, sessionId: SESSION, preferWebsockets: false, signal: AbortSignal.timeout(20000),
			...(header.length ? { headers: { [header[0]]: header[1] } } : {}),
		} as never).result();
		end = message.errorMessage ?? "ok";
	} catch (error) { end = String(error); }
	console.log(`${name}: ${(bundled as any).api} ${heads.length} ${end.split("\n")[0].slice(0, 150)}`);
	lines.push(JSON.stringify([name, provider, id, baseUrl, header, heads.map(named), ...(key === undefined ? [] : [key])]));
}
writeFileSync(process.argv[2], `${lines.join("\n")}\n`);
process.exit(0);
