/**
 * Writes down what a test of upstream does with the package: every call the test itself makes, with its arguments, its
 * answer, the environment and the time, and every call the package makes to a model. `suite.ts` puts the calls of this
 * file into copies of upstream's sources.
 */
import { Database } from "bun:sqlite";
import { AsyncLocalStorage } from "node:async_hooks";

type Json = unknown;
interface Step { f: string; self?: Json; a: Json[]; r?: Json; e?: Json; t: number; rt?: Json; env?: Record<string, string | null> }

const inside = new AsyncLocalStorage<boolean>();
const clock = (globalThis as unknown as { ombClock: { now: number } }).ombClock;
const ROOT = process.env.TMPDIR ?? "";
const WATCHED = /^(MNEMOPI_|HERMES_|OPENAI_|OPENROUTER_|NODE_ENV$|BUN_ENV$|HOME$|PI_)/;

let steps: Step[] = [];
let models: Json[] = [];
let ids = new WeakMap<object, number>();
let nextId = 1;
let lastEnv = new Map<string, string>();
const wrapped = new WeakSet<object>();

function idOf(value: object): [id: number, fresh: boolean] {
	const known = ids.get(value);
	if (known) return [known, false];
	ids.set(value, nextId);
	return [nextId++, true];
}

function isState(value: object): value is { db: Database } & Record<string, unknown> {
	return "db" in value && value.db instanceof Database && "sessionId" in value;
}

/** Whether a step may still name a database that the replay has not seen: only an answer brings a new one. */
function database(db: Database, answer: boolean): Json {
	const [id, fresh] = idOf(db);
	if (fresh) open.add(db);
	if (fresh && !answer) steps.push({ f: "db.open", a: [clean(db.filename)], r: { $db: id }, t: clock.now });
	return { $db: id };
}

const HOME = process.env.HOME ?? "";
const clean = (text: string) => text.replaceAll(ROOT, "$TMP").replaceAll(HOME, "$HOME");

function encode(value: unknown, answer: boolean, depth = 0): Json {
	if (value === undefined) return { $: "undefined" };
	if (typeof value === "string") return clean(value.toWellFormed());
	if (typeof value === "number") return Number.isFinite(value) && !Object.is(value, -0) ? value : { $num: Object.is(value, -0) ? "-0" : String(value) };
	if (typeof value === "bigint") return Number(value);
	if (value === null || typeof value === "boolean") return value;
	if (typeof value === "function") return { $fn: value.name };
	if (typeof value !== "object" || depth > 12) return { $: typeof value };
	if (value instanceof Date) return { $date: Number.isNaN(value.getTime()) ? null : value.toISOString() };
	if (value instanceof Database) return database(value, answer);
	if (value instanceof Error) return { $error: value.name, message: clean(value.message) };
	if (Array.isArray(value)) return Array.from(value, item => encode(item, answer, depth + 1));
	if (ArrayBuffer.isView(value)) return { $bytes: value.constructor.name, items: Array.from(value as unknown as ArrayLike<number>) };
	if (value instanceof Set) return { $set: Array.from(value, item => encode(item, answer, depth + 1)) };
	if (value instanceof Map) return { $map: Array.from(value, item => encode(item, answer, depth + 1)) };
	const beam = (value as { beam?: unknown }).beam;
	const state = beam && typeof beam === "object" && isState(beam) ? beam : isState(value) ? value : undefined;
	if (state) {
		return {
			$state: idOf(value)[0], db: database(state.db, answer), path: encode(state.dbPath, true), session: state.sessionId, channel: state.channelId,
			author: state.authorId ?? null, authorType: state.authorType ?? null, config: encode(state.config, true, depth + 1), facade: state !== value,
			...(state !== value ? { rt: encode((value as { runtimeOptions?: unknown }).runtimeOptions, true, depth + 1) } : {}),
		};
	}
	if (value instanceof Promise) return { $: "promise" };
	const conn = (value as { conn?: unknown }).conn;
	const proto = Object.getPrototypeOf(value);
	if (proto !== Object.prototype && proto !== null) {
		const [id] = idOf(value);
		const own = conn instanceof Database ? conn : (value as { db?: unknown }).db;
		return { $obj: id, cls: value.constructor?.name, ...(own instanceof Database ? { db: database(own, answer) } : {}) };
	}
	const out: Record<string, Json> = {};
	for (const key of Object.keys(value)) {
		const item = (value as Record<string, unknown>)[key];
		if (item !== undefined) out[key] = encode(item, answer, depth + 1);
	}
	return out;
}

function environment(): Record<string, string | null> | undefined {
	const now = new Map<string, string>();
	for (const [key, value] of Object.entries(process.env)) if (value !== undefined && WATCHED.test(key)) now.set(key, clean(value));
	const changed: Record<string, string | null> = {};
	for (const [key, value] of now) if (lastEnv.get(key) !== value) changed[key] = value;
	for (const key of lastEnv.keys()) if (!now.has(key)) changed[key] = null;
	lastEnv = now;
	return Object.keys(changed).length ? changed : undefined;
}

export function trace<T>(f: string, self: unknown, args: readonly unknown[], call: () => T): T {
	if (inside.getStore()) return call();
	if (/^reset.*ForTests$/.test(f)) {
		// `test/setup.ts` resets the package before every test.
		if (f === "resetDefaultInstanceForTests") forget();
		return inside.run(true, call);
	}
	clock.now += 1000;
	const a = args.map(arg => encode(arg, false));
	const step: Step = { f, a, t: clock.now, env: environment() };
	const runtime = (globalThis as { ombRuntime?: () => unknown }).ombRuntime?.();
	if (runtime) step.rt = encode(runtime, false);
	if (self !== undefined) step.self = encode(self, false);
	steps.push(step);
	if (/(^closeQuietly|\.close)$/.test(f) && !f.startsWith("db.")) {
		const of = (args[0] ?? self) as { db?: unknown; conn?: unknown } | undefined;
		const held = of instanceof Database ? of : (of?.db ?? of?.conn);
		if (held instanceof Database) { steps.pop(); dump(held); steps.push(step); }
	}
	const failed = (error: unknown) => { step.e = encode(error, true); };
	try {
		const result = inside.run(true, call);
		if (result instanceof Promise) {
			step.r = { $: "pending" };
			return result.then(
				value => { step.r = encode(value, true); return value; },
				error => { delete step.r; failed(error); throw error; },
			) as T;
		}
		step.r = encode(result, true);
		return result;
	} catch (error) {
		failed(error);
		throw error;
	}
}

export function traceClass<T extends new (...args: any[]) => object>(name: string, target: T): T {
	for (const key of Object.getOwnPropertyNames(target.prototype)) {
		const property = Object.getOwnPropertyDescriptor(target.prototype, key);
		if (key === "constructor" || typeof property?.value !== "function") continue;
		const method = property.value as (...args: unknown[]) => unknown;
		Object.defineProperty(target.prototype, key, {
			...property,
			value(this: object, ...args: unknown[]) { return trace(`${name}.${key}`, this, args, () => method.apply(this, args)); },
		});
	}
	return new Proxy(target, { construct: (cls, args, self) => trace(`new ${name}`, undefined, args, () => Reflect.construct(cls, args, self === proxied ? cls : self)) });
	var proxied: unknown;
}

/** Notes a call of the package to something outside: a request, a provider, a completion. */
export async function traceModel<T>(kind: string, asked: unknown, answer: Promise<T> | T): Promise<T> {
	const note: Record<string, Json> = { kind, asked: encode(asked, true) };
	models.push(note);
	try {
		const value = await answer;
		if (value instanceof Response) {
			const text = await value.text();
			note.answer = { status: value.status, headers: Object.fromEntries(value.headers), body: clean(text) };
			const copy = new Response(value.status === 204 ? null : text, { status: value.status, statusText: value.statusText, headers: value.headers });
			return copy as T;
		}
		note.answer = encode(value, true);
		return value;
	} catch (error) {
		note.error = encode(error, true);
		throw error;
	}
}

export async function traceFetch(fetcher: typeof fetch, input: string | URL | Request, init?: RequestInit): Promise<Response> {
	const asked = { url: String(input), method: init?.method ?? "GET", headers: Object.fromEntries(new Headers(init?.headers)), body: typeof init?.body === "string" ? init.body : null };
	return traceModel("fetch", asked, fetcher(input as string, init));
}

function forget(): void {
	steps = [];
	models = [];
	ids = new WeakMap();
	open.clear();
	nextId = 1;
	lastEnv = new Map();
	(globalThis as { ombResetIds?: () => void }).ombResetIds?.();
}

export function finish(file: string, name: string, failed: unknown): string {
	for (const db of open) dump(db);
	const out = { file, name, ...(failed ? { failed: String(failed).slice(0, 400) } : {}), steps, models };
	forget();
	return JSON.stringify(out);
}

/** Databases that a test has open, for a look at all they hold when it ends. */
const open = new Set<Database>();
const MAX_DUMP = 60_000;

function dump(of: Database): void {
	open.delete(of);
	const rows = inside.run(true, () => {
		try {
			const tables = of.query("SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' AND name NOT LIKE 'fts_%' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[];
			return Object.fromEntries(tables.map(({ name }) => [name, of.query(`SELECT * FROM "${name}" ORDER BY rowid`).all()]).filter(([, all]) => (all as unknown[]).length > 0));
		} catch { return undefined; }
	});
	const text = rows && JSON.stringify(rows);
	if (text && text !== "{}" && text.length < MAX_DUMP) steps.push({ f: "db.dump", self: { $db: idOf(of)[0] }, a: [], r: encode(rows, true), t: clock.now });
}

// The tests' own SQL.
const db = Database.prototype as unknown as Record<string, (...args: any[]) => any>;
for (const name of ["run", "exec"]) {
	const real = db[name]!;
	db[name] = function (this: Database, ...args: unknown[]) { return trace("db.run", this, args, () => real.apply(this, args)); };
}
for (const name of ["query", "prepare"]) {
	const real = db[name]!;
	db[name] = function (this: Database, sql: string, ...rest: unknown[]) {
		const statement = real.call(this, sql, ...rest);
		// Bun gives the same statement for the same text again.
		if (!wrapped.has(statement)) {
			wrapped.add(statement);
			for (const act of ["all", "get", "values", "run"]) {
				const own = statement[act];
				statement[act] = (...args: unknown[]) => trace(`db.${act}`, this, [sql, ...args], () => own.apply(statement, args));
			}
		}
		return statement;
	};
}
const realClose = db.close!;
db.close = function (this: Database, ...args: unknown[]) { if (!inside.getStore()) dump(this); return trace("db.close", this, args, () => realClose.apply(this, args)); };
