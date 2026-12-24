// Records what upstream shows for `history://` and `agent://`. `addresses_tests.blood` replays it. See
// README.md here for the command.
import * as fs from "node:fs";
import * as os from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);
const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("the home directory must be inside ORACLE_SCRATCH");
const { formatToolCallPrimaryArg, formatHistoryEventLine } = await import("@oh-my-pi/pi-coding-agent/session/session-history-format");
const { diagnosticTranscriptMessage } = await import("@oh-my-pi/pi-coding-agent/session/diagnostic-transcript");
const { HistoryProtocolHandler } = await import("@oh-my-pi/pi-coding-agent/internal-urls/history-protocol");
const { AgentProtocolHandler } = await import("@oh-my-pi/pi-coding-agent/internal-urls/agent-protocol");
const { parseInternalUrl } = await import("@oh-my-pi/pi-coding-agent/internal-urls/parse");
const { AgentRegistry } = await import("@oh-my-pi/pi-coding-agent/registry/agent-registry");

const [out, rounds = "900", seedText = "1"] = process.argv.slice(2);
let state = Number(seedText) >>> 0;
function below(n: number): number {
	state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
	return Math.floor((state / 4294967296) * n);
}
const pick = <T>(all: readonly T[]): T => all[below(all.length)] as T;
const lines = new Set<string>();
const write = (row: unknown) => lines.add(JSON.stringify(row));

const words = ["", " ", "one", "two words", "a\nb\n\nc", "tab\tand  spaces ", "ü🙂é", "x".repeat(130), "long ".repeat(60), "```ts\nlet a = 1;\nlet b;\n```\nand more prose here", "<note>inside</note> after", "0123456789abcdef0123", "\u001b[31mred\u001b[0m", "src/a.ts;src/b/c.ts:5-9", "\u00a0nbsp"];
const keys = ["path", "file_path", "command", "pattern", "url", "query", "note", "severity", "op", "i", "pat", "paths", "zeta"];
const values: (() => unknown)[] = [() => pick(words), () => pick(words), () => pick(words), () => [pick(words), pick(words)], () => 5, () => true, () => null, () => ({ a: 1 }), () => [], () => [1]];
function args(): Record<string, unknown> {
	const o: Record<string, unknown> = {};
	for (let n = below(4); n > 0; n--) o[pick(keys)] = pick(values)();
	return o;
}
const tools = ["read", "read", "glob", "grep", "find", "bash", "edit", "advise", "ast_grep", "yield", "x"];

let clock = Date.UTC(2026, 0, 2, 3, 4, 5);
const at = () => (clock += 1000 * below(4000));
const customs: (() => Record<string, unknown>)[] = [
	() => ({ customType: "irc:incoming", details: { from: "A", message: pick(words) } }),
	() => ({ customType: "irc:relay", details: { from: "A", to: pick(["B", ""]), body: pick(words) } }),
	() => ({ customType: "async-result", details: pick([{ jobs: [{ label: "L" }, { jobId: "j" }, {}] }, { label: "only" }, {}, undefined]) }),
	() => ({ customType: "image-attachment", details: pick([{ index: 2, path: "/p/x.png" }, {}]) }),
	() => ({ customType: "skill-prompt", details: pick([{ name: "s", args: pick(words) }, { prompt: pick(words) }, {}]) }),
	() => ({ customType: "handoff", details: undefined }),
	() => ({ customType: "interrupted-thinking", details: undefined }),
	() => ({ customType: "plan-mode-context", details: undefined }),
	() => ({ customType: "idle-compaction-marker", details: pick([{ method: "shake", trigger: "shake", tokensBefore: 1200, tokensFreed: 700 }, { method: "remote", trigger: "cold-resume", tokensBefore: 90000, tokensAfter: 1000, fallbackFrom: "soft" }, {}]) }),
	() => ({ customType: "other", details: { a: 1 } }),
];
function event(): Record<string, unknown> {
	switch (below(7)) {
		case 0: return { role: "bashExecution", command: pick(words), output: pick(words), ...(below(2) ? { exitCode: below(3) } : {}), cancelled: below(4) === 0, truncated: false, timestamp: at(), ...(below(4) ? {} : { excludeFromContext: true }) };
		case 1: return { role: "pythonExecution", code: pick(words), output: pick(words), exitCode: below(2), cancelled: false, truncated: false, timestamp: at() };
		case 2: return { role: "branchSummary", summary: pick(words), fromId: "e1", timestamp: at() };
		case 3: return { role: "compactionSummary", summary: pick(words), tokensBefore: 10, ...(below(3) ? { method: pick(["remote", "snapcompact", "soft", "handoff", "shake", "smolscan", "spotlight", "new"]) } : {}), ...(below(3) ? {} : { idle: { trigger: pick(["idle-timer", "cold-resume", "model-switch"]) } }), timestamp: at() };
		case 4: return { role: "fileMention", files: [{ path: pick(words), content: "c" }, { path: "b.ts", content: "" }], timestamp: at() };
		default: {
			const c = pick(customs)();
			return { role: "custom", content: below(2) ? pick(words) : [{ type: "text", text: pick(words) }, { type: "image", data: "aGk=", mimeType: "image/png" }], display: below(4) !== 0, timestamp: at(), ...(c.details === undefined ? { customType: c.customType } : c) };
		}
	}
}
let calls = 0;
function turn(all: Record<string, unknown>[]): void {
	all.push({ role: "user", content: below(3) ? pick(words) : [{ type: "text", text: pick(words) }, { type: "image", data: "aGk=", mimeType: "image/png" }], timestamp: at() });
	for (let n = below(4); n > 0; n--) {
		const content: unknown[] = [];
		if (below(3) === 0) content.push({ type: "thinking", thinking: pick(words) });
		if (below(3)) content.push({ type: "text", text: pick(words) });
		const made: [string, string][] = [];
		for (let k = below(5); k > 0; k--) {
			const name = pick(tools);
			made.push([`c${++calls}`, name]);
			content.push({ type: "toolCall", id: `c${calls}`, name, arguments: args() });
		}
		all.push({ role: "assistant", content, api: "anthropic-messages", provider: "anthropic", model: "m", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: at() });
		for (const [id, name] of made) if (below(8)) all.push({ role: "toolResult", toolCallId: id, toolName: name, content: [{ type: "text", text: pick(words) }], isError: below(6) === 0, timestamp: at() });
	}
	if (below(3) === 0) all.push(event());
	if (below(12) === 0) all.push({ role: "developer", content: pick(words), timestamp: at() });
	if (below(4) === 0) {
		const data = pick<unknown>([{ report: "r", n: 1 }, "text", [1, 2], null]);
		all.push({ role: "toolResult", toolCallId: `y${++calls}`, toolName: "yield", content: [{ type: "text", text: "ok" }], details: { data, status: pick(["success", "success", "aborted"]), ...(below(2) ? { type: pick<unknown>(["part", ["a", "b"]]) } : {}) }, isError: below(6) === 0, timestamp: at() });
	}
}

for (let i = 0; i < Number(rounds); i++) {
	const tool = pick(tools);
	const given = args();
	write({ kind: "arg", tool, args: given, out: formatToolCallPrimaryArg(tool, given) });
	const message = event();
	const plain = below(2) === 0;
	write({ kind: "event", message, plain, out: formatHistoryEventLine((plain ? diagnosticTranscriptMessage(message as never) : message) as never) ?? null });
}

const queries = ["", "", "?budget=500", "?budget=900", "?budget=4000", "?detail=brief", "?detail=normal", "?detail=full", "?detail=auto", "?detail=omit", "?detail=brief,user:full", "?detail=user:full,result:normal", "?detail=thinking:full", "?detail=full,thinking:auto&budget=2000", "?turns=-1", "?turns=1,2", "?turns=-2,-1&detail=result:brief", "?turns=9", "?turns=0", "?budget=499", "?budget=x", "?detail=loud", "?detail=brief,full", "?detail=user", "?detail=user:loud", "?turns=a", "?turns=1,2,3", "?detail="];
const history = new HistoryProtocolHandler();
const agents = new AgentProtocolHandler();
for (let i = 0; i < Number(rounds) / 6; i++) {
	const messages: Record<string, unknown>[] = [];
	if (below(6) === 0) messages.push(event());
	for (let n = below(5); n > 0; n--) turn(messages);
	const status = pick(["running", "idle"] as const);
	AgentRegistry.resetGlobalForTests();
	AgentRegistry.global().register({ id: "Worker", displayName: "task", kind: "sub", parentId: "Main", session: { messages, isStreaming: false } as never, status });
	const context = {} as never;
	const views: unknown[] = [];
	for (let n = 0; n < 4; n++) {
		const query = pick(queries);
		let shown: unknown;
		try {
			const r = await history.resolve(parseInternalUrl(`history://Worker${query}`), context);
			shown = { text: r.content, notes: r.notes };
		} catch (e) {
			shown = { error: (e as Error).message };
		}
		views.push({ query, ...(shown as object) });
	}
	const r = await agents.resolve(parseInternalUrl("agent://Worker"), context);
	write({ kind: "session", messages, status, views, progress: { text: r.content, notes: r.notes } });
}
fs.writeFileSync(out as string, `${[...lines].join("\n")}\n`);
process.exit(0);
