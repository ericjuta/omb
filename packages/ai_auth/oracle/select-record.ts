/**
 * Writes down what upstream's AuthStorage does when it chooses, turns away from, or judges a
 * credential: the whole state before each call, what the call asked of usage modules and refreshes,
 * its result and the state after it. `select_replay_tests.blood` makes the same calls.
 *
 * Run in upstream's `packages/ai`: `select-preload.ts` uses it for upstream's own tests, `select-generate.ts` for made-up
 * states. Environment: ORACLE_OUT, the file to write, and ORACLE_SCRATCH, which has to hold HOME.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) {
	console.error("HOME must be inside ORACLE_SCRATCH");
	process.exit(1);
}

// The state is in private fields, so upstream's files are read with other names for these.
const OPEN: Record<string, string> = {
	"#deps": "_deps",
	"#providerRoundRobinIndex": "_roundRobin",
	"#credentialBackoff": "_backoff",
	"#unstoredKeyRefusals": "_unstored",
	"#accountPolicies": "_accountPolicies",
};
Bun.plugin({
	name: "open-private-fields",
	setup(build) {
		build.onLoad({ filter: /packages\/ai\/src\/auth\/(select|cascade|rotation|health|blocks|policy)\.ts$/ }, args => {
			let text = fs.readFileSync(args.path, "utf8");
			for (const [name, open] of Object.entries(OPEN)) text = text.replaceAll(name, open);
			return { contents: text, loader: "ts" };
		});
	},
});

type Any = any;
interface Context {
	now: number;
	done: boolean;
	case: Any;
}
const contexts = new AsyncLocalStorage<Context>();
const realNow = Date.now;
Date.now = () => {
	const context = contexts.getStore();
	return context && !context.done ? context.now : realNow();
};

// Upstream is found by the working directory, and may only load after the checks and the plugin above.
export const upstream = (file: string): Promise<Any> => import(path.join(process.cwd(), "src", `${file === "registry/oauth" ? "registry/oauth/index" : file}.ts`));
const { CredentialSelector } = await upstream("auth/select");
const { KeyCascade, KeyOverrides } = await upstream("auth/cascade");
const { RateLimits } = await upstream("auth/rotation");
const { CredentialHealth } = await upstream("auth/health");
const { OAuthRefresher } = await upstream("auth/refresh");
const { UsageService } = await upstream("auth/usage");
const { defaultRankingStrategy, defaultUsageProvider } = await upstream("usage/registry");
const { providerPauseReason } = await upstream("registry/oauth");

const out = process.env.ORACLE_OUT!;
fs.writeFileSync(out, "");
const startEnv = { ...process.env };
const perTest = new Map<string, number>();
const seen = new Set<string>();
export const limits = { perTest: 8 };
/** Names the test or the made-up state that a call belongs to. */
export const labels = { current: (): string => "" };

/** The parts of one AuthStorage, by its pool. */
function partsOf(self: Any): Any {
	const deps = self._deps;
	const selector = deps.selector ?? selectors.get(deps.pool);
	const inner = selector?._deps ?? {};
	return { ...inner, ...deps, selector, store: deps.store ?? inner.store };
}
const selectors = new WeakMap<object, Any>();
const overridesOf = new WeakMap<object, Any>();
const running = new Map<object, Context[]>();

function copy<T>(value: T): T {
	return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

function thrown(error: unknown): Any {
	if (!(error instanceof Error)) return { form: typeof error === "string" ? "text" : "record", ...(typeof error === "string" ? { message: error } : copy(error as Any)) };
	const e = error as Any;
	const plain = e.constructor?.name;
	return {
		form: "class", name: e.name, constructor: plain, message: e.message, status: e.status, code: e.code, kind: e.kind, provider: e.provider,
		definitive: e.definitive, errorId: e.errorId, modelScoped: e.errorModelScoped === true || undefined,
		cause: e.cause instanceof Error ? thrown(e.cause) : undefined,
	};
}

function blocksOf(p: Any, provider: string, now: number): Any[] {
	const found: Any[] = [];
	for (const entry of p.pool.entries(provider)) {
		const key = `${provider}:${entry.credential.type}`;
		const scopes = new Map<string, Any>();
		const stored: ReadonlyMap<string, number> = p.store.getCredentialBlockScopes?.(entry.id, key) ?? new Map();
		for (const [scope, until] of stored) scopes.set(scope, { id: entry.id, scope, until, timed: false });
		for (const [name, rows] of p.blocks._backoff as Map<string, Map<number, Any>>) {
			const [owner, scope = ""] = name.split("\0");
			const held = rows.get(entry.id);
			if (owner !== key || !held || held.until <= now) continue;
			const kept = scopes.get(scope);
			if (held.persisted && p.store.getCredentialBlock && (!kept || kept.until < held.until)) continue;
			if (!kept || kept.until <= held.until) scopes.set(scope, { id: entry.id, scope, until: held.until, timed: held.timed === true });
		}
		for (const block of scopes.values()) if (block.until > now) found.push(block);
	}
	return found.sort((a, b) => a.id - b.id || (a.scope < b.scope ? -1 : 1));
}

function unstoredOf(p: Any, provider: string, now: number): Any[] {
	const found: Any[] = [];
	for (const [name, until] of p.blocks._unstored as Map<string, number>) {
		const [owner, scope] = name.split("\0");
		if (owner === provider && until > now) found.push({ scope, until });
	}
	return found;
}

function pinOf(p: Any, provider: string, session: string | undefined): Any {
	const pin = p.affinity.get(provider, session);
	return pin ? { type: pin.type, index: pin.index, id: p.pool.entries(provider)[pin.index]?.id, lastUsedAtMs: pin.lastUsedAtMs, explicit: pin.explicit === true } : null;
}

function rowsOf(p: Any, provider: string): Any[] {
	return p.pool.entries(provider).map((entry: Any) => ({ id: entry.id, credential: copy(entry.credential) }));
}

function before(self: Any, op: string, provider: string, session: string | undefined, args: Any, now: number): Any {
	const p = partsOf(self);
	const overrides = p.overrides ?? overridesOf.get(p.pool);
	const rows = rowsOf(p, provider);
	const skip: string[] = [];
	const strategy = p.strategies(provider);
	if (strategy !== defaultRankingStrategy(provider)) skip.push("custom strategy");
	if (provider === "anthropic" && rows.some(row => row.credential.type === "oauth" || row.credential.key.includes("sk-ant-oat"))) skip.push("claude subscription");
	const listed = p.store.listAuthCredentials(provider).map((row: Any) => ({ id: row.id, credential: copy(row.credential) }));
	if (JSON.stringify(listed) !== JSON.stringify(rows)) skip.push("store differs from pool");
	const policies: Any[] = copy(p.policies?._accountPolicies ?? []);
	const hasUsage = p.usage.providerFor(provider) !== undefined;
	if (!hasUsage && defaultUsageProvider(provider) !== undefined && (policies.length > 0 || op === "health")) skip.push("built-in usage module taken away");
	const env: Record<string, string> = {};
	for (const [name, value] of Object.entries(process.env)) if (value !== undefined && startEnv[name] !== value) env[name] = value;
	const restricted = p.affinity.isRestricted(provider, session);
	return {
		test: labels.current(), op, provider, session: session ?? null, args: copy(args), now, rows, skip, policies, env, hasUsage,
		paused: providerPauseReason(provider) !== undefined || undefined,
		defaultReservePct: p.policies?.defaultReservePct,
		blocks: blocksOf(p, provider, now), unstored: unstoredOf(p, provider, now),
		overrides: { runtime: overrides?.runtimeKey(provider), config: overrides?.configKey(provider), fallback: overrides?.fallbackKey(provider) },
		pin: pinOf(p, provider, session),
		restricted: restricted ? rows.filter(row => p.affinity.allows(provider, session, row.credential)).map(row => row.id) : null,
		roundRobin: Object.fromEntries([...(p.selector?._roundRobin ?? new Map())].filter(([key]) => key.startsWith(`${provider}:`))),
		resolves: {}, known: [], refreshes: [],
	};
}

function write(p: Any, c: Any, provider: string, session: string | undefined): void {
	c.after = {
		rows: p.pool.entries(provider).map((entry: Any) => ({ id: entry.id, token: entry.credential.type === "oauth" ? entry.credential.access : entry.credential.key })),
		blocks: blocksOf(p, provider, c.now), unstored: unstoredOf(p, provider, c.now), pin: pinOf(p, provider, session),
	};
	const still = new Map(c.after.blocks.map((block: Any) => [`${block.id}:${block.scope}`, block.until]));
	for (const block of c.blocks) if ((still.get(`${block.id}:${block.scope}`) as number | undefined ?? 0) < block.until) block.healed = true;
	const key = `${c.test}\0${c.op}\0${c.skip.length > 0}`;
	const count = perTest.get(key) ?? 0;
	const { now, session: _session, ...rest } = c;
	const shape = JSON.stringify(rest, (_key, value) => (typeof value === "number" && Math.abs(value - now) < 4e9 ? Math.round((value - now) / 100) : value));
	if (count >= limits.perTest || seen.has(shape)) return;
	seen.add(shape);
	perTest.set(key, count + 1);
	fs.appendFileSync(out, `${JSON.stringify(c)}\n`);
}

function record(prototype: Any, method: string, op: string, readArgs: (args: Any[]) => { provider: string; session?: string; args: Any }, asResult: (value: Any) => Any): void {
	const original = prototype[method];
	prototype[method] = function (this: Any, ...given: Any[]) {
		if (contexts.getStore()) return original.apply(this, given);
		const { provider, session, args } = readArgs(given);
		const now = Date.now();
		const p = partsOf(this);
		if (!p.selector || !p.strategies) return original.apply(this, given);
		let c: Any;
		try {
			c = before(this, op, provider, session, args, now);
		} catch (error) {
			console.error("not recorded", op, String(error));
			return original.apply(this, given);
		}
		const context: Context = { now, done: false, case: c };
		const others = running.get(p.pool) ?? [];
		running.set(p.pool, others);
		for (const other of others) {
			other.case.skip.push("overlaps another call");
			c.skip.push("overlaps another call");
		}
		others.push(context);
		const finish = (): void => {
			context.done = true;
			others.splice(others.indexOf(context), 1);
			try {
				write(p, c, provider, session);
			} catch (error) {
				console.error("not written", op, String(error));
			}
		};
		return contexts.run(context, () => {
			try {
				const value = original.apply(this, given);
				if (!(value instanceof Promise)) {
					c.result = asResult(value) ?? null;
					finish();
					return value;
				}
				return value.then(
					(result: Any) => {
						c.result = asResult(result) ?? null;
						finish();
						return result;
					},
					(error: unknown) => {
						c.error = thrown(error);
						finish();
						throw error;
					},
				);
			} catch (error) {
				c.error = thrown(error);
				finish();
				throw error;
			}
		});
	};
}

const optionsOf = ({ signal, ...rest }: Any = {}): Any => rest;
const plain = (value: Any): Any => copy(value);
const byRequest = (args: Any[]) => ({ provider: args[0], session: args[1], args: optionsOf(args[2]) });
const failure = (options: Any = {}): Any => ({ ...optionsOf(options), error: options.error === undefined ? undefined : thrown(options.error) });

record(KeyCascade.prototype, "getWithCredential", "resolve", byRequest, plain);
record(KeyCascade.prototype, "get", "get", byRequest, plain);
record(KeyCascade.prototype, "peek", "peek", args => ({ provider: args[0], args: optionsOf(args[1]) }), plain);
record(KeyCascade.prototype, "source", "source", args => ({ provider: args[0], args: args[1] ?? {} }), plain);
record(KeyCascade.prototype, "describe", "describe", args => ({ provider: args[0], session: args[1], args: {} }), plain);
record(KeyCascade.prototype, "keyless", "keyless", args => ({ provider: args[0], args: {} }), plain);
record(CredentialSelector.prototype, "resolveOAuth", "oauth", byRequest, value => (value ? { apiKey: value.apiKey, credentialId: value.credentialId, serviceTierOffered: value.serviceTierOffered, access: value.credential.access } : null));
record(RateLimits.prototype, "rotate", "rotate", args => ({ provider: args[0], session: args[1], args: failure(args[2]) }), plain);
record(RateLimits.prototype, "markReached", "mark", byRequest, plain);
record(RateLimits.prototype, "markServiceTierUnavailable", "tier", args => ({ provider: args[0], args: args[1] }), plain);
record(RateLimits.prototype, "rearmServiceTier", "rearm", args => ({ provider: args[0], args: { serviceTier: args[1], modelId: args[2] } }), () => null);
record(RateLimits.prototype, "invalidateMatching", "invalidate", args => ({ provider: args[0], session: args[2]?.sessionId, args: { apiKey: args[1] } }), plain);
record(RateLimits.prototype, "credentialBlocks", "blocks", args => ({ provider: args[0], session: args[1], args: { modelId: args[2] } }), plain);
record(CredentialHealth.prototype, "model", "health", args => ({ provider: args[0], session: args[1].sessionId, args: optionsOf(args[1]) }), plain);

// The parts of a storage that each object lacks are found by its pool.
for (const name of ["resolveOAuth", "selectByType", "selectApiKey", "resetRoundRobin"]) {
	const original = (CredentialSelector.prototype as Any)[name];
	(CredentialSelector.prototype as Any)[name] = function (this: Any, ...args: Any[]) {
		selectors.set(this._deps.pool, this);
		return original.apply(this, args);
	};
}
{
	const { AuthStorage } = await upstream("auth-storage");
	const keys = Object.getOwnPropertyDescriptor(AuthStorage.prototype, "keys");
	for (const name of ["keys", "limits", "health"]) {
		const property = Object.getOwnPropertyDescriptor(AuthStorage.prototype, name);
		if (!property?.get || !keys?.get) continue;
		Object.defineProperty(AuthStorage.prototype, name, {
			...property,
			get(this: Any) {
				const cascade = keys.get!.call(this)._deps;
				selectors.set(cascade.pool, cascade.selector);
				overridesOf.set(cascade.pool, cascade.overrides);
				return property.get!.call(this);
			},
		});
	}
}

// What a call asks of its surroundings.
{
	const resolve = KeyOverrides.prototype.resolve;
	KeyOverrides.prototype.resolve = async function (this: Any, config: string) {
		const value = await resolve.call(this, config);
		const context = contexts.getStore();
		if (context && !context.done) context.case.resolves[config] = value ?? null;
		return value;
	};
	const known = UsageService.prototype.known;
	UsageService.prototype.known = async function (this: Any, provider: Any, credential: Any, options?: Any) {
		const report = await known.call(this, provider, credential, options);
		const context = contexts.getStore();
		if (context && !context.done) {
			const { raw: _raw, ...kept } = (report ?? {}) as Any;
			context.case.known.push({ token: credential.type === "oauth" ? credential.access : credential.key, wait: options?.waitForRefresh === true || undefined, report: report ? copy(kept) : null });
		}
		return report;
	};
	const refresh = OAuthRefresher.prototype.refresh;
	OAuthRefresher.prototype.refresh = async function (this: Any, provider: Any, credential: Any, id?: number, signal?: AbortSignal, reason?: Any, rejected?: string) {
		const context = contexts.getStore();
		const entry: Any = { id, access: credential.access, refresh: credential.refresh, reason, rejected };
		try {
			const result = await refresh.call(this, provider, credential, id, signal, reason, rejected);
			if (result.access !== credential.access || result.expires !== credential.expires) entry.result = copy(result);
			return result;
		} catch (error) {
			entry.error = thrown(error);
			throw error;
		} finally {
			if (context && !context.done && (entry.result || entry.error)) context.case.refreshes.push(entry);
		}
	};
}
