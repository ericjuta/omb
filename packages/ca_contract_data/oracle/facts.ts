/**
 * Records what is read from a session for its transcript: marks, labels, side questions, searches, thinking levels and notices.
 *
 * <omb>/scripts/offline .. bun facts.ts <omb>/packages/ca_contract_data/fixtures
 */
import "./scratch_only";
import type { Usage } from "@oh-my-pi/pi-ai";
import { getBundledModels, getBundledProviders } from "@oh-my-pi/pi-catalog/models";
import * as cursor from "@oh-my-pi/pi-coding-agent/cursor-replace-args";
import { defaultEvalSessionId } from "@oh-my-pi/pi-coding-agent/eval/session-id";
import { evalImageMetadata, parseEvalToolDescriptors } from "@oh-my-pi/pi-coding-agent/eval/types";
import { goalFromModeData } from "@oh-my-pi/pi-coding-agent/goals/state";
import { MAGIC_KEYWORDS } from "@oh-my-pi/pi-coding-agent/modes/magic-keywords";
import * as aiu from "@oh-my-pi/pi-coding-agent/session/aiu-billing";
import { commandIdentity } from "@oh-my-pi/pi-coding-agent/session/async-job-delivery";
import { buildAsyncNotifyBatchMessage } from "@oh-my-pi/pi-coding-agent/session/async-notify";
import * as btw from "@oh-my-pi/pi-coding-agent/session/btw-history-model";
import { splitBtwInject } from "@oh-my-pi/pi-coding-agent/session/btw-inject";
import * as labels from "@oh-my-pi/pi-coding-agent/session/compaction/labels";
import { countShakenItems, formatShakeSummary } from "@oh-my-pi/pi-coding-agent/session/compaction/types";
import { escapeHarnessTags } from "@oh-my-pi/pi-coding-agent/session/harness-tags";
import * as runtime from "@oh-my-pi/pi-coding-agent/session/runtime-identity";
import { excerptAround, matchingExcerpt, wordQuery } from "@oh-my-pi/pi-coding-agent/session/search-query";
import * as time from "@oh-my-pi/pi-coding-agent/session/time-window";
import { detectCacheInvalidation } from "@oh-my-pi/pi-coding-agent/session/transcript/cache-invalidation-marker";
import { fileChangeCalls } from "@oh-my-pi/pi-coding-agent/session/transcript/file-change-calls";
import { pairedIdleCompaction } from "@oh-my-pi/pi-coding-agent/session/transcript/idle-compaction-marker";
import { splitReaction } from "@oh-my-pi/pi-coding-agent/session/transcript/reaction";
import { readArgsHaveTarget } from "@oh-my-pi/pi-coding-agent/session/transcript/read-tool-group";
import { detectServedModelMismatch, ServedModelTracker } from "@oh-my-pi/pi-coding-agent/session/transcript/served-model-marker";
import * as show from "@oh-my-pi/pi-coding-agent/session/transcript/thinking-display";
import { ThinkingRateMeter, ThinkingSpeedTracker } from "@oh-my-pi/pi-coding-agent/session/transcript/thinking-speed";
import * as execution from "@oh-my-pi/pi-coding-agent/session/transcript/tool-execution";
import * as entry from "@oh-my-pi/pi-coding-agent/session/transcript/transcript-entry";
import * as help from "@oh-my-pi/pi-coding-agent/session/transcript/transcript-render-helpers";
import * as levels from "@oh-my-pi/pi-coding-agent/thinking/levels";
import { Calls, Dice } from "./calls";

const calls = new Calls();
const dice = new Dice(41);
const maybe = (n: number, more: Record<string, unknown>): Record<string, unknown> => (dice.below(n) === 0 ? more : {});
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
/** Records `f` with `undefined` results as `null`. */
const note = (name: string, args: unknown[], result: unknown) => calls.add(name, args, result ?? null);

const usage = (input: number, cacheRead: number, cacheWrite: number, more = {}): Usage =>
	({ input, output: 0, cacheRead, cacheWrite, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, ...more }) as Usage;
for (const [a, b] of [[usage(0, 5000, 0), usage(10, 0, 5000)], [usage(0, 2047, 0), usage(0, 0, 9000)], [usage(0, 5000, 0), usage(0, 2500, 9000)], [usage(0, 5000, 0), usage(9000, 0, 0)], [usage(0, 5000, 0), usage(1, 1, 2046)], [usage(0, 5000, 0), usage(1, 1, 2047)]] as const)
	note("detectCacheInvalidation", [a, b], detectCacheInvalidation(a, b)?.reprocessedTokens);
note("detectCacheInvalidation", [null, usage(1, 0, 9000)], detectCacheInvalidation(undefined, usage(1, 0, 9000))?.reprocessedTokens);
for (const u of [usage(0, 0, 0), usage(1, 0, 0), usage(0, 1, 0), usage(0, 0, 1), usage(0, 0, 0, { premiumRequests: 0.3 }), usage(0, 0, 0, { output: 1 })]) calls.call("assistantUsageIsBilled", help.assistantUsageIsBilled, u);

process.chdir("/tmp");
const change = (n: number, dir: string, more = {}) => ({ tool: n % 2 ? "edit" : "write", args: { path: `${dir}/f${n}.ts` }, ...more });
const many = (n: number, dir: string) => Array.from({ length: n }, (_, i) => change(i, dir));
for (const details of [null, {}, { changes: 5 }, { changes: many(2, "/w") }, { changes: [{ tool: "read", args: {} }, { tool: "edit" }, change(1, "/w", { inner: { diff: "x" } })] }, { changes: many(9, "/w/a") }, { changes: many(10, "/w/a") }, { changes: [...many(10, "/w/a"), change(3, "/w/ab", { inner: { move: "/w/c/d" } })] }, { changes: many(10, "/tmp/x") }, { changes: many(10, "/tmp") }, { changes: many(10, "rel/x") }, { changes: [...many(10, "/a"), change(1, "/b")] }, { changes: Array.from({ length: 10 }, () => ({ tool: "edit", args: {} })) }])
	for (const tool of ["bash", "eval", "read"]) calls.call("fileChangeCalls", fileChangeCalls, "id", tool, details);

const EMOJI = ["👍", "🎉", "👍🏽", "👨‍👩‍👧", "🇫🇷", "❤️", "❤", "1️⃣", "#", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "ok", " ", "\n", "\t", "\u200d", "\ufe0f", "🇫", "✨", "a", "🏽", "™", "©️"];
for (const one of EMOJI) for (const tail of ["", " ", "\n", " hi", "\n\nhi", "hi", "👍", " \r\nx", "\u200d", "\ufe0f", "🏽"]) calls.call("splitReaction", splitReaction, one + tail);
for (let i = 0; i < 150; i++) calls.call("splitReaction", splitReaction, dice.text(EMOJI, 7));

for (const args of [null, [], {}, { path: "a" }, { file_path: "a" }, { path: 5 }]) calls.call("readArgsHaveTarget", readArgsHaveTarget, args);

const answer = (content: unknown[], more = {}) => ({ role: "assistant", content, api: "openai-responses", provider: "openai", model: "gpt-5.2", usage: usage(1, 0, 0), stopReason: "stop", timestamp: 1, ...more }) as never;
const text = (value: string) => ({ type: "text", text: value });
const think = (value: string) => ({ type: "thinking", thinking: value });
const tool = (id: string, name = "read") => ({ type: "toolCall", id, name, arguments: { path: "a" } });
const contents = [[], [text("")], [text(".")], [text("x")], [think("...")], [think("so")], [tool("1")], [text("a"), tool("1"), text("b"), think("c"), tool("2"), tool("3"), text("d")], [tool("1"), text(" ")], [tool("1", "bash")], [tool("1"), tool("1"), text("z")]];
for (const content of contents) {
	const m = answer(content, { errorMessage: "bad" });
	calls.call("assistantHasVisibleContent", help.assistantHasVisibleContent, m);
	calls.call("assistantShowsError", help.assistantShowsError, m);
	const split = help.splitAssistantMessageToolTimeline(m);
	note("splitAssistantMessageToolTimeline", [m], { beforeTools: split.beforeTools, afterToolCalls: [...split.afterToolCalls], contentOffsets: [...split.contentOffsets], hasToolCalls: split.hasToolCalls, lastToolCallId: split.lastToolCallId });
}
calls.call("spokenAssistantMessage", help.spokenAssistantMessage, "hi", 5);
const tracker = new ServedModelTracker();
for (const [model, upstreamModel] of [["gpt-5.2", "gpt-5.2"], ["gpt-5.2", "gpt-5.2-2025-12-11"], ["gpt-5.2", "gpt-4o-mini"], ["claude-opus-4-5", "claude-sonnet-4-5"], ["x", "gpt-4o"], ["gpt-5.2", "zzz"], ["gpt-5.2", "gpt-4o-mini"], ["gpt-5.2", undefined]] as const) {
	const m = answer([], { model, ...(upstreamModel ? { upstreamModel } : {}), ...(model === "gpt-5.2" ? { upstreamProvider: "azure" } : {}) });
	note("detectServedModelMismatch", [m], detectServedModelMismatch(m));
	note("servedModelTracker", [m], tracker.check(m));
}
const longError = `${"socket closed ".repeat(20)}\n\tat /etc/x`;
for (const more of [
	{}, { stopReason: "error" }, { stopReason: "error", errorMessage: "boom" }, { stopReason: "aborted" }, { stopReason: "aborted", errorMessage: "Interrupted by user" }, { stopReason: "aborted", errorMessage: "why" },
	{ errorMessage: "late" }, { errorMessage: "__omp.silent_abort__" },
	...["", "used the other account", "retry\n1", "x".repeat(200)].flatMap(n => [undefined, `boom in ${process.env.HOME}/x`, longError].flatMap(errorMessage => [{ status: "superseded", note: n }, { status: "recovered", note: n }, { status: "recovered", note: n, recovery: "model", supersededBy: { timestamp: 1, provider: "p", model: "m" } }, { status: "recovered", note: n, recovery: "model" }].map(retryRecovery => ({ stopReason: "error", retryRecovery: { kind: "auto-retry", attempt: 1, recovery: "plain", ...retryRecovery }, ...(errorMessage ? { errorMessage } : {}) })))),
])
	for (const attempt of [0, 2]) calls.call("resolveAssistantErrorPresentation", help.resolveAssistantErrorPresentation, answer([], more), attempt);

for (const details of [null, {}, { async: 1 }, { async: { jobId: 5 } }, { async: { jobId: "" } }, { async: { jobId: "j1", state: "running" } }]) note("asyncJobId", [details], execution.asyncJobId(details));
const states = [null, {}, { async: 1 }, { async: { state: 5 } }, ...["running", "completed", "failed", "cancelled", "x"].map(state => ({ async: { state } }))];
for (const details of states) {
	note("asyncJobState", [details], execution.asyncJobState(details));
	calls.call("isSettledJobFrame", execution.isSettledJobFrame, details);
	for (const name of ["task", "bash", "eval", "read"]) for (const native of [true, false]) calls.call("parksAsBackground", execution.parksAsBackground, name, details, native);
	for (const isError of [undefined, true]) {
		const frame = { content: [text("x")], ...(details ? { details } : {}), ...(isError ? { isError } : {}) };
		const out = execution.jobFrameResult(frame);
		note("jobFrameResult", [frame], [out.result.isError, out.partial]);
	}
}
for (const name of ["task", "bash", "eval"]) for (const native of [true, false]) calls.call("followsViewportOnly", execution.followsViewportOnly, name, native);
for (const details of [null, {}, { mediaPath: "" }, { mediaPath: "/a" }, { mediaPath: 5 }]) note("readMediaPath", [details], execution.readMediaPath(details));

const base = { id: "e", parentId: null, timestamp: "2026-01-02T03:04:05.678Z" };
const custom = (data: unknown, customType = "job_result") => ({ type: "custom", ...base, customType, data });
const jobs = [custom({ toolCallId: "a", toolName: "bash", result: { content: [text("1")] } }), custom({ toolCallId: "b", toolName: "task", result: { content: [], details: { x: 1 }, isError: true } }), custom({ toolCallId: "a", toolName: "bash", result: { content: [text("2")], isError: "yes" } }), custom({ toolCallId: 5 }), custom(null), custom({ toolCallId: "c", toolName: "x", result: {} }), custom({ toolCallId: "d", toolName: "x", result: { content: [] } }, "other")];
note("jobResults", [jobs], [...execution.jobResults(jobs).values()]);

for (const data of [null, { role: "user", text: "hi" }, { role: "x", text: "hi" }, { role: "assistant", text: " " }, { role: "assistant", text: "yo", delegationId: "d" }, { role: "user", text: "hi", delegationId: 5 }]) for (const at of [base.timestamp, "never"]) note("liveTranscriptEntryMessage", [data, at], entry.liveTranscriptEntryMessage(data, at));
const image = { type: "image", data: "QUJD", mimeType: "image/png" };
const said = (message: unknown) => ({ type: "message", ...base, message });
const customEntry = (customType: string, more = {}) => ({ type: "custom_message", ...base, customType, content: "  do\n it ", display: true, ...more });
const ENTRIES = [
	said({ role: "user", content: "a\n b ", timestamp: 1 }), said({ role: "user", content: [text("a"), image, text("b")], timestamp: 1 }), said({ role: "user", content: " ", timestamp: 1 }), said({ role: "user", content: [image], timestamp: 1 }), said(answer([text("x")])),
	said({ role: "custom", customType: "skill-prompt", content: "c", display: true, attribution: "user", details: { name: "n", args: "z" }, timestamp: 1 }), customEntry("skill-prompt", { attribution: "user", details: { name: "n" } }), customEntry("skill-prompt", { attribution: "user" }),
	customEntry("skill-prompt"), customEntry("collab-prompt", { attribution: "user" }), customEntry("btw-inject", { attribution: "user", content: [text("q"), image] }), customEntry("note", { attribution: "agent", excludeFromContext: true, details: [1] }),
];
for (const e of ENTRIES as never[]) {
	note("transcriptEntryMessage", [e], entry.transcriptEntryMessage(e));
	note("isUserRequestEntry", [e], entry.isUserRequestEntry(e));
	note("isUserTurnEntry", [e], entry.isUserTurnEntry(e));
	note("userTurnDraft", [e], entry.userTurnDraft(e));
	note("userTurnLabel", [e], entry.userTurnLabel(e));
}
for (const content of ["x", [], [text("a"), image, text("b")]]) {
	calls.call("textContent", entry.textContent, content as never, "|");
	calls.call("imageContent", entry.imageContent, content as never);
}

const THOUGHTS = ["**Plan**", "\n", "\n\n", "I will look.", "...", ".", " ", "```ts\nlet a\n```", "```", "- item", "Let me check", "**Bold** text", "# Head", "word word word", "<b>", "`c`", "…", "1. one", "    code"];
for (let i = 0; i < 300; i++) {
	const given = dice.text(THOUGHTS, 9);
	calls.call("canonicalizeMessage", show.canonicalizeMessage, given);
	for (const prose of [true, false]) calls.call("formatThinkingForDisplay", show.formatThinkingForDisplay, given, prose);
}
const headlines = new Dice(5);
const HEADS = ["**Checking the cache**", "**Plan", "**", "*", "\n", "\n", "\n\n", " ", "**Reading…**", "**Done. ..**", "** x**", "**a** b", "**a**b**", "**é**", "****", "**.**", "I look.", "\r\n"];
for (let i = 0; i < 240; i++) {
	const given = i < 60 ? "\n**Checking the cache**\n\n**Reading… files…**\n".slice(0, i) : headlines.text(HEADS, 7);
	note("thinkingHeadlines", [given], show.thinkingHeadlines(given));
}
const speed = new ThinkingSpeedTracker();
const meter = new ThinkingRateMeter(speed);
let now = 0;
for (let i = 0; i < 120; i++) {
	now += dice.pick([0, 50, 100, 400, 1500, 4000]);
	const what = dice.below(12);
	if (what === 0) { speed.reset(); note("speed", ["reset"], null); }
	else if (what === 1) { meter.stop(); note("speed", ["stop"], null); }
	else if (what < 5) { const rate = dice.pick([0, 10, 55.5, 300, -1]); speed.observe(rate, now); note("speed", ["observe", rate, now], speed.speed(now)); }
	else if (what < 7) note("speed", ["speed", now], speed.speed(now));
	else { const tokens = dice.below(500); note("speed", ["sample", tokens, now], meter.sample(tokens, now)); }
}

const turn = (more = {}) => ({ question: "q", answer: "a", status: "complete", createdAt: 1, updatedAt: 2, ...more });
for (const record of [turn(), turn({ answer: " " }), turn({ answer: "" , followUps: [turn({ answer: "b" }), turn({ answer: " " })] }), turn({ followUps: [] }), turn({ followUps: [turn({ question: "\u001b[1mz\n", answer: "x <inject> do it </inject>" })] }), turn({ answer: "<inject>x</inject>", status: "cancelled" }), turn({ answer: "", followUps: [turn({ answer: "" })] })]) {
	const r = { id: "r", leafId: null, ...record } as btw.BtwHistoryRecord;
	note("btw", [r], [btw.getBtwLatestTurn(r).answer, btw.getBtwTurns(r).length, btw.getBtwTurnKey(r), btw.getBtwTurnKey(r, 0), btw.getBtwCopyText(r) ?? null, btw.formatBtwConversation(r, t => t.question) ?? null, btw.getBtwRecordInject(r) ?? null]);
}
for (let i = 0; i < 80; i++) {
	const given = dice.text(["<inject>", "</inject>", "a", " ", "\n", "b\u001b[0m"], 7);
	note("splitBtwInject", [given], splitBtwInject(given));
	note("getBtwInject", [given], btw.getBtwInject(given));
	note("getBtwInject", [given, " use\ttabs \n"], btw.getBtwInject(given, " use\ttabs \n"));
}

const METHODS = ["remote", "snapcompact", "handoff", "soft", "spotlight", "shake", "smolscan", "none"];
const TRIGGERS = ["idle-timer", "cold-resume", "model-switch", "shake"] as const;
for (const method of METHODS) {
	for (const phase of ["pending", "running", "done"] as const) for (const trigger of [undefined, ...TRIGGERS]) calls.call("compactionLabel", (m: string, p: typeof phase, t: (typeof TRIGGERS)[number] | null) => labels.compactionLabel(m, p, undefined, t ?? undefined), method, phase, trigger ?? null);
	for (const more of [{}, { tokensAfter: 10 }, { tokensFreed: 5000 }, { tokensFreed: 0 }, { fallbackFrom: "remote" }, { fallbackFrom: method }, { tokensAfter: -1 }, { tokensBefore: 1.5 }, { tokensBefore: 0, tokensAfter: 5 }, { trigger: "x" }]) {
		const info = { method, trigger: dice.pick(TRIGGERS), tokensBefore: 123456, ...more };
		const good = labels.isIdleCompactionMarkerInfo(info);
		note("idleCompaction", [info], good ? labels.formatIdleCompactionLabel(info as labels.IdleCompactionMarkerInfo) : null);
	}
}
void pairedIdleCompaction;
for (let i = 0; i < 150; i++) {
	const n = () => dice.pick([0, 0, 1, 2]);
	const r = { mode: dice.pick(["elide", "images", "thinking"]), toolResultsDropped: n(), blocksDropped: n(), tokensFreed: n() * 500, ...maybe(2, { toolResultsCompacted: n() }), ...maybe(2, { blocksCompacted: n() }), ...maybe(2, { proseDropped: n(), proseCompacted: n() }), ...maybe(2, { imagesDropped: n() }), ...maybe(2, { thinkingBlocksDropped: n(), thinkingBlocksKept: n() }), ...maybe(3, { interruptedThinkingNotesDropped: n() }), ...maybe(4, { usedSpotlight: true }) } as never;
	calls.call("countShakenItems", countShakenItems, r);
	calls.call("formatShakeSummary", (x: never, done: string) => formatShakeSummary(x, done), r, dice.pick(["", "Shaken"]));
}

for (const u of [null, {}, { aiu: { nano: 5 } }, { aiu: { nano: -1 }, aiuMissing: true }, { aiu: { nano: 0 } }, { aiuMissing: true }, { aiuMissing: 1 }]) note("callAiu", [u], aiu.callAiu({ usage: u }));
for (const parts of [[], [undefined, { nano: 1.5e9, unknownCalls: 0 }], [{ nano: 0, unknownCalls: 0 }], [{ nano: 2e9, unknownCalls: 1 }, { nano: 345678901, unknownCalls: 2 }]]) {
	const sum = aiu.sessionAiu(...parts);
	note("sessionAiu", [parts], sum ? [sum, aiu.formatAiuCredits(sum, 2)] : null);
}
const RUNTIMES = [undefined, { version: "1" }, { version: "1", commit: "0123456789abcdef" }, { version: "1", commit: "0123456789abcdef", branch: "main", diff: "unknown" }, { version: "1", commit: "0123456789abcdef", branch: "main", diff: "aabbccddeeff" }, { version: "1", commit: "0123456789abcdef", branch: "main", diff: "ffff" }, { version: "2", label: "mine" }, { version: 5 }, { version: "1", commit: 5 }];
for (const r of RUNTIMES.slice(0, 7)) note("formatRuntimeIdentity", [r ?? null], runtime.formatRuntimeIdentity(r as never));
for (let i = 0; i < 60; i++) {
	const list = Array.from({ length: 1 + dice.below(6) }, () => ({ type: "label", ...base, targetId: "x", label: "l", ...(r => (r ? { runtime: r } : {}))(dice.pick(RUNTIMES)) }));
	note("runtimeIdentityHistory", [list], runtime.runtimeIdentityHistory(list as never));
}
for (const window of [{}, { since: 5 }, { until: 5 }, { since: 3, until: 5 }]) for (const [a, b] of [[1, 2], [2, 3], [3, 5], [4, 9], [5, 6]] as const) {
	calls.call("overlapsWindow", time.overlapsWindow, a, b, window);
	calls.call("inWindow", time.inWindow, a, window);
}
for (const value of ["<irc>", "</ irc >", "< system-reminder a=1>", "<system-X>", "<ircx>", "<system->", "<IRC from='a'>x</IRC>", "a < irc", "<b>"]) calls.call("escapeHarnessTags", escapeHarnessTags, value);
for (const command of ["ls", "  a\n b ", "x".repeat(400), "cd /a && make -j8 2>&1 | tail -5", "", "a\u0000b\tc"]) calls.call("commandIdentity", commandIdentity, command);
const report = (id: string, lines: string[], more = {}) => ({ id, type: "bash", command: "c", pattern: "err<irc>", lines, omitted: 0, stopped: false, running: true, ...more });
for (const list of [[], [report("a", ["x", "<irc>"], { command: "make <irc>" })], [report("a", ["x"]), report("b", ["y"], { type: "service", running: false }), report("a", ["z"], { omitted: 2, stopped: true })], [report("a", Array.from({ length: 40 }, (_, i) => `l${i}`)), report("a", Array.from({ length: 20 }, (_, i) => `m${i}`), { omitted: 1 })]]) {
	const out = buildAsyncNotifyBatchMessage(list.map(r => ({ ...r, running: () => r.running })) as never);
	note("buildAsyncNotifyBatchMessage", [list], out && { ...out, timestamp: 7 });
}
for (const file of [null, "/s.jsonl", ""]) note("defaultEvalSessionId", [file, "/w"], defaultEvalSessionId({ cwd: "/w", getSessionFile: () => file ?? undefined } as never));

const WORDS = ["Straße", "café", "CAFE\u0301", "naïve", "foo_bar", "foo", "Foobar", " ", " ", " ", "\n", "日本語", "x1", "é", "-", "'", "K", "ﬁ", "a.b", "Ωmega", "the quick brown"];
for (let i = 0; i < 260; i++) {
	const query = dice.text(WORDS.slice(0, 18), 3);
	const body = dice.text(WORDS, 14).repeat(i % 9 === 0 ? 12 : 1);
	const q = wordQuery(query);
	const hit = q?.locate(body);
	note("wordQuery", [query, body], q ? [q.match, q.test(body), hit ? body.slice(hit.start, hit.end) : null, matchingExcerpt(body, q)] : null);
	void excerptAround;
}

for (const args of [{}, { path: "p", old_string: "a", new_string: "b", x: 1 }, { path: "p", oldText: "a", newText: "b", replaceAll: true }, { path: "p", old_str: "a", new_str: "b", replace_all: null, replaceAll: false }, { path: "p", old_str: "a", new_str: "b", replace_all: "x", replaceAll: true }, { path: 5, old_str: "a", new_str: "b" }, { old_str: "a", new_str: "b", input: "x" }]) {
	calls.call("normalizeCursorReplaceArgs", cursor.normalizeCursorReplaceArgs, args as never);
	for (const name of ["edit", "Edit", "StrReplace", "write"]) calls.call("cursorMcpPrefersReplaceEdit", cursor.cursorMcpPrefersReplaceEdit, name, args as never);
}
for (const envelope of [{}, { tools: 5, missing: 5 }, { tools: [{ name: "a", description: "d", parameters: { type: "object" }, x: 1 }, { name: "b" }, 5, { name: "c", description: "d", parameters: [] }], missing: ["q", 5] }]) calls.call("parseEvalToolDescriptors", parseEvalToolDescriptors, envelope as never, "python" as never);
for (const value of [null, {}, { detail: "high", url: "u" }, { detail: "x", url: 5, providerFile: { provider: "x" } }, { providerFile: { provider: "openai", id: "i", uri: 5, expiresAt: 7 } }, { providerFile: { provider: "google", uri: "g" } }]) calls.call("evalImageMetadata", evalImageMetadata, value);
const goal = { id: "g", objective: "o", status: "active", tokensUsed: 1, timeUsedSeconds: 2, createdAt: 3, updatedAt: 4 };
for (const data of [{}, { goal }, { goal: { ...goal, tokenBudget: 5, extra: 1 } }, { goal: { ...goal, tokenBudget: "5" } }, { goal: { ...goal, id: 5 } }, { goal: null }]) note("goalFromModeData", [data], goalFromModeData(data as never));
for (const k of MAGIC_KEYWORDS) {
	const { notice, ...rest } = k as typeof k & { lightness?: readonly number[] };
	note("magicKeyword", [k.id], [rest.word, rest.hue, rest.lightness ?? null, rest.label, rest.description, rest.requires]);
	for (let bits = 0; bits < 64; bits += k.id === "workflow" ? 7 : 64) {
		const context = { tools: bits % 3 ? ["task", "eval", "todo"] : ["task"], scoutAvailable: !!(bits & 1), evalTools: !!(bits & 2), py: !!(bits & 4), js: !!(bits & 8), freshAgents: !!(bits & 16), perCallModel: !!(bits & 32) };
		note("magicKeywordNotice", [k.id, context], (notice as (c: typeof context) => string)(context));
	}
}

// Thinking levels, for one model of each thinking shape.
const shapes = new Map<string, unknown>();
for (const provider of getBundledProviders()) for (const m of getBundledModels(provider as never) as never as Record<string, unknown>[]) {
	const key = JSON.stringify([m.reasoning, m.thinking]);
	if (!shapes.has(key)) shapes.set(key, { provider, id: m.id });
}
const LEVELS = ["inherit", "off", "minimal", "low", "medium", "high", "xhigh", "max", "persistent", "auto"];
const EFFORTS = LEVELS.slice(2, 8);
const attempt = (name: string, args: unknown[], f: () => unknown) => {
	try { note(name, args, f()); } catch (error) { note(name, args, { error: (error as Error).message }); }
};
for (const at of [null, ...shapes.values()].slice(0, 45) as ({ provider: string; id: string } | null)[]) {
	const m = at ? (getBundledModels(at.provider as never) as never as { id: string }[]).find(x => x.id === at.id) as never : undefined;
	note("canTurnThinkingOff", [at], levels.canTurnThinkingOff(m));
	if (m) note("takesPerMessageEffort", [at], levels.takesPerMessageEffort(m));
	note("resolveProvisionalAutoLevel", [at], levels.resolveProvisionalAutoLevel(m));
	for (const level of LEVELS) {
		if (level !== "auto") attempt("resolveThinkingLevelForModel", [at, level], () => levels.resolveThinkingLevelForModel(m, level as never));
		attempt("resolveConfiguredThinkingLevel", [at, level], () => levels.resolveConfiguredThinkingLevel(m, level as never));
		attempt("automaticThinkingLevel", [at, level], () => levels.automaticThinkingLevel(m, level as never));
		for (const most of ["minimal", "medium", "persistent"]) attempt("resolveThinkingLevelForModelWithinCeiling", [at, level, most], () => levels.resolveThinkingLevelForModelWithinCeiling(m, level as never, most as never));
		const other = dice.pick(LEVELS);
		attempt("newSessionThinkingLevel", [at, level, other], () => levels.newSessionThinkingLevel(m, level as never, other as never));
	}
	for (const effort of EFFORTS) {
		const other = dice.pick(EFFORTS);
		attempt("clampAutoThinkingEffort", [at, effort, other], () => levels.clampAutoThinkingEffort(m, effort as never, other as never));
		attempt("capEffortCeilingAtParent", [at, effort, other], () => levels.effortCeilingFor(levels.capEffortCeilingAtParent(effort as never, other as never), m));
		attempt("clampThinkingLevelToCeiling", [at, effort, other], () => levels.clampThinkingLevelToCeiling(m, effort as never, other as never));
		if (m) attempt("modelSupportsEffortCeiling", [at, effort], () => levels.modelSupportsEffortCeiling(m, effort as never));
	}
	for (const effort of levels.TASK_EFFORTS) for (const most of [undefined, "low", "max"]) attempt("resolveTaskEffortLevel", [at, effort, most ?? null], () => levels.resolveTaskEffortLevel(m, effort, most as never));
}
await calls.write(`${process.argv[2]}/facts.txt`);
