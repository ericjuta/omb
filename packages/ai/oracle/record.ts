/**
 * Records what upstream's functions return, for `replay_tests.blood`.
 *
 * As a preload of `bun test` it wraps the functions that `calls.ts` names for the recording `RECORD`, and writes down
 * every call that upstream's own tests make. The generators use it for calls of their own. One line per call: function, arguments, result, the last two
 * in the JSON of `encode`. `$model` lines hold the models that calls refer to. The clock stands still during a call.
 */
import "./offline_only";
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
	if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) throw new Unsupported("not finite, or -0");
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
		else if (value.type === "toolCall" && key === "arguments" && item && Object.values(item).includes(undefined)) throw new Unsupported("an undefined argument");
		// Notes of one provider's parser, which upstream's tests leave on the calls.
		else if (value.type === "toolCall" && (key === "partialArgs" || key === "streamIndex")) continue;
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
		if (Date.now() !== NOW && given) {
			given = undefined;
			skip(name, "a test with a clock of its own");
		}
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
			// Some streams flush between pieces.
			this.#fed.push(null);
			this.#told.push(structuredClone(told));
			this.#done();
			return told;
		}
	};
}

/** `createInbandScanner`: its scanners are recorded with the dialect as the first option. */
function wrapScannerFactory(name: string, create: (dialect: string, options?: unknown) => Scanner, limit: number): unknown {
	const Recorded = wrapScanner(
		name,
		class {
			#inner: Scanner;
			constructor(...args: unknown[]) {
				// Upstream works this one out from the tools that are recorded.
				this.#inner = create(args[0] as string, args[1]);
			}
			feed(text: string): unknown {
				return this.#inner.feed(text);
			}
			flush(): unknown {
				return this.#inner.flush!();
			}
		} as never,
		limit,
	) as new (...args: unknown[]) => Scanner;
	return (dialect: string, options?: Record<string, unknown>) => {
		const { stringArgs, ...shown } = options ?? {};
		if (stringArgs !== undefined && shown.tools === undefined) return create(dialect, options);
		return new Recorded(dialect, shown);
	};
}

type Stream = AsyncIterable<unknown> & { push(event: unknown): void; result(): Promise<unknown> };

/** What an event of a reply says besides the message, which `partial` keeps when it is asked for. */
function shownEvent(event: Record<string, unknown>, partial: boolean): unknown {
	const { partial: message, message: whole, error, ...rest } = event;
	const now = message ?? whole ?? error;
	return structuredClone(encode(partial ? { ...rest, message: now } : rest));
}

/**
 * A function that makes a stream from a stream. Recorded are the events it read, each with the message as it was then,
 * and the events it wrote with the final message.
 */
function wrapStream(name: string, original: (...args: unknown[]) => Stream, limit: number): (...args: unknown[]) => Stream {
	let count = 0;
	return (inner, ...others) => {
		const read: unknown[] = [];
		const written: unknown[] = [];
		let odd = false;
		const note = (to: unknown[], event: unknown, partial: boolean): void => {
			try {
				to.push(shownEvent(event as Record<string, unknown>, partial));
			} catch {
				odd = true;
			}
		};
		const source = inner as Stream;
		const watched = new Proxy(source, {
			get(target, key) {
				if (key === Symbol.asyncIterator) {
					return async function* () {
						for await (const event of target) {
							note(read, event, true);
							yield event;
						}
					};
				}
				const value = Reflect.get(target, key, target);
				return typeof value === "function" ? value.bind(target) : value;
			},
		});
		const out = original(watched, ...others);
		const push = out.push.bind(out);
		out.push = event => {
			note(written, event, false);
			push(event);
			const { type, message, error } = event as { type: string; message?: unknown; error?: unknown };
			if ((type !== "done" && type !== "error") || odd || count >= limit) return;
			try {
				const given = encode([others.map(arg => (typeof arg === "function" ? undefined : arg)), read]);
				const line = `${name}\t${tidy(JSON.stringify(given))}\t${tidy(JSON.stringify(encode({ events: written, message: message ?? error })))}`;
				if (seen.has(line) || line.length > 60_000) return;
				seen.add(line);
				count += 1;
				write(line);
			} catch (error_) {
				if (!(error_ instanceof Unsupported)) throw error_;
				skip(name, error_.message);
			}
		};
		return out;
	};
}

type Detector = { push(delta: string): string | null; flush(): string | null; loopStart: number };

/** A detector of loops: what it said to each piece, up to the first loop. `null` stands for a flush. */
function wrapDetector(name: string, original: new (...args: unknown[]) => Detector, limit: number): unknown {
	let count = 0;
	return class extends original {
		#options: unknown[];
		#fed: (string | null)[] = [];
		#over = false;
		constructor(...args: unknown[]) {
			super(...args);
			this.#options = args;
		}
		#note(piece: string | null, said: string | null): void {
			if (this.#over) return;
			this.#fed.push(piece);
			if (said === null && piece !== null) return;
			this.#over = said !== null;
			const line = `${name}\t${tidy(JSON.stringify([this.#options, this.#fed]))}\t${JSON.stringify([said, said === null ? 0 : this.loopStart])}`;
			if (seen.has(line) || line.length > 60_000 || count >= limit || !this.#fed.every(text => text === null || text.isWellFormed())) return;
			seen.add(line);
			count += 1;
			write(line);
		}
		override push(delta: string): string | null {
			const said = super.push(delta);
			this.#note(delta, said);
			return said;
		}
		override flush(): string | null {
			const said = super.flush();
			this.#note(null, said);
			return said;
		}
	};
}

/**
 * `withThinkingLoopGuard`: the events of each attempt with the message as it was, the messages that the second one was
 * given besides, and the events that came out with the final message.
 */
function wrapGuard(name: string, original: (...args: unknown[]) => Stream, limit: number): (...args: unknown[]) => Stream {
	let count = 0;
	return (model, context, options, dispatch) => {
		const attempts: unknown[][] = [];
		const added: unknown[] = [];
		const written: unknown[] = [];
		let odd = false;
		let last: unknown;
		const note = (to: unknown[], event: unknown, partial: boolean): void => {
			try {
				to.push(shownEvent(event as Record<string, unknown>, partial));
			} catch {
				odd = true;
			}
		};
		const out = original(model, context, options, (given: { messages: unknown[] }, own: unknown) => {
			const events: unknown[] = [];
			attempts.push(events);
			const before = (context as { messages: unknown[] }).messages.length;
			if (attempts.length > 1) added.push(...structuredClone(given.messages.slice(before)));
			const inner = (dispatch as (...args: unknown[]) => Stream)(given, own);
			last = new Proxy(inner, {
				get(target, key) {
					if (key === Symbol.asyncIterator) {
						return async function* () {
							for await (const event of target) {
								note(events, event, true);
								yield event;
							}
						};
					}
					const value = Reflect.get(target, key, target);
					return typeof value === "function" ? value.bind(target) : value;
				},
			});
			return last as Stream;
		});
		// Without a guard the provider's own stream comes back.
		const bare = out === last;
		const push = out.push.bind(out);
		out.push = event => {
			note(written, event, false);
			push(event);
			const { type, message, error } = event as { type: string; message?: unknown; error?: unknown };
			if ((type !== "done" && type !== "error") || odd || count >= limit || attempts.length === 0) return;
			try {
				const guard = (options as { loopGuard?: unknown } | undefined)?.loopGuard;
				const line = `${name}\t${tidy(JSON.stringify(encode([{ ...(model as object) }, guard, bare ? [] : attempts, added])))}\t${bare ? "no guard" : tidy(JSON.stringify(encode({ events: written, message: message ?? error })))}`;
				if (seen.has(line) || line.length > 60_000) return;
				seen.add(line);
				count += 1;
				write(line);
			} catch (error_) {
				if (!(error_ instanceof Unsupported)) throw error_;
				skip(name, error_.message);
			}
		};
		return out;
	};
}

/** A class whose objects answer to one method: every input so far and the last answer. */
function wrapAnswers(name: string, method: string, original: new (...args: unknown[]) => object, limit: number, shown: (options: unknown[], input: unknown) => [unknown[], unknown]): unknown {
	let count = 0;
	return class extends (original as new (...args: unknown[]) => Record<string, (input: unknown) => unknown>) {
		constructor(...args: unknown[]) {
			super(...args);
			const fed: unknown[] = [];
			const told: unknown[] = [];
			const answer = super[method] as (input: unknown) => unknown;
			let odd = false;
			Object.defineProperty(this, method, {
				value: (input: unknown) => {
					const said = answer.call(this, input);
					try {
						const [options, given] = shown(args, input);
						fed.push(structuredClone(encode(given)));
						told.push(structuredClone(encode(said ?? null)));
						const line = `${name}\t${tidy(JSON.stringify([encode(options), fed]))}\t${tidy(JSON.stringify(told))}`;
						// The longest run of an object says all that the shorter ones do; only runs with a find are kept.
						if (odd || said === null || said === undefined || count >= limit || line.length > 60_000 || seen.has(line)) return said;
						seen.add(line);
						count += 1;
						write(line);
					} catch (error) {
						if (!(error instanceof Unsupported)) throw error;
						odd = true;
						skip(name, error.message);
					}
					return said;
				},
			});
		}
	};
}

/** `applyGlyphCodec`: what it made of the context, and the replies that were decoded with it. */
function wrapGlyphCodec(name: string, original: (context: unknown) => { context: unknown; active: boolean; wrap(inner: Stream): Stream }, limit: number): unknown {
	let count = 0;
	const decode = wrapStream("glyphReply", (inner, codec) => (codec as { wrap(inner: Stream): Stream }).wrap(inner as Stream), limit);
	return (context: unknown) => {
		// A context that was encoded before carries a mark of its own, which no recording shows.
		if (Object.getOwnPropertySymbols(context as object).length > 0) return original(context);
		const codec = original(context);
		const own = codec.wrap.bind(codec);
		const active = codec.active;
		try {
			const line = `${name}\t${tidy(JSON.stringify([encode(context)]))}\t${tidy(JSON.stringify(encode({ active, context: codec.context })))}`;
			if (count < limit && line.length < 60_000 && !seen.has(line)) {
				seen.add(line);
				count += 1;
				write(line);
			}
		} catch (error) {
			if (!(error instanceof Unsupported)) throw error;
			skip(name, error.message);
		}
		const plain = Object.create(null) as { wrap(inner: Stream): Stream };
		Object.defineProperty(plain, "wrap", { value: own, enumerable: false });
		codec.wrap = inner => (codec.active ? decode(inner, plain) : own(inner));
		return codec;
	};
}

/** `getDialectDefinition`: the calls of what it returns are recorded with the dialect as their first argument. */
function wrapDefinitions(get: (dialect: string) => Record<string, unknown>, limit: number): unknown {
	const made = new Map<string, unknown>();
	return (dialect: string) => {
		const known = made.get(dialect);
		if (known) return known;
		const own = get(dialect);
		const out: Record<string, unknown> = { ...own };
		for (const name of ["renderToolCall", "renderAssistantToolCalls", "renderToolResults", "renderThinking", "renderTranscript"]) {
			const recorded = wrap(name, (_dialect, ...args) => (own[name] as (...args: unknown[]) => unknown)(...args), limit);
			out[name] = (...args: unknown[]) => recorded(dialect, ...args);
		}
		made.set(dialect, out);
		return out;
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
		const most = process.env.RECORD_ALL ? 1e9 : Number(limit ?? 100_000);
		if (name === "createInbandScanner") wrapped[name] = wrapScannerFactory(name, original[name] as never, most);
		else if (name === "ToolInputLoopDetector") wrapped[name] = wrapAnswers(name, "push", original[name] as never, most, (options, input) => [options, input]);
		else if (name === "ToolCallLoopGuard") {
			wrapped[name] = wrapAnswers(name, "recordTurn", original[name] as never, most, ([options], input) => {
				const { exemptionAlias, ...rest } = options as { exemptionAlias?: (call: unknown) => string | undefined; exemptTools: string[] };
				const calls = (input as { message: { content: { type: string; id: string }[] } }).message.content.filter(part => part.type === "toolCall");
				const exempt = calls.filter(call => rest.exemptTools.includes(exemptionAlias?.(call) ?? "")).map(call => call.id);
				return [[rest], { ...(input as object), exempt }];
			});
		} else if (name === "applyGlyphCodec") wrapped[name] = wrapGlyphCodec(name, original[name] as never, most);
		else if (name.endsWith("Detector")) wrapped[name] = wrapDetector(name, original[name] as never, most);
		else if (name === "withThinkingLoopGuard") wrapped[name] = wrapGuard(name, original[name] as never, most);
		else if (name.startsWith("wrap")) wrapped[name] = wrapStream(name, original[name] as never, most);
		else if (name === "getDialectDefinition") wrapped[name] = wrapDefinitions(original[name] as never, most);
		else if (spec.includes("*")) wrapped[name] = wrapScanner(name, original[name] as never, most);
		else wrapped[name] = wrap(name, original[name] as (...args: unknown[]) => unknown, most, spec.includes("!"));
	}
	mock.module(full, () => wrapped);
}
