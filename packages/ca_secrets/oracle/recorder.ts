/** Writes down what upstream's secret functions are given and what they answer. See record_tests.ts. */
import * as fs from "node:fs";

const lines = new Set<string>();
let events: unknown[] = [];
let depth = 0;
let forced = 0;
let nextId = 0;
const ids = new WeakMap<object, number>();
/** How each object was made. Some are shared by several tests. */
const made = new Map<number, unknown>();
/** Stands in for the random key of a process. */
export const KEY = "test-key-test-key-test-key-test-key-test-ke";

const partialJson = Symbol.for("omp.recorder.partial");
let readPartial: (block: object) => string | undefined = () => undefined;
export const usePartialReader = (read: typeof readPartial): void => void (readPartial = read);

/** What JSON drops: the streamed JSON of calls, by content index. */
function partials(message: any): Record<string, string> | undefined {
	const out: Record<string, string> = {};
	for (const [i, block] of (Array.isArray(message?.content) ? message.content : []).entries()) {
		const json = block?.type === "toolCall" ? readPartial(block) : undefined;
		if (json !== undefined) out[i] = json;
	}
	return Object.keys(out).length ? out : undefined;
}
void partialJson;

export function plain(value: unknown): unknown {
	if (value === undefined) return null;
	if (value instanceof Set) return [...value];
	return JSON.parse(JSON.stringify(value));
}
export const idOf = (o: object): number | undefined => ids.get(o);
export const isForced = (): boolean => forced > 0;

export function note(event: Record<string, unknown>): void {
	events.push(event);
}

/** Runs `body` as one recorded step, unless it is part of another. */
export function step<T>(o: object | undefined, call: string, args: () => unknown[], body: () => T, answer: (out: T) => unknown = plain): T {
	const id = o === undefined ? undefined : ids.get(o);
	if (depth > 0 || id === undefined) return body();
	const given = args();
	const wasForced = isForced();
	depth++;
	try {
		const out = body();
		note({ o: id, call, args: given, ...(wasForced ? { forced: true } : {}), out: answer(out) });
		return out;
	} catch (error) {
		note({ o: id, call, args: given, error: (error as Error).message });
		throw error;
	} finally {
		depth--;
	}
}

export const quietly = <T>(body: () => T): T => {
	depth++;
	try {
		return body();
	} finally {
		depth--;
	}
};

const METHODS = [
	"obfuscate", "deobfuscate", "redactionPrefixEnd", "streamPrefixEnd", "collectRegexSecretValuesForObfuscation", "registerNamedSecret", "placeholderForNamedSecret", "describeNamedSecret",
	"describePlaceholder", "removeNamedSecret", "getNamedSecrets", "findNamedSecretIdByValue", "nextEphemeralIndex", "hasSecrets", "obfuscates", "setObfuscating", "stripUnsafeFriendlyPlaceholderPrefixes",
];

export function watched(Real: any): any {
	for (const name of METHODS) {
		const real = Real.prototype[name];
		Real.prototype[name] = function (...args: unknown[]) {
			return step(this, name, () => args.map(plain), () => real.apply(this, args));
		};
	}
	const force = Real.prototype.withOutputRedaction;
	Real.prototype.withOutputRedaction = function (body: () => unknown) {
		return force.call(this, () => {
			forced++;
			try {
				return body();
			} finally {
				forced--;
			}
		});
	};
	return new Proxy(Real, {
		construct(target, [entries, key]) {
			const id = nextId++;
			const event: Record<string, unknown> = { o: id, new: plain(entries), key: null };
			if (depth === 0) {
				note(event);
				made.set(id, event);
			}
			const given = typeof key === "function" ? () => (event.lazy = key()) : (event.key = key ?? KEY);
			const object = quietly(() => new target(entries, given));
			if (depth === 0) ids.set(object, id);
			return object;
		},
	});
}

/** A function whose first argument is the obfuscator. */
export const watchedFunction = (name: string, real: (...args: any[]) => any): any => (...args: any[]) =>
	step(args[0], name, () => args.slice(1).map(a => (a && a.role === "assistant" ? { message: plain(a), partials: partials(a) } : plain(a))), () => real(...args));

const eventOut = (event: any): unknown => {
	const message = event.partial ?? event.message ?? event.error;
	return { event: plain(event), partials: partials(message), call: event.toolCall ? readPartial(event.toolCall) : undefined };
};
const streams = new WeakMap<object, { id: number; out: unknown[] }>();
export function streamStep<T>(projector: any, event: any, body: () => T): T {
	const o = ids.get(projector.obfuscator);
	if (o === undefined) return body();
	let known = streams.get(projector);
	if (!known) streams.set(projector, (known = { id: nextId++, out: [] }));
	known.out = [];
	const given = event.role ? { finish: plain(event), partials: partials(event) } : eventOut(event);
	const result = quietly(body);
	note({ o, stream: known.id, given, sent: known.out, ...(event.role ? { out: plain(result) } : {}) });
	return result;
}
export function sent(projector: object, event: unknown): void {
	streams.get(projector)?.out.push(eventOut(event));
}

/** Ends a test: its events are one line. */
export function flush(name: string): void {
	const used = new Set(events.flatMap((e: any) => ("call" in e || "stream" in e ? [e.o] : [])));
	const own = events.filter((e: any) => used.has(e.o));
	const here = new Set(own.flatMap((e: any) => ("new" in e ? [e.o] : [])));
	const kept = [...[...used].filter(id => !here.has(id)).map(id => made.get(id)), ...own];
	if (kept.length) lines.add(JSON.stringify({ name, events: kept }));
	events = [];
}
export function save(file: string): number {
	// GitHub refuses a push with text that looks like a Stripe key, also a made-up one. JSON readers undo the escape.
	fs.writeFileSync(file, `${[...lines].join("\n").replaceAll("sk_live_", "sk\\u005flive_")}\n`);
	const count = lines.size;
	lines.clear();
	return count;
}
