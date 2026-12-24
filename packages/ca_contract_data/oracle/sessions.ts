/**
 * Records session records, tool details and events as upstream writes them, damaged ones too, and whole session files
 * of every version with what upstream's loader and migrations make of them.
 *
 * <omb>/scripts/offline .. bun sessions.ts <omb>/packages/ca_contract_data/fixtures
 */
import "./scratch_only";
import type { FileEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { parseSessionContent } from "@oh-my-pi/pi-coding-agent/session/session-loader";
import { migrateToCurrentVersion } from "@oh-my-pi/pi-coding-agent/session/session-migrations";
import { toWireEvent } from "@oh-my-pi/pi-coding-agent/session/loop-end-wire";
import { serializeTitleSlot } from "@oh-my-pi/pi-coding-agent/session/session-title-slot";
import { strange, TEXT } from "../../ai/oracle/common";
import { details, entries, events, header, ISO } from "./samples";

const dir = process.argv[2]!;

// One line each: type, `known`, `raw` (kept as an unknown entry) or `any`, JSON, and what upstream makes of it.
const records: string[] = [];
const add = (type: string, kind: "known" | "raw" | "any", value: unknown): void => {
	records.push(`${type}\t${kind}\t${JSON.stringify(value)}`);
};
/** Members a record without which is still one, though `null` or a wrong type is not the same as none. */
const LOOSE = new Set(["activeLeafId", "configured", "perCallThinkingLevel", "forkedAt", "thinkingLevel", "timestamp", "cwd"]);
/** `strange`, but no unknown members in tables whose values have a type. */
function odd(value: unknown): unknown {
	return JSON.parse(JSON.stringify(strange(value)), (key, member) => {
		if (key === "displayTargets" || key === "extractedToolData") delete member["x-unknown"];
		return member;
	});
}
/** The value with each member removed, `null` and of a wrong type. */
function damage(type: string, value: object, needs: readonly string[]): void {
	add(type, "known", value);
	add(type, "known", odd(value));
	const members = value as Record<string, unknown>;
	for (const key of Object.keys(members)) {
		if (key === "type") continue;
		const { [key]: _gone, ...without } = members;
		const required = needs.includes(key);
		add(type, required ? (LOOSE.has(key) ? "any" : "raw") : "known", without);
		add(type, required ? "any" : "known", { ...members, [key]: null });
		add(type, required ? "any" : "known", { ...members, [key]: typeof members[key] === "number" ? "seven" : 7 });
	}
}
const base = ["id", "timestamp", "parentId", "activeLeafId"];
damage("header", header, ["id", "timestamp", "cwd", "forkedAt"]);
for (const [entry, needs] of entries) damage("entry", entry, [...base, ...needs]);
for (const odd of [{ type: "later", id: "x", 5: 1 }, {}, { type: 5 }, [1], 5, "text"]) add("entry", "raw", odd);
for (const [_tool, type, value] of details) {
	add(type, "known", value);
	add(type, "known", odd(value));
}
for (const event of events) {
	add("event", "known", event);
	add("wire", "known", toWireEvent(event));
}
await Bun.write(`${dir}/records.txt`, `${records.join("\n")}\n`);

// Whole files. New ids are random, so both sides name them after their place.
interface Case {
	name: string;
	content: string;
	lines: string[];
	titleSlot: unknown;
	malformed: number;
	invalidHeader: boolean;
	migrated: boolean;
}
const cases: Case[] = [];
function load(name: string, content: string): void {
	const read = parseSessionContent(content);
	const loaded: FileEntry[] = read.invalidHeader ? [] : read.entries;
	const before = new Set(loaded.map(entry => (entry as { id?: string }).id));
	const migrated = migrateToCurrentVersion(loaded);
	let text = loaded.map(entry => JSON.stringify(entry)).join("\n");
	for (const [at, entry] of loaded.entries()) {
		const id = (entry as { id?: string }).id;
		if (id && !before.has(id)) text = text.replaceAll(`"${id}"`, `"new-${at}"`);
	}
	const lines = text === "" ? [] : text.split("\n");
	cases.push({ name, content, lines, titleSlot: read.titleSlot ?? null, malformed: read.malformedRecords, invalidHeader: read.invalidHeader, migrated });
}
const jsonl = (...values: unknown[]): string => values.map(value => (typeof value === "string" ? value : JSON.stringify(value))).join("\n");

const all = entries.map(([entry]) => entry);
const tools = details.map(([toolName, _type, value], at) => ({
	type: "message",
	id: `t${at}`,
	parentId: null,
	timestamp: ISO,
	message: { role: "toolResult", toolCallId: `c${at}`, toolName, content: [{ type: "text", text: "x" }], details: value, isError: false, timestamp: at },
}));
const slot = serializeTitleSlot({ title: TEXT, source: "user", updatedAt: ISO });
load("version 3", `${jsonl(header, ...all, ...tools)}\n`);
load("version 3 with a title slot", `${slot}${jsonl(header, ...all)}\n`);
load("an empty title slot", `${serializeTitleSlot({ title: undefined, source: undefined, updatedAt: ISO })}${jsonl(header, all[0])}\n`);
load("a title slot before no header", `${slot}${jsonl(all[0])}\n`);
load("a title slot alone", slot);
const shuffled = [strange(header), ...all.map(strange), ...tools.map(strange)];
load("unknown members, other order", `${jsonl(...shuffled)}\n`);

const old = { type: "session", id: "old", timestamp: ISO, cwd: "/w" };
const text = (role: string, more: object = {}) => ({ type: "message", timestamp: ISO, message: { role, content: "c", timestamp: 1, ...more } });
const v1 = [
	{ ...old, provider: "p", modelId: "m", thinkingLevel: "off" },
	text("user"),
	text("hookMessage", { customType: "x", display: true }),
	{ type: "thinking_level_change", timestamp: ISO, thinkingLevel: "high" },
	{ type: "compaction", timestamp: ISO, summary: "s", firstKeptEntryIndex: 2, tokensBefore: 5 },
	{ type: "compaction", timestamp: ISO, summary: "s", tokensBefore: 5, firstKeptEntryIndex: 0 },
	{ type: "compaction", timestamp: ISO, summary: "s", firstKeptEntryIndex: 99, tokensBefore: 5 },
	{ type: "compaction", timestamp: ISO, summary: "s", firstKeptEntryIndex: 7, tokensBefore: 5 },
	{ type: "compaction", timestamp: ISO, summary: "s", firstKeptEntryIndex: 9, tokensBefore: 5 },
	text("user"),
	{ type: "compaction", timestamp: ISO, summary: "s", firstKeptEntryIndex: "2", tokensBefore: 5 },
	{ type: "model_change", timestamp: ISO, provider: "p", modelId: "m" },
	{ type: "later", x: { 5: 1, a: null } },
];
load("version 1", `${jsonl(...v1)}\n`);
load("version 1 that says so", `${jsonl({ ...old, version: 1 }, ...v1.slice(1))}\n`);
load("version 1 with ids", `${jsonl({ parentId: 5, id: "q", ...old }, { id: "a", ...text("user") }, { parentId: "z", ...text("user") })}\n`);
const v2 = [{ ...old, version: 2 }, { ...text("hookMessage", { customType: "x", display: true }), id: "a", parentId: null }, { ...text("user"), id: "b", parentId: "a" }];
load("version 2", `${jsonl(...v2)}\n`);
load("version 2 without ids", `${jsonl(v2[0], ...v1.slice(1))}\n`);
load("version 3 without ids", `${jsonl({ ...old, version: 3 }, ...v1.slice(1))}\n`);
load("version 3 with an id somewhere", `${jsonl({ ...old, version: 3 }, v1[1], v2[2])}\n`);
load("version 3 with empty ids", `${jsonl({ ...old, version: 3 }, { ...text("user"), id: "" })}\n`);
load("a later version", `${jsonl({ ...old, version: 4 }, v2[1])}\n`);
load("a later version without ids", `${jsonl({ ...old, version: 4 }, v1[1])}\n`);
for (const version of [null, "3", "2", "x", true, 2.5]) load(`version ${JSON.stringify(version)}`, `${jsonl({ ...old, version }, ...v2.slice(1))}\n`);
load("two headers", `${jsonl({ ...old, version: 2 }, v2[1], { ...old, version: 1, id: "second" })}\n`);
load("a header alone", jsonl({ ...old, version: 3 }));

const good = [{ ...old, version: 3 }, v2[2]] as const;
load("nothing", "");
load("blank lines", "\n \r\n\t\n");
load("no newline at the end", jsonl(...good));
load("blank lines between, CRLF", `\n${JSON.stringify(good[0])}\r\n\r\n  ${JSON.stringify(good[1])}  \r\n`);
load("a cut last line", `${jsonl(...good)}\n{"type":"message","id":"c","mess`);
load("a damaged line", jsonl(good[0], '{"type":"message",,}', good[1], ""));
load("a damaged header", jsonl('{"type":"session"', good[1], ""));
load("only damage", "{\n}\n");
load("text behind a record", `${JSON.stringify(good[0])} x\n${JSON.stringify(good[1])}\n`);
load("two records in a line", `${JSON.stringify(good[0])}${JSON.stringify(good[1])}\n${JSON.stringify(good[1])}\n`);
load("a record over two lines", `${JSON.stringify(good[0], null, 1)}\n${JSON.stringify(good[1])}\n`);
load("no session", jsonl({ type: "message", id: "a" }, good[0], ""));
load("a header without id", jsonl({ type: "session", version: 3 }, good[1], ""));
load("a header with a number as id", jsonl({ type: "session", id: 5 }, good[1], ""));
load("odd records", jsonl(good[0], [1], 5, '"t"', true, good[1], ""));
load("numbers and escapes", jsonl(good[0], '{"type":"custom","customType":"\\u0041\\/","data":[1.0,1e2,-0,1E400,12345678901234567890,0.1e-7],"id":"n","parentId":null,"timestamp":"t"}', ""));
load("a member twice", jsonl(good[0], '{"type":"label","id":"a","targetId":"x","parentId":null,"timestamp":"t","id":"b"}', ""));
load("number keys", jsonl(good[0], '{"type":"custom","customType":"c","data":{"b":1,"2":1,"1":2,"01":3,"-1":4,"4294967295":5,"4294967294":6},"id":"n","parentId":null,"timestamp":"t"}', ""));
const half = "a\ud83d", other = "\ude00b";
load(
	"lone surrogates",
	jsonl(
		{ ...good[0], title: half, [half]: other },
		{ type: "custom", customType: half, data: { [half]: [half, other, "\ud83d\ude00", { [other]: "\\ud83d" }], [`a${other}`]: 1 }, id: "s1", parentId: null, timestamp: ISO },
		{ type: "message", id: "s2", parentId: "s1", timestamp: ISO, message: { role: "user", content: `${half}"\n`, timestamp: 1 } },
		{ type: "later", id: other, x: half },
		'{"type":"label","id":"s3","parentId":"s2","timestamp":"t","targetId":"s1","label":"\\uD83D\\ufdd0 \\uDE00\\uD83D"}',
		'{"type":"label","id":"s4","parentId":"s3","timestamp":"t","targetId":"s1","label":"\\uD83D\\uDE00"}',
		"",
	),
);
load("a deep record", jsonl(good[0], `{"type":"custom","customType":"c","data":${"[".repeat(500)}${"]".repeat(500)},"id":"n","parentId":null,"timestamp":"t"}`, ""));
await Bun.write(`${dir}/files.txt`, `${cases.map(value => JSON.stringify(value)).join("\n")}\n`);

// Title slots for titles around the size limit.
const slots: string[] = [];
for (const title of [undefined, "", "t", TEXT, "x".repeat(300), "é".repeat(200), "\u{1f600}".repeat(80), '"'.repeat(150), "\x01".repeat(60), `${"x".repeat(148)}\u{1f600}\u{1f600}`])
	for (const source of [undefined, "auto", "user"] as const) slots.push(JSON.stringify([title ?? null, source ?? null, ISO, serializeTitleSlot({ title, source, updatedAt: ISO })]));
await Bun.write(`${dir}/title_slots.txt`, `${slots.join("\n")}\n`);
console.log(`${records.length} records, ${cases.length} files, ${slots.length} slots`);
