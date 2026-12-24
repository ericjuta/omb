/**
 * Records what upstream's Spotlight dashboard makes of a database, for `spotlight_*_tests.blood`:
 *
 * - `upstream-tests.json.gz`: the databases of upstream's own Spotlight tests, with every dashboard they ask for;
 * - `random.json.gz`: made-up tables that reach every branch, for each range and agent, with each session's context;
 * - `reruns.json.gz`: pairs of commands and whether upstream calls the second a rerun of the first.
 *
 * Upstream opens databases under the home directory, so the script only runs with a scratch one, set from outside:
 *
 *   S=$(mktemp -d); scripts/offline HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s \
 *     XDG_CACHE_HOME=$S/h OMP=<checkout of oh-my-pi> TZ=UTC bun oracle/spotlight.ts [--seeds N] [--calls N] [--out DIR]
 *
 * With `--bench FILE` it writes a large database there, upstream's dashboard of it to `FILE.json`, and prints the time.
 */
import type { Database } from "bun:sqlite";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { parseArgs } from "node:util";
import { prepareUpstream } from "./upstream";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

// Bun keeps the home directory from the start of the process.
const home = os.homedir();
if (!process.env.HOME || !process.env.OMP || home !== process.env.HOME || home === os.userInfo().homedir) {
	console.error("start this with scripts/offline and a scratch HOME, as the head of the file says");
	process.exit(2);
}

const { values: options } = parseArgs({
	args: process.argv.slice(2),
	options: {
		seeds: { type: "string", default: "2" },
		calls: { type: "string", default: "90" },
		out: { type: "string", default: path.join(import.meta.dir, "../fixtures/spotlight") },
		bench: { type: "string" },
	},
});

/** Tables the dashboard reads. */
const TABLES = [
	"spotlight_sessions",
	"spotlight_results",
	"spotlight_calls",
	"spotlight_requests",
	"spotlight_needs",
	"messages",
	"tool_calls",
	"user_messages",
	"message_rollup",
	"session_rollup",
	"tool_agent_rollup",
	"rollup_dirty",
	"session_dirty",
	"tool_agent_dirty",
];

if (!process.env.SPOTLIGHT_SCRATCH) {
	const scratch = await fs.mkdtemp(path.join(home, "spotlight-"));
	const root = await prepareUpstream(scratch);
	const env = { ...process.env, TMPDIR: scratch, SPOTLIGHT_SCRATCH: scratch };
	try {
		if (!options.bench) await recordTests(root, env);
		const child = Bun.spawn([process.execPath, import.meta.path, ...process.argv.slice(2)], {
			cwd: root,
			env,
			stdio: ["inherit", "inherit", "inherit"],
		});
		if ((await child.exited) !== 0) throw new Error("the recording failed");
	} finally {
		await fs.rm(scratch, { recursive: true, force: true });
	}
	process.exit(0);
}

/** Runs copies of upstream's test files that import a recorder instead of the aggregator. */
async function recordTests(root: string, env: NodeJS.ProcessEnv): Promise<void> {
	const from = path.join(env.OMP!, "packages/stats/test");
	const to = path.join(root, "packages/stats/test");
	const log = path.join(env.SPOTLIGHT_SCRATCH!, "tests.jsonl");
	await fs.cp(path.join(from, "helpers"), path.join(to, "helpers"), { recursive: true });
	for (const file of ["spotlight.test.ts", "spotlight-measures.test.ts"]) {
		const text = await Bun.file(path.join(from, file)).text();
		await Bun.write(
			path.join(to, file),
			text
				.replace('"@oh-my-pi/omp-stats/spotlight-aggregator"', '"./recorder"')
				.replace(/import \{ describe, expect, it(, vi)? \} from "bun:test";/, 'import { describe, expect$1 } from "bun:test";\nimport { it } from "./recorder";'),
		);
	}
	// Runs before the test files import anything.
	await Bun.write(
		path.join(to, "guard.ts"),
		`import * as os from "node:os";
if (os.homedir() !== ${JSON.stringify(home)} || os.homedir() === os.userInfo().homedir) process.exit(2);
`,
	);
	await Bun.write(
		path.join(to, "recorder.ts"),
		`import * as bun from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
const home = os.homedir();
const { getAgentDbPath, getSessionsDir, getStatsDbPath } = await import("@oh-my-pi/pi-utils");
const aggregator = await import("@oh-my-pi/omp-stats/spotlight-aggregator");
const { initDb } = await import("@oh-my-pi/omp-stats/db");
/** Upstream's test isolation moves these directories, so they are checked in each test before it opens anything. */
function checkPaths() {
	for (const file of [getStatsDbPath(), getAgentDbPath(), getSessionsDir()])
		if (!path.resolve(file).startsWith(home + path.sep)) { console.error("outside the scratch home:", file); process.exit(2); }
}
let test = "";
const named = (name, run) => async (...args) => { test = args.length ? name.replace("%s", String(args[0])) : name; checkPaths(); await run(...args); };
export const it = Object.assign((name, run) => bun.it(name, named(name, run)), {
	each: cases => (name, run) => bun.it.each(cases)(name, named(name, run)),
});
const tables = ${JSON.stringify(TABLES)};
function record(db, entry) {
	const rows = tables.map(table => {
		const statement = db.query("SELECT * FROM " + table);
		return [table, statement.columnNames, statement.values()];
	});
	const text = JSON.stringify({ test, rows, ...entry }).replaceAll(getSessionsDir(), "/home/u/.omp/agent/sessions");
	fs.appendFileSync(${JSON.stringify(log)}, text + "\\n");
}
export const getSpotlightDashboardStats = aggregator.getSpotlightDashboardStats;
export function buildSpotlightDashboard(db, window, scope = "all") {
	const now = Date.now();
	const stats = aggregator.buildSpotlightDashboard(db, window, scope, now);
	record(db, { ...window, scope, now, json: JSON.stringify(stats) });
	return stats;
}
export async function getSpotlightSessionContext(file) {
	const context = await aggregator.getSpotlightSessionContext(file);
	record(await initDb(), { file, json: JSON.stringify(context) });
	return context;
}
`,
	);
	const tests = Bun.spawn(
		[process.execPath, "test", "--preload", "./packages/stats/test/guard.ts", "packages/stats/test/", "-t", "^(?!.*(off the server thread|last dashboard stops|one dashboard view)).*$"],
		{ cwd: root, env, stdio: ["ignore", "inherit", "inherit"] },
	);
	if ((await tests.exited) !== 0) throw new Error("upstream's tests failed");
	const lines = (await Bun.file(log).text()).trimEnd().split("\n");
	await write("upstream-tests.json.gz", `[${lines.join(",\n")}]\n`);
}

async function write(name: string, text: string): Promise<void> {
	await fs.mkdir(options.out, { recursive: true });
	const bytes = Bun.gzipSync(Buffer.from(text), { level: 9 });
	bytes[9] = 255; // the same on every system
	await Bun.write(path.join(options.out, name), bytes);
	console.log(`${name}: ${text.length} characters, ${bytes.length} bytes`);
}

// ---------------------------------------------------------------------------
// Made-up tables
// ---------------------------------------------------------------------------

const src = path.join(process.cwd(), "packages/stats/src");
const { initDb, closeDb } = await import(path.join(src, "db.ts"));
const { refreshRollupBatch } = await import(path.join(src, "rollup.ts"));
const { buildSpotlightDashboard, getSpotlightSessionContext, isRerun } = await import(path.join(src, "spotlight-aggregator.ts"));
const { getAgentDbPath, getSessionsDir, getStatsDbPath } = await import(Bun.resolveSync("@oh-my-pi/pi-utils", src));
const { seededRandom } = await import(Bun.resolveSync("@oh-my-pi/pi-utils/seeded-random", src));

for (const file of [getStatsDbPath(), getAgentDbPath(), getSessionsDir()]) {
	if (!path.resolve(file).startsWith(home + path.sep)) throw new Error(`outside the scratch home: ${file}`);
}

const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-01T09:41:07.123Z");
const SCRUBBED = "/home/u/.omp/agent/sessions";
const RANGES: Record<string, [number | null, number]> = {
	"1h": [HOUR, 300_000],
	"24h": [24 * HOUR, HOUR],
	"2d": [48 * HOUR, HOUR],
	"3d": [72 * HOUR, HOUR],
	"7d": [168 * HOUR, 24 * HOUR],
	"30d": [720 * HOUR, 24 * HOUR],
	"90d": [2160 * HOUR, 24 * HOUR],
	all: [null, 24 * HOUR],
};

class Draw {
	readonly next: () => number;
	constructor(seed: number) {
		this.next = seededRandom(seed);
	}
	int(from: number, to: number): number {
		return from + Math.floor(this.next() * (to - from + 1));
	}
	chance(p: number): boolean {
		return this.next() < p;
	}
	of<T>(items: readonly T[]): T {
		return items[Math.floor(this.next() * items.length)];
	}
	some<T>(items: readonly T[], p: number): T[] {
		return items.filter(() => this.chance(p));
	}
}

const FILES = ["src/a.ts", "src/b.ts", "/repo/src/a.ts", "./src/c.rs", "../x/d.py", "src/[id].ts", "docs/ü n.md", "src/deep/e.ts", "https://x.test/a", ""];
const PROGRAMS = ["cargo test -p tern", "rg -n foo src", "make", "bun  test ./x", "/usr/bin/git status --short", "ls -la", "python3 -c 'print(1)'", "cd", "", "a=1", "tail"];
const PREFIXES = ["", "", "", "cd /repo && ", "cd x;", "cd  a b && ", "cd a&&b && ", "cd a ; cd b&& ", "FOO=1 ", "FOO=1 BAR=x\u00a0", "1A=2 ", " \t", "cd ;; ", "cd é😀;", "ü=1 "];
const SUFFIXES = ["", "", "", " | grep FAILED", " > out.txt", " 2>&1 | tail -20", " &> log", " && echo ok", " --release", "\u3000-v", " ; ls", "x", " 2> e", " & ", "\n", " -- a b c d e f g"];
const WORDS = ["pattern=fetch", "pattern=back", "path=src", "path=src/my dir/x.ts", "limit=5", "i=true", "glob=*.ts", "query=ü"];
const TOOLS = ["read", "read", "read", "bash", "bash", "bash", "grep", "eval", "find", "web_search", "Web-Fetch"];
const STEPS = [["window"], ["window"], ["window"], ["dump"], ["outline", "window"], ["seen"], [], ["none"], ["window", "plain-cap"]];
const BROKEN = ["", "{", "null", "5", '["a",1,null]', '[[1],["a",2],[3,4,5]]', '{"a":1}'];

function command(d: Draw): string {
	return d.of(PREFIXES) + d.of(PROGRAMS) + d.of(SUFFIXES);
}

function selector(d: Draw): string {
	const a = d.int(1, 80);
	return d.of([
		"", "", "", `:${a}-${a + d.int(0, 30)}`, `:${a}+${d.int(0, 20)}`, `:${a}`, `:${a}-`, `:-${d.int(1, 40)}`, `:${a}-${a + 3},${a + 9}-${a + 20}`,
		":raw", `:raw:${a}-${a + 9}`, `:${a}-${a + 2}:RAW`, `:${a}-${a - 1}`, ":x",
	]);
}

function target(d: Draw, tool: string): string {
	if (tool === "read") {
		if (d.chance(0.15)) return `${d.of(["local://", "artifact://", "LOCAL://"])}${d.int(0, 5)}${d.chance(0.6) ? ".log" : ""}${selector(d)}`;
		if (d.chance(0.12)) return `${d.of(FILES)}${selector(d)};${d.of(FILES)}`;
		return `${d.of(FILES)}${selector(d)}`;
	}
	if (tool === "bash") return command(d);
	return d.of(["x", "é".repeat(150), "😀".repeat(101), `a${"😀".repeat(101)}`, "see local://3.log and local://4.log:5", "y".repeat(400)]);
}

function ranges(d: Draw, lines: number, start = 1): [number, number][] {
	const out: [number, number][] = [];
	for (let at = d.int(1, 12); at <= lines; at += d.int(2, Math.max(3, lines >> 1))) out.push([start + at - 1, start + Math.min(lines, at + d.int(0, 15)) - 1]);
	return out;
}

const orBroken = (d: Draw, value: unknown): string => (d.chance(0.01) ? d.of(BROKEN) : JSON.stringify(value));

function insert(db: Database, table: string, row: Record<string, unknown>): void {
	const keys = Object.keys(row);
	db.query(`INSERT OR REPLACE INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(...(Object.values(row) as string[]));
}

function resultRow(d: Draw, sessionFile: string, id: string, timestamp: number, tool: string, file: string | null): Record<string, unknown> {
	const inTokens = d.of([d.int(100, 900), d.int(900, 1500), d.int(1500, 5000), d.int(5000, 60_000)]);
	const cut = d.chance(0.7);
	const list = cut && tool === "read" && d.chance(0.15);
	const lines = cut && d.chance(0.92) ? d.of([d.int(1, 39), d.int(40, 300), d.int(200, 700), d.chance(0.05) ? 5400 : 60]) : null;
	const outTokens = cut ? Math.floor(inTokens * d.of([0.1, 0.3, 0.8, 1.1])) : inTokens;
	const flag = d.next();
	const start = d.of([1, 1, 1, d.int(2, 60)]);
	const failures = d.chance(0.12) ? d.int(1, 3) : 0;
	const windows = [];
	for (let at = 0, n = list ? d.int(1, 3) : 0; n > 0 && lines !== null; n--) {
		const count = Math.max(1, Math.floor((lines - at) / n));
		windows.push({
			path: d.chance(0.1) ? null : d.of(FILES), start: d.of([1, 1, 12]), lines: count, at, hidden: d.chance(0.25) ? [] : ranges(d, count), wholeFile: d.chance(0.5),
		});
		at += count;
	}
	const plain = d.of([null, null, inTokens, Math.floor(inTokens * 0.6)]);
	const heat = Array.from({ length: Math.min(lines ?? 0, 5000) }, () => d.of(["0", "1", "3", "5", "5", "7", "9", "9", "-"])).join("");
	return {
		session_file: sessionFile, tool_call_id: id, timestamp, tool, in_chars: inTokens * 4 + d.int(0, 3), out_chars: cut ? outTokens * 4 : inTokens * 4, in_tokens: inTokens,
		out_tokens: outTokens, steps: orBroken(d, d.of(STEPS)), has_details: 1, holdout: flag < 0.2 ? 1 : 0, path: d.chance(0.05) ? null : file, start_line: d.chance(0.05) ? null : start, lines,
		hidden: lines === null ? null : orBroken(d, d.chance(0.1) ? [] : ranges(d, lines, start)), hidden_lines: lines === null ? 0 : d.int(0, lines),
		artifacts: d.chance(0.3) ? orBroken(d, [d.int(0, 5)]) : null, sp_calls: d.of([null, 0, 1, 1, 1, 2]), sp_failures: d.chance(0.1) ? null : failures,
		sp_failure_causes: failures && d.chance(0.8) ? orBroken(d, { [d.of(["timeout", "no_credential", "http_429", "bad_reply"])]: failures, transport: d.int(0, 1) }) : null,
		sp_ms: d.chance(0.1) ? null : d.next() * 900, sp_cost: d.chance(0.1) ? null : d.next() * 0.003, shape_ms: d.chance(0.1) ? null : d.next() * 1200,
		plain_chars: plain === null ? null : cut ? plain * 4 : inTokens * 4, plain_tokens: plain, capped_tokens: d.chance(0.04) ? outTokens + 50 : null, score_free: d.chance(0.15) ? 1 : 0,
		heat: heat === "" || d.chance(0.1) ? null : d.chance(0.03) ? `😀é${heat}` : heat, kept: lines === null ? null : orBroken(d, ranges(d, lines)), gated: flag > 0.94 ? 1 : 0,
		windows: windows.length > 0 ? orBroken(d, windows) : null,
	};
}

/** One experiment session, its transcript rows from before its marker on. */
function addSession(db: Database, d: Draw, sessionFile: string, index: number, callCount: number): void {
	const cwd = d.of(["/repo", "/repo", "/repo", null, "/re[po]/x", ""]);
	const age = d.of([0.4, 5, 40, 160, 500, 1500, 3000]) * HOUR;
	const markedAt = NOW - Math.floor(age * (0.8 + 0.4 * d.next()));
	const agentType = path.basename(sessionFile).startsWith("__advisor") ? "advisor" : path.dirname(sessionFile).endsWith("--repo--") ? "main" : "subagent";
	insert(db, "spotlight_sessions", { session_file: sessionFile, folder: "/repo", marked_at: markedAt, cwd, title: d.of([null, "Fix “it”", "Ünïcode 😀"]) });
	let clock = markedAt - (d.chance(0.5) ? 30 * 60_000 : 0);
	let context = d.int(2000, 20_000);
	let seq = 0;
	const step = Math.max(1, Math.floor(Math.min(age * 0.9, 300 * HOUR) / callCount));
	const message = (entryId: string, timestamp: number, empty = false) => {
		const cacheRead = empty ? 0 : d.chance(0.1) ? 0 : Math.floor(context * 0.9);
		const cacheWrite = empty ? 0 : d.chance(0.3) ? 0 : Math.floor(context * 0.08);
		const input = empty ? 0 : d.chance(0.1) ? 0 : d.int(1, 900);
		const cost = { cost_input: input * 5e-6, cost_output: d.next() * 0.01, cost_cache_read: cacheRead * 0.5e-6, cost_cache_write: cacheWrite * 6.25e-6 };
		const output = d.int(1, 900);
		insert(db, "messages", {
			session_file: sessionFile, entry_id: entryId, folder: "/repo", model: "m", provider: "p", api: "a", timestamp, duration: d.chance(0.05) ? null : d.int(200, 90_000), stop_reason: "stop",
			input_tokens: input, output_tokens: output, cache_read_tokens: cacheRead, cache_write_tokens: cacheWrite, total_tokens: input + output + cacheRead + cacheWrite, premium_requests: 0,
			...cost, cost_total: cost.cost_input + cost.cost_output + cost.cost_cache_read + cost.cost_cache_write, agent_type: agentType,
		});
	};
	const recent: [string, string, string[]][] = [];
	for (let turn = 0; seq < callCount; turn++) {
		clock += d.int(0, 2 * step);
		if (clock > NOW) clock = NOW - d.int(0, 1000);
		const entryId = `e${index}-${turn}`;
		context += d.int(0, 5000);
		if (d.chance(0.04)) context = Math.floor(context * d.of([0.2, 0.59, 0.61]));
		message(entryId, clock, d.chance(0.03));
		if (d.chance(0.97)) insert(db, "spotlight_requests", { session_file: sessionFile, entry_id: entryId, timestamp: clock });
		if (d.chance(0.3)) {
			const chars = d.int(1, 4000);
			insert(db, "user_messages", {
				session_file: sessionFile, entry_id: `u${turn}`, folder: "/repo", timestamp: clock - 5, model: "m", provider: "p", chars, words: 1, yelling: 0, profanity: 0, anguish: 0,
			});
		}
		const calls = d.of([1, 1, 1, 2, 3]);
		for (let c = 0; c < calls; c++, seq++) {
			const again = recent.length > 0 && d.chance(0.35) ? d.of(recent.slice(-12)) : null;
			const tool = again?.[0] ?? d.of(TOOLS);
			const shown = again && d.chance(0.6) ? (tool === "bash" ? again[1] + d.of(SUFFIXES) : tool === "read" ? again[1].replace(/:.*$/, "") + selector(d) : again[1]) : target(d, tool);
			const words = again && d.chance(0.8) ? [...again[2], ...d.some(WORDS, 0.1)] : d.some(WORDS, 0.5);
			recent.push([tool, shown, words]);
			const id = `c${index}-${seq}`;
			const resultChars = d.chance(0.05) ? null : d.int(0, 9000);
			const edit = d.chance(0.08);
			const name = edit ? d.of(["edit", "write", "ast_edit"]) : tool;
			insert(db, "tool_calls", {
				session_file: sessionFile, entry_id: entryId, tool_call_id: id, folder: "/repo", tool_name: name, model: "m", provider: "p", timestamp: clock, agent_type: agentType, calls_in_turn: calls,
				result_chars: resultChars,
			});
			const evaluated = !edit && d.chance(0.6);
			if (evaluated) {
				const own = d.chance(0.02) ? d.of(TOOLS) : tool;
				const file = shown.replace(/:[^/]*$/, "");
				const row = resultRow(d, sessionFile, id, clock + d.int(1, 3000), own, own === "read" ? d.of([file, file, d.of(FILES)]) : null);
				insert(db, "spotlight_results", row);
				if (own === "read" && row.lines !== null && d.chance(0.8)) {
					const lines = row.lines as number;
					insert(db, "spotlight_needs", {
						session_file: sessionFile, tool_call_id: id, file, open: 1, reread: orBroken(d, d.chance(0.5) ? ranges(d, lines + 5) : []), edit: orBroken(d, d.chance(0.3) ? ranges(d, lines) : []),
					});
				}
				// The result of a call from before the marker has no call of its own.
				if (d.chance(0.02)) continue;
			}
			insert(db, "spotlight_calls", {
				session_file: sessionFile, tool_call_id: id, entry_id: d.chance(0.01) ? "" : entryId, timestamp: clock, seq, tool_name: name, calls_in_turn: calls, target: shown.slice(0, 500),
				result_chars: resultChars, artifacts: d.chance(0.15) ? orBroken(d, [d.int(0, 5), d.int(0, 5)]) : null,
				edits: edit ? orBroken(d, [d.of([...FILES.slice(0, 8), "src/*.ts", "src/**/*.{ts,rs}", "**/?.py"])]) : null, arg_tokens: name === "read" || name === "bash" ? null : orBroken(d, words),
			});
		}
	}
}

/** Transcripts outside the experiment: only their requests, calls and user messages count. */
function addOutside(db: Database, d: Draw, sessionFile: string, index: number, count: number): void {
	const agentType = path.dirname(sessionFile).endsWith("--repo--") ? "main" : "subagent";
	let clock = NOW - Math.floor(d.next() * 2400 * HOUR);
	for (let i = 0; i < count; i++) {
		clock = Math.min(NOW, clock + d.int(1, 8 * HOUR));
		const input = d.int(0, 5000);
		insert(db, "messages", {
			session_file: sessionFile, entry_id: `o${index}-${i}`, folder: "/repo", model: "m", provider: "p", api: "a", timestamp: clock, duration: d.int(1, 9000), stop_reason: "stop", input_tokens: input,
			output_tokens: 7, cache_read_tokens: 11, cache_write_tokens: 0, total_tokens: input + 18, premium_requests: 0, cost_input: 0, cost_output: 0, cost_cache_read: 0, cost_cache_write: 0,
			cost_total: 0, agent_type: agentType,
		});
		insert(db, "tool_calls", {
			session_file: sessionFile, entry_id: `o${index}-${i}`, tool_call_id: `oc${index}-${i}`, folder: "/repo", tool_name: d.of(TOOLS), model: "m", provider: "p", timestamp: clock,
			agent_type: agentType, result_chars: d.int(0, 9999),
		});
	}
}

async function build(seed: number, sessions: number, calls: number): Promise<{ db: Database; files: string[] }> {
	closeDb();
	for (const suffix of ["", "-wal", "-shm"]) await fs.rm(getStatsDbPath() + suffix, { force: true });
	const db: Database = await initDb();
	const d = new Draw(seed);
	const base = path.join(getSessionsDir(), "--repo--");
	const files: string[] = [];
	db.transaction(() => {
		for (let i = 0; i < sessions; i++) {
			const file = i % 7 === 6 ? `s${i - 1}/__advisor.jsonl` : i % 3 === 2 ? `s${i - 1}/Worker.jsonl` : `s${i}.jsonl`;
			files.push(path.join(base, file));
			addSession(db, d, files[i], i, i === 0 ? 0 : d.int(calls >> 1, calls));
			addOutside(db, d, path.join(base, i % 2 ? `o${i}.jsonl` : `o${i}/Sub.jsonl`), i, calls >> 2);
		}
	})();
	// Some hours and transcripts are rolled up, the others still dirty.
	for (let i = seed % 4; i > 0; i--) refreshRollupBatch(20);
	return { db, files };
}

if (options.bench) {
	const { db } = await build(1, 160, 900);
	while (refreshRollupBatch(64) > 0);
	await fs.rm(options.bench, { force: true });
	db.run(`VACUUM INTO '${options.bench}'`);
	const rows = TABLES.slice(0, 8).map(t => `${t} ${(db.query(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n}`);
	console.log(rows.join(", "));
	for (let i = 0; i < 3; i++) {
		const start = performance.now();
		const json = JSON.stringify(buildSpotlightDashboard(db, { cutoff: null, bucketMs: 24 * HOUR }, "all", NOW));
		console.log(`${Math.round(performance.now() - start)} ms, ${json.length} characters`);
		await Bun.write(`${options.bench}.json`, json);
	}
	process.exit(0);
}

const scrub = (text: string) => text.replaceAll(getSessionsDir(), SCRUBBED);
const databases: string[] = [];
for (let seed = 1; seed <= Number(options.seeds); seed++) {
	const { db, files } = await build(seed, 9, Number(options.calls));
	const rows = TABLES.map(table => {
		const statement = db.query(`SELECT * FROM ${table}`);
		return [table, statement.columnNames, statement.values()];
	});
	const dashboards = [];
	for (const [span, bucketMs] of Object.values(RANGES)) {
		for (const scope of ["all", "main", "subagent"]) {
			const window = { cutoff: span === null ? null : NOW - span, bucketMs };
			dashboards.push({ ...window, scope, now: NOW, json: JSON.stringify(buildSpotlightDashboard(db, window, scope, NOW)) });
		}
	}
	const contexts = [];
	for (const file of [...files, "/none.jsonl"]) contexts.push({ file, json: JSON.stringify(await getSpotlightSessionContext(file)) });
	databases.push(scrub(JSON.stringify({ rows, dashboards, contexts })));
}
await write("random.json.gz", `[${databases.join(",\n")}]\n`);

const d = new Draw(7);
const pairs = Array.from({ length: 4000 }, () => {
	const a = command(d);
	const b = d.chance(0.5) ? a + d.of(SUFFIXES) : d.of(PREFIXES) + a.replace(/^cd [^;&]*(?:&&|;)/, "") + d.of(SUFFIXES);
	return [a, b, isRerun(a, b)];
});
console.log(`${pairs.filter(pair => pair[2]).length} of ${pairs.length} pairs are reruns`);
await write("reruns.json.gz", `${JSON.stringify(pairs)}\n`);
closeDb();
