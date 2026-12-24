/**
 * Records what upstream makes of the answers of OpenAI's own compaction.
 *
 *   <omb>/scripts/offline .. bun --no-install packages/compaction/oracle/remote.ts packages/compaction/fixtures/remote.txt
 *
 * Run it like `counter.ts`. The answers are made here and given to upstream by a `fetch` of our own, so no
 * request leaves the process. Each line has the user's items, the budget, the events and what came of them.
 */
import "./scratch_home.ts";
import * as fs from "node:fs";
import { buildCompactionV2RequestFromBody, getCompactionV2PreserveData, requestCompactionV2Streaming, storeCompactionV2PreserveData } from "@oh-my-pi/pi-agent-core/compaction/compaction-v2-streaming";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";

let state = 99;
const random = (n: number) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 2147483648) * n); };
const pick = <T>(list: T[]): T => list[random(list.length)]!;
const base = getBundledModel("openai", "gpt-5.4") as any;
// Amazon's or a gateway's own endpoint is asked over HTTP, never over a socket.
const model = { ...base, remoteCompaction: { enabled: true, v2StreamingEnabled: true, v2Endpoint: "https://compact.invalid/v1/responses" } };

const word = () => pick(["short", "añb 🩸 ", "0123456789", "<Skills are here", "  <token_budget>x", "line\nline\n"]);
const text = () => word().repeat(1 + random(pick([1, 5, 60, 400])));
const part = () => pick([
	() => ({ type: "input_text", text: text() }), () => ({ type: "input_text", text: text() }), () => ({ type: "output_text", text: text(), annotations: [] }),
	() => ({ type: "input_image", image_url: "data:x", detail: "auto" }), () => ({ type: "input_file", file_id: "f" }), () => ({ type: "input_text" }), () => null, () => "bare",
])();
const item = () => pick([
	() => ({ role: "user", content: Array.from({ length: random(4) }, part) }), () => ({ type: "message", role: "user", content: [part()] }), () => ({ type: "message", role: "user", content: text(), id: "m" }),
	() => ({ type: "message", role: "assistant", content: [part()] }), () => ({ type: "function_call_output", call_id: "c", output: "x" }), () => ({ type: "other", role: "user", content: [part()] }), () => null,
])();
const usage = () => pick([
	undefined, null, {}, { input_tokens: 9, output_tokens: 2 }, { input_tokens: 900, output_tokens: 20, total_tokens: 920 },
	{ input_tokens: 900, output_tokens: 20, total_tokens: 920, input_tokens_details: { cached_tokens: 800, cache_write_tokens: 3 }, output_tokens_details: { reasoning_tokens: 7 } },
	{ input_tokens: 1, output_tokens: 2, total_tokens: 3, input_tokens_details: { cached_tokens: "8" }, output_tokens_details: [] },
]);
const compaction = { type: "compaction", id: "cmp", encrypted_content: "sealed" };
const done = (i: unknown) => ({ type: "response.output_item.done", item: i });
const endings = [
	() => ({ type: "response.failed", response: { error: { code: "invalid_prompt", message: "no" } } }), () => ({ type: "response.incomplete", response: {} }), () => ({ type: "response.failed", error: { type: "bad", message: "" } }),
	() => ({ type: "error", status: 400, code: "context_too_large", message: "too large" }), () => ({ type: "error", message: "odd" }), () => ({ type: "error", status: 401, error: { message: "who", code: 5 } }),
];

const lines: string[] = [];
for (let i = 0; i < 400; i++) {
	const items = Array.from({ length: random(9) }, item);
	const budget = pick([undefined, 0, -4, 1, 3, 8, 12.7, 100, 700, 800, 2000, 1e9]);
	const events: any[] = [{ type: "response.created" }];
	if (random(12)) events.push(done(compaction));
	if (!random(6)) events.push(done({ type: "message" }));
	if (!random(12)) events.push(done(compaction));
	if (!random(6)) events.push(pick(endings)());
	else if (random(12)) events.push({ type: pick(["response.completed", "response.done"]), response: { usage: usage() } });
	const request = buildCompactionV2RequestFromBody(model, { model: "m", input: [] } as never, { retainedUserItems: items, retainedMessageBudget: budget });
	const body = events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n";
	let calls = 0;
	const options = { fetch: (async () => { calls++; return new Response(body); }) as never, retryWait: async () => {} };
	let result: unknown;
	try {
		const answer = await requestCompactionV2Streaming(model, "k", request, undefined, options);
		const stored = storeCompactionV2PreserveData(answer, model);
		result = { stored, read: getCompactionV2PreserveData(JSON.parse(JSON.stringify(stored))) };
	} catch (error) {
		result = { error: (error as Error).message, status: (error as any).status ?? null, retries: calls > 1 };
	}
	lines.push(JSON.stringify({ items, budget: budget ?? null, events, result }));
}
fs.writeFileSync(process.argv[2]!, `${lines.join("\n")}\n`);
const all = lines.map(l => JSON.parse(l).result);
console.log(`${lines.length} answers, ${new Set(lines).size} distinct, ${all.filter(r => r.error).length} errors, ${all.filter(r => r.retries).length} retried`);
