/**
 * Records what upstream's functions return, for `replay_tests.blood`.
 *
 * As a preload of `bun test` it wraps the functions that `calls.ts` names for the recording `RECORD`, and writes down
 * every call that upstream's own tests make. The generators use it for calls of their own. One line per call: function, arguments, result, the last two
 * in the JSON of `encode`. `$model` lines hold the models that calls refer to. The clock stands still during a call.
 */
import { mock, setSystemTime } from "bun:test";
import { appendFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import * as omptype from "@oh-my-pi/omptype";
import { CALLS } from "./calls";

// Upstream's code reads and writes under the home directory, and Bun keeps the one the process started with.
const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !homedir().startsWith(`${scratch}/`)) {
	console.error("record: start with ORACLE_SCRATCH, and HOME and the XDG directories inside it");
	process.exit(1);
}

/** 2026-12-24T00:00:00.250Z. */
export const NOW = 1798070400250;

class Unsupported extends Error {}

const ERROR_FIELDS = ["status", "code", "retryable", "definitive", "kind", "provider", "requestId", "body", "statusCode", "errorStatus"];

const definitions = new WeakMap<object, unknown>();

/** The definition that a schema was made from, with the definitions of the schemas inside it. */
function definitionOf(schema: unknown): unknown {
	if (schema !== null && (typeof schema === "object" || typeof schema === "function") && definitions.has(schema)) return definitionOf(definitions.get(schema));
	if (Array.isArray(schema)) return schema.map(definitionOf);
	if (schema !== null && typeof schema === "object" && Object.getPrototypeOf(schema) === Object.prototype) {
		return Object.fromEntries(Object.entries(schema).map(([key, part]) => [key, definitionOf(part)]));
	}
	if (typeof schema === "function" || schema === undefined || (schema !== null && typeof schema === "object")) throw new Unsupported(`definition of ${typeof schema === "object" || typeof schema === "function" ? ((schema as { expression?: string }).expression ?? "a function") : typeof schema}`);
	return schema;
}

/** JSON for a value, or a throw for one that Blood has no counterpart of. */
export function encode(value: unknown, seen: object[] = []): unknown {
	if (value === undefined) return { $undefined: true };
	if (typeof value === "function" || typeof value === "symbol" || typeof value === "bigint") throw new Unsupported(typeof value);
	if (typeof value === "string" && !value.isWellFormed()) throw new Unsupported("lone surrogate");
	if (typeof value === "number" && !Number.isFinite(value)) throw new Unsupported("not finite");
	if (value === null || typeof value !== "object") return value;
	if (seen.includes(value)) throw new Unsupported("cycle");
	const inside = [...seen, value];
	if (value instanceof RegExp || value instanceof AbortSignal || value instanceof Promise) throw new Unsupported("host object");
	if (value instanceof Headers) return { $headers: [...value.entries()] };
	if (value instanceof Set) return { $set: [...value].map(item => encode(item, inside)) };
	if (value instanceof Map) return { $map: [...value].map(([k, v]) => [encode(k, inside), encode(v, inside)]) };
	if (value instanceof Error) {
		const from = value as unknown as Record<string, unknown>;
		const out: Record<string, unknown> = { name: value.name, message: value.message };
		if (!value.message.isWellFormed()) throw new Unsupported("lone surrogate");
		for (const field of ERROR_FIELDS) if (from[field] !== undefined && from[field] !== null) out[field] = encode(from[field], inside);
		if (from.errorId !== undefined) out.errorId = from.errorId;
		if (from.errorModelScoped === true) out.modelScoped = true;
		if (from.headers !== undefined) out.headers = encode(from.headers, inside);
		if (value.cause !== undefined) out.cause = encode(value.cause, inside);
		if (Array.isArray(from.errors)) out.errors = encode(from.errors, inside);
		return { $error: out };
	}
	if (Array.isArray(value)) return value.map(item => encode(item, inside));
	const proto = Object.getPrototypeOf(value);
	if (proto !== Object.prototype && proto !== null) throw new Unsupported(proto?.constructor?.name ?? "object");
	// Of a tool, only what the model sees counts.
	const isTool = "name" in value && "parameters" in value;
	const isModel = "id" in value && "api" in value && "provider" in value && "contextWindow" in value;
	const out: Record<string, unknown> = {};
	for (const [key, item] of Object.entries(value)) {
		if (isTool && key === "parameters" && typeof item === "function") out[key] = { $type: definitionOf(item) };
		else if (item !== undefined && !((isModel || isTool) && typeof item === "function")) out[key] = encode(item, inside);
	}
	return isModel ? { $model: numberOf(out) } : out;
}

const models = new Map<string, number>();

/** Models are long and used often, so each gets a line of its own, before the first call that uses it. */
function numberOf(model: object): number {
	const text = tidy(JSON.stringify(model));
	let number = models.get(text);
	if (number === undefined) {
		number = models.size;
		models.set(text, number);
		write(`$model\t${number}\t${text}`);
	}
	return number;
}

const seen = new Set<string>();
const counts = new Map<string, number>();
/** Notes a call that could not be written down, in a file beside the recording. */
function skip(name: string, why: string): void {
	if (path) appendFileSync(`${path}.skipped`, `${name}: ${why}\n`);
}
const path = process.env.RECORD_OUT;
let depth = 0;

function write(line: string): void {
	if (path) appendFileSync(path, `${line}\n`);
}

/** Leaves out machine paths, and escapes a letter of what looks like a credential: the tests hold made-up ones. */
function tidy(text: string): string {
	const plain = process.env.HOME ? text.replaceAll(process.env.HOME, "/home/user") : text;
	return plain.replace(/\b(g)(h[opusr]_|ithub_pat_|lpat-)|\b(s)(k-)/g, (_all, g, rest, s, dash) => (g ? `\\u0067${rest}` : `\\u0073${dash}`));
}

/** Stands for a function argument that makes a text from a text; `$calls` shows what it was asked and said. */
function spy(fn: (...args: unknown[]) => unknown): { fn: (...args: unknown[]) => unknown; shown: { $calls: unknown[] } } {
	const shown = { $calls: [] as unknown[] };
	return {
		shown,
		fn: (...args) => {
			const out = fn(...args);
			const source = args[2] as { api?: string; model?: string } | undefined;
			shown.$calls.push([args[0], source?.api ?? "", source?.model ?? "", out]);
			return out;
		},
	};
}

export function wrap(name: string, original: (...args: unknown[]) => unknown, limit: number, changes = false): (...args: unknown[]) => unknown {
	return function (this: unknown, ...args: unknown[]) {
		if (depth > 0) return original.apply(this, args);
		let given: unknown[] | undefined;
		try {
			given = args.map((arg, i) => {
				if (typeof arg !== "function") return encode(arg);
				const watched = spy(arg as (...args: unknown[]) => unknown);
				args[i] = watched.fn;
				return watched.shown;
			});
		} catch (error) {
			if (!(error instanceof Unsupported)) throw error;
			skip(name, error.message);
		}
		const done = (kind: string, result: unknown): void => {
			if (given === undefined) return;
			try {
				const text = kind === "throws" ? JSON.stringify({ $throws: encode(result) }) : JSON.stringify(encode(changes ? { $changed: args[0] } : result));
				const line = `${name}\t${tidy(JSON.stringify(given))}\t${tidy(text)}`;
				if (seen.has(line) || line.length > 60_000) return;
				const count = counts.get(name) ?? 0;
				if (count >= limit) return;
				counts.set(name, count + 1);
				seen.add(line);
				write(line);
			} catch (error) {
				if (!(error instanceof Unsupported)) throw error;
				skip(name, error.message);
			}
		};
		const real = Date.now();
		setSystemTime(new Date(NOW));
		depth += 1;
		try {
			const result = original.apply(this, args);
			if (!(result instanceof Promise)) {
				done("returns", result);
				return result;
			}
			return result.then(
				value => {
					done("returns", value);
					return value;
				},
				error => {
					done("throws", error);
					throw error;
				},
			);
		} catch (error) {
			done("throws", error);
			throw error;
		} finally {
			depth -= 1;
			setSystemTime();
			void real;
		}
	};
}

type Scanner = { feed(text: string, last?: boolean): unknown; flush?(): unknown };

/** A scanner class whose objects write down their input and output when they are flushed. */
export function wrapScanner(name: string, original: new (...args: unknown[]) => Scanner, limit: number): unknown {
	let count = 0;
	return class extends original {
		#options: unknown[];
		#fed: unknown[] = [];
		#told: unknown[] = [];
		constructor(...args: unknown[]) {
			super(...args);
			this.#options = args;
		}
		#done(): void {
			if (depth > 0 || count >= limit || this.#fed.length > 3000) return;
			try {
				const line = `${name}\t${tidy(JSON.stringify(encode([this.#options, this.#fed])))}\t${tidy(JSON.stringify(encode(this.#told)))}`;
				if (seen.has(line) || line.length > 60_000) return;
				seen.add(line);
				count += 1;
				write(line);
			} catch (error) {
				if (!(error instanceof Unsupported)) throw error;
				skip(name, error.message);
			}
		}
		override feed(text: string, last?: boolean): unknown {
			const told = super.feed(text, last);
			this.#fed.push(last === undefined ? text : [text, last]);
			this.#told.push(structuredClone(told));
			if (last) this.#done();
			return told;
		}
		flush(): unknown {
			const told = super.flush!();
			this.#told.push(structuredClone(told));
			this.#done();
			return told;
		}
	};
}

/** Definitions that say what these methods do. */
const METHODS: Record<string, (own: unknown, arg: unknown) => unknown> = {
	array: own => [own, "[]"],
	optional: own => [own, "?"],
	describe: (own, text) => [own, "@", text],
	default: (own, value) => [own, "=", value],
	or: (own, other) => [own, "|", other],
};

const either = (parts: unknown): unknown => (parts as unknown[]).reduce((left, right) => [left, "|", right]);

/** Definitions that say what these functions of `type` do. */
const BUILDERS: Record<string, (...args: unknown[]) => unknown> = {
	array: item => [item, "[]"],
	tuple: items => items,
	unit: value => ["===", value],
	union: either,
	enumeration: values => either((values as unknown[]).map(value => ["===", value])),
	record: (_key, value) => ({ "[string]": value }),
};

/** Keeps the definition of a schema, and those of the schemas its methods make. */
function remember<T>(schema: T, definition: unknown): T {
	const made = schema as Record<string, unknown>;
	if (definitions.has(made)) return schema;
	definitions.set(made, definition);
	for (const [name, define] of Object.entries(METHODS)) {
		const method = made[name] as (...args: unknown[]) => unknown;
		if (typeof method !== "function") continue;
		const watched = (...args: unknown[]): unknown => remember(method.apply(made, args), define(schema, args[0]));
		Object.defineProperty(made, name, { value: watched, configurable: true, writable: true });
	}
	return schema;
}

const type = new Proxy(omptype.type, {
	apply(target, self, args) {
		const made = Reflect.apply(target, self, args) as object;
		return args.length === 1 ? remember(made, args[0]) : made;
	},
	get(target, name, self) {
		const own = Reflect.get(target, name, self);
		const define = BUILDERS[String(name)];
		return define ? (...args: unknown[]) => remember(own(...args), define(...args)) : own;
	},
});
const omptypeWithMemory = { ...omptype, type };
mock.module("@oh-my-pi/omptype", () => omptypeWithMemory);

if (path && !process.env.RECORD_KEEP) writeFileSync(path, "");
for (const [file, names] of Object.entries(CALLS)) {
	const full = `${import.meta.dir}/../src/${file}`;
	const original = { ...(await import(full)) } as Record<string, unknown>;
	const wrapped = { ...original };
	for (const spec of names) {
		const [name, limit] = spec.replace(/[*!]/, "").split(":") as [string, string | undefined];
		if (typeof original[name] !== "function") throw new Error(`${file} has no function ${name}`);
		if (spec.includes("*")) wrapped[name] = wrapScanner(name, original[name] as never, process.env.RECORD_ALL ? 1e9 : Number(limit ?? 100_000));
		else wrapped[name] = wrap(name, original[name] as (...args: unknown[]) => unknown, process.env.RECORD_ALL ? 1e9 : Number(limit ?? 100_000), spec.includes("!"));
	}
	mock.module(full, () => wrapped);
}
