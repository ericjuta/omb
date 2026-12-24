/**
 * Records what upstream's trace.ts makes of random sessions, for `trace_oracle_tests.blood`: trees of transcripts on
 * disk, the same as snapshots, and session lists after a sync.
 *
 *   scripts/offline HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/h \
 *     OMP=<checkout of oh-my-pi> bun oracle/trace.ts <output.jsonl.gz> [trees] [snapshots] [lists] [seed]
 *
 * `$S` is a new directory named `omb-trace-run-*`. The environment has to come from outside: `os.homedir()` keeps the value the
 * process started with, and a running omp passes on variables that lead to its own files. Upstream opens and changes
 * `stats.db` below the home directory, so the script stops before it loads any of it if a path is not in `$S`.
 *
 * Every line of the output is one case. `<S>` stands for the sessions directory. Half a surrogate pair is written as
 * U+FFFD, because the port cannot hold one.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { prepareUpstream } from "./upstream";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const [out, treeCount = "300", snapshotCount = "150", listCount = "40", seedText = "1"] = process.argv.slice(2);
if (!out) throw new Error("usage: bun oracle/trace.ts <output.jsonl.gz> [trees] [snapshots] [lists] [seed]");
const home = os.homedir();
const allowed = new Set(["PATH", "HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME", "OMP", "PWD", "OMB_OFFLINE", "AWS_EC2_METADATA_DISABLED"]);
const extra = Object.keys(process.env).filter(key => !allowed.has(key));
if (extra.length > 0) throw new Error(`start this with scripts/offline; found ${extra.join(", ")}`);
if (!process.env.OMP) throw new Error("set OMP to the checkout of oh-my-pi");
if (home !== process.env.HOME || !path.basename(home).startsWith("omb-trace-run-")) throw new Error(`HOME must be a scratch directory named omb-trace-run-*, not ${home}`);
function inScratch(file: string): string {
	if (!path.resolve(file).startsWith(`${home}/`)) throw new Error(`outside the scratch directory: ${file}`);
	return file;
}
for (const key of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"]) inScratch(process.env[key] ?? "/");
const scratch = path.join(home, "work");
fs.mkdirSync(scratch);
const upstream = await prepareUpstream(scratch);
const load = (name: string) => import(path.join(upstream, "packages", name));
const dirs = await load("utils/src/index.ts");
inScratch(dirs.getStatsDbPath());
inScratch(dirs.getSessionsDir());
const trace = await load("stats/src/trace.ts");
const { syncAllSessions } = await load("stats/src/aggregator.ts");
const { getSessionRollups } = await load("stats/src/rollup.ts");
const { closeDb } = await load("stats/src/db.ts");
const { pricingPeerFor } = await load("catalog/src/compat/behavior.ts");
const models = JSON.parse(fs.readFileSync(path.join(upstream, "packages/catalog/src/models.json"), "utf8"));

let state = Number(seedText) >>> 0;
function random(): number {
	state = (state + 0x6d2b79f5) >>> 0;
	let t = state;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (n: number) => Math.floor(random() * n);
const chance = (p: number) => random() < p;
const pick = <T>(list: readonly T[]): T => list[int(list.length)];

/** Providers and models of each price class: with a peer, on a schedule, and plain. */
const providers = [...new Set(JSON.stringify(models).match(/"[a-z][a-z0-9-]{2,30}"/g)?.map(s => s.slice(1, -1)))];
const peered = providers.filter(p => pricingPeerFor(p, "x"));
const modelIds = ["claude-sonnet-4-5", "gpt-5", "gpt-5-codex", "deepseek-v4-flash", "gemini-2.5-pro", "nobody-knows"];
if (peered.length === 0) throw new Error("no provider with a pricing peer");

const T = 1_700_000_000_000;
const iso = (ms: number) => new Date(ms).toISOString();
const words = ["ls", "-la", "fix", "the\n\n  bug", "naïve", "日本語", "🦊", "\u00a0", "\u2003x", "a\tb", "—", "\ufeff", "\u0085", "\"q\"", "\\", "</script>", "\u2028"];
function text(max = 30): string {
	if (chance(0.05)) return pick(["", " ", "\n", "🦊".repeat(39 + int(3)), `x${"🦊".repeat(90)}`, "y".repeat(78 + int(5)), "z".repeat(158 + int(5))]);
	const parts: string[] = [];
	for (let i = 1 + int(max); i > 0; i--) parts.push(pick(words));
	return parts.join(pick([" ", "  ", ""]));
}
const odd = () => pick<unknown>([null, true, false, 0, -0, 1.5, "", "text", [], [1, null, "a", [2, 3]], {}, { a: 1 }, "@INF@"]);
/** Mostly `value`, now and then something else or nothing. */
const loose = (value: unknown, p = 0.03): unknown => (chance(p) ? (chance(0.5) ? undefined : odd()) : value);
const stamp = (ms: number): unknown => (chance(0.06) ? pick([undefined, "not a date", "2023-11-14", 5, null, ""]) : iso(ms));
const args = (): unknown =>
	chance(0.05)
		? odd()
		: pick<() => unknown>([
				() => ({ command: text(8) }),
				() => ({ path: `src/${text(2)}.ts`, 2: "b", 1: "a" }),
				() => ({ command: 5, path: "p", intent: "x" }),
				() => ({ tasks: [{ agent: "scout", n: 1e21, m: 1e-7, d: 0.1 }] }),
				() => ({}),
				() => ({ input: text(60) }),
			])();

/** Whether lines may be no objects. Upstream's sync fails on those. */
let strange = true;
let ids = 0;
/** One transcript with `children` as the subagents it may name. */
function transcript(children: string[], depth: number): string {
	const lines: string[] = [];
	const push = (value: unknown) => {
		lines.push(JSON.stringify(value).replaceAll('"@INF@"', pick(["1e999", "-1e999"])));
	};
	let now = T + int(100_000);
	let parent: string | null = null;
	const seen: string[] = [];
	const entry = (type: string, fields: Record<string, unknown>) => {
		const id = chance(0.01) && seen.length > 0 ? pick(seen) : `e${ids++}`;
		// Sometimes back to an older entry: the entries between are an abandoned branch.
		if (chance(0.03) && seen.length > 0) parent = pick(seen);
		push({ type, id: loose(id, 0.01), parentId: parent, timestamp: stamp(now), ...fields });
		parent = id;
		seen.push(id);
		now += chance(0.05) ? int(600_000) : int(5000);
	};
	if (chance(0.7)) push({ type: "title", v: 1, title: loose(text(4)) });
	if (chance(0.95)) push({ type: "session", version: 3, id: `s${ids++}`, timestamp: stamp(now), cwd: loose("/work/proj"), title: chance(0.3) ? text(3) : undefined });
	if (depth > 0 && chance(0.8)) entry("session_init", { agent: loose(pick(["scout", "sonic", "task", text(20)])), task: "t", resolvedModel: loose(pick(["p/m-1", "p/m-2", ""])) });
	const open: string[] = [];
	const jobs: string[] = [];
	let calls = 0;
	const message = (value: Record<string, unknown>) => entry("message", { message: loose(value, 0.005) });
	const count = chance(0.05) ? 0 : 1 + int(chance(0.1) ? 60 : 18);
	for (let i = 0; i < count; i++) {
		switch (int(13)) {
			case 0:
			case 1:
				message({
					role: "user",
					synthetic: chance(0.1) ? true : loose(undefined, 0.02),
					content: chance(0.3) ? text() : loose([{ type: "image" }, null, { type: "text", text: loose(text()) }, { type: "text", text: "more" }]),
					timestamp: loose(now, 0.1),
				});
				break;
			case 2:
			case 3:
			case 4:
			case 5: {
				const start = now;
				const took = int(20_000) + (chance(0.1) ? 0.25 : 0);
				now += Math.floor(took);
				const content: unknown[] = [];
				if (chance(0.6)) content.push({ type: "thinking", thinking: "hm" });
				if (chance(0.6)) content.push({ type: "text", text: loose(text()) });
				for (let n = int(4); n > 0; n--) {
					const call = chance(0.02) && open.length > 0 ? pick(open) : `call${calls++}`;
					content.push({ type: "toolCall", id: loose(call, 0.01), name: loose(pick(["bash", "read", "edit", "task", "wait", text(12)]), 0.01), arguments: args() });
					open.push(call);
				}
				const provider = pick([...peered, "deepseek", "anthropic", "p", ""]);
				const free = chance(0.4);
				const usage = {
					input: loose(int(1000)),
					output: loose(int(500)),
					cacheRead: loose(int(9000)),
					cacheWrite: 0,
					totalTokens: chance(0.3) ? undefined : loose(int(5000)),
					orchestration: chance(0.1) ? loose({ input: 5, output: 6, cacheRead: 7 }, 0.3) : undefined,
					cost: chance(0.3) ? undefined : loose({ total: free ? 0 : loose(random()) }),
				};
				const legacy = chance(0.15);
				message({
					role: "assistant",
					provider: loose(provider),
					// Any other type than a string makes upstream fail.
					model: chance(0.03) ? pick([undefined, null, ""]) : pick(modelIds),
					timestamp: legacy ? pick([undefined, 0, null]) : loose(start),
					duration: chance(0.3) ? undefined : loose(took),
					completedAt: chance(0.3) ? undefined : loose(start + took),
					ttft: chance(0.5) ? loose(int(900)) : undefined,
					usage: loose(usage),
					stopReason: chance(0.1) ? "error" : "stop",
					errorMessage: chance(0.05) ? loose("bad", 0.5) : undefined,
					content: loose(content),
				});
				break;
			}
			case 6:
			case 7:
			case 8: {
				if (open.length === 0) break;
				const call = chance(0.9) ? open.splice(int(open.length), 1)[0] : pick(open);
				if (chance(0.6)) {
					entry("custom", {
						customType: "tool_execution_start",
						data: loose({ toolCallId: loose(call), args: loose(args()), intent: chance(0.4) ? loose(text(6)) : undefined, startedAt: chance(0.2) ? undefined : stamp(now) }),
					});
				}
				if (chance(0.12)) break;
				const toolName = pick(["bash", "wait", "write", "task"]);
				let details: unknown;
				if (toolName === "bash" && chance(0.6)) {
					const job = chance(0.3) && jobs.length > 0 ? pick(jobs) : `bg_${jobs.length}`;
					jobs.push(job);
					details = { async: loose({ state: pick(["running", "running", "running", "done"]), jobId: loose(job) }) };
				} else if (toolName === "wait" || toolName === "write") {
					const list = loose(
						Array.from({ length: int(4) }, () =>
							loose({ id: loose(pick([...jobs, "none"])), status: pick(["completed", "failed", "cancelled", "running", "toString"]), settledAtMs: chance(0.5) ? loose(now - int(8000)) : undefined }),
						),
					);
					details = toolName === "wait" ? { op: loose("wait"), jobs: list } : { proc: loose({ op: pick(["cancel", "cancel", "list"]), jobs: list }), jobs: list };
				} else if (toolName === "task") {
					details = {
						results: loose(
							Array.from({ length: int(4) }, () =>
								loose({
									id: loose(pick([...children, "Ghost"])),
									agent: chance(0.8) ? loose("scout") : undefined,
									task: chance(0.8) ? loose(text()) : undefined,
									durationMs: chance(0.8) ? loose(int(30_000)) : undefined,
								}),
							),
						),
					};
				}
				message({ role: "toolResult", toolCallId: loose(call), toolName: loose(toolName, 0.02), isError: chance(0.15) ? true : loose(false), timestamp: loose(now, 0.08), content: [], details: chance(0.05) ? odd() : details });
				break;
			}
			case 9:
				if (jobs.length > 0) entry("custom_message", { customType: chance(0.9) ? "async-result" : "note", details: loose({ jobs: loose([loose({ jobId: loose(pick(jobs)) }), { jobId: pick(jobs) }]) }) });
				break;
			case 10:
				entry("compaction", { tokensBefore: loose(int(300_000), 0.1), tokensAfter: loose(int(3000), 0.1) });
				break;
			case 11:
				entry(...pick<[string, Record<string, unknown>]>([
					["model_change", { model: loose("m-2", 0.2) }],
					["mode_change", { mode: loose("plan", 0.2) }],
					["reset_boundary", {}],
					["label", {}],
				]));
				break;
			default:
				if (chance(0.1)) {
					lines.push(pick(["", "{broken", "null", '{"type":"message","id":""}', "\r", ...(strange ? ["5", '"text"', "[1]"] : [])]));
				} else if (chance(0.3)) {
					entry("custom", {
						customType: "session_exit",
						data: loose({ kind: loose("normal"), recordedAt: chance(0.3) ? undefined : stamp(now), pendingToolCalls: loose(open.map(id => loose({ toolCallId: loose(id) }))) }),
					});
				}
		}
	}
	const ending = pick(["\n", "\n", "", "\r\n"]);
	return lines.join(chance(0.05) ? "\r\n" : "\n") + ending + (chance(0.05) ? '{"type":"mess' : "");
}

interface Made {
	path: string;
	text: string;
}
/** A transcript and, below its stem, those of its children. */
function tree(at: string, depth: number): Made[] {
	const children: string[] = [];
	if (depth === 0 || chance(0.35)) {
		for (let n = depth === 0 ? int(5) : 1 + int(2); n > 0; n--) children.push(pick(["__advisor", "__advisor.review", "Scout", "Bot", "Öl", "🦊", "ﬀ"]) + (chance(0.7) ? n : ""));
	}
	const made = [{ path: at, text: transcript(children, depth) }];
	const stem = at.replace(/\.jsonl(\.gz)?$/, "");
	for (const child of new Set(children)) {
		if (chance(0.1)) continue; // Named, but not there.
		made.push(...tree(`${stem}/${child}.jsonl${chance(0.1) ? ".gz" : ""}`, depth + 1));
		if (chance(0.03)) made.push({ path: `${stem}/${child}.jsonl.gz`, text: transcript([], depth + 1) });
	}
	if (chance(0.1)) made.push({ path: `${stem}/old.jsonl.1.bak`, text: "{}" }, { path: `${stem}/notes.md`, text: "x" });
	return made;
}

const whole = (value: unknown): unknown => JSON.parse(JSON.stringify(value), (_key, v) => (typeof v === "string" ? v.toWellFormed() : v));
const print = (value: unknown, sessions: string) => JSON.stringify(whole(value)).replaceAll(sessions, "<S>");

let agents = 0;
/** Writes the files into a new agent directory and tells their exact times. */
function write(files: Made[]): { sessions: string; files: unknown[] } {
	const agent = path.join(scratch, "agents", `${agents++}`, "agent");
	dirs.setAgentDir(agent);
	const sessions = inScratch(dirs.getSessionsDir());
	const unique = new Map(files.map(file => [file.path, file.text]));
	return {
		sessions,
		files: [...unique].map(([name, body]) => {
			const file = path.join(sessions, name);
			const bytes = name.endsWith(".gz") ? Bun.gzipSync(body) : Buffer.from(body);
			fs.mkdirSync(path.dirname(file), { recursive: true });
			fs.writeFileSync(file, bytes);
			const at = (T + int(1e9)) / 1000 + (chance(0.5) ? random() : 0);
			fs.utimesSync(file, at, at);
			const ns = fs.statSync(file, { bigint: true }).mtimeNs.toString();
			return name.endsWith(".gz") ? { path: name, gz: Buffer.from(bytes).toString("base64"), ns } : { path: name, text: body, ns };
		}),
	};
}

const cases: string[] = [];
let failed = 0;
const PROJECT = "--work--proj--";
for (let i = 0; i < Number(treeCount); i++) {
	const root = `${PROJECT}/170_${i}.jsonl${chance(0.05) ? ".gz" : ""}`;
	const made = tree(root, 0);
	const { sessions, files } = write(made);
	const file = path.join(sessions, root);
	try {
		const built = await trace.buildSessionTrace(file);
		const id = pick(built.tracks[0].spans.map((s: { entryId?: string }) => s.entryId).concat("nope")) ?? "nope";
		let entry: string | null = null;
		try {
			entry = print(await trace.getTraceEntry(file, id), sessions);
		} catch {} // An entry that is no object.
		cases.push(JSON.stringify({ kind: "tree", files, root, trace: print(built, sessions), id, entry }));
	} catch (error) {
		failed++;
		console.error(`tree ${i}: ${error}`);
	}
	fs.rmSync(path.dirname(path.dirname(sessions)), { recursive: true });
}
for (let i = 0; i < Number(snapshotCount); i++) {
	const parse = (body: string): unknown[] =>
		body.split("\n").flatMap(line => {
			try {
				const value = JSON.parse(line);
				return value && typeof value === "object" ? [value] : [];
			} catch {
				return [];
			}
		});
	const header = () => (chance(0.5) ? { timestamp: chance(0.8) ? iso(T + int(1e6)) : "never", cwd: "/head", title: chance(0.5) ? "Head" : undefined } : undefined);
	const made = tree("R.jsonl", 0).filter(file => /\.jsonl(\.gz)?$/.test(file.path));
	const root = { header: header(), text: chance(0.05) ? "" : made[0].text };
	const subs = new Map<string, { key: string; parent: string | null; header: unknown; text: string }>();
	for (const file of made.slice(1)) {
		if (chance(0.1)) continue; // Its children go to the root.
		const key = file.path.slice(2).replace(/\.jsonl(\.gz)?$/, "");
		const cut = key.lastIndexOf("/");
		subs.set(key, { key, parent: cut < 0 ? null : key.slice(0, cut), header: header(), text: file.text });
	}
	const record = Object.fromEntries([...subs].map(([key, sub]) => [key, { parent: sub.parent, header: sub.header, entries: parse(sub.text) }]));
	try {
		const built = trace.buildSessionTraceFromSnapshots({ header: root.header, entries: parse(root.text) }, record);
		cases.push(JSON.stringify({ kind: "snapshot", root, subs: [...subs.values()], trace: print(built, "\0") }));
	} catch (error) {
		failed++;
		console.error(`snapshot ${i}: ${error}`);
	}
}
strange = false;
for (let i = 0; i < Number(listCount); i++) {
	const made: Made[] = [];
	for (let n = 1 + int(6); n > 0; n--) {
		const project = pick([PROJECT, "-home-x", "--a--b--c--", "plain"]);
		const name = chance(0.6) ? `2026-0${1 + int(9)}-${10 + int(25)}T10-24-49-741Z_${n}` : `s${n}`;
		made.push(...tree(`${project}/${name}.jsonl${chance(0.15) ? ".gz" : ""}`, 0));
	}
	made.push({ path: "stray.jsonl", text: "{}" });
	const { sessions, files } = write(made);
	const database = inScratch(dirs.getStatsDbPath());
	const synced = chance(0.8);
	try {
		if (synced) await syncAllSessions();
		const lists = [];
		for (const [limit, q] of [[100, undefined], [2, undefined], [100, "FIX"], [100, " work"], [100, "ÖL"], [100, "  "], [100, "zzz"]] as const) {
			lists.push({ limit, q, out: print(await trace.listSessionSummaries(limit, q), sessions) });
		}
		const rollups = JSON.parse(JSON.stringify(getSessionRollups()).replaceAll(sessions, "<S>"));
		cases.push(JSON.stringify({ kind: "list", files, rollups, lists }));
	} catch (error) {
		failed++;
		console.error(`list ${i}: ${error}`);
	}
	closeDb();
	// The next list starts with an empty database.
	for (const end of ["", "-wal", "-shm"]) fs.rmSync(database + end, { force: true });
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Bun.gzipSync(`${cases.join("\n")}\n`, { level: 9 }));
fs.rmSync(scratch, { recursive: true });
console.log(`${cases.length} cases, ${failed} that upstream refuses, ${fs.statSync(out).size} bytes`);
process.exit(0);
