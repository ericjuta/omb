/**
 * Records the contexts of made-up sessions from which parts were taken out (`shake-delta-v1`): each kind of edit, before
 * and after a compaction and a `/clear`, edits that are damaged, and texts that were cut when they were stored.
 *
 * <omb>/scripts/offline .. TZ=UTC bun shake.ts <omb>/packages/ca_sessions/fixtures
 */
import "../../ca_contract_data/oracle/scratch_only";
import type { ProgressiveShakeItem, ShakeRegion } from "@oh-my-pi/pi-agent-core/compaction";
import { buildSessionContext } from "@oh-my-pi/pi-coding-agent/session/session-context";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { persistedText } from "@oh-my-pi/pi-coding-agent/session/session-persistence";
import { projectShakeBranch, shakePlanDelta } from "@oh-my-pi/pi-coding-agent/session/shake-delta";
import { Calls } from "../../ca_contract_data/oracle/calls";
import { recordedContext } from "./contexts";

const out = process.argv[2]!;
const calls = new Calls();
type Json = Record<string, unknown>;
const TIME = "2026-12-24T10:00:00.000Z";
const usage = { input: 9, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 14, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const text = (value: string): Json => ({ type: "text", text: value });
const image = { type: "image", data: "QUFB", mimeType: "image/png" };
const said = (id: string, message: Json): Json => ({ type: "message", id, message: { timestamp: 5, ...message } });
const reply = (id: string, content: Json[], more: Json = {}): Json => said(id, { role: "assistant", api: "anthropic-messages", provider: "anthropic", model: "m", stopReason: "stop", usage, content, ...more });
const result = (id: string, call: string, content: Json[], more: Json = {}): Json => said(id, { role: "toolResult", toolCallId: call, toolName: "read", isError: false, content, ...more });
const call = (id: string, path: string): Json => ({ type: "toolCall", id, name: "read", arguments: { path } });
const LONG = "é😀 long words\n".repeat(3);

/** A session with everything that an edit can name. */
const story = (): Json[] => [
	said("u1", { role: "user", content: `Start 😀 ${LONG} end` }),
	reply("a1", [{ type: "thinking", thinking: "why", thinkingSignature: "sig" }, text(`I look. ${LONG}`), call("c1", "a.ts"), call("c2", "b.ts")], { stopReason: "toolUse" }),
	result("r1", "c1", [text("first"), image, text("last é")], { details: { images: [image, { type: "x" }], totalLines: 3 } }),
	result("r2", "c2", [text(LONG)], { useless: true }),
	said("u2", { role: "user", content: [image, text("See this"), text(`and ${LONG}`)] }),
	{ type: "custom_message", id: "n1", customType: "note", content: [image], display: true },
	{ type: "custom_message", id: "n2", customType: "interrupted-thinking", content: "Your reasoning was stopped", display: false },
	{ type: "custom_message", id: "n3", customType: "note", content: `begin ${LONG}`, display: true },
	reply("a2", [text("Again"), call("c3", "a.ts")], { stopReason: "toolUse", contextSnapshot: { promptTokens: 50, nonMessageTokens: 7 } }),
	result("r3", "c3", [text("newer")]),
	said("f1", { role: "fileMention", files: [{ path: "p.png", content: "", image }] }),
	reply("a3", [text("Done")]),
];
const chain = (list: Json[]): SessionEntry[] => list.map((e, i) => ({ timestamp: TIME, parentId: i ? list[i - 1]!.id : null, ...e })) as never;
const shake = (id: string, data: unknown): Json => ({ type: "custom", customType: "shake-delta-v1", id, data });
const compaction = (kept: string): Json => ({ type: "compaction", id: "k1", summary: "What was", firstKeptEntryId: kept, tokensBefore: 100 });
const clear: Json = { type: "reset_boundary", id: "z1" };

/** The edits that upstream itself writes for these regions. */
const planned = (list: Json[], regions: [Json, string, ("compact" | "elide" | "collapse")?][]): Json[] => {
	const entries = chain(list);
	const find = (id: unknown) => entries.find(e => e.id === id);
	const items = regions.map(([r, replacement, level]) => ({
		region: { originalText: "", ...r, entry: find(r.entry), ...(r.assistantEntry ? { assistantEntry: find(r.assistantEntry) } : {}) } as unknown as ShakeRegion,
		replacement, replacementTokens: 3, level: level ?? "elide", regionNumber: 1, score: 0,
	})) as ProgressiveShakeItem[];
	return shakePlanDelta(items).ops as unknown as Json[];
};
const span = (kind: "block" | "prose", entry: string, blockIndex: number, whole: string, from: number, to: number): Json => ({ kind, entry, blockIndex, start: from, end: to, tokens: 40, originalText: whole.slice(from, to) });
const s = story();
const user1 = `Start 😀 ${LONG} end`;
const EDITS: Record<string, unknown[]> = {
	prune: [{ kind: "prune", entryId: "r1", toolCallId: "c1", notice: "[Superseded by a newer read of this file]" }],
	images: ["r1", "u2", "n1", "f1", "u1"].map(entryId => ({ kind: "images", entryId })),
	thinking: [{ kind: "thinking", entryId: "a1" }, { kind: "thinking", entryId: "u1" }],
	note: [{ kind: "suppressNote", entryId: "n2" }, { kind: "suppressNote", entryId: "n1" }],
	result: planned(s, [[{ kind: "toolResult", entry: "r1", toolCallId: "c1" }, "[gone 1]"], [{ kind: "toolResult", entry: "r2", toolCallId: "c2" }, "short", "compact"]]),
	spans: planned(s, [
		[span("block", "u1", -1, user1, 0, 5), "S"], [span("prose", "u1", -1, user1, 9, user1.length - 4), "[prose]"], [span("block", "a1", 1, `I look. ${LONG}`, 8, 41), "[block]"],
		[span("prose", "u2", 2, `and ${LONG}`, 4, 4 + LONG.length), "x"], [span("block", "n3", -1, `begin ${LONG}`, 6, 30), "y"],
	]),
	exchange: planned(s, [[{ kind: "toolExchange", entry: "r1", assistantEntry: "a1", toolCallId: "c1", toolName: "read", callTokens: 30 }, "gone — recover: local://1.log", "collapse"], [{ kind: "thinking", entry: "a1" }, ""]]),
	// The block is one place further back than the edit says.
	moved: planned(s, [[span("prose", "u2", 2, `and ${LONG}`, 4, 20), "moved"]]).map(op => ({ ...op, blockIndex: 1 })),
};
const damaged: unknown[] = [
	null, 5, "x", {}, { kind: "prune" }, { kind: "prune", entryId: "r1" }, { kind: "prune", entryId: "r1", toolCallId: "other", notice: "n" }, { kind: "prune", entryId: "u1", toolCallId: "c1", notice: "n" }, { kind: "prune", entryId: "gone", toolCallId: "c1", notice: "n" },
	{ kind: "images" }, { kind: "images", entryId: 7 }, { kind: "unknown", entryId: "u1", replacement: "", replacementTokens: 1, level: "elide" }, { kind: "toolCallArg", entryId: "a1", replacement: "x", replacementTokens: 1, level: "elide" },
	...EDITS.result!.flatMap(op => [{ ...(op as Json), digest: "0" }, { ...(op as Json), level: "other" }, { ...(op as Json), replacementTokens: -1 }, { ...(op as Json), toolCallId: "c9" }]),
	...EDITS.spans!.flatMap(op => [{ ...(op as Json), digest: "0" }, { ...(op as Json), end: 1e9 }, { ...(op as Json), start: 1.5 }, { ...(op as Json), blockIndex: -2 }, { ...(op as Json), blockIndex: 77, digest: "1" }, { ...(op as Json), start: 9, end: 9 }, { ...(op as Json), end: 2 ** 60 }, { ...(op as Json), persisted: { end: 5, digest: "x" } , digest: "0" }]),
	...EDITS.exchange!.flatMap(op => [{ ...(op as Json), assistantId: "a2", kind: "toolExchange" }, { ...(op as Json), assistantId: "none", kind: "toolExchange" }, { ...(op as Json), toolName: "bash" , kind: "toolExchange" }]),
];
const snapshot = { promptTokens: 90, nonMessageTokens: 10, toolSchemaTokens: 4 };
const ANCHORS: unknown[] = [{ entryId: "a2", tokensRemoved: 11, contextSnapshot: snapshot }, { entryId: "a3", tokensRemoved: 11, contextSnapshot: snapshot }, { entryId: "a3", tokensRemoved: 1.5, contextSnapshot: snapshot }, { entryId: "a3", tokensRemoved: 1, contextSnapshot: { ...snapshot, compactionEpoch: "x" } }, { entryId: "u1", tokensRemoved: 1, contextSnapshot: snapshot }, 5];

const record = (list: Json[], options: Json = {}): void => {
	const entries = chain(list);
	const given = JSON.parse(JSON.stringify(entries));
	calls.add("context", [given, options], recordedContext(buildSessionContext(entries, undefined, undefined, options as never)));
};
for (const ops of Object.values(EDITS)) {
	const mark = shake("s1", { at: 1000, ops });
	record([...story(), mark]);
	record([...story(), mark], { transcript: true });
	record([...story(), mark, compaction("a1")]);
	record([...story(), compaction("a1"), mark]);
	record([...story(), mark, clear, said("u9", { role: "user", content: "New" })]);
	record([...story(), clear, mark, said("u9", { role: "user", content: "New" })]);
	// An edit reaches only what came before it.
	record([...story().slice(0, 1), mark, ...story().slice(1)]);
	record([...story(), mark, shake("s2", { at: 2000, ops })]);
}
for (const op of damaged) record([...story(), shake("s1", { at: 1000, ops: [op, ...EDITS.prune!] })]);
for (const anchor of ANCHORS) record([...story(), shake("s1", { at: 1000, ops: EDITS.prune, anchor }), shake("s2", { at: 1001, ops: [], anchor })]);
for (const data of [undefined, null, 5, {}, { at: -1, ops: EDITS.prune }, { at: "1", ops: EDITS.prune }, { at: 1 }, { at: 1, ops: {} }]) record([...story(), shake("s1", data)]);
{
	// Two passes over one text, and pictures that go after a text was replaced.
	const first = planned(story(), [[span("block", "u1", -1, user1, 0, 5), "S"]]);
	const view = projectShakeBranch(chain([...story(), shake("s1", { at: 1000, ops: first })])) as unknown as { message: { content: string } }[];
	const later = view[0]!.message.content;
	const second = planned([said("u1", { role: "user", content: later })], [[span("prose", "u1", -1, later, 0, later.length), "all of it"]]);
	record([...story(), shake("s1", { at: 1000, ops: first }), shake("s2", { at: 1001, ops: second })]);
	record([...story(), shake("s1", { at: 1000, ops: EDITS.result }), shake("s2", { at: 1001, ops: EDITS.images })]);
	record([...story(), shake("s1", { at: 1000, ops: EDITS.exchange }), shake("s2", { at: 1001, ops: EDITS.prune })]);
	record([...story(), shake("s1", { at: 1000, ops: EDITS.prune }), shake("s2", { at: 1001, ops: EDITS.result })]);
}
{
	// The file has only the beginning of a long text; the edits were made for all of it. omb makes the same text itself.
	const long = "0123456789".repeat(90_000);
	const list = (value: string): Json[] => [result("r1", "c1", [text(value)]), said("u1", { role: "user", content: value }), said("u2", { role: "user", content: value })];
	const ops = planned(list(long), [[{ kind: "toolResult", entry: "r1", toolCallId: "c1" }, "brief result", "compact"], [span("prose", "u1", -1, long, 0, long.length), "brief"], [span("block", "u2", -1, long, 6, long.length - 6), "block"]]);
	const shown = projectShakeBranch(chain([...list(persistedText(long)), shake("s1", { at: 1000, ops })])) as unknown as { message: { content: unknown } }[];
	calls.add("cut", [ops], shown.slice(0, 3).map(e => e.message.content));
}
await calls.write(`${out}/shake.txt`);
