/** Calls of its own for the recording `dialects`: random conversations and tools in all dialects, texts with markup, and leaks. */
import "./offline_only";
import { test } from "bun:test";
import { getBundledModels, getBundledProviders } from "@oh-my-pi/pi-catalog/models";
import { renderInbandToolPrompt, renderToolCatalog } from "../src/dialect/catalog";
import { renderToolExamples, renderToolExamplesJsdoc } from "../src/dialect/examples";
import { getDialectDefinition } from "../src/dialect/factory";
import { encodeInbandToolHistory } from "../src/dialect/history";
import { renderToolInventory } from "../src/dialect/inventory";
import type { Message, Model } from "../src/types";
import * as leak from "../src/utils/harmony-leak";
import * as defuse from "../src/utils/tool-markup-defuse";
import { one, pick, some } from "./random";

const DIALECTS = ["glm", "hermes", "kimi", "xml", "anthropic", "deepseek", "minimax", "harmony", "qwen3", "gemini", "gemma"] as const;
const ZWSP = "\u200b";
const TEXTS = [
	"Hello", "", " \n", "a < b", "é𝄞 text", 'say "hi" & <b>', "back\\slash\n", 'three """ quotes\n"', "tab\there\r\n", "Use the <tool_call> tag", "<think>x</think>", "<Thinking>", "</function_calls>", '<invoke name="read">', '<x:invoke name="r">',
	"@@:open a.ts\n@@:find\nx\n@@:rep\ny", "12|@@:open b.ts\n\\@@:rep", "<｜tool▁calls▁begin｜>", "<｜User｜>", "<tool_call_begin｜>", "<｜DSML｜invoke name=\"x\">", "</｜DSML｜tool_calls>", "<|tool_calls_section_begin|>", "```tool_code\nread()\n```", "```thinking\nx```",
	"<|start|>assistant<|channel|>analysis<|message|>", "<|im_system|>", "<|tool_call>call:x{}<tool_call|>", "<tool_response>", "<arg_key>k</arg_key>", `<${ZWSP}think>`, `<${ZWSP}${ZWSP}tool_call>`, `<｜${ZWSP}User｜>`, `<${ZWSP}｜DSML｜invoke>`, `@@${ZWSP}:open x`, "｜DSML｜",
];
const NAMES = ["read", "write", "edit", "functions.eval", "a.b"];
const VALUE = (): unknown => one([one(TEXTS), 3, -1.5, 1e21, true, false, null, [], [1, one(TEXTS)], {}, { a: one(TEXTS), 2: "x", [one(TEXTS) || "k"]: [null] }]);
const ARGUMENTS = (): Record<string, unknown> => one([{}, { path: one(TEXTS) }, { path: one(TEXTS), limit: VALUE() }, { input: one(TEXTS), "q\"<": VALUE() }, { __parseError: "bad", __rawJson: one(TEXTS) }]);
const TOOLS = [
	{ name: "read", description: "Reads a file.\n\nTwo lines {{DIALECT}}. ", parameters: { type: "object", properties: { path: { type: "string", description: "Where" }, limit: { type: "number" } }, required: ["path"] }, examples: [{ caption: "one", call: { path: "a.ts" } }, { call: { path: "a", limit: 2 }, note: "n" }] },
	{ name: "edit", description: "", editPayload: true, customWireName: "apply_patch", parameters: { type: "object", properties: { input: { type: ["string", "null"] } } }, examples: [{ caption: "x", good: { input: "a\nb" }, bad: { input: 1, z: "l1\nl2" } }, { caption: "only" }, { note: "note" }, { caption: "both", note: "n" }] },
	{ name: "write", description: "W", parameters: { type: "object", properties: {} } },
];
const blocks = () => some([{ type: "text", text: one(TEXTS) }, { type: "text", text: one(TEXTS) }, { type: "image", data: "aGk=", mimeType: "image/png" }], 3);

function conversation(): Message[] {
	return Array.from({ length: pick(8) }, (_, at): Message => {
		switch (pick(6)) {
			case 0: return { role: "user", content: one([one(TEXTS), blocks()]), timestamp: at } as Message;
			case 1: return { role: "developer", content: one([one(TEXTS), blocks()]), timestamp: at } as Message;
			case 2:
			case 3: return { role: "toolResult", toolCallId: one(["c1", "c2", "functions.read:7"]), toolName: one(NAMES), content: one([blocks(), [{ type: "text", text: one(['{"b":1,"a":[true]}', "12", one(TEXTS)]) }]]), isError: pick(3) === 0, timestamp: at } as Message;
			default: return {
				role: "assistant",
				content: some([{ type: "text", text: one(TEXTS) }, { type: "thinking", thinking: one(TEXTS) }, { type: "toolCall", id: one(["c1", "c2", " functions.x:1 "]), name: one(NAMES), arguments: ARGUMENTS() }, { type: "toolCall", id: "c1", name: "read", arguments: ARGUMENTS() }], 4),
				api: "x", provider: "x", model: "x", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: at,
			} as Message;
		}
	});
}

const LEAKS = [
	"to=functions.edit", " code", "analysis ", "commentary ", "to=functions.read ", "<|channel|>", "<|call|>", "\n", "\n```\n", "~~~", " text in English that goes on for a while. ", "彩票平台", "天天中彩票", "Казино", "수상", " +#+#", "assistant ", "json", '{"a":1}', "numerusform", "}}}}", "é𝄞",
	"@a.ts\nx\n", "Wall time: 0.1 seconds\n", "Exit code: 0", "Output:\n", "Chunk ID: ab",
];

test("dialects", () => {
	const models: Model[] = [];
	for (const provider of getBundledProviders()) {
		const rows = getBundledModels(provider as never) as Model[];
		for (let n = 0; n < 4 && rows.length > 0; n++) models.push(one(rows));
	}
	const healed = models.filter(m => (m.compat as { streamMarkupHealingPattern?: string } | undefined)?.streamMarkupHealingPattern);
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 1000); i++) {
		const dialect = one(DIALECTS);
		const definition = getDialectDefinition(dialect);
		const tools = some(TOOLS, 3) as never[];
		const messages = conversation();
		const calls = Array.from({ length: pick(4) }, () => ({ type: "toolCall", id: one(["c1", " functions.read:3"]), name: one(NAMES), arguments: ARGUMENTS() })) as never[];
		if (calls.length > 0) definition.renderToolCall(calls[0]!, { tools });
		definition.renderAssistantToolCalls(calls, { tools });
		definition.renderToolResults(Array.from({ length: pick(3) }, (_, index) => ({ id: "c1", name: one(NAMES), index, text: one(TEXTS), isError: pick(2) === 0 })));
		definition.renderThinking(one(TEXTS));
		definition.renderTranscript(messages, { tools });
		renderInbandToolPrompt(tools, dialect);
		renderToolCatalog(tools);
		renderToolInventory(tools);
		renderToolExamples(one(TOOLS) as never, one([undefined, "i"]));
		renderToolExamplesJsdoc(one(TOOLS) as never);
		const model = one([...some(healed, 1), one(models)]);
		const editing = pick(2) === 0;
		encodeInbandToolHistory(conversation(), dialect, tools, one([undefined, model]));
		defuse.defuseInbandMessages(conversation(), dialect, one([undefined, model]), tools);
		defuse.inbandSystemPrompt(some(TEXTS, 3), one(TEXTS), dialect, one([undefined, model]));
		defuse.defuseToolMarkup(model, { systemPrompt: some(TEXTS, 2), messages: conversation(), tools, ...one([{}, {}, {}, { markupDefused: true as const }]) });
		defuse.restoreToolMarkup({ a: one(TEXTS), b: [VALUE()], [one(TEXTS) || "k"]: VALUE() }, one([undefined, model]), one([undefined, dialect]), editing);
		const answer = conversation().find(m => m.role === "assistant");
		if (answer) defuse.restoreReplyText(JSON.parse(JSON.stringify(answer)) as never, model, one([undefined, dialect]), editing);
		const text = Array.from({ length: 1 + pick(10) }, () => one(LEAKS)).join("");
		leak.escapeHarmonyControlTokens(text);
		leak.escapeHarmonyControlTokensInJson(JSON.stringify({ t: text }));
		leak.isHarmonyDialectModel(model);
		leak.isHarmonyLeakMitigationTarget(model);
		leak.detectHarmonyLeak(text, one(["assistant_text", "assistant_thinking", "tool_arg"]), one([{}, { parsedEnd: pick(text.length + 1) }, { contentIndex: 2, toolName: "edit", toolCallId: "c" }]));
		const block = one([{ type: "text", text }, { type: "thinking", thinking: text }, { type: "toolCall", id: "c", name: one(["edit", "eval", "read"]), arguments: one([{ input: text }, { input: `@a.ts\nx\n${text}` }, { q: text }]) }]);
		const message = { role: "assistant", content: [...some([{ type: "text", text: "ok" }], 1), block], api: "x", provider: "x", model: "x", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 1, providerPayload: { type: "openaiResponsesHistory", items: [] } } as never;
		const detection = leak.detectHarmonyLeakInAssistantMessage(message, one([undefined, () => pick(10)]));
		if (!detection) continue;
		leak.recoverHarmonyToolCall(message, detection);
		const removed = leak.extractHarmonyRemoved(message, detection);
		leak.createHarmonyAuditEvent({ action: one(["truncate_resume", "abort_retry", "escalated"]), detection, model, retryN: pick(3), removed });
		leak.signalListLabel(detection.signals);
	}
}, 600_000);
