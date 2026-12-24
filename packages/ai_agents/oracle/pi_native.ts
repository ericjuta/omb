/**
 * Records turns of upstream's `streamPiNative` for `pi_native/client_tests.blood`. The answers come from a `fetch`
 * that plays a script; nothing is sent. The first line holds the option keys that a gateway takes.
 *
 *   <omb>/scripts/offline .. bun packages/ai/oracle/pi_native.ts <file>
 */
import { NOW, stable } from "./common";
import { writeFileSync } from "node:fs";
import { WIRE_OPTION_KEYS } from "@oh-my-pi/pi-ai/auth-gateway/caller-options";
import { streamPiNative } from "@oh-my-pi/pi-ai/providers/pi-native-client";
import { buildModel } from "@oh-my-pi/pi-catalog/build";

// The limits on silence need a clock that goes on.
Date.now = () => Math.trunc(performance.timeOrigin + performance.now());

type Json = Record<string, any>;
interface Scenario {
	name: string;
	model?: Json;
	options?: Json;
	status?: number;
	statusText?: string;
	headers?: Record<string, string>;
	/** Parts of the body; `null` at the end leaves it open. */
	body?: (string | null)[];
	/** The headers never come. */
	silent?: boolean;
}

const usage = { input: 4, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 6, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const message = (content: Json[] = [], more: Json = {}) => ({ role: "assistant", content, api: "anthropic-messages", provider: "anthropic", model: "claude-sonnet-4-5", usage, stopReason: "stop", timestamp: 0, ...more });
const sse = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
const START = sse({ type: "start", partial: message() });
const hi = message([{ type: "text", text: "hi" }]);
const DELTA = [sse({ type: "text_start", contentIndex: 0, partial: message([{ type: "text", text: "" }]) }), sse({ type: "text_delta", contentIndex: 0, delta: "hi", partial: hi }), sse({ type: "text_end", contentIndex: 0, content: "hi", partial: hi })];
const DONE = sse({ type: "done", reason: "stop", message: hi });
const FAST = { streamFirstEventTimeoutMs: 40, streamIdleTimeoutMs: 40 };
const refused = (status: number, body: string, statusText = "") => ({ status, statusText, body: [body] });

const scenarios: Scenario[] = [
	{ name: "text", body: [START, ...DELTA, DONE, "data: [DONE]\n\n"] },
	{ name: "cut anywhere", body: [`${START}${DELTA.join("")}${DONE}`.slice(0, 77), `${START}${DELTA.join("")}${DONE}`.slice(77, 1000), `${START}${DELTA.join("")}${DONE}`.slice(1000)] },
	{ name: "events after the end", body: [START, DONE, ...DELTA] },
	{ name: "comments and empty data", body: [": ping\n\n", "data:\n\n", START, DONE] },
	{ name: "an error with a message", body: [START, sse({ type: "error", reason: "error", error: message([], { stopReason: "error", errorMessage: "bad" }) })] },
	{ name: "an error without a message", body: [START, sse({ type: "error", reason: "error", errorMessage: "upstream connection reset" })] },
	{ name: "an error without anything", body: [START, sse({ type: "error", reason: "error" })] },
	{ name: "no end", body: [START] },
	{ name: "nothing", body: [""] },
	{ name: "an event that is cut", body: [START, sse({ type: "text_start", contentIndex: 0 }).slice(0, 20)] },
	{ name: "no JSON", body: [START, "data: 429 Too Many Requests\n\n"] },
	{ name: "silent", body: [START, null], options: FAST },
	{ name: "silent after an event", body: [START, ...DELTA, null], options: FAST },
	{ name: "no headers", silent: true, options: FAST },
	{ name: "refused", ...refused(401, '{"error":{"type":"authentication_error","message":"no credential"}}') },
	{ name: "refused without a message", ...refused(400, '{"error":{}}') },
	{ name: "refused with an error as text", ...refused(400, '{"error":"no"}') },
	{ name: "refused with text", ...refused(502, "bad gateway", "Bad Gateway") },
	{ name: "refused with a JSON text", ...refused(502, '"bad"') },
	{ name: "refused with nothing", ...refused(503, "", "Service Unavailable") },
	{ name: "slashes and options", model: { baseUrl: "http://gateway.test:4000///" }, options: { temperature: 0.7, maxTokens: 1024, sessionId: "s", cwd: "/repo" }, body: [DONE] },
	{ name: "no output limit", model: { omitMaxOutputTokens: true }, options: { maxTokens: 1024 }, body: [DONE] },
	{ name: "the model's own headers", model: { headers: { Authorization: "Bearer model-wins", "x-omp-slot": "one", Accept: "x/y" } }, body: [DONE] },
	{ name: "an empty header", model: { headers: { authorization: "" } }, body: [DONE] },
	{ name: "no key", options: { apiKey: undefined }, body: [DONE] },
	{ name: "no address", model: { baseUrl: "" }, body: [DONE] },
];

async function record(s: Scenario): Promise<Json> {
	const model = JSON.parse(JSON.stringify(buildModel({ id: "claude-sonnet-4-5", name: "Test", api: "anthropic-messages", provider: "anthropic", baseUrl: "http://gateway.test:4000", input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, maxTokens: 64000, contextWindow: 200000, reasoning: true, transport: "pi-native", ...s.model } as never)));
	const context = { systemPrompt: ["you are helpful"], messages: [{ role: "user", content: "hi \u{1f600}", timestamp: NOW }] };
	const options = JSON.parse(JSON.stringify({ apiKey: "test-key", ...s.options }));
	const requests: Json[] = [];
	const play = async (url: string | URL | Request, init?: Json): Promise<Response> => {
		// Who runs the recorder is nobody's business.
		const headers = [...new Headers(init!.headers).entries()].filter(([name]) => name !== "x-omp-install-id" && name !== "x-omp-hostname").sort((a, b) => (a[0] < b[0] ? -1 : 1));
		requests.push({ url: String(url), headers, body: JSON.parse(init!.body) });
		if (s.silent) return new Promise((_, reject) => init!.signal.addEventListener("abort", () => reject(init!.signal.reason), { once: true }));
		const body = new ReadableStream({
			start(c) {
				for (const part of s.body!) if (part !== null) c.enqueue(new TextEncoder().encode(part));
				if (s.body!.at(-1) !== null) c.close();
			},
		});
		return new Response(body, { status: s.status ?? 200, statusText: s.statusText ?? "", headers: s.headers });
	};
	const events: unknown[] = [];
	const stream = streamPiNative(model as never, structuredClone(context) as never, { ...options, fetch: play } as never);
	let result: Json;
	try {
		for await (const event of stream) {
			const { partial: _p, message: _m, error: _e, ...rest } = event as Json;
			events.push(stable(rest));
		}
		result = { message: stable(await stream.result()) };
	} catch (e) {
		const error = e as Json;
		result = { failure: { name: error.name, message: error.message, ...(error.status === undefined ? {} : { status: error.status }) } };
	}
	return { name: s.name, model, context, options, status: s.status ?? 200, statusText: s.statusText ?? "", silent: s.silent === true, body: s.body ?? [], expected: { requests, events, ...result } };
}

const lines = [JSON.stringify([...WIRE_OPTION_KEYS].sort())];
for (const s of scenarios) lines.push(JSON.stringify(await record(s)));
writeFileSync(process.argv[2], `${lines.join("\n")}\n`);
console.log(`${lines.length - 1} scenarios`);
process.exit(0);
