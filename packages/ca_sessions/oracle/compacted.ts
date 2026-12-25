/**
 * Records the contexts of made-up sessions that OpenAI, Anthropic or `snapcompact` compacted, as different models read them.
 *
 * <omb>/scripts/offline .. TZ=UTC bun --no-install compacted.ts <omb>/packages/ca_sessions/fixtures
 *
 * What a model gets of an archive is chosen as `SessionMaintenance` does it, but frames are not drawn anew. The histories
 * and signatures are made up.
 */
import "../../ca_contract_data/oracle/scratch_only";
import { sendsImageInputOnWire } from "@oh-my-pi/pi-ai/providers/vision-guard";
import { getBundledModel, getBundledModels } from "@oh-my-pi/pi-catalog/models";
import { buildSessionContext } from "@oh-my-pi/pi-coding-agent/session/session-context";
import * as snapcompact from "@oh-my-pi/snapcompact";
import { Calls, Dice } from "../../ca_contract_data/oracle/calls";
import { recordedContext } from "./contexts";

const out = process.argv[2]!;
const calls = new Calls();
const dice = new Dice(20261225);
type Json = Record<string, unknown>;
const usage = { input: 9, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 14, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };

/** Two that share OpenAI's servers, one of the same API elsewhere, Claude, a reader of images, one of text and one that prefers it. */
const models: any[] = [];
const first = (provider: string, want: (m: any) => boolean): void => {
	const found = (getBundledModels(provider as never) as any[]).find(want);
	if (!found) throw new Error(`no model of ${provider}`);
	models.push(found);
};
first("openai", m => m.api === "openai-responses" && m.input.includes("image"));
first("openai-codex", m => m.input.includes("image"));
first("anthropic", m => m.api === "anthropic-messages" && !snapcompact.readerIncludesThinking(m));
first("google", m => m.input.includes("image") && snapcompact.readerIncludesThinking(m));
first("deepseek", m => !sendsImageInputOnWire(m));
for (const provider of ["deepseek", "fireworks", "openrouter", "baseten"]) {
	const found = (getBundledModels(provider as never) as any[]).find(m => sendsImageInputOnWire(m) && snapcompact.readerTakesArchiveText(m));
	if (!found) continue;
	models.push(found);
	break;
}
for (const m of models) if (getBundledModel(m.provider, m.id) !== m) throw new Error("another model");
console.log(models.map(m => `${m.provider}/${m.id}`).join(" "));

const frame = (size: number, old: boolean): Json => ({ data: "QUFB".repeat(size), mimeType: "image/png", cols: 10, rows: 4, chars: 40, ...(old ? {} : { font: "8x13", variant: "sent" }) });
const words = (n: number): string => Array.from({ length: n }, (_, i) => dice.pick(["¶user: Hello", "¶think: I plan it", "¶ai: Done é😀", "¶call:read a.ts", "more of it", "¶think: again"]) + ` ${i}`).join("\u2588");
const archive = (): Json => {
	const text = words(1 + dice.below(14));
	const frames = Array.from({ length: dice.pick([0, 1, 3, 5, 17]) }, () => frame(1 + dice.below(40), dice.below(6) === 0));
	const edge = 20 + dice.below(60);
	const made: Json = { frames, totalChars: text.length, truncatedChars: dice.pick([0, 0, 500, 2_000_000]) };
	if (dice.below(4)) made.text = text;
	if (dice.below(4)) made.textHead = text.slice(0, edge);
	if (dice.below(4)) made.textTail = text.slice(-edge);
	return made;
};
const item = (role: string, text: string): Json => ({ type: "message", role, content: [{ type: "input_text", text }] });
const preserve = (kind: string): Json => {
	const data: Json = {};
	if (kind === "openai") data.openaiRemoteCompaction = dice.pick([
		{ version: "v2", provider: "openai", replacementHistory: [item("user", "old"), { type: "compaction", encrypted_content: "sealed" }], usedTokens: 5 },
		{ provider: "openai-codex", replacementHistory: [{ type: "compaction_summary", encrypted_content: "sealed" }], compactionItem: { type: "compaction_summary", encrypted_content: "sealed" } },
		{ provider: "openai", replacementHistory: [] },
		{ provider: "", replacementHistory: [item("user", "nobody's")] },
		{ provider: "openai", replacementHistory: "damaged" },
	]);
	if (kind === "anthropic") data.anthropicCompaction = {
		provider: "anthropic", content: dice.below(9) ? "What happened." : "",
		...(dice.below(3) ? { signature: "signed" } : {}), ...(dice.below(4) === 0 ? { encryptedContent: "state" } : {}), ...(dice.below(3) === 0 ? { filesText: "<files>\na.ts\n</files>" } : {}),
		...(dice.below(3) === 0 ? { toolChanges: dice.pick([[{ type: "tool_added", name: "x" }], [], ["damaged"], "damaged"]) } : {}), ...(dice.below(3) === 0 ? { retainedFiles: dice.pick([[{ text: "<files/>", after: 7 }], [{ text: 5 }], []]) } : {}),
		...(dice.below(2) ? { exactTail: true } : {}), model: "m", usedTokens: 9,
	};
	if (kind === "archive") {
		data.snapcompact = archive();
		if (dice.below(3) === 0) data.snapcompactRetainedPromptBudget = dice.pick([0, 3, 12, -4]);
		if (dice.below(6) === 0) (data.snapcompact as Json).withoutThinking = { summary: "Kept without reasoning.", archive: { frames: [frame(2, false)], totalChars: 3, truncatedChars: 0, textHead: "abc" } };
	}
	return data;
};
const ids = (n: number): string => `n${n}`;
function branch(size: number, main: string): Json[] {
	const made: Json[] = [];
	for (let i = 0; i < size; i++) {
		const base = { id: ids(i), parentId: i === 0 ? null : ids(i - 1), timestamp: new Date(Date.UTC(2026, 11, 25, 1, 0, i)).toISOString() };
		const timestamp = Date.UTC(2026, 11, 25, 1, 0, i) - 300;
		const rare = dice.below(9);
		if (i > 1 && rare < 2) {
			const kind = dice.below(4) ? main : dice.pick(["openai", "anthropic", "archive", "words"]);
			made.push({
				type: "compaction", ...base, summary: kind === "archive" ? dice.pick(["Archive. Sections: `¶user:`, `¶think:`, `¶ai:`", "Archive."]) : `Summary ${i}${dice.below(5) ? "" : " ¶think: folded\u2588¶ai: in"}`, shortSummary: "short",
				firstKeptEntryId: dice.below(5) ? ids(dice.below(i)) : "", tokensBefore: 100, tokensAfter: 10, method: kind === "archive" ? "snapcompact" : kind === "words" ? "soft" : "remote",
				...(dice.below(3) ? { providerReplayThroughEntryId: ids(dice.below(i)) } : {}), ...(kind === "words" ? {} : { preserveData: preserve(kind) }),
				...(dice.below(3) === 0 ? { details: { readFiles: ["a.ts"], modifiedFiles: ["src/b.ts"] } } : {}),
			});
		} else if (rare === 2 && dice.below(4) === 0) made.push({ type: "reset_boundary", ...base });
		else if (rare === 3 && dice.below(2)) made.push({ type: "custom", ...base, customType: "experimental_context_notes", data: { version: 1, text: `notes ${i}` } });
		else if (rare < 6) made.push({ type: "message", ...base, message: { role: "user", content: dice.pick([`  Please do ${i} `, `Long ${"words ".repeat(9)}${i}`, [{ type: "text", text: `First ${i}` }, { type: "text", text: "second" }], ""]), timestamp, ...(dice.below(5) === 0 ? { attribution: "agent" } : {}) } });
		else if (rare === 6) made.push({ type: "custom_message", ...base, customType: "note", content: `c${i}`, display: true, attribution: dice.pick(["user", "agent"]) });
		else made.push({ type: "message", ...base, message: { role: "assistant", api: "anthropic-messages", provider: "anthropic", model: "m", stopReason: "stop", usage, content: [{ type: "thinking", thinking: "t", thinkingSignature: "sig" }, { type: "text", text: `a${i}` }], timestamp } });
	}
	return made;
}

/** `#readerSummary` without the views that are drawn anew. */
function asRead(messages: any[], entries: any[], model: any, maxFrameDataBytes: number): any[] {
	const includeThinking = snapcompact.readerIncludesThinking(model);
	const readsImages = sendsImageInputOnWire(model);
	const takesText = !readsImages || snapcompact.readerTakesArchiveText(model);
	return messages.map(message => {
		if (message.role !== "compactionSummary") return message;
		const entry = entries.findLast(e => e.type === "compaction" && Date.parse(e.timestamp) === message.timestamp);
		const kept = snapcompact.getPreservedArchive(entry.preserveData);
		let view: snapcompact.ArchiveView | undefined;
		if (kept && takesText && !(readsImages && kept.text === undefined && kept.frames.length > 0)) view = snapcompact.viewWithoutFrames(entry.summary, kept, { includeThinking });
		else if (kept && !takesText && !includeThinking && snapcompact.archiveIncludesThinking(entry.summary, kept)) view = snapcompact.viewWithoutThinking(entry.summary, kept, entry.details);
		else if (!kept && !includeThinking && snapcompact.summaryIncludesThinking(message.summary)) view = { summary: snapcompact.textWithoutThinking(message.summary), archive: { frames: [], totalChars: 0, truncatedChars: 0 } };
		if (!view) return message;
		const blocks = snapcompact.historyBlocks(view.archive, { maxFrameDataBytes });
		const images = blocks.filter(b => b.type === "image");
		return { ...message, summary: view.summary, blocks: blocks.length ? blocks : undefined, images: images.length ? images : undefined };
	});
}

for (let i = 0; i < 45; i++) {
	const entries = branch(4 + dice.below(13), ["openai", "anthropic", "archive"][i % 3]!);
	const reads: Json[] = [];
	const contexts: unknown[] = [];
	const given = JSON.parse(JSON.stringify(entries));
	for (const model of [undefined, ...models]) {
		const maxFrameDataBytes = dice.pick([60, 300, 3_000_000]);
		const retainedMessageTokenBudget = dice.pick([10, 64_000]);
		const options = model ? { model, maxFrameDataBytes, retainedMessageTokenBudget } : {};
		const context = buildSessionContext(entries as never, undefined, undefined, options as never);
		if (model) context.messages = asRead(context.messages, entries, model, maxFrameDataBytes);
		reads.push(model ? { model: `${model.provider}/${model.id}`, frames: maxFrameDataBytes, prompts: retainedMessageTokenBudget } : {});
		contexts.push((recordedContext(context) as Json).messages);
	}
	calls.add("reads", [given, reads], contexts);
}
await calls.write(`${out}/compacted.txt`);
process.exit(0);
