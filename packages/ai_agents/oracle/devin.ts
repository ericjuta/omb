/**
 * Records turns of upstream's `streamDevin` for `devin/turns_tests.blood`. The answers come from a `fetch` that
 * plays a script; nothing is sent.
 *
 *   <omb>/scripts/offline .. bun packages/ai/oracle/devin.ts <file>
 */
import { NOW, resetIds, stable } from "./common";
import { writeFileSync } from "node:fs";
import { streamDevin } from "@oh-my-pi/pi-ai/providers/devin";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import * as proto from "@oh-my-pi/pi-catalog/discovery/devin-proto";
import { create, toBinary } from "@oh-my-pi/pi-catalog/discovery/protobuf";

type Json = Record<string, any>;
interface Reply { status?: number; statusText?: string; headers?: Record<string, string>; body: Uint8Array[] }
interface Scenario { name: string; model?: Json; context?: Json; options?: Json; auth?: Reply; assign?: Reply; chat: Reply }

const p: Record<string, any> = proto;
const make = (name: string, value: Json = {}): any => create(p[`${name}Schema`], value);
const bytes = (name: string, value: Json = {}): Uint8Array => toBinary(p[`${name}Schema`], make(name, value));
const utf8 = (text: string) => new TextEncoder().encode(text);
function frame(data: Uint8Array, flags = 0): Uint8Array {
	const out = Buffer.alloc(5 + data.length);
	out[0] = flags;
	out.writeUInt32BE(data.length, 1);
	out.set(data, 5);
	return new Uint8Array(out);
}
const say = (value: Json) => frame(bytes("GetChatMessageResponse", value));
const packed = (value: Json) => frame(Bun.gzipSync(bytes("GetChatMessageResponse", value) as never), 1);
const trailer = (value: unknown) => frame(utf8(typeof value === "string" ? value : JSON.stringify(value)), 2);
const piece = (id: string, name: string, argumentsJson: string) => make("ChatToolCall", { id, name, argumentsJson });
const usage = (input: bigint, output: bigint, read = 0n, write = 0n) => make("ModelUsageStats", { inputTokens: input, outputTokens: output, cacheReadTokens: read, cacheWriteTokens: write });
const refused = (code: string, message: string, details?: unknown) => ({ body: [trailer({ error: { code, message, ...(details === undefined ? {} : { details }) } })] });

const user = (content: unknown = "Hello") => ({ role: "user", content, timestamp: NOW });
const tool = (name: string, properties: Json = { path: { type: "string" } }, more: Json = {}) => ({ name, description: `The ${name} tool`, parameters: { type: "object", properties, required: Object.keys(properties) }, ...more });
const TOOLS = [tool("read"), tool("lookup", { query: { type: ["string", "null"] }, n: { type: "number", default: 3 } }, { strict: true })];
const usageNone = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistant = (content: Json[], more: Json = {}) => ({ role: "assistant", content, api: "devin-agent", provider: "devin", model: "swe-1-6", usage: usageNone, stopReason: "stop", timestamp: NOW, ...more });
const call = (id: string, name: string, args: Json) => ({ type: "toolCall", id, name, arguments: args });
const result = (toolCallId: string, toolName: string, content: Json[], isError = false) => ({ role: "toolResult", toolCallId, toolName, content, isError, timestamp: NOW });
const HISTORY = [
	user([{ type: "text", text: "Look" }, { type: "image", data: "aGk=", mimeType: "image/png" }, { type: "text", text: " here" }]),
	assistant([{ type: "thinking", thinking: "Hm", thinkingSignature: '{"signature":"s1","type":"gemini","modelUid":"m1"}' }, { type: "text", text: "A" }, call("c1", "read", { path: "a" })], { responseId: "native-id" }),
	result("c1", "read", [{ type: "text", text: "one" }, { type: "image", data: "aGk=", mimeType: "image/png" }]),
	assistant([{ type: "thinking", thinking: "", thinkingSignature: "bare" }]),
	assistant([{ type: "thinking", thinking: "foreign", thinkingSignature: "x" }, { type: "text", text: "B" }, call(`call_${"a".repeat(80)}|fc_1`, "read", { path: "b" })], { api: "openai-responses", provider: "openai", model: "gpt-5.5" }),
	result(`call_${"a".repeat(80)}|fc_1`, "read", [{ type: "text", text: "bad" }], true),
	{ role: "developer", content: "note", timestamp: NOW },
	user("Last"),
];
const HELLO: Reply = { body: [say({ messageId: "m-1", deltaText: "Hel" }), say({ deltaText: "lo", usage: usage(100n, 20n, 30n, 4n) }), say({ stopReason: p.StopReason.STOP_PATTERN }), trailer({})] };
/** Written `@LARGE@` in the recording. */
const LARGE = "x".repeat(600 * 1024);
const refuse = (body: string, more: Partial<Reply> = {}): Reply => ({ status: 400, statusText: "Bad Request", headers: { "content-type": "application/json" }, body: [utf8(body)], ...more });
const ROUTER = { id: "adaptive", compat: { modelRouter: true } };
const assigned = (value: Json): Reply => ({ body: [bytes("AssignModelResponse", { assignment: make("ModelAssignment", value) })] });

const scenarios: Scenario[] = [
	{ name: "text", chat: HELLO },
	{ name: "history and tools", context: { systemPrompt: ["One", "Two"], messages: HISTORY, tools: TOOLS }, chat: HELLO },
	{ name: "options", options: { maxTokens: 123, temperature: 0, topP: 0.5, stopSequences: ["a"], headers: { "X-Own": "1", "User-Agent": "mine" }, conversationId: undefined, sessionId: "session" }, model: { compat: { temperatureFloor: 0.01, supportsParallelToolCalls: true } }, chat: HELLO },
	{ name: "own server", auth: { body: [bytes("GetUserJwtResponse", { userJwt: "jwt", customApiServerUrl: " https://own.test/ " })] }, chat: HELLO },
	{ name: "packed answers", auth: { body: [Bun.gzipSync(bytes("GetUserJwtResponse", { userJwt: "jwt" }) as never)] }, chat: { body: [packed({ deltaText: "Hi" }), frame(Bun.gzipSync(utf8("{}") as never), 3)] } },
	{ name: "thinking", chat: { body: [say({ deltaThinking: "Hm" }), say({ deltaThinking: ", ok", deltaSignature: "si" }), say({ deltaSignature: "g", deltaSignatureType: "anthropic" }), say({ deltaText: "Yes" })] } },
	{ name: "a signature alone", chat: { body: [say({ deltaText: "Yes" }), say({ deltaSignature: "sig", deltaSignatureType: "gemini" })] } },
	{ name: "calls", chat: { body: [say({ deltaText: "Let me" }), say({ deltaToolCalls: [piece("c1", "read", '{"path"')] }), say({ deltaToolCalls: [piece("", "", ':"a"}'), piece("c2", "lookup", "")] }), say({ deltaToolCalls: [piece("c2", "", '{"query":"b"}'), piece("c2", "", '{"query":"b"}')] }), say({ stopReason: p.StopReason.FUNCTION_CALL })] } },
	{ name: "a call as snapshots", chat: { body: [say({ deltaToolCalls: [piece("c1", "read", '{"pa')] }), say({ deltaToolCalls: [piece("c1", "read", '{"path":"abc"}')] })] } },
	{ name: "a cut call", chat: { body: [say({ deltaToolCalls: [piece("c1", "read", '{"path":"a')] })] } },
	{ name: "a piece without a call", chat: { body: [say({ deltaToolCalls: [piece("", "x", "{}")] }), say({ deltaText: "a" })] } },
	{ name: "longest answer", chat: { body: [say({ deltaText: "a", stopReason: p.StopReason.MAX_TOKENS })] } },
	{ name: "credits", model: { cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } }, chat: { body: [say({ deltaText: "a", usage: usage(1000n, 200n, 50n, 5n), creditCost: 3, committedCreditCost: 2, committedAcuCost: 0.25, actualModelUid: "other" })] } },
	{ name: "frames in pieces", chat: { body: (() => { const all = Buffer.concat([say({ deltaText: "Hel" }), say({ deltaText: "lo" }), trailer("")]); return [0, 3, 9, 14, 21].map((from, i, a) => new Uint8Array(all.subarray(from, a[i + 1]))); })() } },
	{ name: "a router", model: ROUTER, assign: assigned({ assignmentJwt: "a-jwt", modelUid: "MODEL_GOOGLE_GEMINI_X" }), context: { messages: HISTORY, tools: TOOLS }, chat: HELLO },
	{ name: "a router without a model", model: ROUTER, assign: assigned({ modelUid: "x" }), chat: HELLO },
	{ name: "a router that fails", model: ROUTER, assign: refuse('{"message":"nope"}', { status: 503, statusText: "" }), chat: HELLO },
	{ name: "the fast lane", model: { priorityLane: { id: "swe-1-6-fast", routes: { "swe-1-6": "swe-1-6-fast" }, cost: { input: 10, output: 20, cacheRead: 1, cacheWrite: 2 } } }, options: { serviceTier: "priority" }, chat: HELLO },
	{ name: "no token", auth: { body: [bytes("GetUserJwtResponse")] }, chat: HELLO },
	{ name: "auth refused", auth: refuse('{"error":{"message":"who are\\r\\nyou"}}', { status: 401, statusText: "Unauthorized" }), chat: HELLO },
	{ name: "a proxy's page", chat: refuse("<html>no</html>", { status: 502, headers: { "content-type": "text/html" } }) },
	{ name: "a page without a type", chat: refuse("<!DOCTYPE html><p>", { status: 502, headers: {} }) },
	{ name: "error as text", chat: refuse('{"error":"plain"}') },
	{ name: "error with escapes", chat: refuse('{"error":{"message":"a\\u001b[1mb"}}') },
	{ name: "error of bytes", chat: refuse("", { body: [new Uint8Array([0xff, 0xfe, 1])] }) },
	{ name: "a long error", chat: refuse(`${"a".repeat(4095)}\u{1f600}b`) },
	{ name: "refused in the trailer", chat: refused("invalid_argument", "an internal error occurred") },
	{ name: "refused with a large history", context: { messages: [user(LARGE), user("Last")] }, chat: refused("invalid_argument", "an internal error occurred") },
	{ name: "refused with a large prompt", context: { messages: [user("a"), user(LARGE)] }, chat: refused("invalid_argument", "an internal error occurred") },
	{ name: "refused with a large prompt and context", context: { messages: [user("a"), user(LARGE), { role: "developer", content: "note", timestamp: NOW }] }, chat: refused("invalid_argument", "an internal error occurred") },
	{ name: "refused after output", context: { messages: [user(LARGE), user("Last")] }, chat: { body: [say({ deltaText: "a" }), ...refused("invalid_argument", "an internal error occurred").body] } },
	{ name: "refused with details", chat: refused("internal", "no", [{ type: "t", debug: { a: 1 } }, { type: "u", value: "vv" }, null, { value: "w" }, { debug: "z" }]) },
	{ name: "refused with long details", chat: refused("internal", "no", [{ type: "t", debug: "d".repeat(3000) }, { type: "u" }]) },
	{ name: "refused: a model's own limit", chat: refused("resource_exhausted", "You have hit your rate limit for this model. Try again in 10 minutes") },
	{ name: "a trailer that is no error", chat: { body: [say({ deltaText: "a" }), trailer("nonsense"), trailer({ error: "text" }), trailer({ error: { code: 5 } })] } },
	{ name: "a frame that is too long", chat: { body: [new Uint8Array([0, 0xff, 0xff, 0xff, 0xff, 1])] } },
	{ name: "a frame that is cut", chat: { body: [say({ deltaText: "a" }), say({ deltaText: "b" }).subarray(0, 6)] } },
];

async function record(s: Scenario): Promise<Json> {
	resetIds();
	const model = JSON.parse(JSON.stringify(buildModel({ id: "swe-1-6", name: "Test", api: "devin-agent", provider: "devin", baseUrl: "https://devin.test/", input: ["text", "image"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, maxTokens: 8192, contextWindow: 200000, reasoning: true, ...s.model } as never)));
	const context = s.context ?? { systemPrompt: ["Be brief."], messages: [user()] };
	const options = { apiKey: "test-key", conversationId: "conversation", ...s.options };
	const requests: Json[] = [];
	const replies: Json[] = [];
	const play = async (url: string | URL | Request, init?: Json): Promise<Response> => {
		const path = String(url);
		const reply = path.endsWith("GetUserJwt") ? (s.auth ?? { body: [bytes("GetUserJwtResponse", { userJwt: "jwt" })] }) : path.endsWith("AssignModel") ? s.assign! : s.chat;
		let body = Buffer.from(init!.body);
		// A name that comes twice, in different letters, counts once here.
		const headers = [...new Map(Object.entries(init!.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v] as const))].map(([k, v]) => [k, v]);
		if (path.endsWith("GetChatMessage")) {
			const payload = body.subarray(5);
			body = Buffer.concat([body.subarray(0, 1), body[0] & 1 ? Buffer.from(Bun.gunzipSync(payload as never)) : payload]);
		}
		requests.push({ url: path, headers: headers.sort((a, b) => (a[0] < b[0] ? -1 : 1)), body: body.length > 100_000 ? Bun.SHA256.hash(body, "hex") : body.toString("hex") });
		replies.push({ status: reply.status ?? 200, statusText: reply.statusText ?? "", headers: reply.headers ?? {}, body: reply.body.map(part => Buffer.from(part).toString("hex")) });
		return new Response(new ReadableStream({ start(c) { for (const part of reply.body) c.enqueue(part); c.close(); } }), { status: reply.status ?? 200, statusText: reply.statusText ?? "", headers: reply.headers });
	};
	const events: unknown[] = [];
	const stream = streamDevin(model as never, structuredClone(context) as never, { ...options, fetch: play } as never);
	for await (const event of stream) {
		const { partial: _p, message: _m, error: _e, ...rest } = event as Json;
		events.push(stable(rest));
	}
	return { name: s.name, model, context, options, replies, expected: { requests, events, message: stable(await stream.result()) } };
}

const lines: string[] = [];
for (const s of scenarios) lines.push(JSON.stringify(await record(s)).replaceAll(LARGE, "@LARGE@"));
writeFileSync(process.argv[2], `${lines.join("\n")}\n`);
console.log(`${lines.length} scenarios`);
process.exit(0);
