// Records what upstream's `task` and `yield` say and decide. `upstream_tests.blood` replays it. See README.md here for
// the command.
import * as fs from "node:fs";
import * as os from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("the home directory must be inside ORACLE_SCRATCH");
const { Settings } = await import("@oh-my-pi/pi-coding-agent/config/settings");
const { repairTaskParams } = await import("@oh-my-pi/pi-coding-agent/task/repair-args");
const { finalizeSubprocessOutput } = await import("@oh-my-pi/pi-coding-agent/task/executor");
const { TaskTool, buildCoordinationAdvisory, buildSpecializationAdvisory } = await import("@oh-my-pi/pi-coding-agent/task");
const { loadBundledAgents } = await import("@oh-my-pi/pi-coding-agent/task/agents");
const { YieldTool } = await import("@oh-my-pi/pi-coding-agent/tools/yield");
const { spawnDenial, isScoutSpawnable } = await import("@oh-my-pi/pi-coding-agent/task/spawn-policy");
const { assembleYieldResult } = await import("@oh-my-pi/pi-coding-agent/task/yield-sections");
const { yieldSectionShapes } = await import("@oh-my-pi/pi-coding-agent/task/yield-assembly");
const { prompt } = await import("@oh-my-pi/pi-utils");
const systemPrompt = fs.readFileSync("node_modules/@oh-my-pi/pi-coding-agent/src/prompts/system/subagent-system-prompt.md", "utf8");

const [out, rounds = "700", seedText = "1"] = process.argv.slice(2);
let state = Number(seedText) >>> 0;
function below(n: number): number {
	state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
	return Math.floor((state / 4294967296) * n);
}
const pick = <T>(all: readonly T[]): T => all[below(all.length)] as T;
const lines = new Set<string>();
const write = (row: unknown) => lines.add(JSON.stringify(row));

// Texts and values that models get wrong.
const texts = ["", " ", "do it", "a\\nb", "one\\ntwo\\nthree", "C:\\new\\table", "say \\\"hi\\\"", "\\u00e9t\\u00e9\\n", "line\nreal\\n", "\\d+\\n", "ä", "tab\\there\\n\\n", "\\\\n", "x\\"];
const odd = [null, true, 0, 7, [], {}, "x"] as const;
const text = () => pick(texts);
const maybe = (o: Record<string, unknown>, key: string, chance: number, value: () => unknown) => {
	if (below(chance) === 0) o[key] = below(12) === 0 ? pick(odd) : value();
};
function item(): Record<string, unknown> {
	const o: Record<string, unknown> = {};
	if (below(8)) o.task = below(14) === 0 ? pick(odd) : text();
	if (below(2)) o.name = pick(["One", "one", "Two", " ", "a b"]);
	maybe(o, "agent", 4, () => pick(["task", "scout", " sonic "]));
	maybe(o, "solutionSpace", 3, text);
	maybe(o, "effort", 6, () => pick(["lo", "med", "hi", "max"]));
	maybe(o, "model", 8, () => pick(["", " ", "null", "own/m", "@slow", "own/m:high", "a/b, c/d", "own/*"]));
	maybe(o, "wake", 8, () => pick(["each", "all", "none"]));
	maybe(o, "steps", 9, () => pick([["a", "b\\nc"], [], [" "], ["a", 1]]));
	return o;
}
function args(): unknown {
	if (below(5) === 0) return item();
	const o: Record<string, unknown> = {};
	if (below(8)) o.context = text();
	const tasks = Array.from({ length: below(4) }, () => (below(20) === 0 ? pick(odd) : item()));
	o.tasks = below(10) === 0 ? JSON.stringify(tasks) : below(25) === 0 ? pick(odd) : tasks;
	maybe(o, "wake", 9, () => pick(["each", "all", "none"]));
	maybe(o, "schema", 40, () => ({}));
	maybe(o, "agent", 30, () => "task");
	maybe(o, "model", 30, () => "own/m");
	maybe(o, "task", 30, text);
	return o;
}

const session = (settings: Record<string, unknown>, spawns: string | null = "*", depth = 0, more: Record<string, unknown> = {}) =>
	({
		cwd: scratch, hasUI: false, settings: Settings.isolated(settings), getSessionFile: () => null, getSessionSpawns: () => spawns, taskDepth: depth, enableIrc: true, isToolActive: () => false,
		...more,
	}) as never;
const agents = loadBundledAgents();
const modes = [{}, { "task.batch": false }, { "task.steps": true }, { "task.batch": false, "task.steps": true }, { "task.perCallModel": "on" }];
for (let i = 0; i < Number(rounds); i++) {
	const given = args();
	// Upstream drops a blank `model` in another step, before the checks; omb does both in one.
	try {
		const mended = repairTaskParams(structuredClone(given) as never) as { model?: unknown; tasks?: unknown };
		for (const one of [mended, ...(Array.isArray(mended.tasks) ? mended.tasks : [])]) {
			const blank = typeof one?.model === "string" ? !one.model.trim() : Array.isArray(one?.model) && one.model.length === 0;
			if (blank) delete one.model;
		}
		write({ kind: "repair", args: given, out: mended });
	} catch {
		// Upstream stops with an error of the language here.
	}
	const settings = pick(modes);
	// This session may start no agent, so a call without a mistake in its form is refused for that.
	const tool = TaskTool.withAgents(session(settings, ""), []);
	let said: string;
	try {
		const result = await tool.execute("call", structuredClone(given) as never);
		said = (result.content[0] as { text: string }).text;
	} catch (e) {
		if (e instanceof TypeError) continue;
		throw e;
	}
	if (/task-result|Spawned/.test(said)) throw new Error("an agent was started");
	write({ kind: "refuse", settings, args: given, out: /Cannot spawn/.test(said) ? null : said });
}

for (const spawns of ["*", "", "scout", "scout, task", " , "]) for (const depth of [0, 1]) for (const max of [0, 1, 2, -1]) for (const agent of ["task", "scout"]) for (const blocked of [undefined, "scout"])
	write({ kind: "spawn", spawns, depth, max, agent, blocked: blocked ?? null, out: spawnDenial(session({ "task.maxRecursionDepth": max }, spawns, depth), agent, blocked) ?? null });
for (const spawns of ["*", "task", "scout"]) for (const off of [[], ["scout"]]) write({ kind: "scout", spawns, off, out: isScoutSpawnable(off, spawns) });
for (const names of [["task"], ["task", "sonic", "scout"], ["task", "task"], ["scout", "scout"]]) for (const scout of [true, false])
	write({ kind: "advice", names, scout, special: buildSpecializationAdvisory(names, true, scout) ?? null, together: buildCoordinationAdvisory(names.map(() => ({})) as never, true, true) ?? null });

const describeSettings = [{}, { "task.batch": false }, { "task.structured": true }, { "task.enableEffort": false }, { "task.disabledAgents": ["scout", "sonic"] }, { "task.agentModelOverrides": { task: "own/m", scout: ["own/n", "own/m"] } }, { modelRoles: { smol: "own/s", task: "own/t:high", slow: "own/l" } }];
for (const settings of describeSettings) for (const spawns of ["*", "task", ""]) write({ kind: "describe", settings, spawns, out: TaskTool.withAgents(session(settings, spawns), agents).description });

// Schemas of results, and data that fits, nearly fits or does not.
const schemas = [
	undefined, null, true, {}, "{\"type\":\"object\",\"properties\":{\"a\":{\"type\":\"string\"}},\"required\":[\"a\"]}", "not json",
	{ type: "object", properties: { a: { type: "string" }, list: { type: "array", items: { type: "number" } } }, required: ["a"] },
	{ type: "object", properties: { a: { type: "string" }, b: { type: "integer" } }, required: ["a", "b"], additionalProperties: false },
	{ properties: { a: { type: "string" }, list: { elements: { type: "string" } } } }, { type: "array", items: { type: "string" } }, { type: "string" }, { type: "nonsense" },
];
const datas = [undefined, null, "", "text", "{\"a\":\"x\"}", 3, true, [], ["x"], [1, 2], {}, { a: "x" }, { a: 1 }, { a: "x", list: [1] }, { a: "x", b: 2 }, { a: "x", b: "2" }, { a: "x", extra: 1 }, { list: ["y"] }, { data: { a: "x" } }];
const types = [undefined, undefined, undefined, "result", ["a"], ["list"], ["a", "list"], [], [""], "a"];
function call(): Record<string, unknown> {
	const o: Record<string, unknown> = {};
	const t = pick(types);
	if (t !== undefined) o.type = t;
	if (below(6)) { const d = structuredClone(pick(datas)); if (d !== undefined) o.data = d; }
	maybe(o, "error", 6, () => pick(["broken", "", "none", "n/a"]));
	return o;
}
for (let i = 0; i < Number(rounds) / 3; i++) {
	const schema = pick(schemas);
	const strict = below(2) === 0;
	const tool = new YieldTool(session({}, "*", 1, { ...(schema === undefined ? {} : { outputSchema: schema }), outputSchemaMode: strict ? "strict" : "permissive", requireYieldTool: true, getWorkPoolYieldItems: () => [] }));
	const calls: unknown[] = [];
	const items: unknown[] = [];
	for (let n = 1 + below(5); n > 0; n--) {
		const given = call();
		try {
			const r = await tool.execute("c", structuredClone(given) as never);
			calls.push({ args: given, text: (r.content[0] as { text: string }).text, details: r.details });
			items.push(r.details);
		} catch (e) {
			calls.push({ args: given, error: (e as Error).message });
		}
	}
	const given = schema === undefined ? {} : { schema };
	// A list sent under two labels is one list in upstream, and what is added under one shows under the other too. omb
	// keeps them apart, so such rounds are left out.
	const before = JSON.stringify(items);
	assembleYieldResult(items as never, yieldSectionShapes(schema));
	if (JSON.stringify(items) !== before) continue;
	write({ kind: "yield", ...given, strict, calls, parameters: tool.parameters, description: tool.description });
	write({ kind: "assemble", ...given, items, out: assembleYieldResult(items as never, yieldSectionShapes(schema)) ?? null });
	for (const yields of [items, []]) {
		const exitCode = below(5) === 0 ? 1 : 0;
		const input = { rawOutput: pick(["", " ", "words", "{\"a\":\"x\"}", "```json\n{\"a\":\"x\"}\n```", "[\"q\"]", "{\"data\":{\"a\":\"x\"}}"]), exitCode, stderr: exitCode ? "went wrong" : "", doneAborted: below(8) === 0, signalAborted: false, undriven: below(6) === 0 };
		const source = schema === undefined ? "none" : pick(["caller", "agent"]);
		write({ kind: "finalize", ...given, strict, source, input, items: yields, out: finalizeSubprocessOutput({ ...input, yieldItems: yields as never, outputSchema: schema, outputSchemaMode: strict ? "strict" : "permissive", outputSchemaSource: source as never }) });
	}
}

for (const schema of schemas.slice(0, 9)) for (const context of ["", "Shared `facts`."]) for (const pendingJobs of ["handoff", "block"]) {
	const structured = schema !== undefined;
	write({
		kind: "prompt", ...(structured ? { schema } : {}), context, pendingJobs, out: prompt.render(systemPrompt, {
			agent: "You {{help}}.", context, planReference: "", planReferencePath: "", worktree: "", cwd: "/work", structured, outputSchema: typeof schema === "string" ? (schema.startsWith("{") ? JSON.parse(schema) : undefined) : schema ?? undefined, outputSchemaOverridesAgent: true, pendingJobs, workPoolYieldItems: [],
			ircPeers: [{ id: "Main", displayName: "main", kind: "main", status: "running", activity: "reads" }], ircParkedCount: 2, ircOmittedCount: 0, ircSelfId: context ? "One" : "",
		}),
	});
}
// An agent of a work pool, with its batches and the time between them.
for (let i = 0; i < Number(rounds) / 10; i++) {
	let items: { id: string; index: number }[] = [];
	const tool = new YieldTool(session({}, "*", 1, { requireYieldTool: true, workPoolWorker: true, getWorkPoolYieldItems: () => items }));
	const batches: unknown[] = [];
	for (let b = 0, made = 0; b < 3; b++) {
		items = Array.from({ length: below(4) }, (_, n) => ({ id: `p#${made + n + 1}`, index: n + 1 }));
		made += items.length;
		const calls: unknown[] = [];
		for (let n = 1 + below(6); n > 0; n--) {
			const given: Record<string, unknown> = {};
			if (below(9)) given.key = pick([1, 1, 2, 2, 3, 3, 0, 4, 1.5, "1", null]);
			if (below(3)) given.data = structuredClone(pick([null, "text", { a: 1 }, [], 0, false]));
			maybe(given, "error", 3, () => pick(["broken", "", "none", " it \"broke\" "]));
			maybe(given, "type", 12, () => ["a"]);
			try {
				const r = await tool.execute("c", structuredClone(given) as never);
				calls.push({ args: given, text: (r.content[0] as { text: string }).text, details: r.details });
			} catch (e) {
				calls.push({ args: given, error: (e as Error).message });
			}
		}
		batches.push({ items: items.map(item => item.id), calls });
	}
	write({ kind: "pooled", batches, parameters: tool.parameters, description: tool.description });
}
fs.writeFileSync(out as string, `${[...lines].join("\n")}\n`);
process.exit(0);
