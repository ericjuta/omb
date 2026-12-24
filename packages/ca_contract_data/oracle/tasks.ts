/**
 * Records the rules on subagents: `task/{task-details,yield-sections,result-summary,steps,session-observer-registry,types,workpool-yield}.ts`.
 *
 * <omb>/scripts/offline .. bun tasks.ts <omb>/packages/ca_contract_data/fixtures
 */
import "./scratch_only";
import { formatResultOutputFallback, formatTaskResultSummary } from "@oh-my-pi/pi-coding-agent/task/result-summary";
import { SessionObserverRegistry, TASK_SUBAGENT_LIFECYCLE_CHANNEL, TASK_SUBAGENT_PROGRESS_CHANNEL } from "@oh-my-pi/pi-coding-agent/task/session-observer-registry";
import * as steps from "@oh-my-pi/pi-coding-agent/task/steps";
import * as details from "@oh-my-pi/pi-coding-agent/task/task-details";
import * as types from "@oh-my-pi/pi-coding-agent/task/types";
import { buildWorkPoolOutputSchema } from "@oh-my-pi/pi-coding-agent/task/workpool-yield";
import * as yields from "@oh-my-pi/pi-coding-agent/task/yield-sections";
import { Calls, Dice } from "./calls";

const calls = new Calls();
const dice = new Dice(5);

for (const id of ["Main", "A.B.C", "a\u001b[31m.b", "", ".", "a..b"]) calls.call("formatTaskId", details.formatTaskId, id);
for (const [handle, label] of [["Fix-2", "fix"], ["Fix-2", "FIX-2"], ["Fix", "fix"], ["-2", ""], ["Fix-", "fix"], ["Fix-x", "fix"], ["Fix-٣", "fix"], ["Café", "CAFE\u0301"], ["Café", "cafe"], ["A-B-10", "a-b"], ["", ""], ["ＦＩＸ", "fix"], ["Straße", "STRASSE"], ["a", "b"]])
	calls.call("labelEchoesHandle", details.labelEchoesHandle, handle!, label!);
calls.call("labelEchoesHandle", (h: string | null, l: string) => details.labelEchoesHandle(h ?? undefined, l), null, "");
for (const value of [null, 1, "x", [], {}, { results: [] }, { results: {} }, { results: null }]) calls.call("isTaskToolDetails", details.isTaskToolDetails, value);
const PIECES = ["a", "b c", " ", "\t", "\n", "\u200b", "\u00ad", "😀", "é", "\u0085", "\u001b[1m", "word"];
for (let i = 0; i < 150; i++) {
	const text = dice.text(PIECES, 14);
	calls.call("oneLineLabel", (value: string, max: number) => details.oneLineLabel(value, max), text, dice.below(12));
	calls.call("oneLineLabel", (value: string) => details.oneLineLabel(value), text.repeat(6));
}

const finding = { title: "t", body: "b", priority: "P1", confidence: 0.5, file_path: "a", line_start: 1, line_end: 2 };
for (const more of [{}, { priority: 0 }, { priority: 3 }, { priority: 4 }, { priority: 1.5 }, { priority: "P4" }, { priority: null }, { confidence: 0 }, { confidence: 1 }, { confidence: 1.1 }, { confidence: -0.1 }, { confidence: "1" }, { file_path: "" }, { line_start: "1" }, { line_end: null }, { title: 5 }, { body: "" }, { extra: 1 }])
	calls.add("parseFindingDetails", [{ ...finding, ...more }], details.parseFindingDetails({ ...finding, ...more }) ?? null);
for (const value of [null, [], "x", { title: "t" }]) calls.add("parseFindingDetails", [value], details.parseFindingDetails(value) ?? null);

// Yields. `undefined` data is a missing member.
const DATA = [undefined, null, 1, "x", [1], [], { a: 1 }];
const TYPES = [undefined, "x", "", [], ["a"], ["b"], ["a", "b"], [" a "], [" "], ["7"], ["a", "a"], 5, ["a", 5]];
const made = (): Record<string, unknown> => {
	const item: Record<string, unknown> = { status: dice.pick(["success", "success", "success", "aborted"]) };
	const data = structuredClone(dice.pick(DATA));
	if (data !== undefined) item.data = data;
	const type = dice.pick(TYPES);
	if (type !== undefined) item.type = type;
	// With two labels upstream puts the same list under both and appends to it twice.
	if (Array.isArray(type) && type.length > 1 && Array.isArray(data)) item.data = 1;
	if (dice.below(5) === 0) item.schemaOverridden = true;
	if (dice.below(6) === 0) item.complete = true;
	if (dice.below(6) === 0) item.error = "bad";
	return item;
};
const shapes = new Map<string, "array" | "scalar">([["a", "array"], ["b", "scalar"]]);
for (let i = 0; i < 400; i++) {
	const items = Array.from({ length: dice.below(6) }, made);
	// Upstream appends to the list that it was given, so each call gets its own.
	const read = () => items.map(item => yields.yieldItem(structuredClone(item))!);
	calls.add("lastCompleteResultIndex", [items], yields.lastCompleteResultIndex(read()));
	calls.add("assembleYieldResult", [items, false], yields.assembleYieldResult(read()) ?? null);
	calls.add("assembleYieldResult", [items, true], yields.assembleYieldResult(read(), shapes) ?? null);
}
for (let i = 0; i < 80; i++) {
	const item = made();
	calls.add("yieldItem", [item], yields.yieldItem(item) ?? null);
	calls.call("endsRunOnYield", yields.endsRunOnYield, item, dice.below(2) === 0);
	calls.add("replacesCompleteResult", [item], yields.replacesCompleteResult(yields.yieldItem(item)!));
}
for (const value of [null, {}, { status: "x" }, "s", { status: "success", complete: "yes", error: 5 }]) calls.add("yieldItem", [value], yields.yieldItem(value) ?? null);
for (const value of TYPES.slice(1)) calls.call("isYieldType", yields.isYieldType, value);
calls.call("buildWorkPoolOutputSchema", buildWorkPoolOutputSchema, [{ id: "b", index: 0 }, { id: "3", index: 1 }, { id: "1", index: 2 }]);
calls.call("buildWorkPoolOutputSchema", buildWorkPoolOutputSchema, []);

const result = { index: 0, id: "Agent", agent: "task", agentSource: "bundled", task: "t", exitCode: 0, output: "out\nput ", stderr: "", truncated: false, durationMs: 1, tokens: 2, requests: 3 } as const;
const job = { id: "j1", label: "make <irc> x" };
const RESULTS: Record<string, unknown>[] = [
	{}, { output: " ", stderr: " err " }, { output: "", requests: 0 }, { output: "" }, { error: "clash" }, { error: "" },
	{ exitCode: 1, error: "no <system-x>" }, { exitCode: 1, output: "", error: "no" }, { exitCode: 2, stderr: "s" },
	{ aborted: true, exitCode: 1, error: "x", abortReason: "stop </irc>" }, { aborted: true }, { aborted: true, abortReason: "r", isolated: true },
	{ resolvedModel: "p/m:high", resolvedModelIsFallback: true }, { resolvedModel: "p/m", resolvedModelIsFallback: false },
	{ outputMeta: { lineCount: 4, charCount: 2048 } }, { outputMeta: { lineCount: 4, charCount: 20480 }, outputPath: "/o" },
	{ output: "é".repeat(6000), outputPath: "/o" }, { output: `${"line\n".repeat(3000)}`, outputPath: "/o" }, { output: `${"line\n".repeat(3000)}` },
	{ output: "<irc>".repeat(2300), outputPath: "/o" }, { output: `a\n${"b".repeat(12000)}`, outputPath: "/o", outputMeta: { lineCount: 2, charCount: 12002 } },
	{ handedOffJobs: [] }, { handedOffJobs: [job, { ...job, observeOnly: true, deadlineAt: 1700000000123 }] },
];
for (const more of RESULTS)
	for (const mergeSummary of [undefined, "merged <system-reminder> ok"]) {
		const whole = { ...result, ...more } as details.SingleResult;
		calls.call("formatResultOutputFallback", formatResultOutputFallback, whole);
		calls.call("formatTaskResultSummary", (r: details.SingleResult, options: { totalDurationMs: number; mergeSummary?: string }) => formatTaskResultSummary(r, options), whole, { totalDurationMs: 61500, mergeSummary });
	}

for (let n = 1; n < 11; n++)
	for (const structured of [true, false]) calls.call("renderStepPrompts", steps.renderStepPrompts, Array.from({ length: n }, (_, i) => ` do ${i}\r\n{{x}} $& \r end `), structured);
for (const n of [1, 2, 5]) calls.call("renderStepsBrief", steps.renderStepsBrief, Array.from({ length: n }, (_, i) => ` do ${i}\r\nx\ry `));
const entry = (data: unknown, customType = "task-steps") => ({ type: "custom", id: "1", parentId: null, timestamp: "2026-01-01T00:00:00.000Z", customType, data });
for (const entries of [
	[], [entry({ prompts: ["a", "b"], sent: 1 })], [entry({ prompts: ["a"], sent: 0 })], [entry({ prompts: ["a", "b"], sent: 1 }), entry({ sent: 2 })],
	[entry({ sent: 2 })], [entry({ prompts: ["a", 1], sent: 1 })], [entry({ prompts: ["a"], sent: 1 }, "other")], [entry(null), entry("x"), entry({ prompts: [], sent: 1 })],
])
	calls.add("readStepProgress", [entries], steps.readStepProgress(entries as never) ?? null);

// One registry gets events for a while; after each its sessions are recorded.
const progressOf = (id: string, status: string): Record<string, unknown> => ({
	index: 0, id, agent: "task", agentSource: "bundled", status, task: "work", recentTools: [], recentOutput: [], toolCount: 0, requests: 1, tokens: 2, cost: 0, durationMs: 3,
	currentToolArgs: "x", extractedToolData: { todo: [1] },
	...(dice.below(2) ? { assignment: "do" } : {}), ...(dice.below(2) ? { description: dice.pick(["", "about"]) } : {}),
});
const realNow = Date.now;
let clock = 1000;
Date.now = () => clock;
const registry = new SessionObserverRegistry();
const listeners = new Map<string, (data: unknown) => void>();
registry.subscribeToEventBus({ on: (channel, listener) => (listeners.set(channel, listener), () => {}) }, { on: () => () => {} });
let change: string | null = null;
registry.onChange(kind => (change = kind));
for (let i = 0; i < 300; i++) {
	clock += 10;
	change = null;
	const id = dice.pick(["A", "B", "C", "D", "E"]);
	const about = {
		agent: "task", agentSource: "bundled", index: dice.below(4),
		...(dice.below(2) ? { parentToolCallId: dice.pick(["", "c1", "c2"]) } : {}), ...(dice.below(3) === 0 ? { sessionFile: dice.pick(["", `/${id}`]) } : {}),
		...(dice.below(4) === 0 ? { detached: dice.below(2) === 0 } : {}),
	};
	const what = dice.below(20);
	let given: unknown[];
	if (what === 0) {
		registry.resetSessions();
		given = ["reset"];
	} else if (what < 3) {
		const file = dice.below(2) ? "/main" : null;
		registry.setMainSession(file ?? undefined);
		given = ["main", file, clock];
	} else if (what < 11) {
		const payload = { id, ...about, status: dice.pick(["started", "started", "completed", "failed", "aborted"]), ...(dice.below(2) ? { description: dice.pick(["", "first"]) } : {}) };
		given = ["lifecycle", structuredClone(payload), clock];
		listeners.get(TASK_SUBAGENT_LIFECYCLE_CHANNEL)!(payload);
	} else {
		const payload = { ...about, task: "work", progress: progressOf(id, dice.pick(["pending", "running", "running", "completed", "failed", "aborted"])) };
		given = ["progress", structuredClone(payload), clock];
		listeners.get(TASK_SUBAGENT_PROGRESS_CHANNEL)!(payload);
	}
	const sessions = registry.getSessions().map(s => [s.id, s.kind, s.label, s.agent ?? null, s.description ?? null, s.status, s.sessionFile ?? null, s.parentToolCallId ?? null, s.detached ?? null, s.index ?? null, s.lastUpdate, s.progress ? [s.progress.status, s.progress.task, s.progress.currentToolArgs ?? null, s.progress.extractedToolData ?? null] : null, s.progressAt ?? null]);
	calls.add("observer", given, [change, registry.getActiveSubagentCount(), sessions]);
}
Date.now = realNow;

const ITEM = { task: "do", solutionSpace: "one" };
const given: unknown[] = [
	ITEM, { ...ITEM, agent: "scout", name: "N", outputSchema: null, schemaMode: "strict", tools: ["a"], wake: "all", isolated: true, effort: "hi", model: "m", junk: 1 },
	{ ...ITEM, model: 5 }, { ...ITEM, outputSchema: 5 }, { ...ITEM, outputSchema: { type: "object" }, tools: "x" }, { task: "do" }, { steps: ["a"], solutionSpace: "x" }, null, "x", [],
	{ context: "c", tasks: [ITEM] }, { context: "c", tasks: [{ ...ITEM, model: "m", junk: 2 }, { ...ITEM, model: 5, agent: "x" }], wake: "each", junk: 1 },
	{ context: "c", tasks: [ITEM], agent: "task" }, { context: "c", tasks: [{ task: 5 }], agent: "task" }, { context: "c", tasks: [] }, { tasks: [ITEM] }, { context: "c", tasks: [{ ...ITEM, wake: "x" }, { task: "y" }] },
	{ context: "c", tasks: [{ steps: ["a", 1], solutionSpace: "x" }]},
];
const switches = ["isolationEnabled", "batchEnabled", "effortEnabled", "evalToolsEnabled", "structured", "steps", "perCallModel"] as const;
for (let bits = 0; bits < 128; bits++) {
	const options = Object.fromEntries(switches.map((name, at) => [name, ((bits >> at) & 1) === 1])) as Record<(typeof switches)[number], boolean>;
	for (const defaultAgent of bits % 8 < 4 ? ["task", "fact-finder"] : [" two words "]) {
		const schema = types.getTaskSchema({ ...options, defaultAgent });
		calls.add("taskSchema", [{ ...options, defaultAgent }], schema.toJsonSchema());
		if ((defaultAgent === "task" && bits % 5 < 2) || bits === 60)
			for (const args of given) {
				let out: unknown;
				try {
					out = schema.assert(args);
				} catch (error) {
					out = { error: (error as Error).message };
				}
				calls.add("taskArgs", [{ ...options, defaultAgent }, args], out);
			}
	}
}
for (const [most, depth] of [[-1, 9], [0, 0], [2, 1], [2, 2]]) calls.call("canSpawnAtDepth", types.canSpawnAtDepth, most!, depth!);
await calls.write(`${process.argv[2]}/tasks.txt`);
