/**
 * Asks upstream's usage modules with good, changed, cut and refused answers, and records it all.
 *
 *     cd <oh-my-pi checkout>/packages/ai
 *     <omb>/scripts/offline .. as in usage-record.ts, with RECORD_OUT=<omb>/packages/ai_auth/fixtures/usage-plans-generated.txt .. bun test <omb>/packages/ai_auth/oracle/usage-generate.ts
 */
import { test } from "bun:test";
import { gzipSync } from "node:zlib";
import { NOW, PROVIDERS } from "./usage-record";

const { create, toBinary } = await import(`${process.cwd()}/../catalog/src/discovery/protobuf.ts`);
const devin = await import(`${process.cwd()}/../catalog/src/discovery/devin-proto.ts`);

let state = 20261224;
/** A whole number below `n`, the same in every run. */
function below(n: number): number {
	state = (state + 0x6d2b79f5) | 0;
	let t = Math.imul(state ^ (state >>> 15), 1 | state);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) % n;
}
const pick = <T>(items: readonly T[]): T => items[below(items.length)]!;

type Json = any;
const ODD: Json[] = [null, "", " ", "x", "12.5", " 40 ", "0x10", "-3", 0, -1, 0.4, 0.95, 1, 12.345, 80, 99.95, 100, 150, 1798160400, 1798160400000, true, false, [], {}, ["2026-12-25"], "2026-12-25T10:00:00Z", "2026-12-25 10:00:00", "2026-01-01", "ACTIVE", "KIRO élan_x pro"];

/** Paths to every member of a value. */
function paths(value: Json, at: (string | number)[] = []): (string | number)[][] {
	if (value === null || typeof value !== "object") return [];
	return Object.keys(value).flatMap(key => {
		const path = [...at, Array.isArray(value) ? Number(key) : key];
		return [path, ...paths(value[key], path)];
	});
}

/** A copy with one to three members gone or replaced. */
function changed(value: Json): Json {
	const copy = structuredClone(value);
	for (let i = 1 + below(3); i > 0; i--) {
		const all = paths(copy);
		if (all.length === 0) break;
		const path = pick(all);
		const holder = path.slice(0, -1).reduce((v: Json, key) => v[key], copy);
		const last = path.at(-1)!;
		if (below(4) === 0 && !Array.isArray(holder)) delete holder[last];
		else holder[last] = structuredClone(pick(ODD));
	}
	return copy;
}

type Answer = { status?: number; statusText?: string; headers?: Record<string, string>; body?: string | Uint8Array | Json; fails?: string };
type Route = [part: string, answer: Answer];
interface Setup {
	provider: string;
	name?: string;
	credentials: Json[];
	baseUrls?: (string | undefined)[];
	/** The first route whose text is in the address answers. */
	routes: Route[][];
	rounds: number;
	history?: Json[];
	env?: Record<string, string>;
}

const REFUSALS: Answer[] = [
	{ status: 401, statusText: "Unauthorized", body: { error: { message: "Invalid key." } } },
	{ status: 403, statusText: "Forbidden", body: "denied" },
	{ status: 401, body: "" },
	{ status: 404, statusText: "Not Found", body: "no Plan History found for user" },
	{ status: 429, statusText: "Too Many Requests", headers: { "retry-after": "30" }, body: "{}" },
	{ status: 429, body: "" },
	{ status: 500, statusText: "Internal Server Error", body: "oops" },
	{ status: 302, headers: { location: "https://login.example/" }, body: "" },
	{ status: 200, body: "" },
	{ status: 204, body: "" },
	{ status: 200, body: " " },
	{ status: 200, body: "<html>" },
	{ status: 200, body: "null" },
	{ status: 200, body: "[1]" },
	{ status: 200, body: "\"text\"" },
	{ fails: "TypeError" },
	{ fails: "TimeoutError" },
];

function bytesOf(body: Answer["body"]): Uint8Array {
	if (body instanceof Uint8Array) return body;
	return new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
}

async function ask(setup: Setup, credential: Json, baseUrl: string | undefined, routes: Route[]): Promise<void> {
	const fetch = async (input: unknown): Promise<Response> => {
		const answer = routes.find(([part]) => String(input).includes(part))?.[1] ?? { status: 404, body: "" };
		if (answer.fails) throw Object.assign(new Error("It did not work."), { name: answer.fails });
		const bytes = bytesOf(answer.body ?? "");
		return new Response(bytes.byteLength ? bytes : null, { status: answer.status ?? 200, statusText: answer.statusText ?? "", headers: answer.headers });
	};
	const saved = { ...process.env };
	Object.assign(process.env, setup.env);
	const params: Json = { provider: setup.name ?? setup.provider, credential };
	if (baseUrl !== undefined) params.baseUrl = baseUrl;
	const module = PROVIDERS[setup.provider]!;
	module.supports?.(params);
	try {
		await module.fetchUsage(params, { fetch, ...(setup.history ? { history: (since = 0) => setup.history!.filter(entry => entry.recordedAt >= since) } : {}) });
	} catch {
		// It is in the recording.
	}
	for (const name of Object.keys(setup.env ?? {})) if (saved[name] === undefined) delete process.env[name];
}

const key = (apiKey: string, more: Json = {}): Json => ({ type: "api_key", apiKey, ...more });
const login = (accessToken: string, more: Json = {}): Json => ({ type: "oauth", accessToken, ...more });
const later = "2026-12-27T05:00:00.000Z";
const jwt = (claims: Json): string => ["{}", JSON.stringify(claims)].map(part => Buffer.from(part).toString("base64url")).concat("sig").join(".");
const good = (body: Json): Answer => ({ body });

const weekly = { creditUsagePercent: 18, currentPeriod: { start: "2026-12-20T00:00:00Z", end: later, type: "USAGE_PERIOD_TYPE_WEEKLY" }, productUsage: [{ product: "GrokBuild", usagePercent: 16 }, { product: "Api" }, { product: "Grok 4 (beta)", usagePercent: "95" }], onDemandCap: { val: 100 }, onDemandUsed: { val: 25 } };
const { creditUsagePercent: _percent, productUsage: _products, ...freshWeek } = weekly;
const monthly = { monthlyLimit: { val: 15000 }, used: { val: 10548 }, onDemandCap: { val: 50 }, onDemandUsed: { val: 60 }, billingPeriodStart: "2026-12-01T00:00:00+00:00", billingPeriodEnd: "2027-01-01T00:00:00+00:00" };
const billing = (credits: Json, month: Json): Route[] => [["userinfo", good({ sub: "subject-1", email: " User@Example.com ", name: "U" })], ["format=credits", good({ config: credits })], ["/v1/billing", good({ config: month })]];

const kiroCredit = {
	resourceType: "CREDIT", currentUsage: 12, currentUsageWithPrecision: 12.75, usageLimit: 1000, usageLimitWithPrecision: 1000, displayNamePlural: "Credits", nextDateReset: 1798761600,
	bonuses: [{ status: "ACTIVE", currentUsage: 10, usageLimit: 500, displayName: "Welcome", expiresAt: 1799000000 }, { status: "EXPIRED", currentUsage: 1, usageLimit: 2 }],
	addOnMetadata: { addOns: [{ currentUsage: 5, usageLimit: 100, expiresAt: 1799000000 }, { currentUsage: 5, usageLimit: 100, expiresAt: 1790000000 }] },
	overageCredits: [{ currentUsageWithPrecision: 1.5, usageLimitWithPrecision: 10 }], currentOverages: 3, overageCap: 10000, overageCharges: 0.125, overageRate: 0.04,
};
const kiro = { usageBreakdownList: [{ resourceType: "OTHER" }, kiroCredit], subscriptionInfo: { subscriptionTitle: "KIRO PRO+" }, overageConfiguration: { overageStatus: "ENABLED" }, nextDateReset: 1798700000, userInfo: { email: "a@example.com" } };
const kiroSpent = { ...kiro, usageBreakdownList: [{ ...kiroCredit, currentUsageWithPrecision: 1000, addOnMetadata: null }] };
const kiroPaid = { ...kiro, usageBreakdownList: [{ ...kiroCredit, currentUsageWithPrecision: 1200, addOnMetadata: {}, overageCredits: [], bonuses: [] }] };

const alibaba = { successResponse: true, data: { success: true, DataV2: { data: { data: { per5HourPercentage: 0.4, per5HourResetTime: 1798080000000, per1WeekPercentage: 85, per1WeekResetTime: 1798500000, per1MonthPercentage: "100", per1MonthResetTime: "1799000000" } } } } };
const alibabaText = { data: { Data: JSON.stringify(alibaba.data) } };
const alibabaKey = (more: Json): string => JSON.stringify({ token: "sk-test-1", ...more });

const umans = {
	plan: { display_name: "Pro" }, limits: { requests: { limit: 200, hard_cap: 400, window_seconds: 18000 }, concurrency: { limit: 4, hard_cap: 8 } }, window: { resets_at: later },
	usage: { requests_in_window: 250, remaining_requests: 0, weighted_in_window: 190.5, weighted_remaining_requests: 9.5, concurrent_sessions: 4, priority: { low: true } },
};
const energy = { daily_free_energy: { kwh_used: 0.2, kwh_included: 0.5, kwh_remaining: 0.3, reset_at: "2026-12-25T00:00:00Z" }, subscription: { kwh_included: 20, kwh_remaining: "4.5", kwh_reset_date: "2027-01-05", in_overage: false }, balance: { credits_used_usd: 1.5, total_credits_usd: 10 }, usage: { current_month: { cost_usd: 3.456, energy_kwh: 1.23456 } } };
const dayEnd = Date.parse("2026-12-25T00:00:00Z");
const DAY = 86_400_000;
const history = [20, 13, 9, 4, 3.6, 1, 0].map((days, i) => ({ recordedAt: NOW - days * DAY, provider: "neuralwatt", accountKey: "a", limitId: i === 2 ? "neuralwatt:credits" : "neuralwatt:daily-free", label: "Daily free", usedFraction: [0.5, 0, 0.3, 1.5, 0.99, 0.13, 0.4][i], resetsAt: dayEnd - Math.floor(days) * DAY }));

const nexusUser = "accounts/acme/users/ann";
const nexus: Route[] = [
	["verifyApiKey", { headers: { "x-fireworks-account-id": "accounts/acme", "x-fireworks-developer-email": "ann+1@example.com" }, body: "" }],
	["/users?", good({ users: [{ name: nexusUser }] })],
	["nexusPlanUsage", good({ rollingWindow: { usedPercent: 91.5, endTime: later }, monthly: { usedPercent: 12, endTime: "2027-01-01T00:00:00Z" } })],
	["nexusPlans", good({ nexusPlans: [{ state: "ENDED", level: "PRO" }, { state: "CANCELING", level: "ULTRA", tier: "x" }] })],
];

const SETUPS: Setup[] = [
	{
		provider: "alibaba-token-plan", rounds: 45, baseUrls: [undefined],
		credentials: [key(alibabaKey({ cookie: "a=1; login_aliyunid_csrf = tok1 ;csrf=tok2" })), key(alibabaKey({ cookie: "csrf=tok2; b", baseUrl: "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1" })), key("sk-test-1"), key("bad"), login("sk-test-1")],
		routes: [
			[["info.json", good({ data: { secToken: "sec 1&", userId: 4711 } })], ["bailian.console.aliyun.com/cn-", { body: "<script>var X = { SEC_TOKEN : \"sec+2\", A: 1 }</script>" }], ["/data/api.json", good(alibaba)]],
			[["info.json", good({ data: { secToken: "s", accountId: " ", aliyunId: " me " } })], ["bailian.console.aliyun.com/cn-", { body: "SEC_TOKEN:\"\"" }], ["/data/api.json", good(alibabaText)]],
			[["info.json", good({ data: { secToken: "s" } })], ["bailian.console.aliyun.com/cn-", { body: "SEC_TOKEN:\"s\"" }], ["/data/api.json", good({ data: { success: false, errorCode: "NeedLogin" } })]],
		],
	},
	{ provider: "charm-hyper", rounds: 25, credentials: [key("test-key"), key(""), login("test-key")], baseUrls: [undefined, " ", "https://proxy.example/x/v1/", "https://proxy.example"], routes: [[["credits", good({ balance: 94.25 })]]] },
	{
		provider: "cline-pass", rounds: 40, credentials: [key("test-key"), key("test-key", { email: "a@example.com" }), key("test-key", { email: "", accountId: "acc" }), login("t")], baseUrls: [undefined, "https://cline.example/api/v1//"],
		routes: [[["usage-limits", good({ data: { limits: [{ type: "five_hour", percentUsed: 12.5, resetsAt: later }, { type: "weekly", percentUsed: 95 }, { type: "monthly", percentUsed: 130, resetsAt: "soon" }, { type: "yearly", percentUsed: 1 }] } })], ["/users/me", good({ data: { id: " u1 ", email: "ann@example.com" } })]]],
	},
	{
		provider: "commandcode", rounds: 45, credentials: [key("test-key"), key(""), login("t")], baseUrls: [undefined, " ", "https://proxy.example:8443/provider/v1", "not a url"],
		routes: [[["whoami", good({ data: { user: { id: "u1", email: "a@example.com" }, org: { id: "org/1 x", login: "acme" } } })], ["credits", good({ credits: { monthlyCredits: 10.1, purchasedCredits: 5.2, freeCredits: 0.3, planId: "pro" }, windowLimits: { fiveHour: { used: 3, cap: 10, resetAt: 1798080000 }, weekly: { used: 95, cap: 100, resetAt: 1798500000000, exceeded: true } } })]]],
	},
	{ provider: "fireworks-nexus", rounds: 45, credentials: [key("test-key"), login("t", { accountId: nexusUser, email: "a@example.com" }), login("t", { expiresAt: NOW }), login("t", { expiresAt: NOW + 1, accountId: "other" }), key("")], baseUrls: [undefined, "", "https://proxy.example/inference/v1", "nope"], routes: [nexus] },
	{
		provider: "google-ai-ultra", rounds: 35, credentials: [login("test-token", { accountId: "a1", email: "a@example.com" }), login("test-token"), login(""), key("test-key")], baseUrls: [undefined, "", "https://proxy.example/v1beta", "nope"],
		routes: [[["getUsagePerUserQuota", good({ remainingPercentage: 14.95, resetTime: later, modelUsages: [{ modelId: " m1 ", usedPercentage: 99.96 }, { modelId: "m2", usedPercentage: 0.04 }] })]], [["getUsagePerUserQuota", good({ remainingPercentage: 100, modelUsages: [{ modelId: "m1", usedPercentage: 10 }] })]]],
	},
	{
		provider: "kiro", rounds: 70,
		credentials: [login("test-token", { region: "us-east-1", kiroProfileArn: "arn:aws:codewhisperer:us-east-1:123456789012:profile/ABC", accountId: "login-1" }), login("test-token", { region: "eu-central-1" }), login("test-token"), login("t", { region: "us-east-1", expiresAt: NOW - 1 }), key(JSON.stringify({ kind: "api_key", token: "ksk_test", region: "eu-central-1" })), key("ksk_test"), key("bad")],
		routes: [[["kiro.dev", good(kiro)]], [["kiro.dev", good(kiroSpent)]], [["kiro.dev", good(kiroPaid)]]],
	},
	{ provider: "kiro", rounds: 3, credentials: [key("ksk_test")], env: { KIRO_API_REGION: "us-gov-west-1" }, routes: [[["kiro.dev", good(kiro)]]] },
	{
		provider: "litellm", name: "team-gateway", rounds: 45, credentials: [key(" sk-test "), key("jwt-token"), key(" "), login("t")], baseUrls: ["https://gw.example/team/v1/", "http://127.0.0.1:4010", undefined, "", "ftp://gw.example/v1", "nope"],
		routes: [[["key/info", good({ info: { user_id: "u1", spend: 10, max_budget: 40, budget_duration: "30d", budget_reset_at: "2027-01-31T00:00:00" } })], ["user/info", good({ user_id: "u2", user_email: "ada@example.com", spend: 150, max_budget: 100, budget_duration: "1mo", budget_reset_at: " 2027-01-31 00:00:00.123456 " })]]],
	},
	{ provider: "litellm", rounds: 3, credentials: [key("sk-test")], baseUrls: [undefined], env: { LITELLM_BASE_URL: "http://127.0.0.1:4010/custom/v1" }, routes: [[["user/info", good({ spend: 1, max_budget: 0 })]]] },
	{ provider: "neuralwatt", rounds: 45, history, credentials: [key("test-key"), key(""), login("t")], baseUrls: [undefined, "https://proxy.example/v1//"], routes: [[["quota", good(energy)]]] },
	{ provider: "ollama", rounds: 1, credentials: [key("k", { email: "a@example.com", accountId: "a", projectId: "p" }), key("k")], routes: [[]] },
	{ provider: "ollama-cloud", rounds: 1, credentials: [key("k", { email: "" })], routes: [[]] },
	{ provider: "ollama", name: "other", rounds: 1, credentials: [key("k")], routes: [[]] },
	{
		provider: "opencode-go", rounds: 45, credentials: [key("test-key"), key(""), login("t")], baseUrls: [undefined, " https://opencode.ai/inference/go/v1/ ", "https://proxy.example/go/V1", "https://proxy.example", "/v1"],
		routes: [[["usage", good({ usage: { rolling: { status: "ok", percent: 12, resetsAt: later }, weekly: { status: "ok", percent: 80, resetsAt: later }, monthly: { status: "rate-limited", percent: 99, resetsAt: later } } })]]],
	},
	{ provider: "synthetic", rounds: 30, credentials: [key("test-key"), key(""), login("t")], routes: [[["quotas", good({ planWeeklyLimit: { percentRemaining: 8.25, nextRegenAt: later, nextRegenPercent: 2 } })]]] },
	{ provider: "umans", rounds: 60, credentials: [key("test-key", { accountId: "a1", email: "a@example.com" }), key("test-key"), login("t")], baseUrls: [undefined, "https://gateway.example/team/umans/V1//", " "], routes: [[["usage", good(umans)]]] },
	{ provider: "venice", rounds: 40, credentials: [key("test-key"), key(""), login("t")], baseUrls: [undefined, "https://proxy.example/v1/"], routes: [[["rate_limits", good({ data: { accessPermitted: true, balances: { USD: 12.5, DIEM: "3", BUNDLED_CREDITS: 1 }, apiTier: { id: "paid" }, nextEpochBegins: "2026-12-25T00:00:00Z" } })]]] },
	{
		provider: "xai-oauth", rounds: 80, credentials: [login(jwt({ sub: " user-1 " }), { expiresAt: NOW + 1000 }), login(" opaque "), login("a.b", { accountId: " x ", email: " A@Example.com" }), login("t", { expiresAt: NOW }), login(" "), key("t")],
		routes: [billing(weekly, {}), billing({ ...freshWeek, isUnifiedBillingUser: true }, monthly), billing({ ...freshWeek, isUnifiedBillingUser: true }, { ...monthly, used: { val: 15000 } }), billing({ ...weekly, isUnifiedBillingUser: true }, monthly), billing({ ...freshWeek, isUnifiedBillingUser: true }, { monthlyLimit: { val: 0 } }), billing({ ...freshWeek, isUnifiedBillingUser: true }, freshWeek), billing({}, { ...monthly, billingPeriodEnd: "2026-12-15T00:00:00Z" })],
	},
];

const stamp = (ms: number) => create(devin.TimestampSchema, { seconds: BigInt(Math.floor(ms / 1000)), nanos: (ms % 1000) * 1_000_000 });
/** A random answer of Devin's. */
function devinAnswer(): Uint8Array {
	const some = <T>(value: T, otherwise?: T): T | undefined => (below(4) === 0 ? otherwise : value);
	const percent = () => pick([-5, 0, 5, 10, 40, 100, 130]);
	const credits = () => pick([0, 0, 10, 125, 500, 1000, -4]);
	const makePlan = () =>
		create(devin.PlanInfoSchema, {
			planName: some("  Devin Plan ", ""), teamsTier: below(22), billingStrategy: below(4), monthlyPromptCredits: credits(), monthlyFlowCredits: credits(), monthlyFlexCreditPurchaseAmount: credits(),
			hideDailyQuota: below(5) === 0, hideWeeklyQuota: below(5) === 0, devinInfo: some(create(devin.DevinPlanInfoSchema, { orgId: some("org-1", " "), accountDisplayName: some("Acme", "") })),
		});
	const status = create(devin.PlanStatusSchema, {
		planInfo: some(makePlan()), planStart: some(stamp(NOW - 5 * DAY)), planEnd: some(stamp(pick([NOW + 25 * DAY + 7, 0, NOW - 9 * DAY]))),
		usedPromptCredits: credits(), availablePromptCredits: credits(), usedFlowCredits: credits(), availableFlowCredits: credits(), usedFlexCredits: credits(), availableFlexCredits: credits(),
		dailyQuotaRemainingPercent: percent(), weeklyQuotaRemainingPercent: percent(), dailyQuotaResetAtUnix: pick([0n, 1798080000n, -1n]), weeklyQuotaResetAtUnix: pick([0n, 1798500000n]), overageBalanceMicros: pick([0n, 2_500_000n, -1_234_567n]),
	});
	const userStatus = create(devin.UserStatusSchema, {
		email: some(" a@example.com", ""), userId: some("user-1", ""), teamId: some("team-1", ""), teamsTier: below(22), planStatus: some(status), windsurfProTrialEndTime: pick([undefined, undefined, stamp(NOW + DAY), stamp(NOW - DAY)]),
	});
	return toBinary(devin.GetUserStatusResponseSchema, create(devin.GetUserStatusResponseSchema, { planInfo: below(3) ? makePlan() : undefined, userStatus: below(20) ? userStatus : undefined }));
}

test("records usage", async () => {
	for (const setup of SETUPS) {
		const { credentials, baseUrls = [undefined], routes, rounds } = setup;
		// Every credential and address once, with a good answer.
		for (const credential of credentials) for (const base of baseUrls) await ask(setup, credential, base, routes[0]!);
		for (const set of routes) for (const credential of credentials.slice(0, 2)) await ask(setup, credential, baseUrls[0], set);
		for (let step = 0; step < (routes[0]?.length ?? 0) && rounds > 5; step++) {
			for (const refusal of REFUSALS) await ask(setup, credentials[0], baseUrls[0], routes[0]!.map(([part, answer], i) => [part, i === step ? refusal : answer]));
			if (credentials.length > 1) for (const refusal of REFUSALS.slice(0, 5)) await ask(setup, credentials[1], baseUrls[0], routes[0]!.map(([part, answer], i) => [part, i === step ? refusal : answer]));
		}
		if (routes[0]?.length && rounds > 5) for (const refusal of REFUSALS.slice(0, 5)) await ask(setup, credentials[0], baseUrls[0], routes[0]!.map(([part]) => [part, refusal]));
		for (let round = 0; round < rounds && routes[0]?.length; round++) {
			const set = pick(routes).map(([part, answer]): Route => {
				if (typeof answer.body !== "object" || below(5) === 0) return [part, answer];
				const body = changed(answer.body);
				if (below(12) !== 0) return [part, { ...answer, body }];
				const text = JSON.stringify(body);
				return [part, { ...answer, body: text.slice(0, below(text.length)) }];
			});
			await ask(setup, credentials[below(Math.min(2, credentials.length))], baseUrls[0], set);
		}
	}
	const setup: Setup = { provider: "devin", rounds: 0, credentials: [], routes: [] };
	const at = "GetUserStatus";
	const tokens = [login("header.payload.signature"), key(" sk-ws-01-legacy "), key("devin-session-token$already"), login(" "), login("t", { apiKey: "x" })];
	for (const token of tokens) for (const base of [undefined, "https://proxy.example//"]) await ask(setup, token, base, [[at, { body: devinAnswer() }]]);
	for (const refusal of REFUSALS) await ask(setup, tokens[0], undefined, [[at, refusal]]);
	for (let round = 0; round < 120; round++) {
		const bytes = devinAnswer();
		const body = below(8) === 0 ? new Uint8Array(gzipSync(bytes)) : below(8) === 0 ? bytes.slice(0, below(bytes.length)) : bytes;
		await ask(setup, tokens[0], undefined, [[at, { body }]]);
	}
});
