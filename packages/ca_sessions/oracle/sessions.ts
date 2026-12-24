/**
 * Records what upstream makes of session files: names, lists, continuations, stored entries and contexts.
 *
 * <omb>/scripts/offline .. bun sessions.ts <omb>/packages/ca_sessions/fixtures
 */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { BlobStore } from "@oh-my-pi/pi-coding-agent/session/blob-store";
import { buildSessionContext, getRestorableSessionModels } from "@oh-my-pi/pi-coding-agent/session/session-context";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { findRecentSessionContinuation, findSessionContinuation, isEmptySession, listSessionsReadOnly, parseSessionFileName, readSessionInfo, sessionDisplayName } from "@oh-my-pi/pi-coding-agent/session/session-listing";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { parseTerminalBreadcrumb, sessionDirForCwd, sessionDirNamesForCwd } from "@oh-my-pi/pi-coding-agent/session/session-paths";
import { prepareEntryForPersistence } from "@oh-my-pi/pi-coding-agent/session/session-persistence";
import { FileSessionStorage } from "@oh-my-pi/pi-coding-agent/session/session-storage";
import { Calls, Dice } from "../../ca_contract_data/oracle/calls";
import { entries as samples, header as sampleHeader } from "../../ca_contract_data/oracle/samples";
import { recordedContext } from "./contexts";

const out = process.argv[2]!;
const scratch = process.env.ORACLE_SCRATCH!;
const calls = new Calls();
const work = path.join(scratch, "sessions");
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const sha = (text: string | Uint8Array): string => new Bun.CryptoHasher("sha256").update(text).digest("hex");

// ---- names ------------------------------------------------------------------------------------
const home = process.env.HOME!;
const tmp = process.env.TMPDIR!;
for (const rest of ["", "/a", "/a/b c", "/a-b/c:d", "/é/x\\y"]) {
	calls.add("homeDir", [rest], path.basename(sessionDirForCwd(home + rest, "/r")));
	calls.add("tmpDir", [rest], path.basename(sessionDirForCwd(tmp + rest, "/r")));
}
for (const cwd of ["/", "/srv", "/srv/a b/c:d", "/srv/éé--x-/", `/srv/${"long-".repeat(30)}`, "/srv/...", "/srv/../opt/./x"]) calls.add("dirNames", [cwd], [...sessionDirNamesForCwd(cwd)]);
for (const name of [
	"2026-10-26T18-29-27-740Z_0199.jsonl", "/a/2026-10-26T18-29-27-740Z_a_b.jsonl", "2026-10-26T18-29-27-740Z_.jsonl", "2026-13-26T18-29-27-740Z_x.jsonl", "2026-10-26T18-29-27-740Z_x.json",
	"current.jsonl", "", "2026-10-26T18:29:27.740Z_x.jsonl", "é026-10-26T18-29-27-740Z_x.jsonl", "2026-02-31T00-00-00-000Z_x.jsonl",
]) calls.add("fileName", [name], parseSessionFileName(name) ?? null);
for (const text of ["", "/a", "/a\n/b.jsonl", "/a\n/b.jsonl\nfresh\ncwdstat 1 2\n", "\n /a \n b\ncwdstat 1\n", "/a\n/b\ncwdstat  2 3", "/a\n/b\ncwdstat 5 6 7\nfresh ", "/a\r\n/b\r\nfresh\r\n"])
	calls.add("breadcrumb", [text], parseTerminalBreadcrumb(text));

// ---- stored entries ---------------------------------------------------------------------------
// `@@a*9@@` stands for nine times `a`.
const fill = (text: string): string => text.replace(/@@(.+?)\*(\d+)@@/gs, (_, piece: string, n: string) => piece.repeat(Number(n)));
const wide = "@@AAAA*400@@";
const usage = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, totalTokens: 10, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const reply = (more: object) => ({ role: "assistant", content: [], api: "openai-responses", provider: "openai", model: "m", usage, stopReason: "stop", timestamp: 5, ...more });
const message = (m: object) => ({ type: "message", id: "e1", parentId: null, timestamp: "2026-12-23T01:02:03.004Z", message: m });
const image = (data = wide) => ({ type: "image", data, mimeType: "image/png" });
const stored: object[] = [
	...samples.map(([entry]) => entry),
	message({ role: "user", content: "@@x*500000@@", timestamp: 1 }),
	message({ role: "user", content: "@@x*500001@@", timestamp: 1 }),
	message({ role: "user", content: "a@@😀*250001@@", timestamp: 1 }),
	message({ role: "user", content: [{ type: "text", text: "@@é*600000@@" }, image(), image("AAAA")], timestamp: 1 }),
	message({ role: "toolResult", toolCallId: "c", toolName: "read", content: [image(), { type: "text", text: "t" }], isError: false, timestamp: 1, details: { images: [image()], url: `data:image/png;base64,${wide}`, image_url: `data:image/png;base64,${wide}`, content: "@@y*500001@@" } }),
	message(reply({ content: [{ type: "text", text: "a", partialJson: "{" }, { type: "thinking", thinking: "t", thinkingSignature: "@@s*600000@@" }, { type: "toolCall", id: "1", name: "n", arguments: { a: "@@x*500001@@" }, partialJson: "{\"a\":1" }] })),
	message(reply({ providerPayload: { type: "openaiResponsesHistory", provider: "openai", items: [{ type: "reasoning", id: "r", encrypted_content: "@@z*600000@@" }] }, content: [{ type: "thinking", thinking: "t", thinkingSignature: "{\"type\":\"reasoning\",\"id\":\"r\",\"encrypted_content\":\"@@z*600000@@\"}" }] })),
	message({ role: "custom", customType: "x", content: "c", display: true, timestamp: 1, details: { __private: 1, a: { __b: 2 } } }),
	{ type: "compaction", id: "e2", parentId: "e1", timestamp: "2026-12-23T01:02:03.004Z", summary: "s", firstKeptEntryId: "e1", tokensBefore: 5, preserveData: { snapcompact: { frames: [{ data: wide, cols: 1, rows: 1 }], x: 1 }, openaiRemoteCompaction: { provider: "openai", replacementHistory: [{ type: "compaction", encrypted_content: "@@q*600000@@" }] } } },
	{ type: "custom", id: "e3", parentId: null, timestamp: "2026-12-23T01:02:03.004Z", customType: "x", data: { deep: [[["@@w*500001@@"]]], jsonlEvents: "e", n: null } },
];
for (const entry of stored) {
	const given = JSON.stringify(entry);
	const dir = path.join(work, "blobs");
	fs.rmSync(dir, { recursive: true, force: true });
	const line = JSON.stringify(prepareEntryForPersistence(JSON.parse(fill(given)), new BlobStore(dir)));
	const blobs = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
	calls.add("stored", [given], { line: line.length < 4000 ? line : "", sha: sha(line), blobs });
}

// ---- lists ------------------------------------------------------------------------------------
const lines = (...records: unknown[]): string => records.map(r => (typeof r === "string" ? r : JSON.stringify(r))).join("\n") + "\n";
const head = (more: object = {}) => ({ type: "session", version: 3, id: "s1", timestamp: "2026-12-23T01:02:03.004Z", cwd: "/w", ...more });
const said = (role: string, text: unknown, more: object = {}, id = "m1") => ({ type: "message", id, parentId: null, timestamp: "2026-12-23T01:02:04.004Z", message: { role, content: text, timestamp: 1, ...more } });
const answer = (text: string, more: object = {}, id = "m2") => said("assistant", [{ type: "text", text }], { provider: "p", model: "m", stopReason: "stop", ...more }, id);
const slot = (title: string) => JSON.stringify({ type: "title", v: 1, title, updatedAt: "2026-12-23T01:02:03.004Z", pad: " ".repeat(20) });
const skill = (details: object) => ({ type: "custom_message", id: "k", parentId: null, timestamp: "2026-12-23T01:02:04.004Z", customType: "skill-prompt", attribution: "user", content: "@@body *3000@@", display: true, details });
const files: string[] = [
	"", "\n", "not json\n", "{}\n", lines(head()), lines({ ...head(), id: 5 }), lines(sampleHeader), lines({ type: "session", id: "old" }),
	lines(slot("Slot"), head({ title: "Head" })), lines(slot("  "), head({ title: "Head" })), lines(slot(""), head({ title: "Head" }), said("user", "hi")),
	lines(head({ title: "A\u0007b\nsecond" }), said("user", "hi")), lines(head({ origin: "chrome", forkTrigger: "rewind", branchOf: "b", parentSession: "p", continuationOf: "c" }), said("user", "hi")),
	lines(head({ origin: "x", forkTrigger: "later" }), said("user", "hi"), answer("there")),
	lines(head(), said("user", [{ type: "text", text: "one" }, { type: "image", data: "x" }, { type: "text", text: "two" }]), answer("r1"), said("user", "again\nand"), answer("r2\n\tx", { stopReason: "aborted" }, "m3")),
	lines(head(), said("user", "q"), answer("x", { stopReason: "error" })), lines(head(), said("user", "q"), answer("x", { stopReason: "length" })),
	lines(head(), said("user", "q"), said("assistant", [{ type: "toolCall", id: "1", name: "n", arguments: {} }], { stopReason: "toolUse" })),
	lines(head(), said("user", "q"), said("assistant", [{ type: "toolCall", id: "1", name: "n", arguments: {} }], { provider: "p", model: "m" }), said("toolResult", "r", { toolCallId: "1" })),
	lines(head(), said("developer", "dev")), lines(head(), answer("alone")), lines(head(), { type: "compaction", id: "c", shortSummary: "Short", summary: "s" }),
	lines(head(), said("user", "@@long *3000@@"), answer("late")), lines(head(), said("user", "@@é\\\"\\n*1500@@")), lines(head({ title: "@@t*5000@@" }), said("user", "x")),
	lines(head(), { type: "custom", customType: "memory", data: "@@m*9000@@" }, said("user", "behind"), answer("reply")),
	lines(head(), { type: "custom", customType: "memory", data: "@@m*40000@@" }, said("user", "far @@b*6000@@"), answer("reply"), { type: "custom", customType: "z", data: "@@m*40000@@" }),
	lines(head(), skill({ name: "s", args: " a b " })), lines(head(), skill({ __queueChipText: " chip " }), answer("ok")), lines(head(), skill({})), lines(head(), { type: "custom", data: "@@m*5000@@" }, skill({ name: "s" })),
	lines(head(), said("user", "q"), "broken {", answer("after"), "{\"type\":\"mess"), lines(head(), said("user", "\u001b[31mred\u001b[0m\t@@w *200@@"), answer("\u001b[1mbold")),
	lines(head(), said("user", 5), said("user", null), { type: "message", message: "text" }, { type: "message" }), `${JSON.stringify(head())}`, `  ${JSON.stringify(head())}\r\n${JSON.stringify(said("user", "crlf"))}\r\n`,
];
const shown = (info: Awaited<ReturnType<typeof readSessionInfo>>) =>
	info && { ...info, path: undefined, created: Number.isNaN(info.created.getTime()) ? null : info.created.getTime(), modified: undefined, empty: isEmptySession(info), name: info.title || info.firstMessage !== "(no messages)" ? sessionDisplayName(info) : undefined };
for (const [i, text] of files.entries()) {
	const file = path.join(work, `scan-${i}.jsonl`);
	fs.writeFileSync(file, fill(text));
	const result = JSON.stringify(shown(await readSessionInfo(file)) ?? null);
	calls.add("scan", [text], result.length < 9000 ? JSON.parse(result) : { sha: sha(JSON.stringify(JSON.parse(result).firstMessage)), status: JSON.parse(result).status, assistantTurns: JSON.parse(result).assistantTurns, messageCount: JSON.parse(result).messageCount });
}

// ---- continuations ----------------------------------------------------------------------------
const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 1, minute)).toISOString();
const named = (minute: number, id: string) => `${at(minute).replace(/[:.]/g, "-")}_${id}.jsonl`;
const turn = (id: string, minute: number) => ({ type: "message", id, parentId: null, timestamp: at(minute), message: { role: "user", content: id, timestamp: 1 } });
const exit = (minute: number) => ({ type: "custom", id: `x${minute}`, parentId: null, timestamp: at(minute), customType: "session_exit" });
const copy = (minute: number, id: string, from: string | undefined, ...rest: unknown[]) => [named(minute, id), lines({ type: "session", version: 3, id, timestamp: at(minute), cwd: "/w", continuationOf: from }, ...rest)] as const;
const families: Record<string, (readonly [string, string])[]> = {
	alone: [copy(1, "a", undefined, turn("t1", 2))],
	simple: [copy(1, "a", undefined, turn("t1", 2)), copy(3, "b", "a", turn("t1", 2), turn("t2", 4))],
	tie: [copy(1, "a", undefined, turn("t1", 2)), copy(3, "b", "a", turn("t1", 2), exit(9))],
	diverged: [copy(1, "a", undefined, turn("t1", 2), turn("t9", 9)), copy(3, "b", "a", turn("t1", 2), turn("t2", 5))],
	chain: [copy(1, "a", undefined, turn("t1", 2)), copy(3, "b", "a", turn("t1", 2), turn("t2", 4)), copy(5, "c", "b", turn("t1", 2), turn("t2", 4), turn("t3", 6)), copy(7, "d", "c", turn("t1", 2))],
	replaced: [[named(1, "a"), "no session\n"], copy(3, "b", "a", turn("t1", 2))],
	other: [[named(1, "a"), lines({ type: "session", id: "zz", timestamp: at(0) }, turn("t0", 1))], copy(3, "b", "a", turn("t1", 2))],
	loop: [copy(1, "a", "b", turn("t1", 2)), copy(3, "b", "a", turn("t1", 2), turn("t2", 3))],
	unnamed: [["current.jsonl", lines({ type: "session", id: "a", timestamp: at(1) }, turn("t1", 2))], copy(3, "b", "a", turn("t1", 2), turn("t2", 4))],
	empty: [copy(1, "a", undefined), copy(3, "b", "a"), copy(4, "c", "a", turn("t1", 5))],
};
for (const [name, family] of Object.entries(families)) {
	const dir = path.join(work, `family-${name}`);
	fs.mkdirSync(dir);
	for (const [file, text] of family) fs.writeFileSync(path.join(dir, file), text);
	const told = (c: Awaited<ReturnType<typeof findSessionContinuation>>) => (c ? { to: path.basename(c.session.path), copies: c.copies, relation: c.relation ?? "later" } : null);
	for (const [file] of family) {
		const full = path.join(dir, file);
		calls.add("continuation", [family, file], {
			asked: told(await findSessionContinuation(full)),
			byName: told(await findSessionContinuation(full, undefined, { matchedByFileName: true })),
			recent: told(await findRecentSessionContinuation(full)),
		});
	}
}

// ---- contexts ---------------------------------------------------------------------------------
for (const [models, role] of [[{}, undefined], [{ default: "a/b" }, undefined], [{ default: "a/b", smol: "c/d" }, "smol"], [{ default: "a/b", smol: "c/d" }, "fallback"], [{ smol: "c/d" }, "smol"], [{ default: "a/b" }, "slow"], [{ default: "a/b", smol: "a/b" }, "smol"]] as [Record<string, string>, string | undefined][])
	calls.add("restorable", [models, role ?? null], getRestorableSessionModels(models, role));
const dice = new Dice(20261223);
const ids = (n: number) => `n${n}`;
function branch(size: number): SessionEntry[] {
	const made: Record<string, unknown>[] = [];
	const open: string[] = [];
	for (let i = 0; i < size; i++) {
		const base = { id: ids(i), parentId: i === 0 ? null : dice.below(12) === 0 ? ids(dice.below(i)) : ids(i - 1), timestamp: new Date(Date.UTC(2026, 11, 23, 1, 0, i)).toISOString() };
		const stamp = Date.UTC(2026, 11, 23, 1, 0, i);
		const custom = (customType: string, more: object = {}) => ({ type: "custom_message", ...base, customType, content: `c${i}`, display: dice.below(2) === 0, attribution: dice.pick(["user", "agent"]), ...more });
		const kinds: (() => Record<string, unknown>)[] = [
			() => ({ type: "message", ...base, message: { role: "user", content: `u${i}`, timestamp: stamp, ...(dice.below(5) === 0 ? { attribution: "agent" } : {}) } }),
			() => {
				const content: object[] = [];
				if (dice.below(2)) content.push({ type: "thinking", thinking: `t${i}`, thinkingSignature: "sig" });
				if (dice.below(4) === 0) content.push({ type: "redactedThinking", data: "r" });
				if (dice.below(2)) content.push({ type: "text", text: `a${i}` });
				for (let n = dice.below(3); n > 0; n--) {
					open.push(`call${i}-${n}`);
					content.push({ type: "toolCall", id: `call${i}-${n}`, name: "read", arguments: { n } });
				}
				return { type: "message", ...base, message: { ...reply({ content, model: dice.pick(["m", "m", "m2"]), stopReason: dice.pick(["stop", "stop", "toolUse", "toolUse", "error", "aborted"]), timestamp: stamp }), ...(dice.below(12) === 0 ? { retryRecovery: { kind: "auto-retry", status: "recovered", attempt: 1, recovery: "wait", note: "again" } } : {}) } };
			},
			() => ({ type: "message", ...base, message: { role: "toolResult", toolCallId: open.length ? open.shift()! : "lost", toolName: "read", content: [{ type: "text", text: `r${i}` }], isError: false, timestamp: stamp } }),
			() => ({ type: "message", ...base, message: { role: "bashExecution", command: "ls", output: "o", cancelled: false, truncated: false, exitCode: 0, timestamp: stamp, ...(dice.below(2) ? { excludeFromContext: true } : {}) } }),
			() => custom("note"),
			() => custom(dice.pick(["prewalk-plan", "vibe-mode-context", "plan-mode-context", "interrupted-thinking", "rewind-report", "eval-state-context", "live-delegation", "live-ended", "irc:incoming"])),
			() => ({ type: "branch_summary", ...base, fromId: "root", summary: dice.pick(["", `b${i}`]) }),
			() => ({ type: "model_change", ...base, model: dice.pick(["p/x", "p/y", ""]), ...(dice.below(3) ? { role: dice.pick(["default", "smol", "fallback"]) } : {}), ...(dice.below(3) === 0 ? { resolvedModelIsFallback: true } : {}) }),
			() => ({ type: "thinking_level_change", ...base, thinkingLevel: dice.pick([null, "low", "high"]), configured: dice.pick([null, "auto", "high"]) }),
			() => ({ type: "mode_change", ...base, mode: dice.pick(["plan", "none", "plan_paused", "goal"]), ...(dice.below(2) ? { data: { a: i } } : {}) }),
			() => ({ type: "ttsr_injection", ...base, injectedRules: [`rule${dice.below(3)}`] }),
			() => ({ type: "custom", ...base, customType: dice.pick(["experimental_context_notes", "other", "live-transcript"]), data: dice.pick([{ version: 1, text: `notes ${i}` }, { version: 1, text: "" }, { version: 2, text: "x" }, { role: "user", text: "spoken" }]) }),
			() => ({ type: "service_tier_change", ...base, serviceTier: dice.pick([null, { openai: "priority" }]) }),
		];
		const rare = dice.below(14);
		if (rare === 0) made.push({ type: "reset_boundary", ...base });
		else if (rare === 1 && i > 0) made.push({ type: "compaction", ...base, summary: `s${i}`, shortSummary: "short", firstKeptEntryId: ids(dice.below(i + 1)), tokensBefore: 100, tokensAfter: 10, method: dice.pick(["soft", "handoff", "snapcompact"]) });
		else if (rare === 2) made.push(custom("idle-compaction-marker", { details: { method: "soft", trigger: "idle-timer", tokensBefore: 100, tokensAfter: 10 } }));
		else made.push(dice.pick(kinds.concat(kinds.slice(0, 3), kinds.slice(0, 3)))());
	}
	return JSON.parse(JSON.stringify(made)) as SessionEntry[];
}
for (let i = 0; i < 130; i++) {
	const list = branch(2 + dice.below(24));
	for (const options of [{}, { transcript: true }, { transcript: true, collapseCompactedHistory: true, includeLiveTranscript: true }]) {
		const given = JSON.parse(JSON.stringify(list));
		calls.add("context", [given, options], recordedContext(buildSessionContext(list, undefined, undefined, options)));
	}
}
await calls.write(`${out}/calls.txt`);

// ---- a session that upstream wrote ------------------------------------------------------------
const project = path.join(work, "project");
fs.mkdirSync(project);
const m = SessionManager.create(project, path.join(work, "written"), new FileSessionStorage(), { sessionId: "019b4a00-0000-7000-8000-000000000001" });
m.appendModelChange("openai/m", "default");
m.appendThinkingLevelChange("high", "auto");
const first = m.appendMessage({ role: "user", content: "Read the picture", timestamp: 1 } as never);
m.appendMessage(reply({ content: [{ type: "text", text: "It is " + TEXT_PIECES() }, { type: "toolCall", id: "c1", name: "read", arguments: { path: "é" } }], stopReason: "toolUse" }) as never);
m.appendMessage({ role: "toolResult", toolCallId: "c1", toolName: "read", content: [{ type: "image", data: "AAAA".repeat(400), mimeType: "image/png" }], isError: false, timestamp: 6 } as never);
m.appendMessage(reply({ content: [{ type: "text", text: "Done" }] }) as never);
await m.setSessionName("Read a picture", "user");
m.branchWithSummary(first, "went back");
m.appendLabelChange(first, "start");
m.appendCustomEntry("mine", { deep: { list: [1, null, "x"] } });
m.appendMessage({ role: "user", content: "Second try", timestamp: 7 } as never);
await m.flush();
const written = m.getSessionFile()!;
await m.close();
fs.writeFileSync(`${out}/upstream-written.jsonl`, fs.readFileSync(written, "utf8").replaceAll(project, "/home/user/project"));
const reopened = await SessionManager.open(written);
await reopened.rewriteEntries();
await reopened.close();
fs.writeFileSync(`${out}/upstream-rewritten.jsonl`, fs.readFileSync(written, "utf8").replaceAll(project, "/home/user/project"));
const context = m.buildSessionContext();
await Bun.write(`${out}/upstream-written.json`, `${JSON.stringify({ leaf: m.getLeafId(), name: m.getSessionName(), usage: m.getUsageStatistics(), context: recordedContext(context) })}\n`);
function TEXT_PIECES(): string { return 'é "q"\n\u2028 \u{1f600}\\/\x7f\x01 \ud83d'; }
const listed = await listSessionsReadOnly(path.dirname(written), new FileSessionStorage());
if (listed.length !== 1) throw new Error("the written session is not listed");
process.exit(0);
