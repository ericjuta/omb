/**
 * Runs upstream's AuthStorage over made-up accounts, reports, blocks and options, and records each call
 * with `select-record.ts`. The clock stands still during a call and moves between calls.
 *
 * How to make both fixtures, with S a scratch directory and OMB this repository:
 *
 *     bun --no-install $OMB/packages/ai_google/oracle/upstream.ts <oh-my-pi checkout> $S; cd $S/upstream/packages/ai
 *     E="$OMB/scripts/offline HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h TMPDIR=$S/tmp ORACLE_SCRATCH=$S"
 *     $E ORACLE_OUT=$S/tests.jsonl bun test --preload $OMB/packages/ai_auth/oracle/select-preload.ts test/auth-storage-*.test.ts
 *     $E ORACLE_OUT=$S/generated.jsonl bun $OMB/packages/ai_auth/oracle/select-generate.ts 700
 *     $E bun $OMB/packages/ai_auth/oracle/select-pack.ts $OMB/packages/ai_auth/fixtures/select_tests.jsonl $S/tests.jsonl $S/renamed.jsonl
 *
 * `renamed.jsonl` is a recording of copies of the same tests in which another provider stands in for
 * `anthropic`, whose logins omb does not use; `select-pack.ts` has the names.
 */
import { Database } from "bun:sqlite";
import { labels, limits, upstream } from "./select-record.ts";

type Any = any;
const { AuthStorage, SqliteAuthCredentialStore } = await upstream("auth-storage");
const { OAuthError, ProviderHttpError, AbortError } = await upstream("error/index");
const { markModelScopedLimit } = await upstream("error/rate-limit");

limits.perTest = 100;
const count = Number(process.argv[2] ?? 300);
let state = Number(process.argv[3] ?? 20261223) >>> 0;
const random = (n: number): number => {
	state = (state + 0x6d2b79f5) >>> 0;
	let t = state;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
};
const pick = <T>(list: readonly T[]): T => list[random(list.length)]!;
const chance = (percent: number): boolean => random(100) < percent;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
let now = Date.parse("2026-12-23T12:00:00Z");
const recorded = Date.now;
Date.now = () => {
	// Inside a call the recorder's clock counts; it reads this one when the call begins.
	const inner = recorded();
	return Math.abs(inner - now) < 1 ? inner : now;
};

const USED = [0, 0, 0.05, 0.2, 0.3, 0.5, 0.6, 0.8, 0.84, 0.85, 0.88, 0.9, 0.95, 0.99, 1, 1, 1.1];
const RESETS = [undefined, -MIN, 2 * MIN, 10 * MIN, HOUR, 3 * HOUR, DAY, 3 * DAY, 6 * DAY];

function limit(provider: string, id: string, windowId: string, durationMs: number, scope: Any = {}): Any {
	const used = pick(USED);
	const offset = pick(RESETS);
	const status = chance(70) ? (used >= 1 ? "exhausted" : used >= 0.9 ? "warning" : "ok") : undefined;
	return {
		id, label: id, scope: { provider, windowId, shared: true, ...scope },
		window: { id: windowId, label: windowId, ...(chance(85) ? { durationMs } : {}), ...(offset === undefined ? {} : { resetsAt: now + offset }) },
		amount: { unit: "percent", used: used * 100, limit: 100, usedFraction: used, remainingFraction: 1 - used },
		...(status ? { status } : {}),
	};
}

const some = (list: Any[]): Any[] => list.filter(() => chance(88));

function reportOf(provider: string): Any {
	const base = { provider, fetchedAt: now - pick([0, 0, 0, MIN, 4 * MIN]) };
	if (provider === "openai-codex") {
		const l = (id: string, w: string, d: number, scope = {}): Any => limit(provider, `openai-codex:${id}`, w, d, scope);
		const open = (): Any => ({ allowed: chance(75), limitReached: chance(25) });
		return {
			...base,
			limits: some([l("primary", pick(["5h", "1h", "7d"]), 5 * HOUR), l("secondary", "7d", 7 * DAY), ...(chance(40) ? [l("spark:primary", "5h", 5 * HOUR, { shared: undefined, tier: "spark" }), l("spark:secondary", "7d", 7 * DAY, { shared: undefined, tier: "spark" })] : [])]),
			metadata: { ...(chance(80) ? { planType: pick(["free", "go", "plus", "pro", "team", "business", "prolite", "odd"]) } : {}), ...open(), meterStates: { chat: open(), spark: open() } },
		};
	}
	if (provider === "zai") return { ...base, limits: some([limit(provider, "zai:requests:5h", "5h", 5 * HOUR), limit(provider, "zai:credits:1w", "1w", 7 * DAY), limit(provider, "zai:features:zread:5h", "5h", 5 * HOUR)]) };
	if (provider === "opencode-go") return { ...base, limits: some([limit(provider, "rolling-5h", "5h", 5 * HOUR), limit(provider, "weekly", "7d", 7 * DAY), limit(provider, "monthly", "1mo", 30 * DAY)]) };
	if (provider === "anthropic") return { ...base, limits: some([limit(provider, "anthropic:5h", "5h", 5 * HOUR), limit(provider, "anthropic:7d", "7d", 7 * DAY), limit(provider, "anthropic:7d:fable", "7d", 7 * DAY, { shared: undefined, tier: "fable" })]) };
	if (provider === "devin") return { ...base, limits: some([limit(provider, "devin:quota:daily", "1d", DAY), limit(provider, "devin:quota:weekly", "7d", 7 * DAY)]), metadata: { sweFree: chance(50) } };
	if (provider === "cursor") return { ...base, limits: some([limit(provider, "cursor:usd:individual-plan", "monthly", 30 * DAY)]) };
	return { ...base, limits: some([limit(provider, "first", "5h", 5 * HOUR), limit(provider, "second", "7d", 7 * DAY)]) };
}

const PROVIDERS: { id: string; kinds: ("oauth" | "api_key")[]; models: (string | undefined)[]; env?: string; tiers?: string[] }[] = [
	{ id: "openai-codex", kinds: ["oauth"], models: [undefined, "gpt-5.6-sol", "gpt-5.3-codex-spark", "gpt-5.6-terra", "gpt-5.6-sol-pro"], tiers: ["priority", "ultrafast"] },
	{ id: "openai-codex", kinds: ["oauth", "oauth", "api_key"], models: [undefined, "gpt-5.6-sol", "gpt-5.3-codex-spark"], tiers: ["priority"] },
	{ id: "kimi-code", kinds: ["oauth", "oauth", "oauth", "api_key"], models: [undefined, "kimi-k3"], env: "KIMI_API_KEY", tiers: ["priority"] },
	{ id: "zai", kinds: ["api_key"], models: [undefined, "glm-5.2"], env: "ZAI_API_KEY", tiers: ["priority"] },
	{ id: "opencode-go", kinds: ["api_key"], models: [undefined, "glm-5.2"], tiers: ["priority"] },
	{ id: "anthropic", kinds: ["api_key"], models: ["claude-fable-5", "claude-sonnet-4-5"], env: "ANTHROPIC_API_KEY", tiers: ["priority"] },
	{ id: "devin", kinds: ["oauth"], models: [undefined, "swe-1-6", "claude-opus-4-5"] },
	{ id: "cursor", kinds: ["oauth"], models: [undefined, "composer-2"] },
	{ id: "deepseek", kinds: ["api_key", "api_key", "oauth"], models: [undefined, "deepseek-v4.1"], env: "DEEPSEEK_API_KEY" },
	{ id: "xai", kinds: ["oauth", "api_key"], models: [undefined, "grok-5"], env: "XAI_API_KEY" },
];

function failureFor(model: string | undefined): Any {
	const status = (message: string, code: number): Error => Object.assign(new Error(message), { status: code });
	return pick([
		() => new ProviderHttpError("401 Unauthorized", 401),
		() => status("You have hit your ChatGPT usage limit (pro plan). Try again in ~158 min.", 429),
		() => new ProviderHttpError("insufficient_quota", 429, { code: "insufficient_quota" }),
		() => markModelScopedLimit(new ProviderHttpError("usage limit reached for this model", 429, { code: "usage_limit_reached" })),
		() => new ProviderHttpError(`The '${model ?? "gpt-5.6-sol"}' model is not supported when using Codex with a ChatGPT account.`, 400),
		() => new ProviderHttpError("The 'gpt-other' model is not supported when using Codex with a ChatGPT account.", 400),
		() => new ProviderHttpError("Your organization has disabled access", 403, { code: "permission_error" }),
		() => new ProviderHttpError("OAuth authentication is currently not allowed for this organization.", 403, { code: "oauth_not_allowed_for_organization" }),
		() => new Error("Encountered invalidated oauth token for user, failing request"),
		() => status("403 forbidden", 403),
		() => undefined,
		() => "Error: 401 unauthorized",
	])();
}

const refreshFailure = (provider: string): Error =>
	pick([
		() => new Error("fetch failed: ECONNRESET"),
		() => new OAuthError("invalid_grant: refresh token revoked", { kind: "token-refresh", provider, definitive: true }),
		() => new ProviderHttpError("upstream is down", 503),
		() => new OAuthError("odd answer", { kind: "validation", provider }),
		() => new AbortError("stopped"),
	])();

for (let scenario = 0; scenario < count; scenario += 1) {
	labels.current = () => `generated ${scenario}`;
	now += DAY;
	const kind = pick(PROVIDERS);
	const provider = kind.id;
	const reports = new Map<string, Any>();
	const store = new SqliteAuthCredentialStore(new Database(":memory:"));
	const names = ["a", "b", "c", "d"].slice(0, 1 + random(4));
	const row = (name: string): Any => {
		if (pick(kind.kinds) === "api_key") return { type: "api_key", key: `key-${name}`, ...(chance(50) ? { source: "login" } : {}) };
		const expires = chance(80) ? now + 7 * DAY : now + pick([-HOUR, 10_000]);
		return { type: "oauth", access: `access-${name}`, refresh: chance(93) ? `refresh-${name}` : "", expires, accountId: `acct-${name}`, email: `${name}@example.com` };
	};
	const policies = chance(35)
		? names.filter(() => chance(70)).map(name => {
				const reservePct = chance(60) ? pick([0, 10, 20, 50]) : undefined;
				return { provider, account: { accountId: `acct-${name}` }, ...(chance(70) ? { priority: pick([0, 5, 10]) } : {}), ...(reservePct === undefined ? {} : { reservePct }), ...(chance(50) ? { reclaimAbovePct: Math.max((reservePct ?? 10) + 5, pick([20, 40, 60])) } : {}) };
			})
		: [];
	const usageModule = { id: provider, fetchUsage: async ({ credential }: Any) => reports.get(credential.accessToken ?? credential.apiKey) ?? null };
	let refreshes = 0;
	const auth = new AuthStorage(store, {
		usageProviderResolver: (p: string) => (p === provider && !["deepseek", "xai"].includes(provider) ? usageModule : undefined),
		accountPolicies: policies, copilotBillingProbe: false,
		refreshOAuthCredential: async (_provider: string, _id: number, credential: Any) => {
			refreshes += 1;
			if (chance(35)) throw refreshFailure(provider);
			return { ...credential, access: `${credential.access}-r${refreshes}`, refresh: `${credential.refresh}-r${refreshes}`, expires: now + 7 * DAY };
		},
	});
	const sessions = ["s-one", "s-two", undefined];
	try {
		await auth.credentials.set(provider, names.map(row));
		const ids: number[] = store.listAuthCredentials(provider).map((r: Any) => r.id);
		if (kind.env && chance(25)) process.env[kind.env] = "key-from-env";
		if (chance(6)) auth.keys.setRuntime(provider, "key-runtime");
		if (chance(6)) auth.keys.setConfig(provider, "key-config", { fallback: chance(60) });
		if (chance(12)) {
			const keys = store.listAuthCredentials(provider).filter((r: Any) => r.credential.type === "oauth" && chance(60)).map((r: Any) => `account:${r.credential.accountId}`);
			auth.sessions.restrict(provider, "s-one", keys);
		}
		if (chance(25)) auth.sessions.pin(provider, pick(["s-one", "s-two"]), pick(ids));
		for (let step = 0; step < 2 + random(6); step += 1) {
			for (const r of store.listAuthCredentials(provider)) {
				const token = r.credential.type === "oauth" ? r.credential.access : r.credential.key;
				if (chance(50)) reports.set(token, chance(85) ? reportOf(provider) : null);
				const report = reports.get(token);
				if (report && r.credential.accountId) report.metadata = { ...report.metadata, accountId: r.credential.accountId };
			}
			if (chance(60)) await auth.usage.invalidate(provider);
			if (chance(20)) {
				const model = pick(kind.models);
				const scope = pick(["", "auth", "account-policy", "chat", "spark", "credits", `model-limit:${model}`, `model-policy:${model}`, "oauth-org-policy", "oauth-refresh-failure"]);
				const id = pick(ids);
				const held = store.listAuthCredentials(provider).find((r: Any) => r.id === id);
				if (held) store.upsertCredentialBlock({ credentialId: id, providerKey: `${provider}:${held.credential.type}`, blockScope: scope, blockedUntilMs: now + pick([MIN, HOUR, DAY]) });
			}
			const session = pick(sessions);
			const modelId = pick(kind.models);
			const serviceTier = kind.tiers && chance(25) ? pick(kind.tiers) : undefined;
			const accounts = names.map(name => `acct-${name}`);
			const options: Any = {
				...(modelId ? { modelId } : {}), ...(serviceTier ? { serviceTier } : {}),
				...(serviceTier && chance(60) ? { serviceTierAccounts: Object.fromEntries(accounts.filter(() => chance(60)).map(name => [name, chance(50)])) } : {}),
				...(chance(15) ? { accountIds: accounts.filter(() => chance(50)) } : {}),
				...(chance(8) ? { recordAffinity: false } : {}),
			};
			if (chance(12)) Object.assign(options, { forceRefresh: true, refreshReason: chance(50) ? "auth-recovery" : undefined, rejectedAccessToken: chance(50) ? "access-a" : undefined });
			const target = store.listAuthCredentials(provider).find((r: Any) => r.id === pick(ids));
			const token = target ? (target.credential.type === "oauth" ? target.credential.access : target.credential.key) : "unknown";
			const by: Any = pick([{}, {}, { credentialId: target?.id ?? 99 }, { apiKey: token }, { apiKey: "unknown" }]);
			const what = random(100);
			try {
				if (what < 52) await auth.keys.getWithCredential(provider, session, options);
				else if (what < 66) await auth.limits.rotate(provider, session, { error: failureFor(modelId), ...(modelId ? { modelId } : {}), ...by, waitForSibling: false });
				else if (what < 76) await auth.limits.markReached(provider, session, { ...(modelId ? { modelId } : {}), ...by, ...(chance(50) ? { retryAfterMs: pick([1000, MIN, 3 * HOUR]), providerTimed: chance(50) } : {}), ...(chance(20) ? { modelScoped: true } : {}) });
				else if (what < 84) await auth.health.model(provider, { ...(modelId ? { modelId } : {}), ...(session ? { sessionId: session } : {}), reserveFraction: pick([0, 0.1, 0.2, Number.NaN]) });
				else if (what < 87) await auth.keys.peek(provider, { includeExpired: chance(50) });
				else if (what < 89) auth.keys.source(provider, { env: pick(["dedicated", "aliases", "none"]) });
				else if (what < 91) auth.keys.describe(provider, session);
				else if (what < 94) auth.limits.credentialBlocks(provider, session, modelId ?? "some-model");
				else if (what < 96) await auth.limits.invalidateMatching(provider, token, { sessionId: session });
				else if (what < 99) await auth.limits.markServiceTierUnavailable(provider, { serviceTier: "priority", modelId: modelId ?? "some-model", ...(chance(70) && target ? { credentialId: target.id } : {}), ...(chance(40) ? { retryAfterMs: HOUR } : {}) });
				else await auth.limits.rearmServiceTier(provider, "priority", modelId ?? "some-model");
			} catch {
				// The recorder has it.
			}
			now += pick([1000, MIN, 6 * MIN, 20 * MIN, 2 * HOUR]);
		}
	} finally {
		auth.close();
		if (kind.env) delete process.env[kind.env];
	}
}
process.exit(0);
