/**
 * Records upstream's renderings of sessions as text, its reading of checkpoints, and what its guard of the prompt
 * cache reports, for made-up sessions and for upstream's own tests of the guard.
 *
 * <omb>/scripts/offline .. TZ=UTC bun views.ts <upstream checkout> <omb>/packages/ca_sessions/fixtures
 */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { TranscriptRecordKind } from "@oh-my-pi/pi-natives";
import { checkpointStartedAtFromEntry, completedRewindFromEntry, semanticToolResult } from "@oh-my-pi/pi-coding-agent/session/checkpoint-entries";
import { diagnosticTranscriptMessage } from "@oh-my-pi/pi-coding-agent/session/diagnostic-transcript";
import type { PrefixEpochGuard as Guard } from "@oh-my-pi/pi-coding-agent/session/prefix-epoch-guard";
import { formatHistoryEventLine, formatToolCallPrimaryArg } from "@oh-my-pi/pi-coding-agent/session/session-history-format";
import { parseCallArgs, renderTranscriptMessages, renderTranscriptRecords } from "@oh-my-pi/pi-coding-agent/session/transcript-view";
import { Calls, Dice } from "../../ca_contract_data/oracle/calls";

const [checkout, out] = process.argv.slice(2) as [string, string];
const calls = new Calls();
const dice = new Dice(20261225);
const DAY = Date.UTC(2026, 11, 24, 9, 58);

// ── Renderings ──────────────────────────────────────────────────────────
const LONG = ["é😀".repeat(140), "word ".repeat(210), "line\n".repeat(230)];
const TEXTS = ["short", "two\nlines", "  padded  ", "", "see ```ts\nconst a = 1;\n``` there", "<file>\nx\n</file> after", "\u001b[31mred\u001b[0m\tx", "0123456789abcdef0123456789abcdef01234567 is a commit"];
const text = (): string => dice.pick(dice.below(9) === 0 ? LONG : TEXTS);
const PATHS = ["src/a.ts", "src/b/c.ts:50-80", "src/b", "test/d.ts:raw", "/abs/x.ts:5-16,960-973:raw", "src/a.ts;src/z.ts:1-", " spaced ", "a//b", ":raw", "x:", "x:y", ""];
const TOOLS = ["read", "read", "glob", "grep", "find", "bash", "edit"];
const args = (tool: string): Record<string, unknown> => {
	if (dice.below(12) === 0) return dice.pick<Record<string, unknown>>([{}, { path: 5 }, { paths: ["p", "q"] }, { other: "o" }]);
	if (tool === "read" || tool === "glob") return { path: dice.pick(PATHS) };
	if (tool === "grep") return { pattern: dice.pick(["TODO", "a|b", "x".repeat(90), "tab\there"]), path: "src" };
	if (tool === "find") return { query: dice.pick(["where is it", "who\ncalls"]) };
	if (tool === "bash") return { command: dice.pick(["ls -la", "cat <<'E'\nx\nE", "echo é"]), n: 1.5 };
	return { input: text() };
};
const DETAILS = ["omit", "brief", "normal", "full", "auto"] as const;
const options = (turns: number) => ({
	budget: dice.pick([0, 120, 300, 700, 1500, 4000, 20000, Number.POSITIVE_INFINITY]),
	detail: dice.below(3) === 0 ? dice.pick(DETAILS) : Object.fromEntries((["user", "assistant", "thinking", "call", "result"] as const).filter(() => dice.below(3) === 0).map(kind => [kind, dice.pick(DETAILS)])),
	turns: dice.below(3) ? undefined : dice.pick<number | [number, number]>([-1, 0, 1, 99, -99, [2, -1], [-3, -2], [3, 1], [0, 0]]),
	window: dice.below(4) ? undefined : { since: dice.below(2) ? DAY + dice.below(turns + 1) * 60_000 : undefined, until: dice.below(2) ? DAY + dice.below(turns + 1) * 90_000 : undefined },
	title: dice.pick(["Session x", "Tïtle"]),
});
const primary: Record<string, string> = {};
const seen = (tool: string, given: Record<string, unknown>) => (primary[`${tool} ${JSON.stringify(given)}`] = formatToolCallPrimaryArg(tool, given));
const shown = (o: ReturnType<typeof options>) => ({ ...o, budget: Number.isFinite(o.budget) ? o.budget : null });
const KINDS = ["User", "Assistant", "Thinking", "Call", "Result"] as const;
for (let n = 0; n < 220; n++) {
	const step = dice.pick([1000, 60_000, 7_200_000]);
	const size = dice.below(n % 5 === 0 ? 90 : 25);
	const records: Record<string, unknown>[] = [];
	for (let i = 0; i < size; i++) {
		const kind = dice.pick([...KINDS, "Call", "Result", "Call"] as const);
		const at = dice.below(9) === 0 ? 0 : DAY + i * step;
		const tool = dice.pick(TOOLS);
		if (kind === "Call") {
			const given = args(tool);
			const text = dice.below(15) === 0 ? dice.pick(["{broken", "[1]", "null"]) : JSON.stringify(given, null, dice.below(2));
			seen(tool, parseCallArgs(text));
			records.push({ kind, at, tool, callId: dice.below(9) ? `c${i}` : undefined, args: text });
		} else if (kind === "Result") records.push({ kind, at, tool: dice.below(9) ? tool : undefined, callId: dice.below(9) ? `c${dice.below(i + 1)}` : undefined, text: text(), isError: dice.below(5) === 0 });
		else records.push({ kind, at, text: text() });
	}
	const o = options(size);
	calls.add("records", [records, shown(o)], renderTranscriptRecords(records.map(r => ({ ...r, kind: TranscriptRecordKind[r.kind as "User"] })) as never, o as never));
}
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
for (let n = 0; n < 220; n++) {
	const size = dice.below(30);
	const messages: Record<string, unknown>[] = [];
	const events: [number, string | null, string | null][] = [];
	for (let i = 0; i < size; i++) {
		const timestamp = DAY + i * 45_000;
		const said = text();
		const content = dice.pick<unknown>([said, [{ type: "text", text: said }, { type: "image", data: "QQ==", mimeType: "image/png" }], [{ type: "text", text: said }, { type: "text", text: "more" }]]);
		const call = () => {
			const name = dice.pick(TOOLS);
			const given = args(name);
			seen(name, given);
			return { type: "toolCall", id: `c${dice.below(size)}`, name, arguments: given };
		};
		const companion = () => ({ role: "custom", customType: dice.pick(["session-agent-notice", "image-attachment", "video-attachment"]), content: said, display: false, attribution: dice.pick(["user", "user", "agent"]), timestamp });
		messages.push(dice.pick<() => Record<string, unknown>>([
			() => ({ role: "user", content, timestamp }),
			() => ({ role: "developer", content, timestamp }),
			() => ({ role: "assistant", api: "a", provider: "p", model: "m", usage, stopReason: "stop", timestamp, content: [{ type: "text", text: said }, { type: "thinking", thinking: text() }, call(), { type: "thinking", thinking: "more" }, { type: "text", text: text() }, call()].filter(() => dice.below(3) > 0) }),
			() => ({ role: "toolResult", toolCallId: `c${dice.below(size)}`, toolName: dice.pick(TOOLS), content: [{ type: "text", text: said }], isError: dice.below(4) === 0, timestamp }),
			companion,
			companion,
			() => ({ role: "custom", customType: "note", content, display: dice.below(3) > 0, timestamp, ...(dice.below(4) === 0 ? { excludeFromContext: true } : {}) }),
			() => ({ role: "bashExecution", command: "ls", output: said, exitCode: dice.below(2), cancelled: false, truncated: false, timestamp, ...(dice.below(3) === 0 ? { excludeFromContext: true } : {}) }),
			() => ({ role: "branchSummary", summary: `a \`¶think:\` b ${said}`, fromId: "x", timestamp }),
			() => ({ role: "compactionSummary", summary: said, tokensBefore: 1000, timestamp }),
		])());
		const last = messages.at(-1) as never;
		events.push([timestamp, formatHistoryEventLine(last) ?? null, formatHistoryEventLine(diagnosticTranscriptMessage(last)) ?? null]);
	}
	const o = options(size);
	const view = renderTranscriptMessages(messages as never, o as never);
	calls.add("messages", [messages, shown(o), events], view);
}
calls.add("primary", [], primary);

// ── Checkpoints ─────────────────────────────────────────────────────────
const command = (tool: unknown, more: object = {}) => ({ tool, mode: "execute", exitCode: 0, ...more });
const DETAILS_OF_BASH: unknown[] = [
	undefined, null, 5, {}, { toolCommands: 5 }, { toolCommands: [] }, { toolCommands: [command("checkpoint", { inner: { startedAt: "2026-01-01" } })] },
	{ toolCommands: [command("rewind", { inner: { a: 1 } }), command("checkpoint")] }, { toolCommands: [command("checkpoint"), command("rewind", { exitCode: 1 })] },
	{ toolCommands: [command("checkpoint", { inner: null }), command("read"), null, 7] }, { toolCommands: [command("checkpoint", { mode: "help" })] },
	{ toolCommands: [command("checkpoint", { exitCode: "0" })] }, { toolCommands: [command("checkpoint", { args: [] })] }, { toolCommands: [command("checkpoint", { args: { goal: "g" } })] },
	{ toolCommands: [command(5), command("checkpoint", { mode: 1 })] }, { toolCommands: [command("checkpoint", { inner: { startedAt: 5 } })] }, { startedAt: "2026-02-02" }, { startedAt: "" },
];
for (const toolName of ["checkpoint", "rewind", "bash", "read"]) for (const isError of [false, true]) for (const details of DETAILS_OF_BASH) {
	const message = { role: "toolResult", toolCallId: "c", toolName, content: [], details, isError, timestamp: 1 };
	const entry = { type: "message", id: "e", parentId: null, timestamp: "2026-12-24T01:00:00.000Z", message };
	calls.add("checkpoint", [entry], { semantic: semanticToolResult(toolName, message) ?? null, started: checkpointStartedAtFromEntry(entry as never) ?? null });
}
const REPORTS: unknown[] = ["plain", "", "  ", "Rewound.\nReport:\n the\n report \n", "x\nReport:\none\nReport:\n two", "\nReport:\n", [{ type: "text", text: "Rewound.\nReport:" }, { type: "image", data: "QQ==", mimeType: "image/png" }, { type: "text", text: "joined" }], []];
for (const content of REPORTS) for (const report of [undefined, "", "  ", " given ", 5]) for (const at of [{ startedAt: "a", rewoundAt: "b" }, { startedAt: "", rewoundAt: "b" }, { startedAt: "a" }]) for (const customType of ["rewind-report", "other"]) {
	const entry = { type: "custom_message", id: "e", parentId: null, timestamp: "2026-12-24T01:00:00.000Z", customType, content, display: true, details: { ...at, report } };
	calls.add("rewind", [entry], completedRewindFromEntry(entry as never) ?? null);
}

// ── The guard ───────────────────────────────────────────────────────────
// Upstream's file with another logger: the real one cannot be watched outside of `bun test`.
type Observed = Parameters<Guard["observe"]>[0];
let steps: Observed[] = [];
let warned: unknown[] = [];
let said: unknown = null;
const scratch = process.env.ORACLE_SCRATCH!;
const guardFile = path.join(scratch, "guard.ts");
const guardSource = fs.readFileSync(path.join(checkout, "packages/coding-agent/src/session/prefix-epoch-guard.ts"), "utf8");
const watched = guardSource.replace('import { logger } from "@oh-my-pi/pi-utils";', "export const logger = { warn: (_message: string, _context: unknown): void => {} };");
if (watched === guardSource) throw new Error("upstream's guard has another shape");
fs.writeFileSync(guardFile, watched);
const { PrefixEpochGuard, logger } = (await import(guardFile)) as { PrefixEpochGuard: typeof Guard; logger: { warn: (message: string, context: unknown) => void } };
logger.warn = (_, context) => void (said = context);
const original = PrefixEpochGuard.prototype.observe;
const watch = (guard: Guard, step: Observed): void => {
	said = null;
	const before = JSON.parse(JSON.stringify(step));
	original.call(guard, step);
	steps.push(before);
	warned.push(said);
};
const flush = (name: string) => {
	if (steps.length > 0) calls.add("guard", [name, steps], warned);
	steps = [];
	warned = [];
};
const source = fs.readFileSync(path.join(checkout, "packages/coding-agent/test/session/prefix-epoch-guard.test.ts"), "utf8");
const cut = source.indexOf('describe("AgentSession');
if (cut < 0) throw new Error("upstream's test has another shape");
const copy = path.join(scratch, "guard-tests.ts");
fs.writeFileSync(copy, source.slice(0, cut)
	.replaceAll('"bun:test"', JSON.stringify(path.resolve(import.meta.dir, "../../ca_contract_data/oracle/no_checks.ts")))
	.replace('"../../src/session/prefix-epoch-guard"', JSON.stringify(guardFile))
	.replace('import { logger } from "@oh-my-pi/pi-utils";', "const logger = { warn: () => {} };")
	.replace('import { useSessionHarness } from "../helpers/agent-session-9";', "")
	.replace('"../../src/session/settings"', '"@oh-my-pi/pi-coding-agent/session/settings"'));
let guard: Guard | undefined;
PrefixEpochGuard.prototype.observe = function (this: Guard, step) {
	if (guard !== this) flush("upstream's test");
	guard = this;
	watch(this, step);
};
await import(copy);
console.log(await (await import("../../ca_contract_data/oracle/no_checks")).run());
flush("upstream's test");
PrefixEpochGuard.prototype.observe = original;
const billing = () => ({ type: "text", text: `x-anthropic-billing-header: cch=${dice.below(99)};` });
for (let n = 0; n < 400; n++) {
	const api = dice.pick(["openai-responses", "azure-openai-responses", "openai-codex-responses", "anthropic-messages"] as const);
	const own = new PrefixEpochGuard();
	const rare = <T,>(usual: T, other: T): T => (dice.below(6) === 0 ? other : usual);
	for (let i = 2 + dice.below(8); i > 0; i--) {
		const roster = dice.pick<unknown>([undefined, [], [{ name: "a" }], [{ name: "a", x: { p: 1, q: 2 } }, { name: "b" }], [{ name: "a", x: { q: 2, p: 1 } }, { name: "b" }], [{ name: "a", x: { p: 1, q: 2 } }, { name: "b" }]]);
		const choice = dice.pick<unknown>([undefined, undefined, "auto", { type: "auto" }, "none", "required", { type: "tool", name: "a" }, {}, null]);
		const body: Record<string, unknown> = { model: rare("m", "other"), tools: roster, tool_choice: choice, stream: dice.below(2) === 0, service_tier: dice.pick([undefined, "flex"]) };
		if (api === "anthropic-messages") Object.assign(body, { system: rare<unknown>([billing(), { type: "text", text: "sys" }], dice.pick<unknown>(["sys", [{ type: "text", text: "new" }], null])), thinking: dice.pick([undefined, { type: "adaptive" }, { type: "adaptive" }]), messages: [dice.below(9)], max_tokens: dice.below(99), compaction: dice.below(3) });
		else Object.assign(body, { instructions: rare("sys", "new"), reasoning: dice.pick([{ effort: "low" }, { effort: "high" }]), input: [dice.below(9)], additional_tools: dice.below(3), access_programs: dice.below(3), store: true, text: rare<unknown>(undefined, 1) });
		watch(own, { api, modelKey: rare("k", "l"), epoch: 1 + Number(dice.below(9) === 0), body, role: dice.below(3) ? "main" : "fork", reasoningStable: dice.below(2) === 0 });
	}
	flush("random");
}
await calls.write(`${out}/views.txt`);
process.exit(0);
