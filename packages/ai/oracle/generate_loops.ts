/** Calls of its own for the recording `loops`: texts that repeat a little, a lot or not at all, in random pieces. */
import "./offline_only";
import { test } from "bun:test";
import type { AssistantMessage, AssistantMessageEvent, Context } from "../src/types";
import { AssistantMessageEventStream } from "../src/utils/event-stream";
import { applyGlyphCodec, decodeGlyphText, encodeGlyphText } from "../src/utils/glyph-codec";
import { ToolCallLoopGuard } from "../src/utils/tool-call-loop-guard";
import { ToolInputLoopDetector } from "../src/utils/tool-input-loop";
import { isReasoningSummaryHeader, ThinkingLoopDetector } from "../src/utils/thinking-loop";
import { one, pick, some } from "./random";

const UNITS = ["ab", "I will check. ", "?!", "0", " ", "Still writing...\n", "—", "é𝄞 ", "确认一下。", "\n", "🙂", "12 ", "the parser reads the header and then the body of the file ", "x".repeat(70)];
const WORDS = "just doing it pushing ahead maintaining momentum keeping focus moving forward staying on task verifying the result again and confirming that all is well before taking the next careful step".split(" ");
const FRESH = "parser token buffer cursor window lease socket replay header schema digest cache tenant budget ledger prompt anchor tunnel matrix quorum".split(" ");
const CHINESE = [..."我需要确认这个结果然后继续下一步检查所有的文件是否正确并且完成任务"];
const TITLES = ["**Confirming Safety**", "## Verifying Completion", "***Maintaining Momentum***"];
const ROWS = ['{"name": "a", "size": 12, "tags": ["x", "y"], "description": "a long text about the thing in question"},', "| a | b | c |\n|---|---|---|\n| one of these things | two | three |", "const x = foo(bar, baz);\n    return x;\n```ts\nfn main() {\n}\n```"];

const words = (from: readonly string[], n: number) => Array.from({ length: n }, () => one(from)).join(" ");
const base = "Let me confirm that the change is safe and that every test still passes before I go on with the next step of the work";

function paragraph(kind: number): string {
	switch (kind) {
		case 0: return words(WORDS, 14 + pick(20));
		case 1: return `${base}${one([".", " now.", " again.", ""])}`;
		case 2: return `${words([...WORDS, ...FRESH], 20)} src/${one(FRESH)}/${one(FRESH)}/${one(FRESH)}.ts and \`${one(FRESH)}\``;
		case 3: return one(ROWS);
		case 4: return Array.from({ length: 40 + pick(40) }, () => one(CHINESE)).join("");
		default: return words(FRESH, 25);
	}
}

function text(): string {
	if (pick(3) === 0) {
		const unit = one(UNITS) + (pick(3) === 0 ? one(UNITS) : "");
		return paragraph(5) + one(["", "\n\n"]) + unit.repeat(1 + pick(Math.ceil(2600 / unit.length))) + one(["", unit.slice(0, 1), " end"]);
	}
	const kinds = one([[0], [1], [4], [0, 1], [2], [0, 5], [3], [0, 1, 2, 3, 4, 5], [1, 5]]);
	return Array.from({ length: 4 + pick(20) }, () => (pick(4) === 0 ? `${one(TITLES)}\n\n` : "") + paragraph(one(kinds))).join(one(["\n\n", "\n \n", "\n\n\n", "\n"]));
}

const pieces = (text: string, most: number): string[] => {
	const chars = [...text];
	const out: string[] = [];
	for (let at = 0; at < chars.length; ) {
		const n = 1 + pick(most);
		out.push(chars.slice(at, at + n).join(""));
		at += n;
	}
	return out;
};

const ARGUMENTS = [
	{ path: "src/a1.ts" }, { path: "src/a2.ts" }, { command: "sleep 10", timeout: 10 }, { command: "sleep 11", timeout: 12 }, { command: "cat x9/y1.ts 12", i: "look" }, { command: "cat x9/y1.ts 13", i: "see" },
	{ b: 1, a: [1, { d: "n 5", c: null }] }, { a: [2, { c: null, d: "n 6" }], b: 3 }, { filePath: "f1", pageIndex: 3 }, { filePath: "f1", pageIndex: 4 }, { offset: 1, text: "v1" }, {}, { text: "\u96ea".repeat(500) },
];
const NOTES = ["", "", "Checking again.", "Checking  again.\n", "Step 1"];

const usage = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } });
// Marks are written with escapes: a tool that hides such characters may change the plain ones.
const GLYPHS = ["\ue0a0", "\uf8ff", "\u{f0000}", "\u{100000}", "\u{10fffd}", "\ud7ff", "\uf900", "\u27e6", "\u27e6E\u27e7", "\u27e6Ue0a0\u27e7", "\u27e6UF0000\u27e7", "\u27e6U110000\u27e7", "\u27e6U12\u27e7", "\u27e6Uzz\u27e7", "\u27e7", "E", "U", "e0", "text ", "\u27e6U", "\u27e6E", "0a0\u27e7", "\u{1f642}"];
const glyphs = (most: number) => some(GLYPHS, most).join("");

test("loops", () => {
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 2000); i++) {
		const chars = [...text()];
		const detector = pick(4) === 0 ? new ThinkingLoopDetector(false) : new ThinkingLoopDetector();
		const size = one([1, 7, 40, 300, 3000]);
		let said: string | null = null;
		for (let at = 0; at < chars.length && said === null;) {
			const n = 1 + pick(size);
			said = detector.push(chars.slice(at, at + n).join(""));
			at += n;
		}
		if (said === null) detector.flush();
		isReasoningSummaryHeader(one([...TITLES, "# x", "#x", "**a** b", "****", "*****", "** **", "####### x", "#\t y"]));
	}
}, 600_000);

test("tool input loops", () => {
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 2000) / 20; i++) {
		const separator = one(["\n", "\\n"]);
		const detector = new ToolInputLoopDetector(separator);
		const wide = pick(3) === 0;
		const block = Array.from({ length: 1 + pick(10) }, () => (wide ? "\u00e9x".repeat(900) : one(["", "a", " .", "row", "\u{1f642}"])) + pick(4));
		const lines = [...Array.from({ length: pick(12) }, () => `start ${pick(5)}`)];
		const copies = wide ? 14 + pick(25) : Math.ceil(1100 / block.length) + pick(3) - 1;
		for (let n = 0; n < copies; n++) lines.push(...block);
		if (pick(4) === 0) lines[pick(lines.length)] = "other";
		for (const piece of pieces(lines.join(separator) + separator, one([3, 40, 4000]) * (wide ? 100 : 1))) if (detector.push(piece)) break;
	}
}, 600_000);

test("tool call loops", () => {
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 2000) / 4; i++) {
		const guard = new ToolCallLoopGuard({ threshold: one([0, 1, 2, 3, 3, 4]), exemptTools: some(["job", "wait"], 2) });
		const from = some(ARGUMENTS, 2).concat(one(ARGUMENTS));
		const names = one([["read"], ["read", "job"], ["job"], ["wait", "bash"], ["read", "bash", "job"]]);
		const odd = one([0, 0, 1, 2]);
		for (let turn = 0; turn < 3 + pick(8); turn++) {
			const calls = Array.from({ length: pick(6) === 0 ? 0 : 1 + pick(2) }, (_, at) => ({ type: "toolCall" as const, id: `c${at}`, name: one(names), arguments: one(from) as Record<string, unknown> }));
			const message = { role: "assistant", content: [...(pick(2) ? [{ type: "text", text: one(NOTES) }] : []), ...calls], api: "a", provider: "p", model: "m", usage: usage(), stopReason: "toolUse", timestamp: 1 } as unknown as AssistantMessage;
			const toolResults = calls.filter(() => pick(8) !== 0).map(call => ({ role: "toolResult" as const, toolCallId: call.id, toolName: call.name, content: [{ type: "text" as const, text: one(["ok", "no such file\n  x", "\u{1f642} ".repeat(150)]) }], isError: false, timestamp: 2, ...(pick(odd === 1 ? 2 : 6) === 0 ? { useless: true } : {}), ...(pick(odd === 1 ? 2 : 8) === 0 ? { noop: true } : {}) }));
			guard.recordTurn({ message, toolResults, injectedContext: pick(9) === 0, unresolvedToolCallIds: calls.filter(() => odd === 2 || pick(9) === 0).map(call => call.id) } as never);
		}
	}
}, 600_000);

test("glyphs", async () => {
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 2000); i++) {
		encodeGlyphText(glyphs(8));
		decodeGlyphText(glyphs(8));
	}
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 2000) / 8; i++) {
		const context = {
			...(pick(2) ? { systemPrompt: some(["plain", glyphs(3)], 2) } : {}),
			messages: Array.from({ length: pick(5) }, (_, at): unknown => one([
				{ role: "user", content: glyphs(4), timestamp: at },
				{ role: "user", content: [{ type: "text", text: glyphs(4) }, { type: "image", data: "aGk=", mimeType: "image/png" }], timestamp: at },
				{ role: "developer", content: glyphs(3), timestamp: at },
				{ role: "assistant", content: [{ type: "thinking", thinking: glyphs(3) }, { type: "text", text: glyphs(3) }, { type: "toolCall", id: "c", name: "read", arguments: { path: glyphs(3), list: [glyphs(2), 1, null] } }], api: "a", provider: "p", model: "m", usage: usage(), stopReason: "stop", timestamp: at },
				{ role: "toolResult", toolCallId: "c", toolName: "read", content: [{ type: "text", text: glyphs(4) }], isError: false, timestamp: at },
			])),
			...(pick(2) ? { tools: [{ name: "read", description: glyphs(3), parameters: { type: "object", properties: { path: { type: "string", description: glyphs(2) } } } }] } : {}),
		} as unknown as Context;
		const codec = applyGlyphCodec(context);
		const inner = new AssistantMessageEventStream();
		const outer = codec.wrap(inner);
		const partial = { role: "assistant", content: [] as Record<string, unknown>[], api: "a", provider: "p", model: "m", usage: usage(), stopReason: "stop", timestamp: 1 } as unknown as AssistantMessage;
		const send = (event: object) => inner.push(event as AssistantMessageEvent);
		send({ type: "start", partial });
		for (let index = 0; index < pick(4); index++) {
			const text = glyphs(9);
			const kind = one(["text", "text", "thinking", "toolcall"]);
			const block: Record<string, unknown> = kind === "toolcall" ? { type: "toolCall", id: `c${index}`, name: "read", arguments: {} } : { type: kind, [kind]: "" };
			(partial.content as unknown[]).push(block);
			send({ type: `${kind}_start`, contentIndex: index, partial });
			const json = JSON.stringify({ path: text });
			for (const delta of pieces(kind === "toolcall" ? json : text, 5)) {
				if (kind !== "toolcall") block[kind] += delta;
				send({ type: `${kind}_delta`, contentIndex: index, delta, partial });
			}
			if (kind === "toolcall") block.arguments = { path: text };
			if (pick(5) !== 0) send({ type: `${kind}_end`, contentIndex: index, ...(kind === "toolcall" ? { toolCall: block } : { content: text }), partial });
		}
		send({ type: "done", reason: "stop", message: partial });
		for await (const _ of outer) { /* read to the end */ }
	}
}, 600_000);
