/**
 * Makes `fixtures/usage_service.jsonl`: what upstream's `AuthStorage` does about usage reports and saved resets, step by
 * step, in made-up stories with a clock that stands still, one random number and scripted answers of the providers.
 *
 *     S=<scratch>; bun --no-install <omb>/packages/ai_google/oracle/upstream.ts <oh-my-pi checkout> $S; cd $S/upstream/packages/ai
 *     <omb>/scripts/offline TZ=UTC HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h ORACLE_SCRATCH=$S \
 *         bun --no-install <omb>/packages/ai_auth/oracle/usage_service.ts <fixture> [<stories>]
 *
 * One line per story. After each step: its result, the requests with their answers, the cache rows that changed, the
 * history that was recorded, the blocks and the refused rows.
 */
import { Database } from "bun:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

if (!process.env.ORACLE_SCRATCH || !homedir().startsWith(`${process.env.ORACLE_SCRATCH}/`)) {
	console.error("usage_service: HOME must be inside ORACLE_SCRATCH");
	process.exit(2);
}
const [fixture, stories = "60"] = process.argv.slice(2);
if (!fixture) throw new Error("usage: usage_service.ts <fixture> [<stories>]");

let now = 0;
const RealDate = Date;
globalThis.Date = class extends RealDate {
	constructor(...args: any[]) { super(...((args.length ? args : [now]) as [any])); }
	static now() { return now; }
} as any;
Math.random = () => 0.5;
crypto.randomUUID = () => "80000000-0000-4000-8000-000000000000";

const load = (file: string) => import(join(process.cwd(), "src", file));
const { AuthStorage, SqliteAuthCredentialStore } = await load("auth-storage.ts");

let state = 20261223;
const random = (n: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return Math.floor((state / 2 ** 32) * n); };
const pick = <T>(xs: readonly T[]): T => xs[random(xs.length)]!;
const some = <T>(value: () => T): T | undefined => (random(2) ? value() : undefined);

const HOUR = 3_600_000;
const seconds = (ms: number) => Math.floor((now + ms) / 1000);
const iso = (ms: number) => new RealDate(now + ms).toISOString();
const ahead = () => pick([-60_000, 30_000, HOUR, 5 * HOUR, 72 * HOUR]);
const percent = () => pick([0, 12, 42, 84, 95, 100]);

/** An answer to `url`, or an error. */
function answer(url: URL, method: string): any {
	const ok = (body: unknown, headers = {}) => ({ status: 200, headers, text: JSON.stringify(body) });
	const how = random(12);
	if (how === 0) return { error: { name: "TypeError", message: "fetch failed" } };
	if (how === 1) return { status: pick([401, 403]), headers: {}, text: '{"error":"refused"}' };
	if (how === 2) return { status: 429, headers: pick<any>([{}, { "retry-after": "600" }, { "retry-after": "0" }, { "retry-after": new RealDate(now + 900_000).toUTCString() }, { "retry-after": "soon" }]), text: "{}" };
	if (how === 3) return { status: pick([500, 503]), headers: {}, text: "unavailable" };
	if (how === 4) return { status: 200, headers: {}, text: pick(["", "null", "[]", "{", "{}"]) };
	const path = url.pathname;
	if (url.host === "opencode.ai") {
		const quota = () => ({ status: pick(["ok", "ok", "rate-limited"]), percent: percent(), resetsAt: iso(ahead()) });
		return ok({ usage: { rolling: quota(), weekly: quota(), monthly: quota() } });
	}
	if (path.endsWith("/wham/usage")) {
		const window = (length: number) => ({ used_percent: percent(), limit_window_seconds: length, reset_at: seconds(ahead()) });
		const used = random(5) === 0;
		return ok({
			plan_type: pick(["plus", "pro", "free"]), rate_limit: { allowed: !used, limit_reached: used, primary_window: window(18_000), secondary_window: window(604_800) },
			rate_limit_reset_credits: some(() => ({ available_count: pick([0, 1, 2]) })),
		});
	}
	if (path.endsWith("/rate-limit-reset-credits/consume")) return ok({ code: pick(["reset", "reset", "already_redeemed", "no_credit", "nothing_to_reset"]) });
	if (path.endsWith("/rate-limit-reset-credits")) {
		const credits = Array.from({ length: random(3) }, (_, i) => ({ id: `credit_${i}`, reset_type: "codex_rate_limits", status: pick(["available", "available", "redeemed"]), title: some(() => "One free reset"), expires_at: some(() => iso(ahead())), redeemed_at: some(() => null) }));
		return ok({ credits, available_count: credits.length });
	}
	if (path.endsWith("/v1/usage/resets/consume")) return pick([ok({ code: "reset", cleared: ["5h", "7d"] }), ok({ code: "reset", cleared: ["5h"] }), ok({ code: "already_redeemed" }), { status: 503, headers: { "retry-after": "2" }, text: '{"error":{"code":"billing_unavailable"}}' }]);
	if (path.endsWith("/v1/usage")) {
		const credits = Array.from({ length: random(3) }, (_, i) => ({ id: `sr_${i}`, grantedAt: iso(-HOUR), expiresAt: iso(48 * HOUR) }));
		return ok({
			plan: { status: "active", name: "omp pass Pro" }, windows: { rolling5h: { usedFraction: percent() / 100, resetsAt: iso(ahead()) }, weekly7d: { usedFraction: percent() / 100 } }, pollAfter: pick([60, 90, 600, undefined]),
			resets: some(() => ({ available: credits.length, redeemable: random(2) ? credits.length : 0, nextCreditId: credits[0]?.id, reason: some(() => "nothing_to_reset"), credits })),
		}, { etag: '"usage"' });
	}
	if (path.endsWith("/copilot_internal/user")) {
		const quota = { entitlement: 300, remaining: pick([0, 20, 299]), percent_remaining: 50, unlimited: false, overage_count: 0 };
		return ok({ login: "ann", copilot_plan: "individual", quota_reset_date: iso(72 * HOUR), token_based_billing: pick([true, false, undefined]), quota_snapshots: { premium_interactions: quota, chat: { ...quota, unlimited: true } } });
	}
	if (url.host === "generativelanguage.googleapis.com") return ok({ remainingPercentage: percent() });
	return { status: 404, headers: {}, text: `{"no":"${method}"}` };
}

const oauth = (provider: string, name: string, more = {}) => ({ type: "oauth", access: `access-${provider}-${name}`, refresh: `refresh-${provider}-${name}`, expires: 4_000_000_000_000, accountId: `acc-${name}`, email: `${name}@example.com`, ...more });
const key = (text: string) => ({ type: "api_key", key: text });
const ROWS: Record<string, any[]> = {
	"opencode-go": [key("test-key-1"), key("KEY_BY_NAME"), key("test-key-3")],
	"openai-codex": [oauth("codex", "ann"), oauth("codex", "bob", { orgId: "org-1", orgName: "Org One" }), oauth("codex", "cat", { accountId: "acc-team" })],
	stencil: [oauth("stencil", "ann"), oauth("stencil", "bob")],
	"google-ai-ultra": [oauth("ultra", "ann", { projectId: "p-1" }), oauth("ultra", "bob")],
	"github-copilot": [oauth("copilot", "ann"), oauth("copilot", "bob", { enterpriseUrl: "ghe.example.com" })],
	unlisted: [oauth("unlisted", "ann"), key("test-key-u")],
};
const HEADERS: Record<string, () => Record<string, string>> = {
	"openai-codex": () => ({ "x-codex-primary-used-percent": String(percent()), "x-codex-primary-window-minutes": "300", "x-codex-primary-reset-at": String(seconds(HOUR)), ...(random(2) ? { "x-codex-secondary-used-percent": String(percent()), "x-codex-secondary-window-minutes": "10080", "x-codex-secondary-reset-at": String(seconds(72 * HOUR)) } : {}) }),
	stencil: () => ({ "stencil-limit-5h-used": String(percent() / 100), "stencil-limit-5h-reset": String(seconds(HOUR)) }),
	"opencode-go": () => ({ "x-other": "1" }),
};
const ENVS = [{}, {}, { KEY_BY_NAME: "test-key-named" }, { KEY_BY_NAME: "test-key-named", OPENCODE_API_KEY: "test-key-env" }, { OPENCODE_API_KEY: "test-key-env", XAI_OAUTH_TOKEN: "test-token-env" }];
const plain = (v: unknown) => (v === undefined ? null : JSON.parse(JSON.stringify(v, (name, x) => (name === "raw" ? undefined : x))));

const lines: string[] = [];
for (let n = 0; n < Number(stories); n++) {
	now = 1_798_070_400_250 + random(1000) * 1000;
	const start = now;
	const vars = pick(ENVS) as Record<string, string>;
	Object.assign(process.env, vars);
	const names = Object.keys(ROWS).filter(() => random(5) < 2);
	if (!names.length) names.push(pick(Object.keys(ROWS)));
	const rows = names.map(provider => ({ provider, credentials: ROWS[provider]!.slice(0, 1 + random(ROWS[provider]!.length)) }));

	let sent: any[] = [];
	let recorded: any[] = [];
	const usageFetch = async (input: any, init: any) => {
		const [url, method] = [String(input), init?.method ?? "GET"];
		const given = answer(new URL(url), method);
		sent.push({ url, method, headers: Object.fromEntries(new Headers(init?.headers)), body: typeof init?.body === "string" ? init.body : null, answer: given });
		await new Promise(resolve => setTimeout(resolve, 1));
		if (given.error) throw Object.assign(new Error(given.error.message), { name: given.error.name });
		return new Response(given.text, { status: given.status, headers: given.headers });
	};
	const db = new Database(":memory:");
	const store = new SqliteAuthCredentialStore(db);
	const record = store.recordUsageSnapshots.bind(store);
	store.recordUsageSnapshots = (entries: any[]) => { recorded.push(...entries); record(entries); };
	// SQLite has a clock of its own.
	store.getCache = (name: string, options?: { includeExpired?: boolean }) => {
		const row = db.query("SELECT value, expires_at FROM cache WHERE key = ?").get(name) as any;
		return row && (options?.includeExpired || row.expires_at > Math.floor(now / 1000)) ? row.value : null;
	};
	store.cleanExpiredCache = () => { db.run("DELETE FROM cache WHERE expires_at <= ?", [Math.floor(now / 1000)]); };
	const close = store.close.bind(store);
	store.close = () => {};
	const open = async () => {
		const made = new AuthStorage(store, { usageFetch });
		await made.credentials.reload();
		return made;
	};
	let storage = await open();
	const ids: { provider: string; id: number; credential: any }[] = [];
	for (const { provider, credentials } of rows) {
		await storage.credentials.set(provider, credentials);
		for (const row of store.listAuthCredentials(provider)) ids.push({ provider, id: row.id, credential: row.credential });
	}
	let before = new Map<string, string>();
	const steps: any[] = [];
	const count = 8 + random(12);
	for (let i = 0; i < count; i++) {
		const target = pick(ids);
		const provider = target.provider;
		const resets = provider === "openai-codex" || provider === "stencil";
		const step: any = pick<() => any>([
			() => ({ do: "reports" }), () => ({ do: "reports" }), () => ({ do: "reports" }), () => ({ do: "reports", provider }), () => ({ do: "reports", background: true }),
			() => ({ do: "reports", provider, baseUrl: "https://proxy.example/v1/" }), () => ({ do: "invalidate", provider: some(() => provider) }), () => ({ do: "interval", ms: pick([null, 30_000, 60_000, 300_000, 600_000]) }),
			() => ({ do: "ingest", provider, headers: HEADERS[provider]?.() ?? {}, id: some(() => target.id), status: pick([200, 429]) }), () => ({ do: "ingest", provider, headers: HEADERS[provider]?.() ?? {}, id: target.id, status: 200 }),
			() => ({ do: "block", id: target.id, key: `${provider}:${target.credential.type}`, scope: pick(["", "auth", "model-limit:m1"]), until: now + pick([30_000, HOUR, 10 * HOUR]) }),
			() => ({ do: "report", provider, id: target.id }), () => ({ do: "known", provider, id: target.id, wait: false }), () => ({ do: "known", provider, id: target.id, wait: true }),
			() => ({ do: "runtime", provider, key: "test-key-runtime" }), () => ({ do: "config", provider, key: "KEY_BY_NAME" }), () => ({ do: "reopen" }),
			() => (resets ? { do: "resets", provider } : { do: "reports" }), () => (resets ? { do: "redeem", provider, id: target.id, credit: some(() => pick(["credit_0", "sr_0"])) } : { do: "reports", provider }),
			() => (resets ? { do: "redeem", provider, id: target.id } : { do: "reports" }),
		])();
		const passes = pick([0, 1_000, 30_000, 61_000, 240_000, 300_000, 660_000, 2 * HOUR, 25 * HOUR]);
		now += passes;
		if (step.do === "block") step.until = now + pick([30_000, HOUR, 10 * HOUR]);
		sent = [];
		recorded = [];
		const baseUrlResolver = step.baseUrl ? () => step.baseUrl : undefined;
		const held = ids.find(row => row.id === step.id)?.credential;
		let result: any = null;
		let error: any;
		try {
			switch (step.do) {
				case "reports": result = await storage.usage.reports({ provider: step.provider, background: step.background, baseUrlResolver }); break;
				case "invalidate": await storage.usage.invalidate(step.provider); break;
				case "interval": storage.usage.setRefreshInterval(step.ms); break;
				case "ingest": result = storage.usage.ingestHeaders(step.provider, step.headers, { credentialId: step.id, responseStatus: step.status }); break;
				case "block": storage.blocks.upsert({ credentialId: step.id, providerKey: step.key, blockScope: step.scope, blockedUntilMs: step.until }); break;
				case "report": result = await storage.usage.report(step.provider, held); break;
				case "known": result = await storage.usage.known(step.provider, held, { waitForRefresh: step.wait }); break;
				case "runtime": storage.keys.setRuntime(step.provider, step.key); break;
				case "config": storage.keys.setConfig(step.provider, step.key); break;
				case "reopen": storage.close(); storage = await open(); break;
				case "resets": result = await storage.resets.list({ provider: step.provider }); break;
				case "redeem": result = await storage.resets.redeem({ target: { provider: step.provider, credentialId: step.id, creditId: step.credit } }); break;
			}
		} catch (e: any) {
			error = { name: String(e?.name), message: String(e?.message) };
		}
		// A question in the background ends before the next step.
		await new Promise(resolve => setTimeout(resolve, step.do === "known" ? 25 : 0));
		const after = new Map<string, string>();
		for (const row of db.query("SELECT key, value, expires_at FROM cache WHERE key LIKE 'usage_cache:%'").all() as any[]) after.set(row.key, JSON.stringify([row.value, row.expires_at]));
		const cache: any = {};
		for (const [name, text] of after) if (before.get(name) !== text) cache[name] = JSON.parse(text);
		for (const name of before.keys()) if (!after.has(name)) cache[name] = null;
		before = after;
		steps.push({
			...step, now, result: plain(result), error, sent, cache, recorded: plain(recorded),
			blocks: storage.blocks.list(ids.map(row => row.id)).map((b: any) => `${b.credentialId} ${b.providerKey} ${b.blockScope} ${b.blockedUntilMs}`).sort(),
			refused: ids.map(row => storage.usage.authRejection(row.provider, row.id) ?? 0),
		});
	}
	storage.close();
	close();
	for (const name of Object.keys(vars)) delete process.env[name];
	lines.push(JSON.stringify({ start, vars, rows, steps }));
}
await Bun.write(fixture, `${lines.join("\n")}\n`);
console.log(`${lines.length} stories, ${lines.reduce((sum, line) => sum + JSON.parse(line).steps.length, 0)} steps`);
process.exit(0);
