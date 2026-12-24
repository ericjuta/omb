// Records how omp finds out whether and how a model thinks (`thinking-probe.ts`).
//   <omb>/scripts/offline bun --no-install oracle/thinking.ts OUT RANDOM      (in upstream's packages/ai)
// The first line has the bodies of all requests and the server's replies, each other line one case:
//   [spec, rules, turns, results], a rule [texts, status, reply]: a request whose body has all the texts (none of
//   those after a "!") gets this answer; otherwise the plain reply. A turn [options, minutes that passed before it].
//   A result: [bodies of the tests, sorted, bodies of the other requests, end, what is stored].
// Bodies are numbers of the first line.
import "./offline_only";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { streamSimple } from "@oh-my-pi/pi-ai";
import { buildModel } from "@oh-my-pi/pi-catalog/build";

type Rule = [string[], number, string];
type Turn = [Record<string, unknown>, number];
const PROBE = "17 times 23";
const sse = (events: object[], named = false) => events.map(e => `${named ? `event: ${(e as { type: string }).type}\n` : ""}data: ${JSON.stringify(e)}\n\n`).join("");
const chat = (tokens: number, thought = "") => `${sse([
	...(thought ? [{ id: "p", choices: [{ index: 0, delta: { reasoning_content: thought } }] }] : []),
	{ id: "p", choices: [{ index: 0, delta: { content: "391" } }] },
	{ id: "p", choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3, completion_tokens_details: { reasoning_tokens: tokens } } },
])}data: [DONE]\n\n`;
const claude = (thought: string) => sse([
	{ type: "message_start", message: { id: "p", type: "message", role: "assistant", content: [], usage: { input_tokens: 10, output_tokens: 0 } } },
	...(thought ? [{ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }, { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: thought } }, { type: "content_block_stop", index: 0 }] : []),
	{ type: "content_block_start", index: thought ? 1 : 0, content_block: { type: "text", text: "" } },
	{ type: "content_block_delta", index: thought ? 1 : 0, delta: { type: "text_delta", text: "391" } },
	{ type: "content_block_stop", index: thought ? 1 : 0 },
	{ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 3 } },
	{ type: "message_stop" },
], true);
const gemini = (tokens: number) => sse([{ candidates: [{ content: { parts: [{ text: "391" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3, totalTokenCount: 13 + tokens, ...(tokens ? { thoughtsTokenCount: tokens } : {}) } }]);
const responses = (tokens: number) => {
	const item = { type: "message", id: "msg_1", role: "assistant", status: "completed", content: [{ type: "output_text", text: "391", annotations: [] }] };
	return sse([
		{ type: "response.created", response: { id: "resp_1", status: "in_progress" } },
		{ type: "response.output_item.added", output_index: 0, item: { ...item, status: "in_progress", content: [] } },
		{ type: "response.content_part.added", item_id: "msg_1", output_index: 0, content_index: 0, part: { type: "output_text", text: "", annotations: [] } },
		{ type: "response.output_text.delta", item_id: "msg_1", output_index: 0, content_index: 0, delta: "391" },
		{ type: "response.output_item.done", output_index: 0, item },
		{ type: "response.completed", response: { id: "resp_1", status: "completed", output: [item], usage: { input_tokens: 10, output_tokens: 3, total_tokens: 13, output_tokens_details: { reasoning_tokens: tokens } } } },
	], true);
};
const REPLIES: Record<string, string> = {
	chat: chat(0), "chat thinks": chat(8), "chat shows": chat(0, "hm"), claude: claude(""), "claude thinks": claude("hm"), gemini: gemini(0), "gemini thinks": gemini(8),
	responses: responses(0), "responses thinks": responses(8), error: JSON.stringify({ error: { message: "reasoning effort not supported; allowed levels: low, high, max", type: "invalid_request_error" } }),
};
const FAMILY: Record<string, string> = { "openai-completions": "chat", "openai-responses": "responses", "azure-openai-responses": "responses", openrouter: "responses", "anthropic-messages": "claude", "google-generative-ai": "gemini", "google-vertex": "gemini" };
const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const unknown = (api: string, more: object = {}) => ({ id: "unlisted-reasoner", name: "Unlisted reasoner", provider: "thinking-probe-test", api, baseUrl: "https://thinking-probe.example/v1", input: ["text"], contextWindow: 128000, maxTokens: 65536, cost: COST, ...more });
const deepseek = (more: object = {}) => ({ id: "deepseek-ai/DeepSeek-V4.1-Flash", name: "DeepSeek V4.1 Flash", provider: "hosted-deepseek", api: "openai-completions", baseUrl: "https://hosted-app.example/v1", reasoning: true, input: ["text"], contextWindow: 128000, maxTokens: 65536, cost: COST, ...more });

const bodies: string[] = [];
const numbers = new Map<string, number>();
const numberOf = (body: string) => {
	const known = numbers.get(body);
	if (known !== undefined) return known;
	numbers.set(body, bodies.length);
	return bodies.push(body) - 1;
};
const applies = (texts: string[], body: string) => texts.every(t => (t.startsWith("!") ? !body.includes(t.slice(1)) : body.includes(t)));
function sql<T>(path: string, run: (db: Database) => T): T {
	const db = new Database(path);
	try { return run(db); } finally { db.close(); }
}
const stored = (path: string) => (existsSync(path) ? sql(path, db => (db.query("SELECT capability FROM thinking_capability").get() as { capability: string } | null)?.capability ?? "") : "").replace(/"checkedAt":[0-9.]+/g, `"checkedAt":0`);

const lines: string[] = [];
let tests = 0;
async function record(spec: { api: string }, rules: Rule[], turns: Turn[]) {
	const dir = mkdtempSync(join(tmpdir(), "probe-"));
	const path = join(dir, "models.db");
	const model = buildModel(spec as never);
	const plain = FAMILY[spec.api];
	const results: unknown[] = [];
	for (const [options, minutes] of turns) {
		if (minutes && existsSync(path)) sql(path, db => {
			const row = db.query("SELECT capability FROM thinking_capability").get() as { capability: string } | null;
			if (row) db.run("UPDATE thinking_capability SET capability = ?", [row.capability.replace(/"checkedAt":([0-9]+)/g, (_, at) => `"checkedAt":${Number(at) - minutes * 60_000}`)]);
		});
		const probes: string[] = [];
		const sent: string[] = [];
		const fetch = async (_input: unknown, init?: RequestInit) => {
			const body = typeof init?.body === "string" ? init.body : new TextDecoder().decode(init?.body as Uint8Array);
			(body.includes(PROBE) ? probes : sent).push(body);
			const [, status, reply] = rules.find(([texts]) => applies(texts, body)) ?? [[], 200, plain];
			return new Response(REPLIES[reply], { status, headers: { "content-type": status === 200 ? "text/event-stream" : "application/json" } });
		};
		let end = "";
		try {
			const context = { messages: [{ role: "user", content: "the real task", timestamp: 1 }] };
			const message = await streamSimple(model as never, context as never, { apiKey: "test", maxHttpAttempts: 1, sessionId: "11111111-2222-4333-8444-555555555555", fetch, thinkingCapabilityDbPath: path, ...options } as never).result();
			end = message.errorMessage ? `!${message.errorMessage}` : "391";
		} catch (error) { end = `!${(error as Error).message}`; }
		tests += probes.length;
		// The tests of omb keep no copy of a refused request.
		results.push([probes.sort().map(numberOf), sent.map(numberOf), end.replace(/\nraw-http-request=.*/, ""), stored(path)]);
	}
	rmSync(dir, { recursive: true, force: true });
	lines.push(JSON.stringify([spec, rules, turns, results]));
}

const OFF = { disableReasoning: true };
const twice = (o: Record<string, unknown>): Turn[] => [[o, 0], [o, 0]];
const no = (...texts: string[]): Rule => [[PROBE, ...texts], 400, "error"];
const late = (...texts: string[]): Rule => [[PROBE, ...texts], 429, "error"];
const thinks = (...texts: string[]): Rule => [[PROBE, ...texts], 200, "chat thinks"];
const TEMPLATE_OFF = `"chat_template_kwargs":{"thinking":false`;
const EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"];
const effort = (e: string) => `"reasoning_effort":"${e}"`;

// The cases of `test/thinking-probe.test.ts`.
await record(deepseek(), [thinks(`!${TEMPLATE_OFF}`)], [...twice(OFF), [{ reasoning: "high" }, 0], [{ forceReasoningOff: true }, 0]]);
await record(deepseek(), [thinks(`!${TEMPLATE_OFF}`, `!${effort("none")}`)], twice(OFF));
await record(deepseek(), [thinks()], twice(OFF));
await record(deepseek(), [late(effort("none")), thinks(`!${TEMPLATE_OFF}`)], [...twice(OFF), [OFF, 31]]);
await record(deepseek({ providerType: "sglang" }), [thinks()], twice(OFF));
await record(deepseek({ compat: { reasoningDisableMode: "none-effort" } }), [thinks()], twice(OFF));
await record(deepseek(), [thinks()], twice({ forceReasoningOff: true }));
await record(unknown("openai-completions"), ["minimal", "medium", "xhigh"].map(e => [[effort(e)], 400, "error"] as Rule), [[{ reasoning: "xhigh" }, 0], [{ reasoning: "max" }, 0]]);
await record(unknown("anthropic-messages"), [[[`"adaptive"`], 400, "error"]], [[{ reasoning: "high", maxTokens: 256 }, 0], [{ reasoning: "low" }, 0]]);
await record(unknown("google-generative-ai"), [[["thinkingLevel"], 400, "error"]], twice({ reasoning: "medium" }));
await record(unknown("openai-completions"), [late()], twice({ reasoning: "high" }));
await record(unknown("openai-completions"), ["reasoning", "thinking", "chat_template"].map(t => [[`${t}`], 500, "error"] as Rule), twice({ reasoning: "high" }));
await record(unknown("openai-completions"), ["reasoning", "thinking", "chat_template"].map(t => [[PROBE, t], 503, "error"] as Rule), twice({ reasoning: "high" }));
await record(unknown("openai-completions"), [[[PROBE], 503, "error"]], twice({ reasoning: "high" }));
await record(unknown("openai-completions"), [no("reasoning_effort", "!kwargs"), late(`"thinking":true`, "minimal"), no("thinking")], twice({ reasoning: "max" }));
await record(unknown("openai-completions"), [[[PROBE, effort("medium")], 502, "error"]], [...twice({ reasoning: "low" }), [{ reasoning: "medium" }, 31]]);
await record(unknown("openai-completions"), [no("reasoning_effort"), late(`"effort":"medium"`), no(`"effort":"`, `!"effort":"high"`), no("thinking")], [...twice({ reasoning: "max" }), [{ reasoning: "max" }, 31]]);
// No effort, both at once, an unknown model that is turned off, and what is never tested.
for (const api of Object.keys(FAMILY)) for (const o of [{}, OFF, { reasoning: "high" }, { reasoning: "low", disableReasoning: true }, { forceReasoningOff: true, reasoning: "high" }]) await record(unknown(api), [], [[o, 0]]);

let seed = 20261224;
const roll = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
const pick = <T,>(all: readonly T[]) => all[roll(all.length)];
const TEXTS: Record<string, string[]> = {
	chat: [...EFFORTS.map(effort), effort("none"), ...EFFORTS.map(e => `"effort":"${e}"`), "enable_thinking", "chat_template_kwargs", `"thinking":{`, `"thinking":true`, `"thinking":false`, `"enabled":false`, "reasoning", "!reasoning", "!thinking"],
	claude: [`"adaptive"`, "budget_tokens", `"thinking"`, `!"thinking"`, ...EFFORTS.map(e => `"effort":"${e}"`), `"budget_tokens":1024`],
	gemini: ["thinkingLevel", "thinkingBudget", "thinkingConfig", "!thinkingConfig", "LOW", "HIGH", "MEDIUM", "MINIMAL", `"thinkingBudget":8192`],
	responses: [...EFFORTS.map(e => `"effort":"${e}"`), `"reasoning"`, `!"reasoning"`, `"summary"`],
};
const IDS = ["unlisted-reasoner", "qwen4-mystery", "glm-9-mystery", "kimi-k9", "gpt-9-mystery", "claude-mystery-9", "gemini-9-mystery", "vendor/deepseek-v9", "minimax-m9", "gpt-oss-9b"];
for (let i = 0; i < Number(process.argv[3] ?? 0); i++) {
	const known = roll(3) === 0;
	const spec = known ? deepseek(pick([{}, {}, { reasoning: undefined }, { id: "zai-org/GLM-5.2", name: "GLM" }, { id: "Qwen/Qwen3.8-27B", name: "Qwen" }, { id: "openai/gpt-oss-120b", name: "OSS" }, { compat: { thinkingFormat: pick(["openrouter", "zai", "qwen", "chat-template"]) } }])) : unknown(pick([...Object.keys(FAMILY), "openai-completions", "openai-completions", "anthropic-messages"]), { id: pick(IDS), ...(roll(3) ? {} : { reasoning: true }) });
	const family = FAMILY[spec.api];
	const rules: Rule[] = [];
	for (let n = roll(6); n > 0; n--) {
		const texts = [pick(TEXTS[family]), ...(roll(3) ? [] : [pick(TEXTS[family])])];
		const [status, reply] = pick([[400, "error"], [400, "error"], [400, "error"], [422, "error"], [429, "error"], [500, "error"], [501, "error"], [503, "error"], [200, `${family} thinks`], [200, family], [200, family === "chat" ? "chat shows" : family]] as [number, string][]);
		rules.push([[...(status === 400 && roll(4) === 0 ? [] : [PROBE]), ...texts], status, reply]);
	}
	const turns: Turn[] = [];
	for (let n = 2 + roll(2); n > 0; n--) turns.push([pick([{ reasoning: pick(EFFORTS) }, { reasoning: pick(EFFORTS) }, OFF, {}, { forceReasoningOff: true }, { reasoning: pick(EFFORTS), maxTokens: pick([256, 5000, 100000]) }]), pick([0, 0, 31, 60 * 24 * 31])]);
	await record(spec as never, rules, turns);
}
writeFileSync(process.argv[2], `${JSON.stringify([bodies, REPLIES])}\n${lines.join("\n")}\n`);
console.log(`${lines.length} cases, ${bodies.length} bodies, ${tests} tests`);
process.exit(0);
