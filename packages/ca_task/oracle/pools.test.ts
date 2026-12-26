/**
 * Plays work pools of upstream with agents that end as a die says, and writes what they start and say to `POOLS_OUT`.
 * It is a test only because Bun can replace functions of a module in tests alone. See README.md.
 */
import { spyOn, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import { AsyncJobManager } from "@oh-my-pi/pi-coding-agent/async";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { AgentRegistry } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import * as executor from "@oh-my-pi/pi-coding-agent/task/executor";
import * as structured from "@oh-my-pi/pi-coding-agent/task/structured-subagent";
import { WorkPool } from "@oh-my-pi/pi-coding-agent/task/workpool";

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("the home directory must be inside ORACLE_SCRATCH");

let state = 7;
const below = (n: number) => {
	state = (Math.imul(state, 1103515245) + 12345) >>> 0;
	return (state >>> 8) % n;
};
const pick = <T>(all: readonly T[]): T => all[below(all.length)]!;
const AGENT = { name: "scout", description: "", systemPrompt: "", source: "bundled" };
const TEXTS = ["read a", "look at\n  the second line", "x".repeat(90), "  ", "é𝒳 ".repeat(30), "{{ pool }}"];
const OUTPUTS = ["", "done", "  two\nlines \n", "𝒳".repeat(3100), "o".repeat(6001)];

/** Long texts by their ends, as `pool_tests.blood` compares them. */
const short = (_: string, v: unknown) => (typeof v === "string" && v.length > 400 ? `${[...v].slice(0, 80).join("")}<${v.length}>${[...v].slice(-100).join("")}` : v);

interface Ending {
	state: "completed" | "failed" | "cancelled";
	alive: boolean;
	failed: number[];
	output: string;
	error: string;
	tokens: number | null;
	window: number | null;
}
interface Running {
	batch: string;
	items: { id: string }[];
	end(e: Ending): void;
	progress(p: object): void;
}

async function settle() {
	for (let i = 0; i < 400; i++) await Promise.resolve();
	await Bun.sleep(0);
	for (let i = 0; i < 400; i++) await Promise.resolve();
}

test("pools", async () => {
	const lines: string[] = [];
	let running: Running[] = [];
	let started: unknown[] = [];
	const turn = (first: boolean, id: string, message: string, items: { id: string }[], schema: unknown, progress: (p: object) => void) =>
		new Promise<object>(resolve => {
			started.push({ first, id, message, items: items.map(i => i.id), schema });
			running.push({
				batch: /batch="([^"]*)"/.exec(message)![1]!,
				items,
				progress,
				end(e) {
					AgentRegistry.global().register({ id, displayName: id, kind: "sub", status: e.alive ? "idle" : "aborted", session: null } as never);
					const yields = items.map((item, i) => (e.failed.includes(i) ? { status: "success", type: [item.id], error: "no", data: { error: "no" } } : { status: "success", type: [item.id], data: 1 }));
					resolve({ index: 0, id, exitCode: e.state === "failed" ? 1 : 0, output: e.output, error: e.error || undefined, aborted: e.state === "cancelled", extractedToolData: { yield: yields }, tokens: 1, requests: 1 });
				},
			});
		});
	spyOn(structured, "runStructuredSubagent").mockImplementation((async (r: any) => ({ result: await turn(true, r.identity.id, r.assignment, r.workPoolYieldItems, r.outputSchema, r.onProgress) })) as never);
	spyOn(executor, "runSubagentFollowUpTurn").mockImplementation(((o: any) => turn(false, o.id, o.message, o.workPoolYieldItems, o.outputSchema, o.onProgress)) as never);

	for (let story = 0; story < Number(process.env.POOLS ?? 45); story++) {
		AgentRegistry.resetGlobalForTests();
		running = [];
		started = [];
		const limit = pick([0, 1, 1, 2, 2, 3, 5]);
		const fresh = below(3) === 0;
		const manager = new AsyncJobManager({});
		const session = {
			cwd: scratch, hasUI: false, asyncJobManager: manager, getAgentId: () => "Main", getSessionFile: () => null, getSessionSpawns: () => "*", getArtifactsDir: () => null,
			settings: Settings.isolated({ "task.maxConcurrency": limit, "task.maxRuntimeMs": 0, "launch.enabled": false }),
		};
		AgentRegistry.global().register({ id: "Main", displayName: "Main", kind: "main", status: "idle", session: null } as never);
		const pool = new WorkPool(session as never, { name: "p", policy: { agentName: "scout", agent: AGENT } as never, freshAgents: fresh });
		const steps: unknown[] = [];
		const seen = async (step: object, answer?: unknown, job?: string) => {
			await settle();
			const done = job ? manager.getJob(job) : undefined;
			steps.push({ ...step, answer, turn: done ? ((done as any).resultText ?? (done as any).errorText) : undefined, started, status: pool.status(), peek: pool.peek() });
			started = [];
		};
		const finish = async (at: number) => {
			const r = running.splice(at, 1)[0]!;
			const e: Ending = {
				state: pick(["completed", "completed", "completed", "failed", "cancelled"]), alive: below(5) !== 0, failed: r.items.map((_, i) => i).filter(() => below(4) === 0), output: pick(OUTPUTS), error: "",
				tokens: below(3) ? below(90) : null, window: below(3) ? 100 : null,
			};
			if (e.state !== "completed") e.error = pick(["", "it broke"]);
			if (e.state === "failed" && !e.error) e.error = "it broke";
			if (e.tokens !== null || e.window !== null) r.progress({ contextTokens: e.tokens ?? undefined, contextWindow: e.window ?? undefined });
			r.end(e);
			await seen({ do: "end", batch: r.batch, ...e, output: OUTPUTS.indexOf(e.output) }, undefined, r.batch);
		};
		for (let k = 0, n = 3 + below(10); k < n; k++) {
			const over = pool.items.length > 0 && !pool.items.some(i => i.status === "queued" || i.status === "running");
			if (over || pool.closed) break;
			if (pool.items.length === 0 || below(2) === 0) {
				const texts = Array.from({ length: 1 + below(4) }, () => pick(TEXTS));
				await seen({ do: "push", texts }, pool.push(texts));
			} else if (below(12) === 0) await seen({ do: "close" }, pool.close());
			else if (running.length > 0) await finish(below(running.length));
		}
		while (running.length > 0) await finish(below(running.length));
		await settle();
		lines.push(JSON.stringify({ limit, fresh, steps, result: (manager.getJob("p") as any).resultText }, short));
		await manager.dispose();
	}
	fs.writeFileSync(process.env.POOLS_OUT!, `${lines.join("\n")}\n`);
}, 600000);
