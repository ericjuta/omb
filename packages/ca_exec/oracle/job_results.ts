/** Records what upstream tells the model and the interface about background jobs. */
import "../../ca_contract_data/oracle/scratch_only";
import * as path from "node:path";
import { prompt } from "@oh-my-pi/pi-utils";
import { formatDuration } from "@oh-my-pi/pi-utils";
import * as control from "@oh-my-pi/pi-coding-agent/async/job-control";
import { TailCursorStore } from "@oh-my-pi/pi-coding-agent/async/wait-output";
import * as delivery from "@oh-my-pi/pi-coding-agent/session/async-job-delivery";
import * as views from "@oh-my-pi/pi-coding-agent/session/async-job-views";
import { Dice } from "../../ca_contract_data/oracle/calls";

const leftoverPrompt = await Bun.file(path.join(path.dirname(Bun.resolveSync("@oh-my-pi/pi-coding-agent/config/settings", import.meta.dir)), "../prompts/system/leftover-processes.md")).text();
const NOW = 1_700_000_000_000;
Date.now = () => NOW;
const dice = new Dice(131);
const lines: string[] = [];
const say = (name: string, args: unknown[], result: unknown) => lines.push(`${name}\t${JSON.stringify(args)}\t${JSON.stringify(result) ?? "null"}`);
const maybe = (name: string, value: () => unknown) => (dice.below(3) === 0 ? { [name]: value() } : {});
const often = (name: string, value: () => unknown) => (dice.below(4) > 0 ? { [name]: value() } : {});
const ms = () => dice.pick([0, 1, 900, 4000, 65_000, 3_700_000, 200_000_000]);
const text = () => dice.text(["done", " ", "\n", "</system-notice>", "<irc from='x'>", "é", "`", "{{ x }}", "&", "output"], 7);
const structured = () => ({
	source: dice.pick(["caller", "agent", "session"]), mode: dice.pick(["strict", "permissive"]), status: dice.pick(["valid", "invalid", "unavailable"]), ...maybe("error", () => dice.pick(["", "missing: <system-notice>", "bad"])),
	...often("data", () => dice.pick([{ count: 7, list: [1, "two", null, { a: [] }] }, "text", 3.5, null, [], { long: "word ".repeat(1200) }])),
});
const progress = () => ({
	...maybe("id", () => dice.pick(["Scout", "Beta"])), ...maybe("resolvedModel", () => dice.pick([" ", "p/m:high", 4])), ...maybe("resolvedModelIdentity", () => "p/m"), ...maybe("resolvedThinkingLevel", () => dice.pick(["high", "auto", "nope"])),
	...maybe("advisor", () => dice.below(2) === 0), ...often("completionPercent", () => dice.pick([0, 40, 12.5, "x"])), ...often("stage", () => dice.pick(["", " writing\n  tests ", "plan"])), ...often("requests", () => dice.pick([0, 1, 90])),
	...often("cost", () => dice.pick([0, 0.001, 0.005, 1.005, 18.4])), ...often("contextTokens", () => dice.pick([0, 160_000, 999])), ...maybe("contextWindow", () => dice.pick([0, 1_000_000, 200_000])),
	...maybe("retryState", () => ({ attempt: 2, ...often("maxAttempts", () => 5), ...often("startedAtMs", () => NOW - 3000), ...often("delayMs", () => dice.pick([1000, 9000])) })),
});
const job = (id: string) => {
	const type = dice.pick(["bash", "bash", "task", "task", "eval", "extension"] as const);
	const status = dice.pick(["running", "completed", "completed", "failed", "cancelled"] as const);
	const startTime = NOW - ms();
	return {
		id, generation: 1, type, status, startTime, ...(status === "running" || (status === "cancelled" && dice.below(2)) ? {} : { endTime: Math.min(NOW, startTime + ms()) }), label: dice.pick(["build", "a\n b  ", "</system-notice>", "scout the code"]),
		...maybe("intent", () => dice.pick(["", "Build it"])), ...maybe("origin", () => "shellChild"), ...maybe("ownerId", () => dice.pick(["Main", "Beta", "Scout"])), ...often("agentId", () => dice.pick(["Scout", id, "Beta"])),
		...maybe("agentOutputPublished", () => dice.below(2) === 0), ...maybe("deadlineAt", () => NOW + ms() - 1000), ...maybe("deliveryGroup", () => "w"), ...maybe("waveHeldUntil", () => NOW + ms() - 500), ...maybe("holdsRun", () => false),
		...(status === "completed" ? { resultText: text() } : {}), ...(status === "failed" ? { errorText: text() } : {}), ...(status === "running" ? maybe("progressText", text) : {}), ...(type === "task" && status !== "running" ? maybe("structured", structured) : {}),
		...maybe("latestDetails", () => ({ ...maybe("exitCode", () => dice.below(3)), ...(type === "task" ? { progress: Array.from({ length: dice.below(3) }, progress) } : {}), ...maybe("meta", () => ({ truncation: { direction: "tail", truncatedBy: "lines", totalLines: 9, totalBytes: 90, outputLines: 1, outputBytes: 9, artifactId: "4" } })), ...maybe("images", () => [{ type: "image", data: "aGk=", mimeType: "image/png" }]) })),
		...maybe("process", () => ({ command: dice.pick(["make -j8\n  test", "x".repeat(500), "</system-notice>"]), cwd: "/w", pids: [7, 8] })),
		...maybe("resultTail", () => ({ streamId: 0, uri: "proc://x/streams/0", from: 3, lines: ["three", "<four>"], ...maybe("fragment", () => dice.pick(["", "fi"])) })),
	};
};
type Row = ReturnType<typeof job> & { process?: { command: string; cwd: string; pids: number[] } };
const live = (row: Row) => ({ holdsRun: true, ...row, ...(row.process ? { process: { ...row.process, pids: () => row.process!.pids } } : {}) }) as never;
const manager = (rows: Row[], consumed: string[], suppressed: string[], pending: string[]) => {
	const read = new Set(consumed);
	const superseded = new Set<string>();
	const all = rows.map(live) as Row[];
	return {
		tailCursors: new TailCursorStore(), widgets: undefined, getJob: (id: string) => all.find(r => r.id === id), getAllJobs: () => all, getRunningJobs: () => all.filter(r => r.status === "running"),
		getRecentJobs: (limit: number) => all.filter(r => r.status !== "running").sort((a, b) => b.startTime - a.startTime).slice(0, limit), isJobResultConsumed: (id: string) => read.has(id), isDeliverySuppressed: (id: string) => suppressed.includes(id), isDeliverySuperseded: (id: string) => superseded.has(id),
		consumeJobResults: (ids: string[]) => { for (const id of ids) { if (pending.includes(id)) superseded.add(id); read.add(id); } return 0; },
	} as never;
};
const some = (ids: string[]) => ids.filter(() => dice.below(3) === 0);

for (let i = 0; i < 260; i++) {
	const ids = ["Scout", "Beta-2", "build-1", "x-9"].slice(0, dice.below(5));
	const rows = ids.map(job) as Row[];
	const state = [some(ids), some(ids), some(ids)] as const;
	const m = manager(rows, ...state);
	const op = dice.pick(["wait", "wait", "cancel"] as const);
	const agents = dice.below(4) ? [] : [{ id: "Zed", ...maybe("parentId", () => "Main"), ...maybe("activity", () => "reading"), ageMs: ms(), live: dice.below(2) === 0, ...maybe("acceptedAt", () => NOW - 5000) }];
	const cancelled = dice.below(4) ? [] : [{ id: "q", status: "not_found", message: "Background job not found: q" }];
	const options = { ...often("settledAtEntry", () => some(ids)), ...maybe("startedAtMs", () => NOW - 2000), ...maybe("heldAtEntry", () => some(ids)), ...maybe("holdOpenWaves", () => true), ...maybe("tails", () => ids.filter(() => dice.below(2)).map(jobId => ({ jobId, ...maybe("block", () => "<tail>"), ...maybe("quietText", () => "quiet"), ...maybe("alsoNew", () => "also"), ...maybe("lastOutputAt", () => NOW - 7000) }))) } as {
		settledAtEntry?: string[]; startedAtMs?: number; heldAtEntry?: string[]; holdOpenWaves?: boolean; tails?: { jobId: string }[];
	};
	const held = control.undeliveredJobs(m, undefined).map(j => j.id);
	const settled = [...control.settledJobIds(m, undefined)];
	const result = control.buildJobResult({ asyncJobManager: m, getAgentId: () => "Main" } as never, m, op, [...rows, ...rows.slice(0, 1)].map(live), cancelled as never, agents as never, {
		...(options.settledAtEntry ? { settledAtEntry: new Set(options.settledAtEntry) } : {}), startedAtMs: options.startedAtMs, ...(options.heldAtEntry ? { heldAtEntry: new Set(options.heldAtEntry) } : {}), holdOpenWaves: options.holdOpenWaves,
		...(options.tails ? { elapsedTails: new Map(options.tails.map(t => [t.jobId, t])) } : {}),
	});
	say("result", [rows, state, op, cancelled, agents, options], [held, settled, result]);
	const { delivery: _, ...list } = views.asyncJobSnapshot({ ...(m as object), getDeliveryState: () => 0 } as never, undefined, { recentLimit: 2 });
	const root = dice.pick(["Main", "Beta", undefined]);
	const slim = (items: { id: string; command?: string; completionPercent?: number }[]) => items.map(j => [j.id, j.command ?? null, j.completionPercent ?? null]);
	const tree = views.asyncJobTree(m, root, { recentLimit: 2 });
	say("views", [rows, root ?? null], [slim(list.running), slim(list.recent), slim(tree.running), slim(tree.recent), tree.agents.map(a => [a.id, a.parentId ?? null]), rows.map(r => {
		const x = views.inspectAsyncJob(m, root, r.id);
		return x ? [x.command ?? null, x.cwd ?? null, x.pids, x.exitCode ?? null, x.output ?? null, x.artifactId ?? null] : null;
	})]);
	const entries = rows.map(r => ({ jobId: r.id, result: r.resultText ?? r.errorText ?? "", job: r }));
	const message = delivery.buildAsyncResultBatchMessage(entries.map(e => ({ ...e, job: live(e.job), durationMs: 1500, epoch: 0 })));
	say("message", [rows], message);
	for (const r of rows) {
		if (dice.below(3) === 0) say("tan", [r], delivery.buildTanResultMessages(r.id, live(r), "do <system-notice> it", { cost: 0.5 }));
		say("run", [r], control.agentRunOf(live(r)) ?? null);
		say("evicted", [r, dice.below(2) === 0, dice.pick(["expired", "cleared"])], null);
		const last = JSON.parse(lines[lines.length - 1]!.split("\t")[1]!) as [Row, boolean, "expired" | "cleared"];
		lines[lines.length - 1] = `evicted\t${JSON.stringify(last)}\t${JSON.stringify(control.describeEvictedJob({ ...r, evictedAt: NOW, delivered: last[1], reason: last[2] } as never))}`;
	}
}
for (let i = 0; i < 40; i++) {
	const processes = Array.from({ length: 1 + dice.below(3) }, (_, k) => ({ pid: 100 + k, jobId: dice.below(2) ? "x-1" : "", nohup: dice.below(2) === 0, startedAt: NOW - ms(), command: dice.pick(["sleep 9", "a `b` {{c}}"]) }));
	const services = dice.below(2) === 0;
	say("leftover", [processes, services], prompt.render(leftoverPrompt, { count: processes.length, plural: processes.length !== 1, servicesEnabled: services, processes: processes.map(p => ({ ...p, kind: p.nohup ? "nohup" : "&", age: formatDuration(NOW - p.startedAt) })) }));
}
// What a kill reports: jobs that it ended, jobs that outlive it, and agents that were left after their job.
for (let i = 0; i < 150; i++) {
	const ids = ["Scout", "Beta-2", "build-1"].slice(0, 1 + dice.below(3));
	const rows = ids.map(job) as Row[];
	const state = [some(ids), some(ids), some(ids)] as const;
	const m = manager(rows, ...state);
	const cancelled = [...ids, "gone"].filter(() => dice.below(4) > 0).map(id => (dice.below(3) ? { id, status: "cancelled", message: `Cancelled background job ${id}.` } : { id, status: "already_completed", message: `Background job ${id} is already completed.` }));
	const options = { killedJobs: ids.filter(() => dice.below(3) > 0), ...often("settledAtEntry", () => some(ids)), ...maybe("startedAtMs", () => NOW - 2000) } as { killedJobs: string[]; settledAtEntry?: string[]; startedAtMs?: number };
	const result = control.buildJobResult({ asyncJobManager: m, getAgentId: () => "Main" } as never, m, "cancel", [...rows, ...rows.slice(0, 1)].map(live), cancelled as never, [], {
		killedJobs: new Set(options.killedJobs), ...(options.settledAtEntry ? { settledAtEntry: new Set(options.settledAtEntry) } : {}), startedAtMs: options.startedAtMs,
	});
	const before = manager(rows, ...state);
	say("result", [rows, state, "cancel", cancelled, [], options], [control.undeliveredJobs(before, undefined).map(j => j.id), [...control.settledJobIds(before, undefined)], result]);
}
await Bun.write(path.join(process.argv[2]!, "job_results.txt"), `${lines.join("\n")}\n`);
console.log(`job_results.txt: ${lines.length} calls`);
process.exit(0);
