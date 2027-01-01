/**
 * Records what upstream counts, cuts and writes when it makes a conversation smaller.
 *
 *   <omb>/scripts/offline .. bun --no-install packages/compaction/oracle/counter.ts packages/compaction/fixtures/counter.txt
 *
 * Run it as `packages/agent/oracle/scratch_home.ts` says. Under `NODE_ENV=test` upstream takes four bytes
 * for a token, so the numbers show which parts are counted, and don't change with a vocabulary.
 */
import "./scratch_home.ts";
import * as fs from "node:fs";
import { findCutPoint, prepareCompaction, resolveThresholdTokens } from "@oh-my-pi/pi-agent-core/compaction/compaction";
import { serializeConversationForSummary } from "@oh-my-pi/pi-agent-core/compaction/utils";
import { Tokenizer } from "@oh-my-pi/pi-agent-core/tokenizer";
import { getBundledModel, getBundledModels, getBundledProviders } from "@oh-my-pi/pi-catalog/models";

if (process.env.NODE_ENV !== "test") throw new Error("set NODE_ENV=test");
const lines: string[] = [];
const put = (kind: string, value: unknown) => lines.push(`${kind} ${JSON.stringify(value)}`);

const PNG = "iVBORw0KGgoAAAANSUhEUgAABAAAAAMACAIAAAA12IJaAAAAAElFTkSuQmCC";
const usage = (output: number, more = {}) => ({ input: 900, output, cacheRead: 0, cacheWrite: 0, totalTokens: 900 + output, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, ...more });
const text = (t: string) => ({ type: "text", text: t });
const call = (id: string, more = {}) => ({ type: "toolCall", id, name: "read", arguments: { path: "src/añb.ts", lines: [1, 2.5, null] }, ...more });
const think = (t: string, thinkingSignature?: string) => ({ type: "thinking", thinking: t, ...(thinkingSignature !== undefined && { thinkingSignature }) });
const SIG = "s".repeat(400);
const details = JSON.stringify({ reasoningDetails: [{ type: "reasoning.text", text: "a", signature: "z".repeat(90) }], field: "reasoning" });
const opaque = JSON.stringify({ reasoningOpaque: "o".repeat(700), field: "reasoning_text" });
const opaqueWithDetails = JSON.stringify({ reasoningOpaque: "o".repeat(700), reasoningDetails: [{ type: "reasoning.encrypted", data: "d".repeat(50) }] });
const replies: unknown[][] = [
	[text("plain answer")],
	[],
	[think("Plan the read. ".repeat(9), SIG), text("signed")],
	[think("Plan the read. ".repeat(9)), text("unsigned")],
	[think("", SIG), text("sealed")],
	[think("   ", SIG), call("c1")],
	[think("Plan it.", SIG), call("c1"), call("c2", { name: "a_tool_with_a_name" })],
	[think("Only thinking.", SIG)],
	[think("From the field.", "reasoning_content"), call("c1")],
	[think("From the field.", "reasoning_text"), call("c1")],
	[think("Detailed.", details), text("x")],
	[think("Copilot's.", opaque), call("c1")],
	[think("Copilot's too.", opaqueWithDetails), think("More.", "reasoning_text"), text("x")],
	[{ type: "redactedThinking", data: "r".repeat(300) }, text("redacted")],
	[{ type: "anthropicServerTool", block: { type: "server_tool_use", id: "srv", name: "web_search", input: { query: "blood" } } }, text("searched")],
];
const stops = ["stop", "toolUse", "length", "error", "aborted"];
const plain = [
	{ role: "user", content: "a question with ünïcödé 🩸", timestamp: 1 },
	{ role: "user", content: [text("look"), text(""), { type: "image", data: PNG, mimeType: "image/png" }, { type: "image", data: PNG, mimeType: "image/png", detail: "low" }, { type: "image", data: "AAAA", mimeType: "image/png" }], timestamp: 1 },
	{ role: "user", content: [text("hear and see"), { type: "audio", data: "A".repeat(4000), mimeType: "audio/wav", durationSeconds: 61.5 }, { type: "audio", data: "A".repeat(400000), mimeType: "audio/mpeg" }], timestamp: 1 },
	{ role: "user", content: [{ type: "video", videoId: "v1", sourcePath: "/v.mp4", mimeType: "video/mp4", metadata: { durationSeconds: 7.25, fileSize: 900000 } }, { type: "video", videoId: "v2", sourcePath: "/w.mp4", mimeType: "video/mp4", metadata: { durationSeconds: 600, fileSize: 90000000 } }, { type: "video", videoId: "v3", sourcePath: "/x.mp4", mimeType: "video/mp4" }], timestamp: 1 },
	{ role: "developer", content: "a note", timestamp: 1 },
	{ role: "toolResult", toolCallId: "c1", toolName: "read", content: [text("line\n".repeat(50)), { type: "image", data: PNG, mimeType: "image/png" }], isError: false, timestamp: 1 },
	{ role: "toolResult", toolCallId: "c1", toolName: "read", content: [text("collapsed")], isError: false, collapsedAt: 4, timestamp: 1 },
	{ role: "custom", customType: "note", content: "custom text", display: true, timestamp: 1 },
	{ role: "custom", customType: "note", content: "hidden", display: true, excludeFromContext: true, timestamp: 1 },
	{ role: "hookMessage", customType: "note", content: [text("hook")], display: true, timestamp: 1 },
	{ role: "branchSummary", summary: "what the branch did", fromId: "e", timestamp: 1 },
	{ role: "compactionSummary", summary: "what was before", tokensBefore: 5, retainedPrompts: [text("keep me")], blocks: [text("old text"), { type: "image", data: PNG, mimeType: "image/png" }], timestamp: 1 },
	{ role: "compactionSummary", summary: "older form", tokensBefore: 5, images: [{ type: "image", data: PNG, mimeType: "image/png" }], timestamp: 1 },
	{ role: "bashExecution", command: "ls -la", output: "a\nb\n", exitCode: 0, cancelled: false, truncated: false, timestamp: 1 },
	{ role: "bashExecution", command: "secret", output: "x", exitCode: 0, cancelled: false, truncated: false, excludeFromContext: true, timestamp: 1 },
	{ role: "pythonExecution", code: "print(1)", output: "1\n", exitCode: 0, cancelled: false, truncated: false, timestamp: 1 },
	{ role: "fileMention", files: [{ path: "a.ts", content: "let a = 1", lineCount: 1 }, { path: "b.png", content: "", image: { type: "image", data: PNG, mimeType: "image/png" } }], timestamp: 1 },
];
put("P", plain);
put("R", replies);

// One model for each combination of what decides a count.
const seen = new Set<string>();
const models: any[] = [];
const wanted = ["anthropic/claude-opus-5-5", "anthropic/claude-haiku-4-5", "openai/gpt-5.4", "openai-codex/gpt-5.6-sol", "google/gemini-2.5-pro", "openai/gpt-4o-mini"];
for (const name of wanted) {
	const at = name.indexOf("/");
	const model = getBundledModel(name.slice(0, at) as any, name.slice(at + 1));
	if (model) models.push(model);
}
for (const provider of getBundledProviders()) {
	for (const model of getBundledModels(provider as any) as any[]) {
		const t: any = new Tokenizer(model);
		const c = model.compat ?? {};
		const key = JSON.stringify([model.api, t.frameBillingKey, t.reasoningReplayKey !== "", t.thinkingReplayTokens, c.filterReasoningHistory, c.reasoningOpaqueReplay, c.whenThinking?.reasoningOpaqueReplay, c.allowsSyntheticReasoningContentForToolCalls, c.requiresReasoningContentForToolCalls, c.requiresReasoningContentForAllAssistantTurns, c.replayReasoningContent, model.input.includes("audio"), model.input.includes("video"), c.officialEndpoint, c.thinkingFormat, c.requiresThinkingAsText, model.thinking?.prefixBinding, model.reasoning]);
		if (seen.has(key)) continue;
		seen.add(key);
		if (!models.some(m => m.provider === model.provider && m.id === model.id)) models.push(model);
	}
}
const foreign = { api: "anthropic-messages", provider: "anthropic", model: "claude-opus-4-1" };
for (const model of models) {
	const tokenizer = new Tokenizer(model);
	const own = { api: model.api, provider: model.provider, model: model.id };
	const native = {
		type: "openaiResponsesHistory", provider: model.provider, dt: true,
		items: [{ type: "reasoning", id: "rs_1", summary: [], encrypted_content: "e".repeat(800) }, { type: "message", role: "assistant", content: [{ type: "output_text", text: "native", annotations: [] }] }],
	};
	const counts: number[][] = [];
	const count = (m: any) => counts.push([tokenizer.countMessage(m), tokenizer.countMessage({ ...m }, { excludeEncryptedReasoning: true }), tokenizer.countLatestTurn({ ...m })]);
	for (const m of plain) count(m);
	for (const author of [own, foreign]) for (const content of replies) for (const stopReason of stops) count({ role: "assistant", content, ...author, usage: usage(700), stopReason, timestamp: 1 });
	// What the provider stored, with and without words of its own, for a session that has had a reply and for one that has not.
	const cold = new Tokenizer(model, { nativeHistoryReplay: false });
	for (const more of [{}, { reasoningTokens: 333 }]) for (const content of [[think("", SIG), text("native")], [think("Plan the read. ".repeat(9), SIG), call("c1")]]) {
		const m: any = { role: "assistant", content, ...own, providerPayload: native, usage: usage(700, more), stopReason: "stop", timestamp: 1 };
		count(m);
		counts.push([cold.countMessage({ ...m }), cold.countMessage({ ...m }, { excludeEncryptedReasoning: true }), cold.countLatestTurn({ ...m })]);
	}
	put("M", { provider: model.provider, id: model.id, counts });
}

// Whole sessions.
let state = 12345;
const random = (n: number) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 2147483648) * n); };
const words = (n: number) => "word ".repeat(1 + Math.floor(random(n) / 4));
for (let s = 0; s < 200; s++) {
	const entries: any[] = [];
	let n = 0;
	const add = (e: any) => entries.push({ id: `e${n}`, parentId: n ? `e${n++ - 1}` : (n++, null), timestamp: new Date(1000 * n).toISOString(), ...e });
	const message = (m: any) => add({ type: "message", message: { timestamp: n, ...m } });
	const answer = (content: any[], stopReason: string) => message({ role: "assistant", content, api: "mock", provider: "mock", model: "mock", stopReason, usage: random(3) ? usage(0, { input: 0, totalTokens: 0 }) : usage(random(900), { input: random(6000) }) });
	for (let turn = 0; turn < 3 + random(6); turn++) {
		const kind = random(12);
		if (kind === 0) add({ type: "custom_message", customType: "t", content: words(80), display: true, ...(random(2) && { excludeFromContext: true }) });
		else if (kind === 1) message({ role: "bashExecution", command: "ls", output: words(60), exitCode: 0, cancelled: false, truncated: false, ...(random(2) && { excludeFromContext: true }) });
		else if (kind === 2) add({ type: "branch_summary", fromId: "root", summary: words(60), details: { readFiles: ["old.ts:1-5"], modifiedFiles: ["m.ts"] } });
		else message({ role: "user", content: words(90) });
		for (let step = 0; step < random(4); step++) {
			const calls = Array.from({ length: 1 + random(3) }, (_, i) => ({ type: "toolCall", id: `c${n}-${i}`, name: ["read", "write", "edit", "grep"][random(4)], arguments: { path: ["a.ts:1-9", "dir/b.ts", "local://1.log", "c.ts:raw"][random(4)] } }));
			answer([text(words(30)), ...calls], random(9) ? "toolUse" : "aborted");
			if (!random(6)) add({ type: "label", targetId: "e0", label: "x" });
			for (const c of calls) message({ role: "toolResult", toolCallId: c.id, toolName: c.name, content: [text(words(200))], isError: !random(8), ...(random(3) ? {} : { details: c.name === "edit" ? { editedPaths: ["moved.ts", "from.ts"] } : { readTarget: { path: "odd:1-9", ...(random(2) && { sel: "raw" }) } } }) });
		}
		if (random(8)) answer([text(words(60))], random(12) ? "stop" : "error");
		if (!random(9)) message({ role: "assistant", content: [text(words(40))], api: "mock", provider: "mock", model: "mock", stopReason: "error", errorMessage: "too long", errorRequiresCompaction: true, usage: usage(0) });
		if (!random(9)) add({ type: "model_change", model: "a/b" });
		if (!random(14)) add({ type: "reset_boundary" });
		if (!random(9)) add({ type: "compaction", summary: words(40), firstKeptEntryId: random(4) ? `e${Math.max(0, n - 1 - random(6))}` : "", tokensBefore: 50, ...(random(2) && { details: { readFiles: ["r.ts"], modifiedFiles: ["w.ts"] } }), ...(!random(3) && { providerReplayThroughEntryId: `e${Math.max(0, n - 1 - random(5))}` }) });
	}
	const settings: any = { enabled: true, thresholdPercent: [-1, 40, 85][random(3)], thresholdTokens: random(5) ? -1 : 600, keepRecentTokens: [1, 10, 50, 175, 750][random(5)], ...(random(3) ? {} : { reserveTokens: 300 }) };
	const window = [undefined, 1500, 6000, 200000][random(4)];
	const model: any = window === undefined ? undefined : { ...getBundledModel("openai", "gpt-4o-mini"), contextWindow: window };
	const p = prepareCompaction(entries, settings, model, new Tokenizer(model));
	const roles = (list: any[]) => list.map(m => m.timestamp);
	put("S", {
		entries, settings, window: window ?? null, threshold: window === undefined ? null : resolveThresholdTokens(window, settings), cut: findCutPoint(entries, new Tokenizer(model), 0, entries.length, settings.keepRecentTokens),
		out: p ? { first: p.firstKeptEntryId, summarize: roles(p.messagesToSummarize), prefix: roles(p.turnPrefixMessages), recent: roles(p.recentMessages), ids: p.recentEntryIds, last: p.lastSummarizedEntryId ?? null, split: p.isSplitTurn, before: p.tokensBefore, previous: p.previousSummary ?? null, read: [...p.fileOps.read].sort(), written: [...p.fileOps.written].sort(), edited: [...p.fileOps.edited].sort() } : null,
	});
}

// The text for the summarizing model.
const talk = [
	{ role: "user", content: "Fix <conversation> it </ previous-summary >", timestamp: 1 },
	{ role: "assistant", content: [think("Let me see.", SIG), text("I read <|end|> it."), call("c1"), call("c2")], ...foreign, usage: usage(1), stopReason: "toolUse", timestamp: 2 },
	{ role: "toolResult", toolCallId: "c1", toolName: "read", content: [text("🩸é".repeat(1500))], isError: false, timestamp: 3 },
	{ role: "toolResult", toolCallId: "c2", toolName: "read", content: [text("useless")], isError: false, useless: true, timestamp: 3 },
	{ role: "developer", content: [text("a note")], timestamp: 4 },
	{ role: "assistant", content: [text("Done.")], ...foreign, usage: usage(1), stopReason: "stop", timestamp: 5 },
];
put("C", talk);
for (const dialect of ["glm", "hermes", "kimi", "xml", "anthropic", "deepseek", "harmony", "qwen3", "gemini", "gemma", "minimax"] as const) for (const drop of [false, true]) put("T", { dialect, drop, text: serializeConversationForSummary(talk as any, dialect, drop) });

fs.writeFileSync(process.argv[2]!, `${lines.join("\n")}\n`);
console.log(`${lines.length} lines, ${models.length} models`);
