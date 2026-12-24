/**
 * Records the functions that turn a session's messages into what the model reads, and those that make titles from them.
 *
 * <omb>/scripts/offline .. bun conversation.ts <omb>/packages/ca_contract_data/fixtures
 */
import "./scratch_only";
import type { AgentMessage } from "@oh-my-pi/pi-agent-core";
import type { AssistantMessage, Message } from "@oh-my-pi/pi-ai";
import * as messages from "@oh-my-pi/pi-coding-agent/session/messages";
import * as transcript from "@oh-my-pi/pi-coding-agent/session/transcript/messages";
import { skillPromptTitleInput, titleTextFromSkillPrompt } from "@oh-my-pi/pi-coding-agent/session/transcript/skill-title-input";
import { messageHasDisplayableThinking } from "@oh-my-pi/pi-coding-agent/session/transcript/thinking-display";
import * as preproc from "@oh-my-pi/pi-coding-agent/tiny/message-preproc";
import { goalContinuationActivity } from "@oh-my-pi/pi-coding-agent/goals/state";
import { Calls, Dice } from "./calls";

const calls = new Calls();
const dice = new Dice(23);
const maybe = (n: number, more: Record<string, unknown>): Record<string, unknown> => (dice.below(n) === 0 ? more : {});
const TEXTS = ["hello there", "", "  ", "fix the bug\n\n```ts\nlet a = 1\n```", "see <file>x</file> done", "a", "Straße 😀 done", ".", "word ".repeat(12), "deadbeefdeadbeefdeadbeefdeadbeef is the hash"];
const image = { type: "image", data: "QUJD", mimeType: "image/png" };
const text = () => ({ type: "text", text: dice.pick(TEXTS) });
const list = (make: () => unknown, most: number) => Array.from({ length: dice.below(most + 1) }, make);
const content = () => (dice.below(2) ? dice.pick(TEXTS) : list(() => (dice.below(4) === 0 ? structuredClone(image) : text()), 3));
let clock = 0;
const usage = () => ({ input: 5, output: 7, cacheRead: 0, cacheWrite: 0, totalTokens: 12, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } });
const block = (): unknown => {
	switch (dice.below(8)) {
		case 0: return { type: "thinking", thinking: dice.pick(TEXTS) };
		case 1: return { type: "thinking", thinking: dice.pick(TEXTS), thinkingSignature: "sig" };
		case 2: return { type: "redactedThinking", data: "zzz" };
		case 3: return { type: "toolCall", id: `t${dice.below(3)}`, name: dice.pick(["read", "bash"]), arguments: { path: dice.pick(["a.ts", "b.ts:5"]) } };
		case 4: return { type: "text", text: dice.pick(TEXTS), textSignature: "ts" };
		default: return text();
	}
};
const CUSTOM = ["note", "interrupted-thinking", "live-delegation", "live-ended", "skill-prompt", "irc:incoming", "collab-prompt", "video-attachment"];
const details = (type: string): Record<string, unknown> => {
	if (type === "live-delegation") return { details: dice.pick([{}, { conversation: [{ role: "user", text: "hi" }, { role: "x", text: "no" }, { role: "assistant", text: "yo <b>" }] }, { conversation: 5, whileBusy: true }]) };
	if (type === "skill-prompt") return maybe(2, { details: { name: "fix", args: dice.pick(["", "all of it"]), path: "/s", lineCount: 3, prompt: "body", ...maybe(3, { __queueChipText: "chip" }) } });
	if (type === "video-attachment") return { details: { index: 1, path: "/v.mp4", ...maybe(2, { videoId: "vid" }), ...maybe(2, { ref: 4 }), ...maybe(2, { keptPath: "/kept.mp4" }) } };
	return maybe(3, { details: { a: 1, ...maybe(2, { duringLiveCall: true }) } });
};
const message = (): AgentMessage => {
	const timestamp = ++clock;
	const attribution = maybe(2, { attribution: dice.pick(["user", "agent"]) });
	const made = (): Record<string, unknown> => {
		const kind = dice.below(20);
		if (kind < 5) return { role: "user", content: content(), ...attribution, timestamp, ...maybe(5, { steering: true }), ...maybe(6, { synthetic: true }), ...maybe(5, { duringLiveCall: true }) };
		if (kind < 10) {
			const stopReason = dice.pick(["stop", "stop", "toolUse", "aborted", "error", "length"]);
			return {
				role: "assistant", content: list(block, 4), api: "anthropic-messages", provider: "anthropic", model: "m", usage: usage(), stopReason, timestamp,
				...(stopReason === "aborted" || stopReason === "error" ? { errorMessage: dice.pick(["Interrupted by user", "Request was aborted", "boom", "__omp.silent_abort__"]) } : {}),
			};
		}
		if (kind < 12) return { role: "toolResult", toolCallId: "t1", toolName: "read", content: list(() => (dice.below(3) === 0 ? structuredClone(image) : text()), 2), isError: dice.below(3) === 0, timestamp };
		if (kind < 13) return { role: "developer", content: content(), ...attribution, timestamp };
		if (kind < 14) return { role: "bashExecution", command: "ls", output: dice.pick(TEXTS), exitCode: dice.pick([0, 1]), cancelled: dice.below(3) === 0, truncated: false, timestamp, ...maybe(4, { excludeFromContext: true }), ...maybe(4, { images: [image] }) };
		if (kind < 15) return { role: "pythonExecution", code: "1+1", output: dice.pick(TEXTS), exitCode: dice.pick([0, 1]), cancelled: dice.below(3) === 0, truncated: false, timestamp, ...maybe(4, { excludeFromContext: true }) };
		if (kind < 16) return { role: "fileMention", files: list(() => ({ path: dice.pick(["a", "b.png"]), content: dice.pick(TEXTS), ...maybe(3, { image }) }), 3), timestamp };
		if (kind < 17) return dice.below(2) ? { role: "branchSummary", summary: "sum", fromId: "x", timestamp } : { role: "compactionSummary", summary: "sum", tokensBefore: 5, timestamp, ...maybe(2, { liveVoiceOpen: true }) };
		const customType = dice.pick(CUSTOM);
		return { role: dice.below(8) === 0 ? "hookMessage" : "custom", customType, content: content(), display: dice.below(2) === 0, ...details(customType), ...attribution, timestamp, ...maybe(8, { excludeFromContext: true }), ...maybe(8, { steering: true }) };
	};
	return made() as unknown as AgentMessage;
};
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const model = { id: "m", provider: "anthropic", api: "anthropic-messages", compat: { supportsVideoRead: true } } as never;
for (let i = 0; i < 130; i++) {
	const given = fresh(Array.from({ length: dice.below(9) }, message));
	calls.add("convertToLlm", [given, false], messages.convertToLlm(fresh(given)));
	calls.add("convertToLlmWrapped", [given], messages.convertToLlm(messages.wrapSteeringForModel(fresh(given))));
	if (i % 4 === 0) calls.add("convertToLlm", [given, true], messages.convertToLlm(fresh(given), model));
	if (i % 4 === 1) {
		calls.add("buildReplanTitleContext", [given], messages.buildReplanTitleContext(fresh(given)));
		calls.add("buildTitleDriftTurns", [given], messages.buildTitleDriftTurns(fresh(given)));
		calls.add("goalContinuationActivity", [given], goalContinuationActivity(fresh(given)));
	}
	if (i % 4 === 2) {
		calls.add("replaceLlmImagesWithText", [messages.convertToLlm(fresh(given))], messages.replaceLlmImagesWithText(messages.convertToLlm(fresh(given)) as Message[], "[image]"));
		const other = fresh(given);
		if (other.length > 0) other[dice.below(other.length)] = dice.below(2) ? message() : { ...other[0]!, timestamp: 999 };
		calls.add("didSessionMessagesChange", [given, fresh(other)], messages.didSessionMessagesChange(fresh(given), fresh(other)));
	}
}
for (let i = 0; i < 220; i++) {
	const m = fresh(message());
	calls.add("operatorTitleText", [m], messages.operatorTitleText(fresh(m)) ?? null);
	calls.add("isUserWrittenPrompt", [m], messages.isUserWrittenPrompt(m));
	calls.add("isUserAuthoredMessage", [m], messages.isUserAuthoredMessage(m));
	calls.add("liveVoiceScopeChange", [m], messages.liveVoiceScopeChange(m) ?? null);
	calls.add("isLiveTranscriptMessage", [m], transcript.isLiveTranscriptMessage(m));
	calls.add("messageHasDisplayableThinking", [m, i % 2 === 0], messageHasDisplayableThinking(m, i % 2 === 0));
	const marked = fresh(m);
	messages.markDuringLiveCall(marked);
	calls.add("markDuringLiveCall", [m], marked);
	const bare = fresh(m);
	const count = messages.stripImagesFromMessage(bare);
	calls.add("stripImagesFromMessage", [m], [count, bare]);
	if (m.role === "custom") {
		calls.add("titleTextFromSkillPrompt", [m], titleTextFromSkillPrompt(m) ?? null);
		calls.add("isUserInvokedSkillPrompt", [m], transcript.isUserInvokedSkillPrompt(m as never));
		calls.add("isUserTurnInitiator", [m], transcript.isUserTurnInitiator(m as never));
	}
	if (m.role !== "assistant") continue;
	const a = m as AssistantMessage;
	calls.add("sanitizeAssistantForReparentedHistory", [a], messages.sanitizeAssistantForReparentedHistory(fresh(a)));
	calls.add("sanitizeRehydratedOpenAIResponsesAssistantMessage", [a], messages.sanitizeRehydratedOpenAIResponsesAssistantMessage(fresh(a)));
	calls.add("demoteInterruptedThinking", [a], messages.demoteInterruptedThinking(fresh(a)) ?? null);
	calls.add("isEmptyErrorTurn", [a], messages.isEmptyErrorTurn(a));
	calls.add("isEmptyAssistantStop", [a], messages.isEmptyAssistantStop(a));
	calls.add("assistantTurnProducedOutput", [a], messages.assistantTurnProducedOutput(a));
	calls.add("assistantTurnDelivered", [a], messages.assistantTurnDelivered(a));
	calls.add("titleContextWordCount", [a], messages.titleContextWordCount(a));
	calls.add("isSilentAbort", [a], transcript.isSilentAbort(a));
	calls.add("isUserInterruptAbort", [a], transcript.isUserInterruptAbort(a));
	calls.add("shouldRenderAbortReason", [a], transcript.shouldRenderAbortReason(a));
	for (const attempt of [0, 1, 2]) calls.add("resolveAbortLabel", [a, attempt], transcript.resolveAbortLabel(a, attempt));
}

for (const given of ["", "a", "a\na\na", "a\na\na\na", "a\n\n\n\n\nb", "x\nx\nx\nx\nx\ny\ny", "é".repeat(2100), `${"é".repeat(50)}\n${"z".repeat(5000)}`]) {
	calls.add("dedupeEphemeralReply", [given], messages.dedupeEphemeralReply(given));
	calls.add("dedupeEphemeralReply", [given, 40], messages.dedupeEphemeralReply(given, 40));
}
for (const value of [null, {}, { usage: 1 }, { input: 5, output: 3 }, usage(), { ...usage(), contextTokens: 99 }, { ...usage(), totalTokens: 0 }, { ...usage(), orchestration: { input: 1, output: 2, cacheRead: 3 } }, { input: 5, output: 3, cacheRead: 1, cacheWrite: 1 }])
	calls.call("usageContextTokens", messages.usageContextTokens, value);
for (const value of [null, {}, "x", { __queueChipText: "c" }, { __queueChipText: 5, a: 1 }, { __queueChipText: "c", a: 1, __other: 2 }]) {
	calls.add("readQueueChipText", [value], messages.readQueueChipText(value) ?? null);
	if (value !== null) calls.add("stripInternalDetailsFields", [value], messages.stripInternalDetailsFields(value) ?? null);
}
for (const value of [null, "hi", 5, true, {}, [], { customType: "x", content: "c" }, { customType: "", content: 5 }, { content: [{ type: "text", text: "a" }, image], display: false, details: { a: 1 }, attribution: "user" }, { content: null, display: "no", attribution: "x" }, { content: [{ type: "text" }] }, { customType: 5, content: { a: 1 } }])
	calls.call("normalizeCustomMessagePayload", (payload: unknown) => transcript.normalizeCustomMessagePayload(payload as never), value);
for (const input of [{}, { name: "a" }, { name: "a", args: " b " }, { args: "b" }, { prompt: "body\nmore" }, { name: "a", prompt: "p" }, { name: "a", args: "b", prompt: "p", queueChipText: "chip" }, { queueChipText: " " }]) calls.call("skillPromptTitleInput", skillPromptTitleInput as never as (value: unknown) => string, input);

const PARTS = ["<a>", "</a>", "<b x=1>", "</b>", "```", "```ts\n", "\n", "\n\n\n", " ", "\t", "word", "deadbeef0123456789abcdef", "0123456789012345678901234567890123456789", "😀", "é", "<user>", "</user>", "<chat-window>", "`c`", "~~~", "[", "# T"];
for (let i = 0; i < 70; i++) {
	const given = i % 10 === 0 ? dice.text(PARTS, 12).repeat(25) : dice.text(PARTS, 14);
	for (const placeholders of [false, true]) {
		calls.call("stripXmlBlocks", (value: string, on: boolean) => preproc.stripXmlBlocks(value, { placeholders: on }), given, placeholders);
		calls.call("stripCodeBlocks", (value: string, on: boolean) => preproc.stripCodeBlocks(value, { placeholders: on }), given, placeholders);
		calls.call("cleanTinyMessage", (value: string, on: boolean) => preproc.cleanTinyMessage(value, { placeholders: on }), given, placeholders);
	}
	calls.call("shortenHashes", preproc.shortenHashes, given);
	calls.call("truncateTinyMessage", (value: string, most: number) => preproc.truncateTinyMessage(value, most), given, 10 + dice.below(60));
	calls.call("preprocessTinyMessage", preproc.preprocessTinyMessage, given);
	calls.call("isPreformattedChatContext", preproc.isPreformattedChatContext, given);
	calls.call("stripChatScaffolding", preproc.stripChatScaffolding, given);
	calls.call("formatTitleUserMessage", preproc.formatTitleUserMessage, given);
}
await calls.write(`${process.argv[2]}/conversation.txt`);
