/**
 * Writes down what upstream's functions of `auth/usage-report.ts`, `auth/rank.ts` and `usageCacheIdentity` answer, for
 * `usage_calls_tests.blood`: every call that upstream's own tests make, and generated ones.
 *
 *     S=<scratch>; bun --no-install <omb>/packages/ai_google/oracle/upstream.ts <oh-my-pi checkout> $S; cd $S/upstream/packages/ai
 *     E="<omb>/scripts/offline HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h ORACLE_SCRATCH=$S OUT=$S/usage_calls.txt"
 *     $E bun --no-install <omb>/packages/ai_auth/oracle/usage_state.ts
 *     $E bun --no-install test --preload <omb>/packages/ai_auth/oracle/usage_state.ts test/auth-storage-*.test.ts test/usage-*.test.ts test/*-usage.test.ts test/*healing.test.ts
 *     sort -u $S/usage_calls.txt > <omb>/packages/ai_auth/fixtures/usage_calls.txt
 *
 * One line per call: function, arguments, result. A strategy is its provider's id; only calls without one and with that
 * of Z.AI are kept, because the other strategies have tests of their own.
 */
import { appendFileSync } from "node:fs";
import { homedir } from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
const out = process.env.OUT;
if (!scratch || !out || !homedir().startsWith(`${scratch}/`)) {
	console.error("usage_state: start with OUT and ORACLE_SCRATCH, and HOME and the XDG directories inside it");
	process.exit(1);
}

const src = `${process.cwd()}/src`;
const { defaultRankingStrategy } = await import(`${src}/usage/registry.ts`);
const zai = defaultRankingStrategy("zai");
class Skip extends Error {}

const FUNCTIONS: Record<string, { file: string; most: number }> = {
	usageReportMetadataValue: { file: "auth/usage-report.ts", most: 30 },
	usageReportScopeAccountId: { file: "auth/usage-report.ts", most: 30 },
	matchesUsageAccount: { file: "auth/usage-report.ts", most: 60 },
	isBlockDerivedReport: { file: "auth/usage-report.ts", most: 30 },
	blockUsageReports: { file: "auth/usage-report.ts", most: 30 },
	dedupeUsageReports: { file: "auth/usage-report.ts", most: 60 },
	isUsageLimitExhausted: { file: "auth/usage-report.ts", most: 60 },
	scopedUsageLimits: { file: "auth/usage-report.ts", most: 30 },
	usageResetAtMs: { file: "auth/usage-report.ts", most: 60 },
	windowResetAt: { file: "auth/usage-report.ts", most: 30 },
	normalizeUsageFraction: { file: "auth/usage-report.ts", most: 30 },
	reserveUsageLimits: { file: "auth/usage-report.ts", most: 30 },
	isCurrentUsageLimit: { file: "auth/usage-report.ts", most: 60 },
	remainingUsageFraction: { file: "auth/usage-report.ts", most: 60 },
	windowRequiredDrain: { file: "auth/usage-report.ts", most: 60 },
	planPriority: { file: "auth/rank.ts", most: 10 },
	orderUsageRankedCandidates: { file: "auth/rank.ts", most: 60 },
	usageCacheIdentity: { file: "auth/usage-cache.ts", most: 60 },
};

/** JSON with a sign for what JSON lacks. */
function text(value: unknown): string {
	return JSON.stringify(value, (_key, v) => {
		if (typeof v === "function") throw new Skip();
		if (typeof v === "string" && !v.isWellFormed()) throw new Skip();
		return typeof v === "number" && !Number.isFinite(v) ? { $number: String(v) } : v;
	});
}

const strategyName = (strategy: unknown): string | null => {
	if (strategy === undefined) return null;
	if (strategy !== zai) throw new Skip();
	return "zai";
};

/** Upstream's tests hold made-up tokens; the fixture gets none that could be taken for a real one. */
const plain = (line: string) => line.replace(/\b(s)(k-|k_)/g, (_all, s, rest) => `\\u0073${rest}`);

function shown(name: string, args: any[]): unknown[] {
	switch (name) {
		case "scopedUsageLimits": case "reserveUsageLimits": case "remainingUsageFraction": return [strategyName(args[0]), ...args.slice(1)];
		case "planPriority": return [args[0] !== undefined, args[0]?.(args[1]) ?? null];
		case "dedupeUsageReports": return [args[0]];
		default: return args;
	}
}

const counts = new Map<string, number>();
const seen = new Set<string>();
let depth = 0;

function record(name: string, real: (...args: any[]) => unknown): (...args: any[]) => unknown {
	return (...args) => {
		if (depth > 0) return real(...args);
		depth++;
		let given: string | undefined;
		try {
			given = text(shown(name, args));
		} catch (error) {
			if (!(error instanceof Skip)) throw error;
		}
		try {
			const result = real(...args);
			if (given !== undefined) {
				const line = plain(`${name}\t${given}\t${result === undefined ? "null" : text(result)}`);
				const count = counts.get(name) ?? 0;
				if (!seen.has(line) && line.length < 4_000 && count < FUNCTIONS[name].most) {
					seen.add(line);
					counts.set(name, count + 1);
					appendFileSync(out!, `${line}\n`);
				}
			}
			return result;
		} finally {
			depth--;
		}
	};
}

if (!import.meta.main) {
	const { mock } = await import("bun:test");
	for (const file of new Set(Object.values(FUNCTIONS).map(f => f.file))) {
		const original = { ...(await import(`${src}/${file}`)) };
		const wrapped = { ...original };
		for (const [name, f] of Object.entries(FUNCTIONS)) if (f.file === file) wrapped[name] = record(name, original[name]);
		mock.module(`${src}/${file}`, () => wrapped);
	}
} else {
	let state = 20261223;
	const random = () => {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		return (state >>> 8) / 2 ** 24;
	};
	const below = (n: number) => Math.floor(random() * n);
	const pick = <T,>(items: readonly T[]): T => items[below(items.length)];
	const maybe = <T,>(value: () => T, chance = 0.5): T | undefined => (random() < chance ? value() : undefined);
	const stored = (value: unknown): any => JSON.parse(JSON.stringify(value));
	const NOW = 1_798_000_000_000;
	const fraction = () => pick([0, 0.1, 0.5, 0.84, 0.85, 0.999, 1, 1.2, -0.1, Math.round(random() * 1e6) / 1e6]);
	const time = () => NOW + pick([-7_200_000, -1, 0, 1, 30_000, 60_000, 3_600_000, 86_400_000, below(604_800_000)]);
	const person = () => pick(["ann@example.com", " Ann@Example.com ", "bob@example.com", "", " "]);
	const account = () => pick(["acc-1", "ACC-1", " acc-1", "acc-2", "", "ws-1"]);
	const project = () => pick(["p-1", "p-2", "P-1 ", ""]);
	const org = () => pick(["org-1", " ORG-1", "org-2", ""]);
	// As JSON gives it back: a member that is undefined would keep its place in the order.
	const limit = (): any => stored({
		id: pick(["zai:tokens:5h", "zai:credits:1w", "zai:features:x", "zai:requests:5h", "a", "b", "c"]),
		label: "L",
		scope: { provider: "x", accountId: maybe(account, 0.3), projectId: maybe(project, 0.3), modelId: maybe(() => pick(["m1", "m2"]), 0.3), shared: maybe(() => true, 0.3) },
		window: maybe(() => ({ id: pick(["5h", "retry-after"]), label: "W", durationMs: maybe(() => pick([0, 3_600_000, 604_800_000])), resetsAt: maybe(time, 0.7) }), 0.8),
		amount: {
			used: maybe(() => pick([0, 5, 99, 100, 120])), limit: maybe(() => pick([0, 5, 100, 1000])), remaining: maybe(() => pick([0, -1, 7]), 0.2),
			usedFraction: maybe(fraction), remainingFraction: maybe(fraction, 0.3), unit: pick(["percent", "tokens", "credits", "unknown"]),
		},
		status: maybe(() => pick(["ok", "warning", "exhausted", "unknown"]), 0.4),
	});
	const report = (): any => stored({
		provider: pick(["zai", "openai-codex", "cursor", "unit"]),
		fetchedAt: time(),
		limits: Array.from({ length: below(4) }, limit),
		notes: maybe(() => ["n"], 0.1),
		metadata: maybe(
			() => ({
				email: maybe(person), accountId: maybe(account, 0.3), account_id: maybe(account, 0.1), projectId: maybe(project, 0.3), orgId: maybe(org, 0.3), account: maybe(account, 0.1),
				user: maybe(person, 0.1), username: maybe(person, 0.1), credentialId: maybe(() => pick([1, 2, 3, "4"])), credentialIds: maybe(() => [7, 1, 7], 0.1), plan: maybe(() => pick(["pro", null, 3]), 0.3),
			}),
			0.9,
		),
		resetCredits: maybe(() => ({ availableCount: 1 }), 0.1),
	});
	const strategy = () => pick([undefined, zai]);
	const context = () => ({ modelId: maybe(() => pick(["m1", "m2"])) });
	const real = Object.fromEntries(await Promise.all(Object.entries(FUNCTIONS).map(async ([name, f]) => [name, record(name, (await import(`${src}/${f.file}`))[name])])));
	const drain = () => pick([0, 0.1, 0.10000000001, 0.2, 5]);
	const ranked = (_: unknown, orderPos: number): any => ({
		selection: { credential: { type: "api_key", key: `k${orderPos}` }, index: orderPos }, usage: null, usageChecked: random() < 0.5, blocked: random() < 0.3,
		blockedUntil: maybe(time), inReserve: random() < 0.3, reserveMeasured: maybe(() => true), accountPriority: pick([0, 0, 0, 1, -2]), reclaimReady: maybe(() => true),
		serviceTierOffered: pick([undefined, undefined, true, false]), hasPriorityBoost: random() < 0.2, allowanceSpent: random() < 0.2, usageMeasured: random() < 0.7,
		planPriority: pick([0, 0, 1, 2]), secondaryUsed: pick([0, 0.5, 0.6]), secondaryRequiredDrain: drain(), primaryUsed: pick([0, 0.5, 0.85, 0.9]), primaryRequiredDrain: drain(), orderPos,
	});
	for (let i = 0; i < 120; i++) {
		const r = report();
		const l = limit();
		const who = { provider: maybe(() => r.provider, 0.3), email: maybe(person), accountId: maybe(account), projectId: maybe(project), orgId: maybe(org) };
		real.usageReportMetadataValue(r, pick(["email", "accountId", "credentialId", "none"]));
		real.usageReportScopeAccountId(r);
		real.matchesUsageAccount(r, who, maybe(() => ({ limit: maybe(limit, 0.3), allowMissingOrg: maybe(() => true), allowOrgOnly: maybe(() => true) })));
		real.isBlockDerivedReport(r);
		real.dedupeUsageReports(Array.from({ length: below(6) }, () => ({ ...report(), provider: r.provider })));
		real.isUsageLimitExhausted(l);
		real.scopedUsageLimits(zai, r, context());
		real.usageResetAtMs(r.limits, NOW);
		real.windowResetAt(l.window);
		real.normalizeUsageFraction(maybe(() => l, 0.9));
		real.reserveUsageLimits(strategy(), r, context());
		real.isCurrentUsageLimit(r, l, NOW);
		real.remainingUsageFraction(strategy(), maybe(() => r, 0.95) ?? null, context(), NOW);
		real.windowRequiredDrain(maybe(() => l, 0.9), NOW, pick([18_000_000, 604_800_000, 0]));
		const verdict = pick([true, false, undefined]);
		real.planPriority(maybe(() => () => verdict), null);
		real.orderUsageRankedCandidates(Array.from({ length: 1 + below(9) }, ranked), random() < 0.5);
		const accounts = [
			{ id: 1, credential: { type: "oauth", access: "a", refresh: "r", expires: 1, email: maybe(person), accountId: maybe(account), projectId: maybe(project), orgId: maybe(org) } },
			{ id: 2, credential: { type: "api_key", key: "k" } },
		];
		real.blockUsageReports("unit", accounts, Array.from({ length: below(4) }, () => ({ credentialId: pick([1, 2, 3]), modelId: maybe(() => pick(["m1", "m2"])), blockedUntilMs: time() })), NOW);
		real.usageCacheIdentity({
			type: pick(["oauth", "api_key"]), apiKey: maybe(() => `test-key-${below(9)}`), accessToken: maybe(() => `test-access-${"x".repeat(below(60))}`), refreshToken: maybe(() => pick(["test-refresh", " "])),
			accountId: maybe(account, 0.3), email: maybe(person, 0.3), orgId: maybe(org, 0.3), projectId: maybe(project, 0.3), enterpriseUrl: maybe(() => " GHE.example.com", 0.2), region: maybe(() => pick(["eu", ""]), 0.2),
		});
	}
	console.log(`${seen.size} calls`);
}
