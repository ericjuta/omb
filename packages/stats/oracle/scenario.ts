/**
 * One recording, in a process of its own. `record.ts` starts it with a home directory, a clock and a time zone:
 *
 *     bun --preload clock.ts scenario.ts <name> <upstream> <root> <out>
 */
import { Database } from "bun:sqlite";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { type Answer, type Ask, ask } from "./http";
import { AGED, BASE_FILES, WHOLE } from "./legacy";
import { LATER, type Manifest, NOW, packed } from "./sessions";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const [name, upstream, ROOT, OUT] = process.argv.slice(2) as [string, string, string, string];
const FIXTURES = path.join(import.meta.dir, "../fixtures/api");
const stats = (module: string): Promise<any> => import(path.join(upstream, "packages/stats/src", `${module}.ts`));

// Before anything opens or deletes a database.
const dirs = await import(path.join(upstream, "packages/utils/src/dirs.ts"));
const SESSIONS: string = dirs.getSessionsDir();
const STATS_DB: string = dirs.getStatsDbPath();
const AGENT_DB: string = dirs.getAgentDbPath();
for (const used of [SESSIONS, STATS_DB, AGENT_DB, dirs.getAgentDir(), dirs.getConfigRootDir(), dirs.getLogsDir()]) {
	if (!used.startsWith(`${ROOT}/`)) throw new Error(`${used} is not under ${ROOT}`);
}

const { syncAllSessions, getTotalMessageCount } = await stats("aggregator");
const { initDb, closeDb } = await stats("db");
const { refreshRollups, getRollupStatus } = await stats("rollup");
const { startServer, setStatsCloseHandler } = await stats("server");
const manifest: Manifest = JSON.parse(fs.readFileSync(path.join(FIXTURES, "files.json"), "utf8"));

const stateFile = (name: string) => Buffer.from(Bun.gunzipSync(fs.readFileSync(path.join(FIXTURES, "state", `${name}.gz`)))).toString();

// ---------------------------------------------------------------------------
// Writing

/** Takes out what differs between two runs. `README.md` lists it. */
function fixed(text: string): string {
	return text.replaceAll(ROOT, "<ROOT>").replace(/(\\*"ino\\*":)\d+/g, "$1<INO>").replace(/(\\*"birthtimeMs\\*":)[\d.]+/g, "$1<BIRTH>").replace(/(?:\\+n {4}at [^"\\]*)+/g, "<STACK>");
}

const written = new Map<string, string[]>();
function line(file: string, value: unknown): void {
	let lines = written.get(file);
	if (!lines) written.set(file, (lines = []));
	lines.push(fixed(typeof value === "string" ? value : JSON.stringify(value)));
}
function save(): void {
	for (const [file, lines] of written) {
		const target = path.join(OUT, file);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		const text = `${lines.join("\n")}\n`;
		if (/^(?:answers|tables|legacy)\//.test(file)) fs.writeFileSync(`${target}.gz`, packed(text));
		else fs.writeFileSync(target, text);
	}
}

const TABLES = (db: Database) => db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(row => row.name);
/** Tables that a refresh of the rollups fills, and the marks it clears. */
const isRollup = (table: string) => /rollup|_dirty$/.test(table);

function rowsOf(db: Database, table: string): { columns: string[]; rows: string[] } {
	const columns = db.query<{ name: string }, []>(`PRAGMA table_info("${table}")`).all().map(column => column.name);
	const { sql } = db.query<{ sql: string }, []>(`SELECT sql FROM sqlite_master WHERE name = '${table}'`).get()!;
	const select = `SELECT ${columns.map((column, i) => `"${column}" AS v${i}, substr(typeof("${column}"), 1, 1) AS t${i}`).join(", ")} FROM "${table}"${/WITHOUT ROWID/i.test(sql) ? "" : " ORDER BY rowid"}`;
	const rows = db.query<Record<string, unknown>, []>(select).all().map(row => {
		const types = columns.map((_, i) => row[`t${i}`]).join("");
		return fixed(JSON.stringify([types, ...columns.map((_, i) => row[`v${i}`])]));
	});
	return { columns, rows };
}

/** Writes tables: a line with name and columns, then a line for each row, its first value naming the types. */
function tables(file: string, db: Database, want: (table: string) => boolean): void {
	for (const table of TABLES(db)) {
		if (!want(table)) continue;
		const { columns, rows } = rowsOf(db, table);
		line(file, { table, columns, rows: rows.length });
		for (const row of rows) line(file, row);
	}
}
const schemaOf = (db: Database) => db.query<{ type: string; name: string; sql: string | null }, []>("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").all();

// ---------------------------------------------------------------------------
// The session tree

const setMtime = (file: string, nanos: string) => {
	const seconds = nanos.slice(0, -9);
	execFileSync("touch", ["-m", "-d", `@${seconds}.${nanos.slice(-9)}`, file]);
};
let lastBorn = 0;
/** Files must be born one after the other: that is the order in which a sync reads them. */
function create(file: string, bytes: Buffer): void {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	for (;;) {
		fs.writeFileSync(file, bytes);
		const { birthtimeMs } = fs.statSync(file);
		if (birthtimeMs > lastBorn) {
			lastBorn = birthtimeMs;
			return;
		}
		fs.rmSync(file);
		Bun.sleepSync(1);
	}
}
function layTree(want: (file: string) => boolean = () => true): void {
	for (const { path: file, mtime } of manifest.files) {
		if (!want(file)) continue;
		create(path.join(SESSIONS, file), fs.readFileSync(path.join(FIXTURES, "sessions", file)));
		setMtime(path.join(SESSIONS, file), mtime);
	}
}
function applyChanges(): void {
	for (const change of manifest.changes) {
		const file = path.join(SESSIONS, change.path);
		if (change.op === "delete") {
			fs.rmSync(file);
			continue;
		}
		const bytes = change.op === "touch" ? undefined : fs.readFileSync(path.join(FIXTURES, "changes", change.path));
		if (change.op === "append") fs.appendFileSync(file, bytes!);
		else if (change.op === "overwrite") fs.writeFileSync(file, bytes!);
		else if (change.op === "create") create(file, bytes!);
		else if (change.op === "replace") {
			create(`${file}.new`, bytes!);
			fs.renameSync(`${file}.new`, file);
		}
		setMtime(file, change.mtime);
	}
}
function layState(): void {
	fs.mkdirSync(path.dirname(AGENT_DB), { recursive: true });
	const agent = new Database(AGENT_DB);
	agent.exec(stateFile("agent.sql"));
	agent.close();
	fs.writeFileSync(path.join(path.dirname(STATS_DB), "snapcompact-savings.jsonl"), stateFile("snapcompact-savings.jsonl").replaceAll("<ROOT>", ROOT));
}
const setClock = (now: number) => {
	process.env.OMB_NOW = String(now);
};

// ---------------------------------------------------------------------------
// Asking

type Request = Omit<Ask, "target"> & {
	path?: string;
	query?: [string, string][];
	/** Instead of `path` and `query`: the target as it is. */
	target?: string;
};
/** Headers that belong to the connection, not to the answer. */
const CONNECTION = new Set(["date", "connection", "content-length", "transfer-encoding", "keep-alive"]);

/** Long answers of Spotlight keep the share from here on. */
const SHARE_FROM = Date.parse("2026-10-20T00:00:00Z");

class Dashboard {
	private constructor(
		readonly handle: { port: number; stop(): void },
		private readonly file: string,
	) {}
	static async open(file: string): Promise<Dashboard> {
		return new Dashboard(await startServer(0), file);
	}
	async ask(request: Request, to = this.file): Promise<Answer> {
		const { path: route, query, target, ...rest } = request;
		const real = (text: string) => text.replaceAll("<ROOT>", ROOT).replaceAll("<PORT>", String(this.handle.port));
		const sent = target ?? `${route}${query ? `?${query.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(real(value))}`).join("&")}` : ""}`;
		const headers = Object.fromEntries(Object.entries(rest.headers ?? {}).map(([key, value]) => [key, real(value)]));
		const answer = await ask(this.handle.port, { ...rest, headers, target: sent });
		const length = answer.headers.find(([key]) => key === "content-length")?.[1];
		if (length !== undefined && rest.method !== "HEAD" && Number(length) !== answer.body.length) throw new Error(`${sent}: ${answer.body.length} bytes, not ${length}`);
		// Requests without a time are at 1970, and Spotlight's share has two points for every day since: 40,000 of them.
		let body = answer.body.toString();
		let cut: object | undefined;
		if (route === "/api/stats/spotlight" && body.length > 1_000_000) {
			const whole = fixed(body);
			const parsed = JSON.parse(body);
			const share = parsed.share.filter((point: { timestamp: number }) => point.timestamp >= SHARE_FROM);
			cut = { from: SHARE_FROM, points: parsed.share.length - share.length, bytes: Buffer.byteLength(whole), sha256: new Bun.CryptoHasher("sha256").update(whole).digest("hex") };
			body = JSON.stringify({ ...parsed, share });
		}
		line(to, {
			request,
			now: Number(process.env.OMB_NOW),
			status: answer.status,
			reason: answer.reason,
			headers: answer.headers.filter(([key]) => !CONNECTION.has(key)),
			body,
			...(cut ? { cut } : {}),
		});
		return answer;
	}
	get(route: string, query?: Record<string, string>, to?: string): Promise<Answer> {
		return this.ask({ path: route, ...(query ? { query: Object.entries(query) } : {}) }, to);
	}
	/** Waits until the background sync is done. */
	async idle(): Promise<void> {
		const { statsLive } = await stats("live");
		while (statsLive().status().sync.phase === "syncing") await Bun.sleep(5);
		await Bun.sleep(300);
	}
}

const RANGES = ["1h", "24h", "2d", "3d", "7d", "30d", "90d", "all"];
const file = (name: string) => `<ROOT>/.omp/agent/sessions/${name}`;
const named = (suffix: string) => file(manifest.files.find(entry => entry.path.endsWith(suffix))!.path);
const ACTION = { "X-Omp-Stats-Action": "1" };

/** Prints upstream's summary into the fixture. */
async function summary(to: string): Promise<void> {
	const { printStatsSummary } = await stats("index");
	const log = console.log;
	const out: string[] = [];
	console.log = (...args: unknown[]) => void out.push(args.join(" "));
	try {
		await printStatsSummary();
	} finally {
		console.log = log;
	}
	line(to, out.join("\n"));
}

async function sync(pass: string, options: Record<string, unknown> = {}): Promise<void> {
	const progress: unknown[] = [];
	// With one worker files are read in order. With more, the ids of rows depend on which worker is done first.
	const result = await syncAllSessions({ workers: 1, onProgress: (event: unknown) => progress.push(event), ...options });
	line("sync.jsonl", { pass, now: Number(process.env.OMB_NOW), result, total: await getTotalMessageCount(), rollups: getRollupStatus() });
	for (const event of progress) line("sync.jsonl", event);
}

// ---------------------------------------------------------------------------
// Recordings

/** Every endpoint, with every parameter it reads. `ranges`: those to ask for where a range matters. */
async function everything(dashboard: Dashboard, to: (group: string) => string, ranges: string[]): Promise<void> {
	const ranged = (route: string) => `/api/stats${route}`;
	for (const [group, routes] of Object.entries({
		overview: ["", "/overview"],
		models: ["/model-dashboard", "/models", "/costs"],
		folders: ["/folders", "/timeseries"],
		tools: ["/tools"],
		providers: ["/providers"],
		errors: ["/errors"],
		frustration: ["/frustration"],
		gain: ["/gain"],
	})) {
		for (const route of routes) {
			await dashboard.get(ranged(route), undefined, to(group));
			for (const range of ranges) await dashboard.get(ranged(route), { range }, to(group));
		}
	}
	for (const range of ranges) await dashboard.get("/api/stats/provider-windows", { range }, to("providers"));
	for (const provider of ["anthropic", "openai-codex", "github-copilot", "nobody", ""]) await dashboard.get("/api/stats/provider-windows", { range: "30d", provider }, to("providers"));
	for (const project of ["/work/shop", "/work/shop/", "\\work\\shop", "/work/shop/.worktrees/lane/src", "/work", "/work/sho", "/tmp/scratch", "/", "  /work/forks  ", "   "]) {
		await dashboard.get("/api/stats/gain", { range: "all", project }, to("gain"));
	}
	await dashboard.get("/api/stats/spotlight", undefined, to("spotlight"));
	for (const range of ranges) await dashboard.get("/api/stats/spotlight", { range }, to("spotlight"));
	for (const agent of ["main", "subagent", "advisor"]) await dashboard.get("/api/stats/spotlight", { range: "all", agent }, to("spotlight"));
	for (const suffix of ["_spot.jsonl", "/Helper.jsonl", "_spv5.jsonl", "_spor.jsonl", "_spfk.jsonl", "_sppl.jsonl", "_tool.jsonl"]) {
		await dashboard.get("/api/stats/spotlight/session", { file: named(suffix) }, to("spotlight"));
	}
	await dashboard.get("/api/sessions", undefined, to("sessions"));
	for (const suffix of ["_root.jsonl", "/Worker.jsonl", "_pack.jsonl.gz", "_none.jsonl", "/undated.jsonl", "_tool.jsonl", "_dama.jsonl", "_unfi.jsonl", "_nonl.jsonl", "/empty.jsonl", "_leg1.jsonl", "06_fe-tan.jsonl", "_spot.jsonl"]) {
		await dashboard.get("/api/session/trace", { file: named(suffix) }, to("traces"));
	}
}

/** What endpoints make of parameters, methods and headers that are missing or wrong. */
async function parameters(dashboard: Dashboard, to: string): Promise<void> {
	const get = (target: string) => dashboard.ask({ target }, to);
	const query = (route: string, query: Record<string, string>) => dashboard.get(route, query, to);
	for (const range of ["", " 7D ", "24H", "7days", "0", "null"]) await query("/api/stats/overview", { range });
	await get("/api/stats/timeseries?range=7d&range=all");
	await get("/api/stats/timeseries?range=7%64");
	await get("/api/stats/timeseries?range=+7d+");
	await get("/api/stats/timeseries?range=%zz");
	await get("/api/stats/timeseries?RANGE=all");
	for (const route of ["/api/stats/recent", "/api/stats/errors"]) {
		for (const limit of ["1", "5", "0", ...(route.endsWith("errors") ? ["-1"] : []), "", "abc", "3abc", "2.9", " 4", "1e3", "0x10", "99999999999999999999"]) await query(route, { ...(route.endsWith("errors") ? { range: "all" } : {}), limit });
	}
	for (const limit of ["1", "3", "0", "-1", "", "abc", "2.7", "0.5", " 2 ", "0x2", "Infinity", "1e1", "5abc"]) await query("/api/sessions", { limit });
	for (const q of ["traces", "ÜNÏCODE", "/work/forks", "_TR0", "  prices  ", "   ", "", "no such session", "🦀", "jsonl.gz"]) await query("/api/sessions", { q });
	await query("/api/sessions", { q: "work", limit: "2" });

	const db: Database = await initDb();
	const idOf = (entry: string) => db.query<{ id: number }, [string]>("SELECT id FROM messages WHERE entry_id = ?").get(entry)!.id;
	const side = db.query<{ id: number }, []>("SELECT id FROM messages WHERE purpose IS NOT NULL ORDER BY id").all();
	for (const id of [1, 2, idOf("damatwice"), idOf("costnodate1"), idOf("un2"), side[0]!.id, side.at(-1)!.id, side.at(-3)!.id, side.at(-4)!.id]) await get(`/api/request/${id}`);
	for (const id of ["0", "-1", "999999", "", "abc", "1abc", "1.9", "%31", "1/2", "1/", "x/2", " 1"]) await get(`/api/request/${encodeURI(id)}`);

	for (const route of ["/api/session/trace", "/api/session/entry", "/api/stats/spotlight/session"]) await get(route);
	for (const wrong of ["", "relative.jsonl", "/etc/passwd", "<ROOT>/.omp/agent/sessions", "<ROOT>/.omp/agent/sessions/../../../x.jsonl", file("a/notes.txt"), file("--work--mixed--/notes.txt"), file("gone/none.jsonl"), file("gone/none.jsonl.gz"), file("--work--mixed--/../--work--mixed--/title-only.jsonl"), file("stray.jsonl"), file("..x/y.jsonl")]) {
		await query("/api/session/trace", { file: wrong });
		await query("/api/session/entry", { file: wrong, id: "x" });
	}
	const root = named("_root.jsonl");
	for (const id of ["root0003", "rootnomodel", "gone", ""]) await query("/api/session/entry", { file: root, id });
	await query("/api/session/entry", { file: root });
	await query("/api/session/entry", { file: root, id: "root-session" });
	await query("/api/session/entry", { file: named("_dama.jsonl"), id: "damautf8" });
	await query("/api/session/entry", { file: named("_dama.jsonl"), id: "damabom" });
	await query("/api/session/entry", { file: named("_dama.jsonl"), id: "damahuge" });
	await query("/api/session/entry", { file: named("/Packed.jsonl.gz"), id: "chgz0001" });
	await query("/api/stats/spotlight/session", { file: "" });
	await query("/api/stats/spotlight/session", { file: "gone" });

	// Revalidation.
	const trace = { path: "/api/session/trace", query: [["file", root]] as [string, string][] };
	const etag = (await dashboard.ask(trace, to)).headers.find(([key]) => key === "etag")![1];
	for (const value of [etag, `W/${etag}`, `${etag}, "x"`, etag.slice(1, -1), "*", '"6:0:0:0"', ""]) await dashboard.ask({ ...trace, headers: { "If-None-Match": value } }, to);
	await dashboard.ask({ ...trace, method: "HEAD", headers: { "If-None-Match": etag } }, to);
	await dashboard.ask({ path: "/api/session/trace", query: [["file", file("gone/none.jsonl")]], headers: { "If-None-Match": etag } }, to);
	await dashboard.ask({ path: "/api/session/trace", query: [["file", "/etc/passwd"]], headers: { "If-None-Match": etag } }, to);

	// Methods.
	for (const method of ["GET", "HEAD", "PUT", "POST", "OPTIONS", "DELETE"]) {
		for (const route of ["/api/stats/timeseries", "/api/frustration/judge", "/api/frustration/cancel", "/api/close", "/", "/api/nothing"]) await dashboard.ask({ path: route, method }, to);
	}
	for (const method of ["GET", "HEAD", "PUT", "OPTIONS"]) await dashboard.ask({ path: "/api/sync", method }, to);
	for (const [key, value] of [["X-Omp-Stats-Action", "0"], ["x-omp-stats-action", "1"], ["X-Omp-Stats-Action", " 1 "]] as const) {
		for (const route of ["/api/frustration/judge", "/api/frustration/cancel", "/api/close"]) await dashboard.ask({ path: route, method: "POST", headers: { [key]: value }, body: "" }, to);
	}
	await get("/api/frustration/estimate");
	let closed = 0;
	setStatsCloseHandler(() => closed++);
	await dashboard.ask({ path: "/api/close" }, to);
	await dashboard.ask({ path: "/api/close", method: "POST" }, to);
	await dashboard.ask({ path: "/api/close", method: "POST", headers: ACTION, body: "" }, to);
	if (closed !== 1) throw new Error("the close handler did not run once");
	setStatsCloseHandler(undefined);

	// Paths: whatever is not under /api/ is a file of the page or the page itself.
	for (const target of [
		"/", "/index.html", "/index.css", "/index.js", "/assets/logo.svg", "/assets/data.json", "/notes", "/assets", "/assets/", "/sessions/abc?x=1", "/api", "/API/stats", "/%69ndex.css",
		"/../index.css", "/assets/../index.css", "//index.css", "/index.css/", "/favicon.ico", "/api/", "/api/stats/", "/api//stats", "/api/unknown", "/api/request", "/api/stats?range=1h#x",
	]) await get(target);
	await dashboard.ask({ path: "/index.css", headers: { Range: "bytes=0-3" } }, to);
}

const recordings: Record<string, () => Promise<void>> = {
	async main() {
		layTree();
		layState();
		await sync("first");
		const db: Database = await initDb();
		for (const row of schemaOf(db)) line("schema.jsonl", row);
		tables("tables/first-sync.jsonl", db, () => true);
		const dashboard = await Dashboard.open("unused");
		const few = async (to: string) => {
			for (const route of ["/api/stats/overview", "/api/stats/tools", "/api/stats/costs", "/api/stats/spotlight"]) await dashboard.get(route, { range: "all" }, to);
			await dashboard.get("/api/sessions", { limit: "3" }, to);
			await dashboard.get("/api/stats/overview", { range: "24h" }, to);
		};
		// Too many hours wait for their rollup: answers miss them.
		await few("answers/first-before-rollup.jsonl");
		await refreshRollups();
		tables("tables/first-rollup.jsonl", db, isRollup);
		await everything(dashboard, group => `answers/${group}.jsonl`, RANGES);
		await parameters(dashboard, "answers/parameters.jsonl");
		await summary("summary.txt");

		setClock(LATER);
		applyChanges();
		await sync("second");
		tables("tables/second-sync.jsonl", db, table => !isRollup(table) || table.endsWith("_dirty"));
		// Few hours wait: answers read their rows directly.
		await few("answers/second-before-rollup.jsonl");
		await refreshRollups();
		tables("tables/second-rollup.jsonl", db, isRollup);
		await everything(dashboard, () => "answers/second.jsonl", ["7d"]);
		await sync("third, nothing changed");
		dashboard.handle.stop();
	},

	/** The background sync and its event stream. */
	async live() {
		layTree();
		await sync("first");
		await refreshRollups();
		written.delete("sync.jsonl");
		const to = "answers/live.jsonl";
		const dashboard = await Dashboard.open(to);
		await dashboard.get("/api/status");
		await dashboard.ask({ path: "/api/sync", method: "POST", body: "" });
		await dashboard.idle();
		await dashboard.get("/api/status");
		await dashboard.ask({ path: "/api/sync", method: "POST", body: "" });
		await dashboard.idle();
		await dashboard.get("/api/status");
		// A stream starts with the present status. This first one also starts the watcher and a full sync.
		await dashboard.ask({ path: "/api/events", events: 1 });
		await dashboard.idle();
		await dashboard.ask({ path: "/api/events", events: 1 });
		await dashboard.get("/api/status");
		// A file that grows is synced soon after; the page hears of a new version.
		const grown = path.join(SESSIONS, manifest.files.find(entry => entry.path.endsWith("_side.jsonl"))!.path);
		const events = dashboard.ask({ path: "/api/events", events: 2 });
		await Bun.sleep(200);
		fs.appendFileSync(grown, `${JSON.stringify({ type: "message", id: "live1", parentId: null, timestamp: new Date().toISOString(), message: { role: "user", content: "still there?", timestamp: NOW } })}\n`);
		await events;
		await dashboard.idle();
		await dashboard.get("/api/status");
		dashboard.handle.stop();
	},

	/** A line that is a number, a string or `true` is an entry to upstream, and one of them fails the whole sync. */
	async failing() {
		const to = "answers/failing.jsonl";
		layTree(file => file.startsWith("--work--forks--"));
		for (const text of ["17", '"text"', "true"]) {
			const bad = path.join(SESSIONS, "--work--forks--/10_bad.jsonl");
			fs.writeFileSync(bad, `${JSON.stringify({ type: "session", version: 3, id: "bad", timestamp: "2026-11-05T12:00:00.000Z", cwd: "/" })}\n${text}\n`);
			setMtime(bad, "1793900000000000000");
			const error = await syncAllSessions({ workers: 1 }).then(
				() => null,
				(error: Error) => ({ name: error.name, message: error.message }),
			);
			line(to, { line: text, error, stored: await getTotalMessageCount() });
		}
		const dashboard = await Dashboard.open(to);
		await dashboard.ask({ path: "/api/sync", method: "POST", body: "" });
		await dashboard.idle();
		await dashboard.get("/api/status");
		await dashboard.get("/api/session/trace", { file: file("--work--forks--/10_bad.jsonl") });
		await dashboard.get("/api/session/entry", { file: file("--work--forks--/10_bad.jsonl"), id: "x" });
		dashboard.handle.stop();
	},

	async judge() {
		layTree();
		await sync("first");
		await refreshRollups();
		written.delete("sync.jsonl");
		const script = JSON.parse(stateFile("judge.json"));
		const { getBundledModel } = await import(path.join(upstream, "packages/catalog/src/models.ts"));
		const { tokenUsage } = await import(path.join(upstream, "packages/ai/src/index.ts"));
		const { setStatsJudgeProvider, getFrustrationJobStatus } = await stats("frustration");
		const attempts = new Map<string, number>();
		const judge = {
			label: "scripted",
			primaryModel: () => getBundledModel(script.primary.provider, script.primary.id),
			async judge({ state }: { state: string }) {
				const rule = script.rules.find((rule: { contains: string }) => state.includes(rule.contains));
				const attempt = attempts.get(state) ?? 0;
				attempts.set(state, attempt + 1);
				if (rule.fail?.[attempt]) throw new Error(rule.fail[attempt]);
				const probabilities = Object.fromEntries(rule.annoyed.map((p: number, level: number) => [String(level), p]));
				return {
					api: "typesafe",
					provider: script.answers.provider,
					model: script.answers.model,
					answers: { annoyed: { type: "score", score: 0, probabilities, confidence: 1 }, target: { type: "choice", choice: rule.target, probabilities: {}, confidence: 1 } },
					usage: tokenUsage(600, 0, script.answers.costUsd),
				};
			},
		};
		const to = "answers/judge.jsonl";
		const dashboard = await Dashboard.open(to);
		const run = (range: string) => dashboard.ask({ path: "/api/frustration/judge", query: [["range", range]], method: "POST", headers: ACTION, body: "" });
		const done = async () => {
			while (getFrustrationJobStatus().state === "running" || getFrustrationJobStatus().finishedAt === null) await Bun.sleep(10);
		};
		const estimate = async () => {
			for (const range of ["24h", "all"]) await dashboard.get("/api/frustration/estimate", { range });
		};

		// Judges that cannot be had.
		setStatsJudgeProvider(async () => {
			throw new Error("no such role");
		});
		await dashboard.get("/api/frustration/estimate");
		await run("24h");
		setStatsJudgeProvider(async () => ({ ...judge, primaryModel: () => undefined }));
		await dashboard.get("/api/frustration/estimate");
		await run("24h");
		// One that never answers, asked twice and then cancelled.
		setStatsJudgeProvider(async () => ({
			...judge,
			judge: (_: unknown, { signal }: { signal: AbortSignal }) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
		}));
		await estimate();
		await run("24h");
		await run("24h");
		await dashboard.get("/api/stats/frustration", { range: "24h" });
		await dashboard.ask({ path: "/api/frustration/cancel", method: "POST", headers: ACTION, body: "" });
		await Bun.sleep(50);
		await dashboard.ask({ path: "/api/frustration/cancel", method: "POST", headers: ACTION, body: "" });
		// One that always fails: the run gives up after 25 texts.
		setStatsJudgeProvider(async () => ({
			...judge,
			async judge() {
				throw new Error("402 out of credits");
			},
		}));
		await run("all");
		await done();
		await dashboard.get("/api/stats/frustration", { range: "all" });
		// The scripted one: first a part, then the rest, then nothing is left but what failed.
		setStatsJudgeProvider(async () => judge);
		await run("3d");
		await done();
		await dashboard.get("/api/stats/frustration", { range: "all" });
		await estimate();
		await run("all");
		await done();
		for (const range of RANGES) await dashboard.get("/api/stats/frustration", { range });
		await estimate();
		await run("all");
		await done();
		await dashboard.get("/api/stats/frustration", { range: "1h" });
		await dashboard.ask({ path: "/api/frustration/cancel", method: "POST", headers: ACTION, body: "" });
		const db: Database = await initDb();
		// Texts are judged in a random order, so the rows are sorted.
		const { columns, rows } = rowsOf(db, "frustration_verdicts");
		line("tables/verdicts.jsonl", { table: "frustration_verdicts", columns, rows: rows.length });
		for (const row of rows.sort()) line("tables/verdicts.jsonl", row);
		dashboard.handle.stop();
	},

	async broker() {
		layTree(file => file.startsWith("--work--mixed--"));
		layState();
		await sync("first");
		await refreshRollups();
		written.delete("sync.jsonl");
		const to = "answers/broker.jsonl";
		const scripts = JSON.parse(stateFile("broker.json"));
		let script: Record<string, { status: number; body: unknown }> = {};
		let asked: unknown[] = [];
		const broker = Bun.serve({
			port: 0,
			hostname: "127.0.0.1",
			fetch(req) {
				const url = new URL(req.url);
				const { accept, authorization, "x-omp-version": version } = Object.fromEntries(req.headers);
				asked.push({ method: req.method, target: url.pathname + url.search, headers: { accept, authorization, "x-omp-version": version } });
				const answer = script[url.pathname] ?? { status: 404, body: {} };
				return Response.json(answer.body, { status: answer.status });
			},
		});
		const dashboard = await Dashboard.open(to);
		let clock = NOW;
		for (const [name, answers] of Object.entries(scripts)) {
			script = answers as typeof script;
			asked = [];
			// Usage is kept for a minute.
			setClock((clock += 61_000));
			process.env.OMP_AUTH_BROKER_URL = `http://127.0.0.1:${broker.port}/`;
			process.env.OMP_AUTH_BROKER_TOKEN = "made-up";
			line(to, { broker: name });
			await dashboard.get("/api/stats/provider-windows", { range: "7d", provider: "anthropic" });
			// Kept: the broker is not asked again.
			await dashboard.get("/api/stats/provider-windows", { range: "7d" });
			line(to, { asked: asked.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)) });
		}
		// An address without a token.
		setClock((clock += 61_000));
		delete process.env.OMP_AUTH_BROKER_TOKEN;
		line(to, { broker: "no-token" });
		await dashboard.get("/api/stats/provider-windows", { range: "7d", provider: "anthropic" });
		dashboard.handle.stop();
		await broker.stop(true);
	},

	/** Nothing there: no sessions, no database. */
	async empty() {
		const to = "answers/empty.jsonl";
		await summary("summary-empty.txt");
		const dashboard = await Dashboard.open(to);
		for (const route of ["", "/overview", "/model-dashboard", "/costs", "/models", "/folders", "/timeseries", "/tools", "/providers", "/provider-windows", "/recent", "/errors", "/frustration", "/gain", "/spotlight"]) {
			await dashboard.get(`/api/stats${route}`, { range: "7d" });
		}
		for (const route of ["/api/stats", "/api/stats/spotlight"]) await dashboard.get(route, { range: "all" });
		for (const route of ["/api/sessions", "/api/request/1", "/api/status"]) await dashboard.get(route);
		await sync("empty");
		written.set("sync-empty.jsonl", written.get("sync.jsonl")!);
		written.delete("sync.jsonl");
		tables("tables/empty.jsonl", await initDb(), () => true);
		dashboard.handle.stop();
	},

	/** Days and hours are local; `TZ` is set from outside. */
	async zone() {
		const zone = process.env.TZ!;
		layTree(file => !file.startsWith("--repo--"));
		layState();
		await sync("first");
		await refreshRollups();
		written.delete("sync.jsonl");
		const dashboard = await Dashboard.open(`answers/zone-${zone.replace("/", "-").toLowerCase()}.jsonl`);
		for (const range of ["24h", "7d", "90d"]) {
			for (const route of ["/timeseries", "/costs", "/providers", "/tools", "/gain"]) await dashboard.get(`/api/stats${route}`, { range });
		}
		dashboard.handle.stop();
	},

	async hosts() {
		process.env.OMP_STATS_ALLOWED_HOSTS = " Stats.Example.com ,*.trycloudflare.com,,*.,Dot.Example.,*x.example";
		const to = "answers/hosts.jsonl";
		const dashboard = await Dashboard.open(to);
		for (const host of [
			"127.0.0.1", "10.1.2.3", "[::1]", "[fe80::1]", "localhost", "LOCALHOST", "localhost.", "mybox", "mybox.tail1234.ts.net", "evil-ts.net", "ts.net", "mybox.lan", "mybox.local", "a.internal", "nas.home", "nas.home.arpa", "pc.corp",
			"x.localdomain", "app.localhost", "evil.example", "localhost.evil.example", "127.0.0.1.evil.example", "1.2.3", "0x7f.1", "stats.example.com", "STATS.example.com", "stats.example.com.", "stats.example.com..", "sub.stats.example.com",
			"trycloudflare.com", "a.trycloudflare.com", "a.b.trycloudflare.com", "dot.example", "x.example", "yx.example", "xn--mnchen-3ya.example",
		]) {
			await dashboard.ask({ path: "/", method: "OPTIONS", headers: { host: `${host}:<PORT>` } });
		}
		// Refused before anything else, whatever the path.
		await dashboard.ask({ path: "/api/status", headers: { host: "evil.example" } });
		await dashboard.ask({ path: "/", headers: { host: "evil.example" } });
		await dashboard.ask({ path: "/api/events", headers: { host: "evil.example" } });
		await dashboard.ask({ path: "/api/sync", method: "POST", headers: { host: "evil.example" }, body: "" });
		await dashboard.ask({ path: "/api/status", headers: { host: "mybox", origin: "http://evil.example" } });
		dashboard.handle.stop();
	},

	async legacy() {
		layTree(file => BASE_FILES.test(file));
		const start = () => {
			closeDb();
			for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(STATS_DB + suffix, { force: true });
		};
		await sync("base");
		await refreshRollups();
		written.delete("sync.jsonl");
		const fresh = new Map(schemaOf(await initDb()).map(row => [row.name, row.sql]));
		const base = dumpSql(await initDb());
		line("legacy/base.sql", base);
		const place = (sql: string) => {
			if (!sql) return;
			// Cursors know their file by inode and birth time.
			const real = sql
				.split("\n")
				.map(row => {
					const file = /^INSERT INTO "file_offsets" VALUES \('([^']+)'/.exec(row)?.[1];
					if (!file || !row.includes("<INO>")) return row;
					const { ino, birthtimeMs } = fs.statSync(file.replace("<ROOT>", ROOT));
					return row.replace("<INO>", String(ino)).replace("<BIRTH>", String(birthtimeMs));
				})
				.join("\n");
			const db = new Database(STATS_DB, { create: true });
			db.exec(`BEGIN;\n${real.replaceAll("<ROOT>", ROOT)}\nCOMMIT;`);
			db.close();
		};
		const compare = (file: string, when: string, before: Map<string, string>): Map<string, string> => {
			const db = new Database(STATS_DB);
			const after = new Map(TABLES(db).map(table => [table, JSON.stringify(rowsOf(db, table))]));
			const changed = [...after.keys()].filter(table => before.get(table) !== after.get(table));
			line(file, { when, changed, gone: [...before.keys()].filter(table => !after.has(table)) });
			tables(file, db, table => changed.includes(table));
			db.close();
			return after;
		};
		for (const [name, sql] of [...Object.entries(WHOLE), ...Object.entries(AGED).map(([name, sql]) => [name, sql, true] as const)]) {
			const aged = name in AGED;
			start();
			line(`legacy/${name}.sql`, sql.trimEnd());
			if (aged) place(base);
			place(sql);
			const file = `legacy/${name}.jsonl`;
			const read = () => {
				const db = new Database(STATS_DB);
				const rows = new Map(TABLES(db).map(table => [table, JSON.stringify(rowsOf(db, table))]));
				db.close();
				return rows;
			};
			const before = read();
			const db: Database = await initDb();
			const opened = compare(file, "opened", before);
			// Columns that were added stand at the end of their table, so its SQL is not that of a new database.
			for (const row of schemaOf(db)) if (fresh.get(row.name) !== row.sql) line(file, row);
			const missing = [...fresh.keys()].filter(name => !schemaOf(db).some(row => row.name === name));
			if (missing.length) line(file, { missing });
			const result = await syncAllSessions({ workers: 1 });
			line(file, { result });
			compare(file, "synced", opened);
			await refreshRollups();
			const { getOverviewStats } = await stats("aggregator");
			line(file, { overview: await getOverviewStats("all") });
		}
		closeDb();
	},
};

/** A database as SQL text. Rows come before indexes and triggers. */
function dumpSql(db: Database): string {
	const out: string[] = [];
	const schema = db.query<{ type: string; name: string; sql: string }, []>("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all();
	for (const row of schema) if (row.type === "table") out.push(`${row.sql};`);
	for (const table of TABLES(db)) {
		const columns = db.query<{ name: string }, []>(`PRAGMA table_info("${table}")`).all().map(column => column.name);
		const rowid = !/WITHOUT ROWID/i.test(schema.find(row => row.name === table)?.sql ?? "");
		const rows = db.query<{ row: string }, []>(`SELECT ${columns.map(column => `quote("${column}")`).join(" || ', ' || ")} AS row FROM "${table}"${rowid ? " ORDER BY rowid" : ""}`).all();
		if (table === "sqlite_sequence") out.push("DELETE FROM sqlite_sequence;");
		for (const { row } of rows) out.push(`INSERT INTO "${table}" VALUES (${row});`);
	}
	for (const type of ["index", "trigger"]) for (const row of schema) if (row.type === type) out.push(`${row.sql};`);
	return fixed(out.join("\n"));
}

line("versions.json", { sqlite: new Database(":memory:").query<{ v: string }, []>("SELECT sqlite_version() AS v").get()!.v, bun: Bun.version, icu: process.versions.icu, unicode: process.versions.unicode });
if (name !== "main") written.delete("versions.json");
await recordings[name]!();
closeDb();
save();
process.exit(0);
