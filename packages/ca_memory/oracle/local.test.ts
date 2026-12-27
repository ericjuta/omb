/**
 * Records how upstream's `memory.backend: local` reads earlier sessions, what it asks two models, and what their answers do to the files and
 * to the tables of `agent.db`; and what the system prompt says of the files. The models are a function here; nothing is sent.
 *
 * Run it as `sharpshooter.test.ts`; PARITY.md has the line.
 */
import "../../ca_contract_data/oracle/scratch_only";
import { Database } from "bun:sqlite";
import { test, vi } from "bun:test";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as ai from "@oh-my-pi/pi-ai";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { buildMemoryToolDeveloperInstructions, buildStage1RolloutItems, clearMemoryData, enqueueMemoryConsolidation, getMemoryRoot, startMemoryStartupTask } from "@oh-my-pi/pi-coding-agent/memories";
import { getAgentDbPath } from "@oh-my-pi/pi-utils";

const scratch = process.env.ORACLE_SCRATCH as string;
const NOW = 1_766_700_000_000;
Date.now = () => NOW;
const HOUR = 3_600;
const model = getBundledModel("anthropic", "claude-haiku-4-5")!;
const registry = { getAll: () => [model], getAvailable: () => [model], getApiKey: async () => "test-key", resolver: () => async () => "test-key" } as never;

const text = (t: string) => ({ type: "text", text: t });
const message = (m: Record<string, unknown>) => ({ type: "message", id: "x", parentId: null, timestamp: "2026-01-01T00:00:00.000Z", message: m });
const user = (t: unknown) => message({ role: "user", content: t, timestamp: 1 });
const assistant = (content: unknown, more: Record<string, unknown> = {}) => message({ role: "assistant", content, timestamp: 1, ...more });
const result = (toolName: string, content: unknown) => message({ role: "toolResult", toolCallId: "1", toolName, content, isError: false, timestamp: 1 });
const header = (id: string, cwd: string) => ({ type: "session", version: 3, id, timestamp: "2026-01-01T00:00:00.000Z", cwd });

const talk: unknown[] = [
	{ type: "title", v: 1, title: "x" }, header("s", "/w"), { type: "model_change", model: "a/b" },
	user([text("Keep the bar cyan \u2028 é \u{1f600}")]), user("as a string"),
	assistant([{ type: "thinking", thinking: "private", thinkingSignature: "sig" }, text("Yes."), { type: "toolCall", id: "1", name: "bash", arguments: { command: "ls \"a\"" } }], { providerPayload: { type: "x", items: [1] }, usage: { input: 1, output: 2 } }),
	assistant([text("No thoughts, but a payload")], { providerPayload: { a: 1 } }), assistant([{ type: "redactedThinking", data: "zz" }]),
	result("bash", [text("a.txt\nb.txt")]), result("write", [text("written")]), result("read", [text("")]), result("grep", "as a string"), result("eval", [{ type: "image", data: "AAAA", mimeType: "image/png" }, text("x")]),
	result("bash", [text("@y32000@")]), result("bash", [text("@z32001@")]),
	message({ role: "developer", content: [text("dev")], timestamp: 1 }), message({ role: "custom", content: "no", timestamp: 1 }), message({ role: "system", content: "sys" }), { type: "message" }, "{broken", 7,
];
const short = [header("s", "/w"), user([text("one \u{1f600}")]), assistant([text("two")]), user([text("three é")]), assistant([text("four")])];
/** `@y32000@` in a line stands for so many of that letter. */
const spread = (line: string) => line.replace(/@([a-z])(\d+)@/g, (_, c, n) => c.repeat(Number(n)));
const ITEMS: { name: string; lines: unknown[]; times?: number; end?: string; limits: number[] }[] = [
	{ name: "all kinds", lines: talk, limits: [40_000, 9_000, 300, 7.5, 0, -1] },
	{ name: "a short one", lines: short, limits: [90, 60, 40, 21, 10.3, 1] },
	{ name: "without an end of the last line", lines: short, end: "", limits: [4000, 40] },
	{ name: "longer than two parts", lines: [user([text(`long ${"é word ".repeat(70)}`)]), assistant([text("ok")])], times: 4500, limits: [4000, 100] },
	{ name: "a line longer than a part", lines: [user([text("first")]), user([text("@w1300000@")]), user([text("last")])], limits: [1000, 5] },
	{ name: "nothing in it", lines: [header("s", "/w")], limits: [100, 1] },
];

const BLOCKS: { name: string; summary?: string; learned?: string; limit?: number }[] = [
	{ name: "nothing" }, { name: "blank", summary: " \n", learned: "\n" }, { name: "a summary", summary: "\n# Guide\n\n- Use `bun`.\n\n" }, { name: "lessons", learned: "- one <b>`x`</b> ~~~\n\n# Mine\n- key password-aaaaaaaaaaaaaaaaaaaaaaaa\n" },
	{ name: "both", summary: "Sum", learned: "- one\n- two\n" }, { name: "a summary that is cut", summary: "0123456789".repeat(20), learned: "- one", limit: 20 }, { name: "lessons that are cut", summary: "Sum", learned: "- lesson\n".repeat(30), limit: 30 },
	{ name: "no room", summary: "Sum", learned: "- one", limit: 0 },
];

type Answer = { text: string; stop?: string; error?: string };
const found = (raw_memory: string, rollout_summary: string, rollout_slug: unknown = null) => ({ text: JSON.stringify({ rollout_summary, rollout_slug, raw_memory }) });
const memory = (skills: unknown = [], memory_md = " # Memory\n- a\n", memory_summary = "Summary.\n") => ({ text: JSON.stringify({ memory_md, memory_summary, skills }) });
/** `age` of a session in hours. `cwd`: whose it is; the project of the story when it is missing. */
type Step = { note: string; sessions?: Record<string, { age: number; lines?: unknown[]; cwd?: string }>; answers?: Record<string, Answer>; files?: Record<string, string>; order?: "enqueue" | "clear"; settings?: Record<string, unknown> };
const STORIES: { name: string; steps: Step[] }[] = [
	{
		name: "from the first session on",
		steps: [
			{
				note: "one with something, one without, a new one, an old one, one of another project, and a broken file",
				sessions: { "s-one": { age: 20 }, "s-two": { age: 30 }, "s-new": { age: 2 }, "s-old": { age: 800 }, "s-other": { age: 40, cwd: "/elsewhere" }, "s-broken": { age: 50, lines: ["{"] } },
				answers: { "s-one": found("Raw one\nkey password-aaaaaaaaaaaaaaaaaaaaaaaa", "Summary one", "Fix The-Bar! now and forever"), "s-two": found("", ""), "s-other": found("Raw other", "Summary other"), "s-broken": found("raw b", "sum b", ""), phase2: memory([{ name: " My Skill! ", content: "Do it.\n", scripts: [{ path: "a/b.sh", content: "echo" }], examples: [] }]) },
			},
			{ note: "nothing is new" },
			{ note: "a session went on, and the answer cannot be used", sessions: { "s-one": { age: 13 } }, answers: { "s-one": { text: "no JSON" } } },
			{ note: "the user wants it anew, and the model fails", order: "enqueue", settings: { "memories.phase2RetryDelaySeconds": 0 }, answers: { phase2: { text: "", stop: "error", error: "no quota" } } },
			{ note: "another session, and other skills", order: "enqueue", files: { "learned.md": "- mine\n", "skills/loose.txt": "x", "rollout_summaries/mine.txt": "x", "rollout_summaries/stale.md": "x" }, sessions: { "s-three": { age: 14 } }, answers: { "s-three": found("Raw three", "Summary three", "a__b--"), phase2: memory([{ name: "other", content: "x", templates: [{ path: "t.md", content: "t" }] }], "New", "New sum") } },
			{ note: "cleared", order: "clear" },
		],
	},
	{
		name: "nothing is left", steps: [
			{ note: "first", sessions: { "s-one": { age: 20 } }, answers: { "s-one": found("Raw", "Sum"), phase2: memory([{ name: "a", content: "b" }]) } },
			{ note: "the only one holds nothing any more", files: { "learned.md": "- mine\n" }, sessions: { "s-one": { age: 15 } }, answers: { "s-one": found(" ", "Sum") } },
		],
	},
	{
		name: "fewer at once", steps: [
			{ note: "three wait, two are taken", settings: { "memories.stage1Concurrency": 2 }, sessions: { a: { age: 20 }, b: { age: 21 }, c: { age: 22 } }, answers: { a: found("A", "a"), b: found("B", "b"), c: found("C", "c"), phase2: memory() } },
			{ note: "the third", settings: { "memories.stage1Concurrency": 2 }, answers: { c: found("C", "c"), phase2: memory() } },
			{ note: "only so many and so old", settings: { "memories.maxRolloutsPerStartup": 1, "memories.maxRolloutAgeDays": 1, "memories.minRolloutIdleHours": 1 }, sessions: { d: { age: 2 }, e: { age: 3 }, f: { age: 30 } }, answers: { d: found("D", "d"), e: found("E", "e"), phase2: memory() } },
		],
	},
	...[
		found("r", "s", 4), { text: JSON.stringify({ rollout_summary: "s", raw_memory: "r" }) }, { text: JSON.stringify({ rollout_summary: "s", raw_memory: "r", rollout_slug: null, more: 1 }) },
		{ text: "[1]" }, { text: `Here:\n\`\`\`json\n${found("r", "s", "slug").text}\n\`\`\`` }, { text: "", stop: "error" },
	].map((answer, i) => ({ name: `an answer about a session ${i}`, steps: [{ note: "", sessions: { s: { age: 20 } }, answers: { s: answer as Answer, phase2: memory() } }] })),
	...[
		memory([{ name: "a", content: "1", scripts: [{ path: "../x", content: "x" }, { path: "/abs", content: "x" }, { path: "a:b", content: "x" }, { path: "a b", content: "x" }, { path: "./x", content: "x" }, { path: "a\\b", content: "x" }, { path: "ok//x.sh/", content: "x" }, { path: "blank", content: " " }] }]),
		memory([{ name: "Same", content: "1", examples: [{ path: "e", content: "e" }] }, { name: "same", content: "2" }, { name: "../..", content: "x" }, { name: "no content" }, { name: "blank", content: " " }, { name: "n".repeat(70), content: "long" }]),
		memory("x"), memory([1]), memory([{ name: "a", other: 1 }]), memory([{ content: "a" }]), memory([{ name: "a", content: "b", scripts: "x" }]), memory([{ name: "a", content: "b", scripts: [{ path: "x" }] }]), memory([], " ", "s"), memory([], "m", ""),
		{ text: JSON.stringify({ memory_md: "m", memory_summary: "s" }) },
	].map((answer, i) => ({ name: `an answer for the project ${i}`, steps: [{ note: "", sessions: { s: { age: 20 } }, answers: { s: found("r", "s"), phase2: answer } }] })),
];

let asked: unknown[] = [];
function answerWith(answers: Record<string, Answer>) {
	asked = [];
	vi.spyOn(ai, "completeSimple").mockImplementation((async (m: { id: string }, context: any, options: any) => {
		const input = context.messages[0].content[0].text as string;
		const who = /^thread_id: (\S+)/.exec(input)?.[1] ?? "phase2";
		asked.push({ who, model: m.id, system: context.systemPrompt, input, maxTokens: options.maxTokens, reasoning: options.reasoning, cache: options.cacheRetention });
		const a = answers[who] ?? { text: "", stop: "error", error: "nobody expected this" };
		return {
			role: "assistant", api: model.api, provider: model.provider, model: model.id, content: [text(a.text)], stopReason: a.stop ?? "stop", errorMessage: a.error, timestamp: NOW,
			usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
		};
	}) as never);
}

test("record", async () => {
	const out: Record<string, unknown[]> = { items: [], blocks: [], stories: [] };
	for (const c of ITEMS) {
		const file = path.join(scratch, "items.jsonl");
		const lines = c.lines.map(l => (typeof l === "string" ? l : JSON.stringify(l)));
		await Bun.write(file, `${Array(c.times ?? 1).fill(lines.map(spread).join("\n")).join("\n")}${c.end ?? "\n"}`);
		const made: string[] = [];
		for (const limit of c.limits) made.push(await buildStage1RolloutItems(file, limit));
		out.items!.push({ ...c, lines, made });
	}
	let count = 0;
	const place = async () => {
		const root = path.join(scratch, `case${count++}`);
		const [agentDir, cwd] = [path.join(root, "agent"), path.join(root, "project")];
		await fs.mkdir(cwd, { recursive: true });
		await fs.mkdir(path.join(root, "sessions"), { recursive: true });
		await fs.mkdir(agentDir, { recursive: true });
		return { root, agentDir, cwd, memory: getMemoryRoot(agentDir, cwd) };
	};
	const roles = { "memory.backend": "local", modelRoles: { default: `${model.provider}/${model.id}` } };
	for (const c of BLOCKS) {
		const p = await place();
		if (c.summary !== undefined) await Bun.write(path.join(p.memory, "memory_summary.md"), c.summary);
		if (c.learned !== undefined) await Bun.write(path.join(p.memory, "learned.md"), c.learned);
		const settings = Settings.isolated({ ...roles, ...(c.limit === undefined ? {} : { "memories.summaryInjectionTokenLimit": c.limit }) } as never);
		out.blocks!.push({ ...c, block: (await buildMemoryToolDeveloperInstructions(p.agentDir, p.cwd, settings)) ?? null });
	}
	for (const story of STORIES) {
		const p = await place();
		const plain = (t: string) => t.replaceAll(p.root, "<root>");
		const steps: unknown[] = [];
		for (const step of story.steps) {
			for (const [id, s] of Object.entries(step.sessions ?? {})) {
				const file = path.join(p.root, "sessions", `${id}.jsonl`);
				await Bun.write(file, `${(s.lines ?? [header(id, s.cwd ?? p.cwd), user([text(`About ${id}`)])]).map(l => (typeof l === "string" ? l : JSON.stringify(l))).join("\n")}\n`);
				await fs.utimes(file, NOW / 1000 - s.age * HOUR, NOW / 1000 - s.age * HOUR);
			}
			for (const [name, t] of Object.entries(step.files ?? {})) await Bun.write(path.join(p.memory, name), t);
			answerWith(step.answers ?? {});
			if (step.order === "enqueue") enqueueMemoryConsolidation(p.agentDir, p.cwd);
			if (step.order === "clear") await clearMemoryData(p.agentDir, p.cwd);
			else {
				const settings = Settings.isolated({ ...roles, ...step.settings } as never);
				const { promise, resolve } = Promise.withResolvers<void>();
				const session = {
					settings, model, sessionId: "own", isDisposed: false, agent: { state: { messages: [] }, metadataForProvider: () => undefined }, endLocalMemoryStartup: () => resolve(),
					sessionManager: {
						getSessionFile: () => path.join(p.root, "sessions", "own.jsonl"), getSessionDir: () => path.join(p.root, "sessions"), getSessionId: () => "own", getCwd: () => p.cwd, getBranch: () => [], appendCustomEntry: () => "x", appendModelUsage: () => "x",
					},
				} as never;
				startMemoryStartupTask({ session, settings, modelRegistry: registry, agentDir: p.agentDir, taskDepth: 0 });
				await promise;
			}
			const db = new Database(getAgentDbPath(p.agentDir));
			const jobs = db.query("SELECT kind, job_key, status, started_at, finished_at, lease_until, retry_at, retry_remaining, last_error, input_watermark, last_success_watermark FROM jobs ORDER BY kind, job_key").all();
			const rows = db.query("SELECT * FROM stage1_outputs ORDER BY thread_id").all();
			const threads = db.query("SELECT * FROM threads ORDER BY id").all();
			db.close();
			const files: Record<string, string> = {};
			for (const name of (await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: p.memory, dot: true, onlyFiles: true })).catch(() => [])).sort()) files[name] = plain(await Bun.file(path.join(p.memory, name)).text());
			steps.push(JSON.parse(plain(JSON.stringify({ ...step, sessions: Object.fromEntries(Object.entries(step.sessions ?? {}).map(([id, s]) => [id, { ...s, cwd: s.cwd ?? p.cwd }])), asked: (asked as { who: string }[]).sort((a, b) => (a.who < b.who ? -1 : 1)), left: files, jobs, rows, threads }))));
		}
		out.stories!.push({ name: story.name, steps });
	}
	await Bun.write(process.env.OUT as string, `{\n${Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}: [\n${v.map(x => JSON.stringify(x)).join(",\n")}\n]`).join(",\n")}\n}\n`);
}, 60_000);
