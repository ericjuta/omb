/**
 * Records the input that upstream makes for OpenAI's own compaction, and how it cuts it to the model.
 *
 *   <omb>/scripts/offline .. bun --no-install packages/compaction/oracle/native.ts packages/compaction/fixtures/native.txt
 *
 * Run it like `counter.ts`. A line has the model, the messages, an earlier history, the items, their tokens, and
 * what each window makes of them.
 */
import "./scratch_home.ts";
import * as fs from "node:fs";
import { buildOpenAiNativeHistory, countResponsesHistoryTokens, trimRemoteCompactionInputToContextWindow } from "@oh-my-pi/pi-agent-core/compaction/openai";
import { Tokenizer } from "@oh-my-pi/pi-agent-core/tokenizer";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";

let state = 4242;
const random = (n: number) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 2147483648) * n); };
const pick = <T>(list: T[]): T => list[random(list.length)]!;
const some = <T>(most: number, make: () => T): T[] => Array.from({ length: random(most + 1) }, make);
const maybe = (o: object) => (random(2) ? o : {});

const base = getBundledModel("openai", "gpt-5.4") as any;
const models: Record<string, any> = {
	plain: base,
	able: { ...base, input: ["text", "image", "audio"], supportsComputerUse: true, compat: { ...base.compat, supportsVideoRead: true, supportsImageDetailOriginal: true } },
	blind: { ...base, input: ["text"] },
	azure: { ...base, id: "deployment", provider: "azure-openai", api: "azure-openai-responses" },
};
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAoAAAAHgCAYAAAA10dzkAAAAAElFTkSuQmCC";
const LOST = `blob:sha256:${"ab".repeat(32)}`;
const text = () => pick(["hello", "  ", "", "añb 🩸", "line\n\"quoted\"\\", "word ".repeat(1 + random(120)), "<|end|> x"]);
const image = () => pick([
	() => ({ type: "image", mimeType: "image/png", data: PNG, ...maybe({ detail: pick(["low", "original", "high"]) }) }), () => ({ type: "image", mimeType: "image/png", data: LOST }),
	() => ({ type: "image", mimeType: "image/png", data: "", url: "https://x.invalid/a.png" }),
])();
const block = () => pick([
	() => ({ type: "text", text: text() }), () => ({ type: "text", text: text() }), image, () => ({ type: "audio", mimeType: "audio/wav", data: "UklGRg==", ...maybe({ sourcePath: "/a.wav" }) }),
	() => ({ type: "video", videoId: "v1", sourcePath: "/v.mp4", mimeType: "video/mp4", ...maybe({ preview: image() }) }),
])();
let calls = 0;
const callId = () => pick([`call_${++calls}`, `call_${++calls}|fc_${calls}`, `call_${++calls}|item${calls}`, `call_${++calls}|ctc_${calls}`, `toolu_${++calls}`]);
const shot = () => ({ type: "computer_screenshot", ...pick([{ image_url: `data:image/png;base64,${PNG}` }, { file_id: "file_1" }]) });
const metadata = () => pick([
	{ type: "computer", providerItemId: "cu_1", actions: [{ type: "click", x: 1, y: 2, button: "left" }], pendingSafetyChecks: [{ id: "s", code: "c", message: "m" }] },
	{ type: "video_metadata", providerItemId: "vm_1", execution: "client", ...pick([{ videoId: "v1" }, { fileId: "f1" }]) },
	{ type: "video_read", providerItemId: "vr_1", execution: "client", videoId: "v1", startSeconds: 0, endSeconds: 2.5, modalities: ["image"], ...maybe({ frames: { count: 2 } }), ...maybe({ compression: "low" }) },
]);
const resultMetadata = (kind: string) => ({
	computer: { type: "computer", screenshot: shot(), acknowledgedSafetyChecks: [] }, video_metadata: { type: "video_metadata", execution: "client", output: { duration_seconds: 3, width: 4, height: 5, has_audio: false } },
	video_read: { type: "video_read", execution: "client", output: pick<any>(["none", { frames: [{ timestamp_seconds: 1, image_url: "data:x" }] }]) },
})[kind];
/** Items as a server sent them, with a call for each result. */
const items = () => {
	const id = `call_n${++calls}`;
	return some(3, () => pick<() => any[]>([
		() => [{ type: "message", role: "assistant", id: "msg_a", status: "completed", content: [{ type: "output_text", text: text(), annotations: [] }], ...maybe({ created_by: "x" }) }],
		() => [{ type: "reasoning", id: "rs", summary: [], encrypted_content: "sealed".repeat(9) }], () => [{ type: "function_call", id: "fc_1", call_id: id, name: pick(["read", "read", "bad name!{"]), arguments: "{}", status: "completed" }, ...(random(3) ? [{ type: "function_call_output", call_id: id, output: text() }] : [])],
		() => [{ type: "custom_tool_call", id: "ctc_1", call_id: id, name: "apply_patch", input: "x" }], () => [{ type: "computer_call", id: "cu_9", call_id: id, actions: [{ type: "wait" }], status: "completed" }, ...(random(2) ? [{ type: "computer_call_output", call_id: id, output: shot() }] : [])],
		() => [{ type: "video_read_call", id: "vr_9", call_id: id, video_id: "v1", execution: "client" }], () => [{ type: "video_metadata_call", id: "vm_9", call_id: id, file_id: "f" }],
		() => [{ type: "message", role: "user", content: [{ type: "input_image", image_url: pick([LOST, `data:image/png;base64,${PNG}`]), detail: "auto" }, { type: "input_text", text: text() }] }],
		() => [{ type: "input_image", image_url: LOST }], () => [{ type: "compaction", encrypted_content: "sealed", status: "completed" }],
	])()).flat();
};
const payload = (dt: boolean) => ({ providerPayload: { type: "openaiResponsesHistory", provider: pick(["openai", "openai", "openai", "other"]), ...(dt ? { dt: true } : {}), items: items() } });
const signature = () => pick<any>([undefined, "", "plain", JSON.stringify({ v: 1, id: "msg_x", phase: "commentary" }), JSON.stringify({ v: 1, id: "" }), `msg_${"y".repeat(80)}`]);

function conversation(model: any): any[] {
	const messages: any[] = [];
	let at = 1000;
	for (let turn = 1 + random(5); turn > 0; turn--) {
		messages.push({ role: pick(["user", "user", "developer"]), content: random(2) ? text() : some(4, block), timestamp: ++at, ...(random(6) ? {} : payload(true)) });
		if (!random(6)) continue;
		const own = random(4) > 0;
		const content: any[] = [];
		const made: { id: string; kind?: string }[] = [];
		for (const c of some(5, () => random(4))) {
			if (c === 0) content.push({ type: "thinking", thinking: "hm", thinkingSignature: pick<any>([undefined, JSON.stringify({ type: "reasoning", id: "rs_1", summary: [], encrypted_content: "sealed" }), "{broken", JSON.stringify({ type: "other" })]) });
			else if (c === 1) content.push({ type: "text", text: text(), textSignature: signature() });
			else {
				const m = random(3) ? undefined : metadata();
				const id = callId();
				made.push({ id, kind: m?.type });
				content.push({ type: "toolCall", id, name: "read", arguments: { path: "a.ts", input: "raw" }, ...(m ? { providerMetadata: m } : random(4) ? {} : { customWireName: "apply_patch" }) });
			}
		}
		messages.push({
			role: "assistant", api: own ? model.api : "anthropic-messages", provider: own ? model.provider : "anthropic", model: own && random(3) ? model.id : "elsewhere", content, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
			stopReason: made.length ? "toolUse" : pick(["stop", "stop", "error", "aborted"]), timestamp: ++at, ...(random(4) ? {} : payload(random(3) > 0)),
		});
		for (const c of made) {
			if (!random(9)) continue;
			messages.push({ role: "toolResult", toolCallId: c.id, toolName: "read", content: some(3, block), isError: !random(5), timestamp: ++at, ...(c.kind && random(3) ? { providerMetadata: resultMetadata(c.kind) } : {}) });
		}
	}
	return messages;
}

const lines: string[] = [];
const seen = { rewritten: 0, refused: 0, notes: 0 };
for (let i = 0; i < 250; i++) {
	const name = pick(Object.keys(models));
	const model = models[name];
	const messages = conversation(model);
	const previous = random(4) ? undefined : items();
	const original = random(2) > 0;
	const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
	const given = plain({ messages, previous });
	let history = plain(buildOpenAiNativeHistory(messages, model, previous, original)) as any[];
	const tokenizer = new Tokenizer(model);
	const tokens = countResponsesHistoryTokens(history, tokenizer);
	if (JSON.stringify(history).includes("unavailable to this model")) seen.notes++;
	const trims = [undefined, 0, 260, 256 + Math.floor(tokens / 4), 256 + Math.floor(tokens * 0.9), tokens + 300, 1e6].map(window => {
		const tools = random(3) ? undefined : [{ type: "function", name: "read", parameters: { type: "object", required: null, n: 3 } }];
		const extra = random(4) ? [] : [{ type: "additional_tools", role: "developer", tools: [] }];
		const input = [...history, ...extra];
		const rewrite = random(5) > 0;
		const instructions = random(3) ? "be brief" : undefined;
		const t = trimRemoteCompactionInputToContextWindow(input, tokenizer, window, instructions, tools, { rewriteOutputs: rewrite });
		if (t.rewrittenOutputs) seen.rewritten++;
		if (!t.fits) seen.refused++;
		return { window: window ?? null, extra, rewrite, instructions, tools, tokens: [t.estimatedTokensBefore, t.estimatedTokensAfter], rewritten: t.rewrittenOutputs, fits: t.fits, changed: t.input.flatMap((x, at) => (x === input[at] ? [] : [at])) };
	});
	lines.push(JSON.stringify({ model: name, original, ...given, history, tokens, trims }));
}
fs.writeFileSync(process.argv[2]!, `${lines.join("\n")}\n`);
console.log(`${lines.length} conversations, ${new Set(lines).size} distinct,`, seen);
