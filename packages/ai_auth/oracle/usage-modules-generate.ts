/**
 * Makes `fixtures/usage_modules.jsonl`: calls of upstream's usage modules with what they sent and gave back.
 * The calls are those of upstream's tests, and copies of them with damaged answers. The clock stands still
 * and nothing leaves the machine.
 *
 *     bun <omb>/packages/ai_google/oracle/upstream.ts <oh-my-pi checkout> <scratch>
 *     cd <scratch>/upstream/packages/ai
 *     E="<omb>/scripts/offline TZ=UTC HOME=<scratch>/home XDG_CONFIG_HOME=<scratch>/home/c XDG_DATA_HOME=<scratch>/home/d XDG_STATE_HOME=<scratch>/home/s XDG_CACHE_HOME=<scratch>/home/h ORACLE_SCRATCH=<scratch>"
 *     $E RECORD=<recorded> bun test --preload <omb>/packages/ai_auth/oracle/usage-modules-preload.ts test/*usage*.test.ts test/openai-codex-reset.test.ts test/stencil-reset.test.ts test/claude-*.test.ts test/zai-*.test.ts test/fireworks-nexus.test.ts test/auth-storage-{claude-fable-fallback,codex-selection,service-tier}.test.ts test/github-copilot-billing-mode.test.ts
 *     $E bun <omb>/packages/ai_auth/oracle/usage-modules-generate.ts <recorded> <fixture> [<damaged copies per provider> [<reports per strategy>]]
 */
import { homedir } from "node:os";
import { join } from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

if (!process.env.ORACLE_SCRATCH || !homedir().startsWith(process.env.ORACLE_SCRATCH)) {
	console.error("Refusing to run: HOME must be inside ORACLE_SCRATCH.");
	process.exit(2);
}
const [recorded, fixture, most = "70", mostReports = "45"] = process.argv.slice(2);
const load = (file: string) => import(join(process.cwd(), "src", file));

let now = 0;
const RealDate = Date;
globalThis.Date = class extends RealDate {
	constructor(...args: any[]) { super(...((args.length ? args : [now]) as [any])); }
	static now() { return now; }
} as any;

let state = 20261223;
const random = (n: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return Math.floor((state / 2 ** 32) * n); };
const pick = <T>(xs: readonly T[]): T => xs[random(xs.length)]!;
const plain = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const lines: string[] = [];
const seen = new Set<string>();
const add = (line: any) => { const text = JSON.stringify(line); if (!seen.has(text)) { seen.add(text); lines.push(text); return true; } return false; };

let skipped = 0;
const registry = await load("usage/registry.ts");
const usage = await load("usage.ts");
const codexReset = await load("usage/openai-codex-reset.ts");
const stencilReset = await load("usage/stencil-reset.ts");
const claude = await load("usage/claude.ts");
const claudeApi = await load("usage/claude-api.ts");
const { normalizeCodexBaseUrl } = await load("usage/openai-codex-base-url.ts");
const { githubApiBaseUrlFor } = await load("usage/github-copilot.ts");

/** What depends on this machine. */
const LOCAL = /^x-msh-(device|os)/i;
const failure = (e: any) => ({ name: String(e?.name), message: String(e?.message), status: e?.status });

function canned(answers: any[]) {
	const sent: any[] = [];
	const served: any[] = [];
	const left = [...answers];
	const fetch = async (input: any, init: any) => {
		const [url, method] = [String(input), init?.method ?? "GET"];
		const headers = Object.fromEntries([...new Headers(init?.headers)].map(([k, v]) => [k, LOCAL.test(k) ? "*" : v]));
		sent.push({ url, method, headers, body: init?.body, redirect: init?.redirect });
		let at = left.findIndex(a => a.url === url && a.method === method);
		if (at < 0) at = left.findIndex(a => new URL(a.url).pathname === new URL(url).pathname);
		const given = at < 0 ? { status: 404, statusText: "Not Found", headers: {}, text: "{}" } : left.splice(at, 1)[0];
		const kept = Object.fromEntries(Object.entries(given.headers ?? {}).filter(([k]) => k === "etag" || k === "retry-after"));
		const answer = given.error ? { url, method, error: given.error } : { url, method, status: given.status, statusText: given.statusText || undefined, headers: kept, text: given.text };
		served.push(answer);
		if (given.error) throw Object.assign(new Error(given.error.message), { name: given.error.name });
		const response = new Response([204, 304].includes(given.status) ? null : given.text, { status: given.status, statusText: given.statusText, headers: kept });
		// Bun's own `fetch` reads an empty body as `null`; a `Response` made by hand does not.
		if (given.text === "" && ![204, 304].includes(given.status)) response.json = async () => null;
		return response;
	};
	return { fetch, sent, served };
}

async function within(env: Record<string, string>, run: () => Promise<any>): Promise<any> {
	for (const name of ["KIMI_CODE_BASE_URL", "STENCIL_BASE_URL"]) delete process.env[name];
	Object.assign(process.env, env);
	try { return await run(); } finally { for (const name of Object.keys(env)) delete process.env[name]; }
}

const reports = new Map<string, any[]>();
const keep = (id: string, report: any) => { if (report) (reports.get(id) ?? reports.set(id, []).get(id)!).push(plain({ ...report, raw: undefined })); };

async function fetchLine(x: any): Promise<boolean> {
	now = x.now;
	if (x.previous) x.previous = { ...x.previous, raw: undefined };
	const p = registry.defaultUsageProvider(x.params.provider);
	if (!p) return false;
	const { fetch, sent, served } = canned(x.answers);
	const line: any = { k: "fetch", now, env: Object.keys(x.env).length ? x.env : undefined, params: x.params, previous: x.previous, supports: p.supports(x.params) };
	await within(x.env, async () => {
		try {
			const report = plain(await p.fetchUsage(x.params, { fetch, previousReport: x.previous, onRateLimit: (after: string | null) => { line.limited = { after }; } }));
			keep(x.params.provider === "kimi-code-global" ? "kimi-code" : x.params.provider, report);
			if (report?.raw !== undefined) {
				const raw = JSON.stringify(report.raw);
				const at = served.findIndex(a => { try { return JSON.stringify(JSON.parse(a.text)) === raw; } catch { return false; } });
				if (at >= 0) report.raw = { $answer: at };
			}
			line.report = report ?? null;
		} catch (e) {
			line.error = failure(e);
		}
	});
	// Upstream copies the plan, the user and the model of GitHub's answers into a scope unread. omb's scopes
	// hold text only and leave anything else out.
	if (line.report?.limits.some((l: any) => ["accountId", "tier", "modelId"].some(name => name in l.scope && typeof l.scope[name] !== "string"))) return void skipped++ as any;
	return add({ ...line, answers: served, sent });
}

async function resetLine(x: any): Promise<void> {
	now = x.now;
	const { fetch, sent, served } = canned(x.answers);
	if (x.fn.startsWith("consume")) x.auth.redeemRequestId ??= "00000000-0000-4000-8000-000000000000";
	const line: any = { k: "reset", now, env: Object.keys(x.env).length ? x.env : undefined, fn: x.fn, auth: x.auth };
	await within(x.env, async () => {
		try {
			const result = plain(await (codexReset[x.fn] ?? stencilReset[x.fn])({ ...x.auth, fetch, onRateLimited: (ms?: number) => { line.limited = { ms: ms ?? null }; } }));
			if (result?.report) delete result.report.raw;
			line.result = result ?? null;
		} catch (e) {
			line.error = failure(e);
		}
	});
	add({ ...line, answers: served, sent });
}

/** Every place in a JSON value. */
function places(v: any, path: (string | number)[] = [], out: (string | number)[][] = []): (string | number)[][] {
	if (path.length) out.push(path);
	if (v && typeof v === "object") for (const key of Array.isArray(v) ? v.keys() : Object.keys(v)) places(v[key], [...path, key], out);
	return out;
}

function damagedValue(v: any): unknown {
	if (typeof v === "number") return pick([null, String(v), "seven", -1, 0, v * 1000, v / 3, 100, true, "", " 12 ", {}]);
	if (typeof v === "string") return pick([null, "", " ", 7, "x", false, [], `${v} `, v.toUpperCase(), "2026-13-45", "2026-12-24", "17"]);
	if (typeof v === "boolean") return pick([null, !v, "true", 1]);
	return pick([null, [], {}, "x", 7, [null], [{}]]);
}

function damaged(answer: any): any {
	if (answer.text === undefined) return answer;
	const how = random(16);
	if (how === 0) return { url: answer.url, method: answer.method, error: { name: "TypeError", message: "fetch failed" } };
	if (how <= 4) return { ...answer, status: pick([401, 403, 429, 404, 500, 503]), statusText: pick(["", "Unauthorized", "Too Bad"]), headers: pick([{}, { "retry-after": "30" }, { "retry-after": "soon" }]) };
	if (how === 5) return { ...answer, text: answer.text.slice(0, random(answer.text.length)) };
	if (how === 6) return { ...answer, text: pick(["", "null", "[]", "{}", "7", '"x"', "true", "<html>"]) };
	let body: any;
	try { body = JSON.parse(answer.text); } catch { return answer; }
	for (let n = 1 + random(3); n > 0; n--) {
		const all = places(body);
		if (!all.length) break;
		const path = pick(all);
		const last = path.at(-1)!;
		const holder = path.slice(0, -1).reduce((v, key) => v[key], body);
		if (random(3) === 0) { if (Array.isArray(holder)) holder.splice(last as number, 1); else delete holder[last]; } else holder[last] = damagedValue(holder[last]);
	}
	return { ...answer, text: JSON.stringify(body) };
}

const input: any[] = (await Bun.file(recorded!).text()).split("\n").filter(Boolean).map(text => JSON.parse(text));
const MINE = ["openai-codex", "stencil", "cursor", "github-copilot", "kimi-code", "kimi-code-global", "zai", "minimax-code", "muse-code"];
const fetches = input.filter(x => x.k === "fetch" && MINE.includes(x.params.provider));
const token = (claims: unknown) => `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
const oauth = (credential: any) => ({ type: "oauth", ...credential });
const key = (credential: any) => ({ type: "api_key", ...credential });
const odd: Record<string, any[]> = {
	"openai-codex": [
		oauth({ accessToken: token({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-jwt" }, "https://api.openai.com/profile": { email: " Ann@Example.com " } }) }),
		oauth({ accessToken: "tok", expiresAt: 1 }), oauth({ accessToken: "" }), key({ apiKey: "test-key" }), oauth({ accessToken: "a.!!.c", accountId: "" }),
	],
	stencil: [oauth({}), key({ apiKey: "test-key" }), oauth({ accessToken: "test-token", accountId: "", email: "" })],
	cursor: [oauth({ accessToken: token({ sub: "github|1245" }), email: " ann@example.com ", projectId: "p1" }), key({ apiKey: "test-key", apiEndpoint: "https://cursor.example/api//" }), oauth({ accessToken: token({ sub: " " }) }), key({})],
	"github-copilot": [
		oauth({ refreshToken: "test-refresh", accessToken: "test-access" }), oauth({ accessToken: "test-access", accountId: "ann", enterpriseUrl: "ghe.example.com" }), oauth({ refreshToken: "", accessToken: "test-access" }),
		key({ apiKey: "test-key" }), key({ apiKey: "test-key", metadata: { username: " ann b " } }), key({ apiKey: "test-key", accountId: "ann", enterpriseUrl: "https://ghe.example.com/" }), key({ apiKey: "" }),
	],
	"kimi-code": [key({ apiKey: "test-key" }), oauth({ accessToken: "test-token", expiresAt: 5, accountId: "u" })],
	zai: [key({ apiKey: "test-key" }), oauth({ accessToken: "test-token", accountId: "u", email: "ann@example.com" }), oauth({})],
	"minimax-code": [key({ apiKey: "test-key", accountId: "u" }), oauth({ accessToken: "test-token", apiKey: "test-key" }), key({})],
	"muse-code": [
		oauth({ accessToken: '{"oauthAccessToken":"test-token","apiKey":"test-key"}', accountId: "u", email: "ann@example.com" }), oauth({ accessToken: '{"oauthAccessToken":" ","apiKey":"k"}' }),
		oauth({ accessToken: "not json" }), oauth({}), key({ apiKey: "test-key" }),
	],
};
const bases = [undefined, "", " ", "not a url", "https://proxy.example/v1", "https://proxy.example/anthropic/v1/", "https://chatgpt.com/backend-api/codex/responses", "https://api.example.com:8443/x//", "https://CHAT.openai.com/", "https://api.individual.githubcopilot.com"];

for (const x of fetches) await fetchLine(structuredClone(x));
for (const id of MINE) {
	const own = fetches.filter(x => x.params.provider === id && x.answers.length);
	if (!own.length) { console.error(`no calls of ${id}`); continue; }
	for (const credential of odd[id] ?? []) await fetchLine({ ...structuredClone(own[0]), params: { provider: id, credential } });
	for (const baseUrl of bases) await fetchLine({ ...structuredClone(pick(own)), params: { ...own[0].params, baseUrl } });
	for (let n = 0; n < Number(most); ) {
		const x = structuredClone(pick(own));
		if (random(4) === 0) x.params.credential = structuredClone(pick(odd[id] ?? [x.params.credential]));
		const at = random(x.answers.length);
		x.answers[at] = damaged(x.answers[at]);
		if (x.previous === undefined && random(4) === 0) x.previous = pick(own.map(y => y.previous).filter(Boolean).concat([undefined]));
		await fetchLine(x);
		n++;
	}
}

const resets = input.filter(x => x.k === "reset" && x.answers.length);
for (const x of resets) await resetLine(structuredClone(x));
for (const fn of new Set(resets.map(x => x.fn))) {
	const own = resets.filter(x => x.fn === fn);
	for (let n = 0; n < Number(most) / 2; n++) {
		const x = structuredClone(pick(own));
		x.answers[0] = damaged(x.answers[0]);
		await resetLine(x);
	}
}

const cursor = await load("usage/cursor.ts");
const parseLine = (x: any) => {
	now = x.now;
	const report = plain(cursor[x.fn](x.payload, now, x.weekly));
	keep("cursor", report);
	add({ k: "parse", fn: x.fn, now, payload: x.payload, weekly: x.weekly, report: report ? { ...report, raw: undefined } : null });
};
const parses = input.filter(x => x.k === "parse");
for (const x of parses) parseLine(x);
for (let n = 0; n < Number(most) * 2; n++) {
	const x = structuredClone(pick(parses));
	const { text } = damaged({ text: JSON.stringify(x.payload) });
	try { if (text) parseLine({ ...x, payload: JSON.parse(text) }); } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
}

const headerLine = (provider: string, headers: any, at: number, status?: number) => {
	now = at;
	const report = registry.defaultUsageProvider(provider).parseRateLimitHeaders(headers, at, { responseStatus: status });
	keep(provider, report);
	add({ k: "headers", provider, headers, now, status, report: plain(report) });
};
const HEADERS: Record<string, string[]> = {
	"openai-codex": ["primary", "secondary"].flatMap(w => ["used-percent", "window-minutes", "reset-at"].map(k => `x-codex-${w}-${k}`)),
	anthropic: ["5h", "7d", "7d_oi"].flatMap(w => ["utilization", "reset"].map(k => `anthropic-ratelimit-unified-${w}-${k}`)),
	stencil: ["5h", "7d"].flatMap(w => ["used", "reset"].map(k => `stencil-limit-${w}-${k}`)),
};
for (const x of input) if (x.k === "headers") headerLine(x.provider, x.headers, x.now, x.status);
for (const [provider, names] of Object.entries(HEADERS)) {
	for (let n = 0; n < 40; n++) {
		const headers = Object.fromEntries(names.filter(() => random(5) > 0).map(name => [name, /reset/.test(name) ? pick(["1900000000", "1900000000000", "0", "-5", "soon", ""]) : /minutes/.test(name) ? pick(["300", "10080", "7", "", "1440", "20160"]) : pick(["0", "0.25", "0.95", "1", "42", "100", "130", "-1", " ", "x", "0x10", "1e2", "Infinity"])]));
		headerLine(provider, headers, 1_899_000_000_000, pick([undefined, 200, 429, 299]));
	}
}

const MODELS: Record<string, string[]> = {
	"openai-codex": ["gpt-5.3-codex", "gpt-5.3-codex-spark", "gpt-5.6-terra", "gpt-5.6-sol", "gpt-5.6-luna-pro", "nope"], cursor: ["composer-2.5", "claude-opus-5", "auto", "grok-4.5", "gpt-5.6-sol"],
	anthropic: ["claude-opus-5", "claude-sonnet-5", "claude-fable-5", "claude-mythos-5", "claude-haiku-4-5"], devin: ["swe-1-7", "swe-2-medium", "claude-opus-5", "swe-2-1-low"],
};
const PLANS = ["pro", "plus", "free", "go", "team", "ChatGPT-Pro", "chatgpt_plus", "pro lite", "prolite", "promax", " Enterprise ", "k12", "education", "self_serve_business_usage_based"];

function changedReport(report: any): any {
	const r = structuredClone(report);
	if (r.metadata) {
		if (random(3) === 0 && "planType" in r.metadata) r.metadata.planType = pick(PLANS);
		for (const flag of ["sweFree", "fastMode", "spendOnly", "monthlyQuotaAdvisory"]) if (random(6) === 0) r.metadata[flag] = pick([true, false]);
		if (random(6) === 0) r.metadata.inactiveSharedGates = pick([["5h"], ["7d"], ["5h", "7d"], []]);
	}
	if (random(4) === 0 && r.limits.length) r.limits.splice(random(r.limits.length), 1);
	for (const l of r.limits) {
		const how = random(12);
		if (how === 0) delete l.status;
		else if (how === 1) l.status = pick(["ok", "warning", "exhausted", "unknown"]);
		else if (how === 2) delete l.window;
		else if (how === 3 && l.window) l.window.resetsAt = now + pick([-1000, 0, 3_600_000, 86_400_000 * 5]);
		else if (how === 4 && l.window) delete l.window.resetsAt;
		else if (how === 5) l.amount = { unit: l.amount.unit, ...pick<any>([{}, { used: 5, limit: 10 }, { used: 50 }, { remainingFraction: 0.25 }, { usedFraction: 1.5 }, { used: 3, limit: 0 }]) };
		else if (how === 6 && l.amount.usedFraction !== undefined) l.amount.usedFraction = pick([0, 0.2, 0.99, 1]);
		else if (how === 7 && l.window) l.window.durationMs = pick([18_000_000, 18_050_000, 604_800_000, 0]);
		else if (how === 8) delete l.scope.windowId;
	}
	return r;
}

function strategyLine(id: string, report: any, context: any, at: number): void {
	now = at;
	const s = registry.defaultRankingStrategy(id);
	const limit = (l: any) => { if (l === undefined) return null; const i = report.limits.indexOf(l); return i >= 0 ? i : plain(l); };
	const all = (ls: any[]) => ls.map(limit);
	const { primary, secondary } = s.findWindowLimits(report, context);
	const gate = (g: any) => (g ? { of: g(report) ?? null, without: g(null) ?? null } : null);
	const out = {
		windows: [limit(primary), limit(secondary)], scope: all(s.scopeLimits?.(report, context) ?? report.limits),
		reserve: all(s.scopeLimitsForReserve?.(report, context) ?? s.scopeLimits?.(report, context) ?? report.limits), blockScope: s.blockScope?.(context) ?? null,
		blockScopes: s.blockScopes?.(context) ?? [s.blockScope?.(context)].filter(x => x !== undefined), usageLimitScope: s.usageLimitBlockScope?.(report, context ?? {}) ?? null,
		heals: s.healableBlockScopes !== undefined, healable: (s.healableBlockScopes?.(report) ?? []).map((h: any) => ({ scope: h.blockScope, limits: all(h.limits), healthy: h.healthy ?? null, match: h.resetMatchRequired === true })),
		plan: gate(s.planGate?.(context ?? {})), tier: gate(s.tierGate?.(context ?? {})),
		boosts: [s.hasPriorityBoost?.(primary, false, context, report) ?? false, s.hasPriorityBoost?.(undefined, true, context, report) ?? false, s.hasPriorityBoost?.(primary, false, context, null) ?? false],
		used: report.limits.map((l: any) => usage.resolveUsedFraction(l) ?? null), subscription: usage.usageSubscriptionPlan(report) ?? null,
		covers: id === "anthropic" ? claude.claudeReportCoversSharedGates(report) : undefined,
	};
	add({ k: "strategy", provider: id, now, context, report, out });
}

for (const x of input) if (x.k === "report") (reports.get(x.provider) ?? reports.set(x.provider, []).get(x.provider)!).push(x.report);
// Upstream's tests of this one look at no ranking.
const nexus = (id: string, usedFraction: number) => ({ id: `fireworks-nexus:${id}`, label: id, scope: { provider: "fireworks-nexus" }, window: { id, label: id }, amount: { usedFraction, unit: "percent" } });
keep("fireworks-nexus", { provider: "fireworks-nexus", fetchedAt: 1_899_000_000_000, limits: [nexus("5h", 0.5), nexus("monthly", 1), nexus("weekly", 0)], metadata: {} });
const contexts = new Map<string, any[]>();
for (const x of input) if (x.k === "report") (contexts.get(x.provider) ?? contexts.set(x.provider, []).get(x.provider)!).push(x.context);
for (const id of ["alibaba-token-plan", "openai-codex", "anthropic", "cursor", "google-ai-ultra", "kimi-code", "zai", "opencode-go", "xai-oauth", "commandcode", "kiro", "devin", "fireworks-nexus"]) {
	const texts = [...new Set((reports.get(id) ?? []).filter(r => Array.isArray(r.limits)).map(r => JSON.stringify(r)))];
	if (!texts.length) { console.error(`no reports of ${id}`); continue; }
	const own: any[] = [undefined, {}, ...(contexts.get(id) ?? []), ...(MODELS[id] ?? ["some-model"]).flatMap(modelId => [{ modelId }, { modelId, serviceTier: "priority" }])];
	for (let n = 0; n < Number(mostReports); n++) {
		const base = JSON.parse(n < texts.length && n < Number(mostReports) / 2 ? texts[Math.floor((n * texts.length) / Math.min(texts.length, Number(mostReports) / 2))]! : pick(texts));
		const at = base.fetchedAt ?? 1_899_000_000_000;
		now = at;
		strategyLine(id, n < Number(mostReports) / 2 ? base : changedReport(base), pick(own), at);
	}
	add({ k: "constants", provider: id, sticky: registry.defaultRankingStrategy(id).stickyWarmMs ?? null, defaults: registry.defaultRankingStrategy(id).windowDefaults, global: registry.defaultRankingStrategy(id).healsGlobalBlocks === true });
}

now = Date.parse("2026-12-24T00:00:00Z");
for (let n = 0; n < 40; n++) {
	const credits = Array.from({ length: random(6) }, (_, i) => plain({
		id: `c${i}`, status: pick([undefined, "available", "redeemed", "expired"]), expiresAt: pick([undefined, "2026-12-23T00:00:00Z", "2026-12-25T00:00:00Z", "2027-01-01T00:00:00Z", "soon", ""]),
		remainingCount: pick([undefined, 0, 1, 2]), clears: pick([undefined, [], ["a", "b"], ["b", "a", "b"], ["a"]]),
	}));
	add({ k: "credits", now, credits, spendable: credits.map((c: any) => usage.isSpendableResetCredit(c, now)), groups: usage.groupResetCreditsByClears(credits, now).map((g: any[]) => g.map(c => credits.indexOf(c))), soonest: codexReset.pickSoonestExpiringCredit(credits)?.id ?? null });
}
for (const url of [...bases, "https://chatgpt.com", "http://chatgpt.com:80/a", "https://api.anthropic.com/V1/", "https://gateway.example/claude/v1", "https://gateway.example/api/oauth/", "https://gateway.example/", "api.ghe.example.com", "ghe.example.com", "http://ghe.example.com//", "ftp://x.example/v1"]) {
	add({ k: "urls", url, codex: normalizeCodexBaseUrl(url), claude: claudeApi.normalizeClaudeApiBaseUrl(url), claudePath: [claudeApi.claudeApiUrl(url, "/a"), claudeApi.claudeApiUrl(url, "b")], github: githubApiBaseUrlFor(url) });
}
await Bun.write(fixture!, `${lines.join("\n")}\n`);
const count: Record<string, number> = {};
for (const line of lines) { const x = JSON.parse(line); const name = `${x.k} ${x.provider ?? x.params?.provider ?? x.fn ?? ""}${x.error ? ` ${x.error.name}` : ""}`; count[name] = (count[name] ?? 0) + 1; }
console.error(count, `${skipped} left out for a scope that is no text`);
