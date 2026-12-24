/**
 * Records what upstream's `db.ts` and `rollup.ts` make of invented parse results.
 *
 *     scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s \
 *         XDG_CACHE_HOME=<scratch>/h OMP=<checkout> TZ=UTC bun packages/stats/oracle/db.ts <out> <zone> <seed> [<seeds> [<size>]]
 *     ... bun packages/stats/oracle/db.ts --bench <out>
 *
 * `<scratch>` is a directory of its own under the temporary directory. Upstream finds its files through the home
 * directory, and `os.homedir()` keeps the value from the start of the process, so it must be set from outside. The
 * script ends before it loads any of upstream's code when the home is another one.
 *
 * Writes `<out>/<seed>.txt` for each seed. A line is a step to take, `> ` and JSON, or what one of the queries of the
 * step before must answer, its name, a tab and JSON. The first line has the time zone and the time. With `--bench`,
 * writes about 100,000 requests to `<out>` and prints how long upstream took to store them.
 */
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { prepareUpstream } from "./upstream";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

if (Bun.version !== "1.5.0") throw new Error(`Bun is ${Bun.version}, not 1.5.0`);

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 25, 17, 23, 45, 678);

class Random {
	constructor(private state: number) {}
	next(): number {
		this.state = (this.state + 0x6d2b79f5) | 0;
		let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	}
	below(n: number): number { return Math.floor(this.next() * n); }
	chance(p: number): boolean { return this.next() < p; }
	pick<T>(items: readonly T[]): T { return items[this.below(items.length)]; }
}

type Row = Record<string, any>;
/** Rows of one transcript entry, by table. `sessionFile`, `folder` and `agentType` are added with the transcript. */
type Entry = Record<string, Row[]>;
interface Session { file: string; folder: string; agentType: string; entries: Entry[]; sent: number }

const TABLES = ["stats", "userStats", "userLinks", "toolCalls", "toolResults", "toolApprovals", "snapcompactCompactions"];
const SPOTLIGHT = ["sessions", "titles", "shapes", "calls", "callResults", "requests", "needs"];
const PURPOSES = ["title", "title-drift", "judge", "judge_batch", "discarded-turn", "discarded-turn:late", "cache-warm:override", "made-up", ":odd", "find", "auto-graph"];
const APIS = ["openai-responses", "anthropic-messages", "typesafe", "openrouter-decisions", "openai-completions"];
const TOOLS = ["read", "bash", "edit", "grep", "wähle", 'q"uote'];

/** Models whose prices take different ways through the code. */
async function priced(models: any): Promise<[provider: string, model: string][]> {
	const kinds = new Map<string, [string, string][]>();
	for (const provider of [...models.getBundledProviders()].sort()) {
		for (const model of models.getBundledModels(provider)) {
			const cost = model.cost;
			const free = !cost.input && !cost.output && !cost.cacheRead && !cost.cacheWrite;
			const kind = cost.timeBased ? (models.hasRecurringTariff(cost.timeBased) ? "tariff" : "dated") : cost.longContext || cost.tiers ? "long" : free ? "free" : "flat";
			const list = kinds.get(kind) ?? [];
			kinds.set(kind, list);
			list.push([provider, model.id]);
		}
	}
	const out: [string, string][] = [["custom", "nobody-sells-this"], ["xai-oauth", "nobody-sells-this"], ["xai-oauth", "grok-4.6"], ["xai-oauth", "grok-4.20-multi-agent-0309"], ["openai-codex", "gpt-5.4"], ["openai", "gpt-5.4"], ["deepseek", "deepseek-v4-pro"], ["deepseek", "deepseek-v4-flash"], ["anthropic", "claude-sonnet-4-6"], ["github-copilot", "gpt-5.4"]];
	for (const list of kinds.values()) for (let i = 0; i < 12; i++) out.push(list[Math.floor((i * list.length) / 12)]);
	return out;
}

class World {
	readonly sessions: Session[] = [];
	#ids = 0;
	#calls: string[] = [];
	constructor(readonly r: Random, readonly models: [string, string][], readonly days: number, readonly odd: boolean) {}

	id(prefix: string): string { return `${prefix}${(++this.#ids).toString(36)}`; }

	time(): number {
		const { r } = this;
		if (this.odd && r.chance(0.02)) return r.pick([0, 0, -5000, 123_456, 915_148_800_000 + r.below(HOUR), NOW + r.below(DAY)]);
		const at = NOW - Math.floor(r.next() ** 2 * this.days * DAY);
		return this.odd && r.chance(0.01) ? at + 0.25 : at;
	}

	tokens(most: number): number {
		const { r } = this;
		return r.chance(0.2) ? 0 : Math.floor(r.next() ** 3 * most);
	}

	usage(): Row {
		const { r } = this;
		const u: Row = { input: this.tokens(400_000), output: this.tokens(20_000), cacheRead: this.tokens(400_000), cacheWrite: this.tokens(60_000) };
		u.totalTokens = r.chance(0.05) ? r.pick([0, 17]) : u.input + u.output + u.cacheRead + u.cacheWrite;
		if (r.chance(0.3)) u.premiumRequests = r.pick([0, 1, 0.33, 0.1, 7.5]);
		if (r.chance(0.2)) u.aiu = { nano: r.pick([436_590_000, 0, 12.5, -1, r.below(1e9)]) };
		if (r.chance(0.25)) {
			u.orchestration = {};
			for (const key of ["input", "output", "cacheRead"]) if (r.chance(0.7)) u.orchestration[key] = this.tokens(300_000);
		}
		if (r.chance(0.25)) {
			u.cttl = {};
			if (r.chance(0.8)) u.cttl.ephemeral5m = Math.floor(u.cacheWrite * r.next());
			if (r.chance(0.8)) u.cttl.ephemeral1h = u.cacheWrite - (u.cttl.ephemeral5m ?? 0);
		}
		const how = r.next();
		if (how < 0.35) {
			const cost: Row = {};
			for (const key of ["input", "output", "cacheRead", "cacheWrite", "total"]) if (how < 0.2 || r.chance(0.6)) cost[key] = r.chance(0.2) ? 0 : r.next() * 2;
			u.cost = cost;
		} else if (how < 0.75) u.cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
		return u;
	}

	/** A turn of the conversation, or a call beside it. */
	turn(): Entry {
		const { r } = this;
		const [provider, model] = r.pick(this.models);
		const at = this.time();
		const entryId = this.id("e");
		const side = r.chance(0.15);
		const entry: Entry = {};
		entry.stats = [{
			entryId, model, provider, api: r.pick(APIS), timestamp: at,
			duration: r.chance(0.15) ? null : r.chance(0.05) ? 0 : r.chance(0.4) ? r.next() * 30_000 : r.below(30_000),
			ttft: r.chance(0.2) ? null : r.chance(0.4) ? r.next() * 3000 : r.below(3000),
			stopReason: r.pick(["stop", "stop", "toolUse", "error", "aborted"]),
			errorMessage: r.chance(0.1) ? "429 – zu viel\n\"später\"" : null,
			usage: this.usage(),
			...(side ? { purpose: r.pick(PURPOSES) } : r.chance(0.1) ? { purpose: null } : {}),
			...(r.chance(0.2) ? { serviceTier: r.pick(["priority", "ultrafast", null]) } : {}),
		}];
		const calls = side || r.chance(0.4) ? 0 : 1 + r.below(4);
		for (let i = 0; i < calls; i++) {
			const toolCallId = this.id("call_");
			this.#calls.push(toolCallId);
			const known = r.chance(0.6);
			(entry.toolCalls ??= []).push({
				entryId, toolCallId, toolName: r.pick(TOOLS), model, provider, timestamp: at, callsInTurn: calls, argsChars: r.below(900),
				...(known ? { resultChars: r.below(50_000), isError: r.chance(0.2) } : {}),
			});
			if (!known && r.chance(0.5)) (entry.toolResults ??= []).push({ toolCallId, resultChars: r.below(50_000), isError: r.chance(0.3) });
		}
		return entry;
	}

	/** The result of a call that an earlier entry may have made. */
	late(session: Session): Entry {
		const call = this.r.pick(session.entries.flatMap(e => e.toolCalls ?? [])) as Row | undefined;
		return { toolResults: [{ toolCallId: call?.toolCallId ?? "gone", resultChars: this.r.below(9000), isError: this.r.chance(0.3) }] };
	}

	user(): Entry {
		const { r } = this;
		const entryId = this.id("u");
		const linked = r.chance(0.4);
		const count = () => (r.chance(0.7) ? 0 : r.below(4));
		const prose = r.chance(0.2) ? "" : r.pick(["why is this broken", "nein, nicht so", "danke", `text ${r.below(50)}`]);
		const entry: Entry = {
			userStats: [{
				entryId, timestamp: this.time(), model: linked ? "gpt-5.4" : null, provider: linked ? "openai" : null, chars: prose.length, words: prose.split(" ").length,
				yelling: count(), profanity: count(), anguish: count(), negation: count(), repetition: count(), blame: count(), prose, proseHash: prose && Bun.hash(prose).toString(16),
			}],
		};
		if (!linked && r.chance(0.6)) entry.userLinks = [{ entryId: r.chance(0.9) ? entryId : "gone", model: "claude-sonnet-4-6", provider: "anthropic" }];
		return entry;
	}

	approval(): Entry {
		const { r } = this;
		const row: Row = { toolCallId: r.chance(0.7) && this.#calls.length ? r.pick(this.#calls) : this.id("call_"), toolName: r.pick(TOOLS) };
		if (r.chance(0.3)) row.parentToolCallId = "call_parent";
		if (r.chance(0.7)) Object.assign(row, { approvalMode: r.pick(["write", "always"]), requestedAt: this.time() });
		if (r.chance(0.3)) row.requestReason = "unmatched command";
		if (r.chance(0.6)) Object.assign(row, { approved: r.chance(0.7), resolvedAt: this.time() });
		if (r.chance(0.2)) row.resolveReason = "denied by user";
		return { toolApprovals: [row] };
	}

	compaction(): Entry {
		return { snapcompactCompactions: [{ entryId: this.id("c"), timestamp: this.time(), tokensBefore: this.r.below(300_000), tokensAfter: this.r.below(50_000) }] };
	}

	ranges(): [number, number][] {
		const out: [number, number][] = [];
		for (let at = 1 + this.r.below(5); this.r.chance(0.7); at += 2 + this.r.below(9)) out.push([at, (at += this.r.below(6))]);
		return out;
	}

	spotlight(session: Session): Entry {
		const { r } = this;
		const known = session.entries.flatMap(e => [...(e.shapes ?? []), ...(e.calls ?? [])]);
		const toolCallId = known.length && r.chance(0.5) ? r.pick(known).toolCallId : this.id("call_");
		const maybe = <T>(value: T): T | null => (r.chance(0.6) ? value : null);
		switch (r.below(7)) {
			case 0: return { sessions: [{ markedAt: this.time(), cwd: maybe("/work/a"), title: maybe("Títle") }] };
			case 1: return { titles: [{ title: `title ${r.below(9)}` }] };
			case 2: {
				const window = () => ({ path: maybe("src/a \"b\".ts"), start: 1 + r.below(9), lines: r.below(99), at: r.below(9), hidden: this.ranges(), wholeFile: r.chance(0.5) });
				const windows = Array.from({ length: 1 + r.below(3) }, window);
				return {
					shapes: [{
						toolCallId, timestamp: this.time(), tool: r.pick(TOOLS), inChars: r.below(9999), outChars: r.below(999), inTokens: r.below(2500), outTokens: r.below(250),
						plainChars: maybe(r.below(9999)), plainTokens: maybe(r.below(2500)), cappedTokens: maybe(r.below(99)), scoreFree: r.chance(0.2), steps: r.pick([[], ["read", "plain-cap"], ["bash\u2028"]]),
						hasDetails: r.chance(0.5), holdout: r.chance(0.2), gated: r.chance(0.1),
						original: maybe({ url: maybe("artifact://12"), path: maybe("a.ts"), start: 1 + r.below(9), lines: r.below(99), hidden: this.ranges(), hiddenLines: r.below(50), windows, heat: maybe("0--9"), kept: this.ranges() }),
						artifacts: maybe([3, 14].slice(r.below(3))),
						spotlight: maybe({ calls: r.below(9), failures: r.below(3), failureCauses: maybe({ timeout: 1, "rate limit": 2 }), ms: r.next() * 900, costUsd: r.next() / 100 }),
						shapeMs: maybe(r.next() * 99),
					}],
				};
			}
			case 3: return { calls: [{ toolCallId, entryId: this.id("s"), timestamp: this.time(), seq: r.below(99), toolName: r.pick(TOOLS), callsInTurn: 1 + r.below(3), target: "a.ts:1-9", edits: maybe(["a.ts", "\"b\""]), argTokens: maybe([[], ["x", "é"]][r.below(2)]) }] };
			case 4: return { callResults: [{ toolCallId, resultChars: r.below(9999), artifacts: [1, 22].slice(r.below(3)) }] };
			case 5: return { requests: [{ entryId: this.id("s"), timestamp: this.time() }] };
			default: return { needs: [{ toolCallId, file: r.pick(["/work/a.ts", "/work/b.ts"]), open: r.chance(0.5), reread: this.ranges(), edit: this.ranges() }] };
		}
	}

	grow(session: Session, count: number): void {
		const { r } = this;
		for (let i = 0; i < count; i++) {
			const kind = r.next();
			session.entries.push(kind < 0.5 ? this.turn() : kind < 0.68 ? this.user() : kind < 0.73 ? this.late(session) : kind < 0.8 ? this.approval() : kind < 0.86 ? this.compaction() : this.spotlight(session));
		}
	}

	open(entries: number): Session {
		const { r } = this;
		const parent = this.sessions.length && r.chance(0.3) ? r.pick(this.sessions) : undefined;
		const at = `/home/me/sessions/--work-${r.below(4)}--`;
		const name = `${String(this.sessions.length).padStart(4, "0")}_${this.id("x")}`;
		const agentType = r.pick(["main", "main", "subagent", "advisor"]);
		const session: Session = {
			file: agentType === "main" ? `${at}/${name}.jsonl` : `${at}/${name}/${agentType === "advisor" ? "__advisor" : "Loader"}.jsonl`,
			folder: `/work/${r.below(4)}`, agentType, entries: parent ? structuredClone(parent.entries.slice(0, r.below(parent.entries.length + 1))) : [], sent: 0,
		};
		this.grow(session, 1 + r.below(entries));
		this.sessions.push(session);
		return session;
	}

	/** Changes a transcript that was stored: entries go, move or say something else. */
	rewrite(session: Session): void {
		const { r } = this;
		if (r.chance(0.3)) session.entries = session.entries.filter(() => !r.chance(0.2));
		for (const entry of session.entries) {
			if (r.chance(0.05)) for (const rows of Object.values(entry)) for (const row of rows) if ("timestamp" in row) row.timestamp += 1 + r.below(2 * HOUR);
			if (r.chance(0.1) && entry.stats) entry.stats[0].usage = this.usage();
			if (r.chance(0.1) && entry.snapcompactCompactions) entry.snapcompactCompactions[0].tokensAfter++;
		}
	}

	/** What a parse of `session` from entry `from` on finds. */
	parsed(session: Session, from: number, flags: { rebuild?: boolean; replay?: boolean; reset?: boolean }): Row {
		const result: Row = { spotlight: {} };
		const own = { sessionFile: session.file, folder: session.folder };
		for (const table of TABLES) result[table] = [];
		for (const table of SPOTLIGHT) result.spotlight[table] = [];
		for (const entry of session.entries.slice(from)) {
			for (const table of TABLES) for (const row of entry[table] ?? []) result[table].push({ ...own, ...row, ...(table === "stats" || table === "toolCalls" ? { agentType: session.agentType } : {}) });
			for (const table of SPOTLIGHT) for (const row of entry[table] ?? []) result.spotlight[table].push({ ...own, ...row });
		}
		session.sent = session.entries.length;
		result.newOffset = session.entries.length * 100;
		result.parserState = { version: 1, offset: result.newOffset, ino: 7, birthtimeMs: NOW - DAY, size: result.newOffset, mtimeMs: NOW - this.r.below(50 * DAY) + 0.5, checkpoint: "ab12", serviceTier: null };
		if (flags.reset) result.reset = true;
		return { sessionFile: session.file, result, rebuild: flags.rebuild === true, replay: flags.replay === true };
	}

	batch(fresh: number, touched: number, entries: number): Row[] {
		const { r } = this;
		const out: Row[] = [];
		const used = new Set<Session>();
		for (let i = 0; i < fresh; i++) {
			const session = this.open(entries);
			used.add(session);
			out.push(this.parsed(session, 0, { rebuild: r.chance(0.7) }));
		}
		for (let i = 0; i < touched && this.sessions.length; i++) {
			const session = r.pick(this.sessions);
			if (used.has(session)) continue;
			used.add(session);
			const how = r.next();
			if (how < 0.35) {
				const from = session.sent;
				this.grow(session, 1 + r.below(5));
				out.push(this.parsed(session, from, {}));
			} else if (how < 0.95) {
				if (r.chance(0.7)) this.rewrite(session);
				if (r.chance(0.5)) this.grow(session, r.below(4));
				out.push(this.parsed(session, 0, how < 0.55 ? { rebuild: true } : how < 0.65 ? { reset: true } : { replay: true }));
			} else {
				const gone = this.parsed(session, 0, { rebuild: true });
				delete gone.result.parserState;
				out.push(gone);
			}
		}
		for (let i = out.length - 1; i > 0; i--) {
			const j = r.below(i + 1);
			[out[i], out[j]] = [out[j], out[i]];
		}
		return out;
	}
}

/** Every range of the dashboard, and cutoffs at the start of an hour, before 1970 and after now. */
const WINDOWS: { cutoff: number | null; bucketMs: number }[] = [
	{ cutoff: NOW - HOUR, bucketMs: 300_000 }, { cutoff: NOW - DAY, bucketMs: HOUR }, { cutoff: NOW - 2 * DAY, bucketMs: HOUR }, { cutoff: NOW - 3 * DAY, bucketMs: HOUR },
	{ cutoff: NOW - 7 * DAY, bucketMs: DAY }, { cutoff: NOW - 30 * DAY, bucketMs: DAY }, { cutoff: NOW - 90 * DAY, bucketMs: DAY }, { cutoff: null, bucketMs: DAY },
	{ cutoff: Math.floor(NOW / HOUR) * HOUR - 5 * HOUR, bucketMs: HOUR }, { cutoff: -1, bucketMs: HOUR }, { cutoff: NOW + DAY, bucketMs: 300_000 },
];

/** Ends the process unless every file of upstream's is inside the scratch home. Called before a database is opened. */
async function checkPaths(upstream: string): Promise<void> {
	const { getStatsDbPath, getAgentDbPath, getSessionsDir } = await import(path.join(upstream, "packages/utils/src/index.ts"));
	for (const file of [getStatsDbPath(), getAgentDbPath(), getSessionsDir()])
		if (!path.resolve(file).startsWith(`${os.homedir()}${path.sep}`)) throw new Error(`${file} is not in the scratch home`);
}

async function child(upstream: string, out: string, seed: number, size: number): Promise<void> {
	await checkPaths(upstream);
	const db = await import(path.join(upstream, "packages/stats/src/db.ts"));
	const rollup = await import(path.join(upstream, "packages/stats/src/rollup.ts"));
	const models = await priced(await import(path.join(upstream, "packages/catalog/src/models.ts")));
	const lines: string[] = [`> ${JSON.stringify({ zone: process.env.TZ, now: NOW })}`];
	const step = (value: unknown) => lines.push(`> ${JSON.stringify(value)}`);
	const answer = (name: string, value: unknown) => lines.push(`${name}\t${JSON.stringify(value)}`);
	let database = await db.initDb();

	const tables = () => {
		const names = database.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((row: Row) => row.name);
		for (const name of names) {
			const columns = database.query(`PRAGMA table_info(${name})`).all().map((row: Row) => row.name);
			const sql = `SELECT ${columns.map((c: string) => `substr(typeof(${c}), 1, 1)`).join(" || ")} AS "types", ${columns.join(", ")} FROM ${name}`;
			const rows = database.query(sql).values();
			step({ rows: sql, count: rows.length });
			for (const row of rows) answer("row", row);
		}
	};
	const query = (windows: typeof WINDOWS) => {
		step({ query: windows });
		answer("status", rollup.getRollupStatus());
		for (const w of windows) {
			answer("overall", rollup.getOverallStats(w.cutoff));
			answer("model", rollup.getStatsByModel(w.cutoff));
			answer("folder", rollup.getStatsByFolder(w.cutoff));
			answer("folder2", rollup.getStatsByFolder(w.cutoff, 2));
			const used = rollup.getUsageAttribution(w.cutoff);
			answer("agent", used.byAgentType);
			answer("side", used.bySideChannel);
			answer("time", rollup.getTimeSeries(w));
			answer("modelTime", rollup.getModelTimeSeries(w));
			answer("speed", rollup.getModelPerformanceSeries(w));
			answer("cost", rollup.getCostTimeSeries(w.cutoff));
			answer("provider", rollup.getStatsByProvider(w.cutoff));
			answer("hourly", rollup.getProviderHourlyBurn(w.cutoff));
			answer("providerTime", rollup.getProviderTimeSeries(w));
			answer("tool", rollup.getToolStats(w.cutoff));
			answer("toolModel", rollup.getToolStatsByModel(w.cutoff));
			answer("toolTime", rollup.getToolTimeSeries(w));
			answer("context", rollup.getContextFactSeries(database, w).map((p: Row) => [p.bucket, p.agentType, p.resultChars, p.outputTokens]));
			answer("spans", rollup.getSessionSpans(database, w.cutoff).map((s: Row) => [s.sessionFile, s.startedAt, s.endedAt, s.firstPrompt]));
			answer("errors", db.getRecentErrors(5, w.cutoff));
		}
		answer("sessions", rollup.getSessionRollups().map((s: Row) => [s.sessionFile, s.requests, s.startedAt, s.endedAt, s.totalTokens, s.costTotal, s.unpricedRequests, s.models, s.toolCalls]));
		answer("recent", db.getRecentRequests(7));
	};
	const daily = async (days: number) => {
		step({ daily: days });
		answer("daily", await db.getDailyActivity(days));
		answer("dailyRead", db.readDailyActivity(days));
	};
	const apply = (sessions: Row[]) => {
		step({ apply: sessions });
		answer("applied", db.applySessionParseResults(sessions));
		const waiting = db.prepareSessionSync();
		answer("waiting", waiting);
	};
	const refresh = async (hours: number) => {
		step({ refresh: hours });
		if (hours) answer("refreshed", rollup.refreshRollupBatch(hours));
		else await rollup.refreshRollups();
	};
	/** Changes the closed file, as an older version would have left it, and opens it. */
	const reopen = async (sql: string) => {
		step({ reopen: sql });
		if (sql) database.run(sql);
		db.closeDb();
		database = await db.initDb();
	};

	const r = new Random(seed);
	const world = new World(r, models, seed % 3 === 0 ? 3 : seed % 3 === 1 ? 40 : 130, seed % 4 !== 0);
	const some = () => (size < 2 ? [WINDOWS[seed % 4], WINDOWS[7]] : WINDOWS);
	apply(world.batch(3 * size, 0, 8));
	query(some());
	await refresh(0);
	query(some());
	tables();
	const batches = 2 + size;
	for (let i = 0; i < batches; i++) {
		apply(world.batch(r.below(2 * size), 1 + r.below(3 * size), 6));
		tables();
		query(some());
		await daily(r.pick([371, 30, 2]));
		if (r.chance(0.5)) await refresh(1 + r.below(30));
		if (r.chance(0.4)) await refresh(0);
		if (r.chance(0.4)) {
			step({ settle: true });
			db.completeSessionSync(false);
			if (r.chance(0.5)) db.markSessionBackfillsComplete();
			else lines[lines.length - 1] = `> ${JSON.stringify({ settle: false })}`;
		}
		if (r.chance(0.5)) query(some());
	}
	// More marked hours and transcripts than queries look up one by one: they answer from old sums.
	if (size > 4) {
		for (let i = 0; i < 2; i++) {
			apply(world.batch(600, 20, 3));
			query(some());
			await refresh(20);
			query(some());
			await refresh(0);
		}
	}
	for (const sql of [
		"UPDATE messages SET cost_input = 0, cost_output = 0, cost_cache_read = 0, cost_cache_write = 0, cost_total = 0, cost_no_cache_input = NULL WHERE id % 3 = 0; DELETE FROM meta WHERE key IN ('catalog_cost_backfill', 'cost_no_cache_input_v1')",
		"INSERT INTO messages (session_file, entry_id, folder, model, provider, api, timestamp, stop_reason, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, premium_requests, cost_input, cost_output, cost_cache_read, cost_cache_write, cost_total) SELECT session_file || 'x', entry_id, folder, model, provider, api, timestamp, stop_reason, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, total_tokens, 0, 0, 0, 0, 0, 0 FROM messages WHERE id % 5 = 0; DELETE FROM meta WHERE key IN ('fork_dedupe_v1', 'agent_type_v1', 'user_message_links_v2')",
		"UPDATE meta SET value = '3' WHERE key = 'rollup_version'; DELETE FROM meta WHERE key IN ('spotlight_v1', 'snapcompact_compactions_v1', 'tool_approvals_v1', 'spotlight_v5_arg_tokens')",
		"DELETE FROM meta WHERE key IN ('tool_agent_rollup_version', 'rollup_triggers_version', 'user_messages_v10', 'tool_calls_v3', 'messages_cost_unpriced_v1')",
	]) {
		await reopen(sql);
		tables();
		if (r.chance(0.5)) await refresh(0);
		query(some());
	}
	db.closeDb();
	await fs.writeFile(out, `${lines.join("\n")}\n`);
}

/** A sync of many plain transcripts: requests with tool calls and user messages, a fork in every tenth. */
async function bench(upstream: string, out: string): Promise<void> {
	await checkPaths(upstream);
	const db = await import(path.join(upstream, "packages/stats/src/db.ts"));
	const models = await priced(await import(path.join(upstream, "packages/catalog/src/models.ts")));
	const world = new World(new Random(1), models.slice(0, 20), 90, false);
	const batches: Row[][] = [];
	let requests = 0;
	while (requests < 100_000) {
		const batch: Row[] = [];
		for (let i = 0; i < 50; i++) {
			const session = world.open(1);
			if (session.entries.length > 200) session.entries.length = 20;
			for (let j = 0; j < 100; j++) session.entries.push(world.turn(), ...(j % 4 === 0 ? [world.user()] : []));
			batch.push(world.parsed(session, 0, { rebuild: true }));
			requests += batch.at(-1)!.result.stats.length;
		}
		batches.push(batch);
	}
	await fs.writeFile(out, `> ${JSON.stringify({ zone: process.env.TZ, now: NOW })}\n${batches.map(sessions => `> ${JSON.stringify({ apply: sessions })}\n`).join("")}`);
	await db.initDb();
	const started = performance.now();
	for (const batch of batches) db.applySessionParseResults(batch);
	console.log(`${db.getMessageCount()} requests in ${batches.length} batches: ${Math.round(performance.now() - started)} ms`);
	const rollup = await import(path.join(upstream, "packages/stats/src/rollup.ts"));
	const rolling = performance.now();
	while (rollup.refreshRollupBatch(32));
	console.log(`sums: ${Math.round(performance.now() - rolling)} ms`);
	db.closeDb();
}

const temporary = await fs.realpath(os.tmpdir());
if (os.homedir() !== process.env.HOME || os.homedir() === os.userInfo().homedir) throw new Error("HOME must be a scratch directory, set from outside: see the top of this file");
for (const home of [os.homedir(), ...["CONFIG", "DATA", "STATE", "CACHE"].map(kind => process.env[`XDG_${kind}_HOME`] ?? "")])
	if (!path.resolve(home).startsWith(`${temporary}${path.sep}`)) throw new Error(`"${home}" is not a scratch directory`);

const args = process.argv.slice(2);
if (args[0] === "--child") {
	const [, upstream, out, seed, size] = args;
	if (seed === "bench") await bench(upstream, out);
	else await child(upstream, out, Number(seed), Number(size));
} else {
	const benching = args[0] === "--bench";
	const [out, zone, first, count = "1", size = "4"] = benching ? [args[1], "UTC", "0"] : args;
	const scratch = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "omb-stats-db-")));
	try {
		const upstream = await prepareUpstream(scratch);
		const to = path.resolve(out);
		if (!benching) await fs.mkdir(to, { recursive: true });
		for (let seed = Number(first); seed < Number(first) + Number(count); seed++) {
			const home = path.join(scratch, `home${seed}`);
			await fs.mkdir(home);
			const run = Bun.spawn(
				[process.execPath, ...(benching ? [] : ["--preload", path.join(import.meta.dir, "clock.ts")]), import.meta.path, "--child", upstream, benching ? to : path.join(to, `${seed}.txt`), benching ? "bench" : String(seed), size],
				{
					cwd: upstream,
					env: {
						PATH: process.env.PATH ?? "", OMB_OFFLINE: process.env.OMB_OFFLINE ?? "", HOME: home, XDG_CONFIG_HOME: `${home}/c`, XDG_DATA_HOME: `${home}/d`, XDG_STATE_HOME: `${home}/s`, XDG_CACHE_HOME: `${home}/h`,
						TMPDIR: scratch, TZ: zone, OMB_NOW: String(NOW), OMB_HOME: home,
					},
					stdout: "inherit", stderr: "inherit",
				},
			);
			if ((await run.exited) !== 0) throw new Error(`seed ${seed} failed`);
			await fs.rm(home, { recursive: true });
		}
	} finally {
		await fs.rm(scratch, { recursive: true, force: true });
	}
}
