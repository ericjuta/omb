/** A stand-in for `bun:test` that runs tests and checks nothing. See record_tests.ts. */
type Body = (...args: unknown[]) => unknown;
interface Scope { before: Body[]; after: Body[] }
const scopes: Scope[] = [{ before: [], after: [] }];
let queue: { name: string; body: Body; scopes: Scope[] }[] = [];

/** Accepts any chain of matchers. */
const anything: unknown = new Proxy(() => {}, { get: (_, key) => (key === "then" ? undefined : anything), apply: () => anything });
export const expect = Object.assign(
	(value: unknown) => {
		if (typeof value === "function") {
			try {
				const out = (value as Body)();
				if (out instanceof Promise) out.catch(() => {});
			} catch {}
		}
		if (value instanceof Promise) return new Proxy({}, { get: () => new Proxy({}, { get: () => () => value.then(() => {}, () => {}) }) });
		return anything;
	},
	{ objectContaining: (x: unknown) => x, arrayContaining: (x: unknown) => x, stringContaining: (x: unknown) => x, stringMatching: (x: unknown) => x, any: (x: unknown) => x, anything: () => null },
);

const add = (name: string, body: Body) => void queue.push({ name, body, scopes: [...scopes] });
const each = (define: (name: string, body: Body) => void) => (rows: readonly unknown[]) => (name: string, body: Body) => {
	for (const row of rows) define(name, () => (Array.isArray(row) ? body(...row) : body(row)));
};
const nothing = Object.assign(() => {}, { each: () => () => {} });
export const test = Object.assign(add, { each: each(add), skip: nothing, todo: nothing, only: add, serial: add, concurrent: add, skipIf: (yes: boolean) => (yes ? nothing : add), if: (yes: boolean) => (yes ? add : nothing) });
export const it = test;
const group = (_name: string, body: Body): void => {
	scopes.push({ before: [], after: [] });
	body();
	scopes.pop();
};
export const describe = Object.assign(group, { each: each(group), skip: nothing, only: group, skipIf: (yes: boolean) => (yes ? nothing : group), if: (yes: boolean) => (yes ? group : nothing) });
export const beforeEach = (body: Body): void => void scopes.at(-1)!.before.push(body);
export const afterEach = (body: Body): void => void scopes.at(-1)!.after.unshift(body);
export const beforeAll = beforeEach;
export const afterAll = afterEach;
export const setSystemTime = (): void => {};

const restores: (() => void)[] = [];
export const mock = Object.assign(
	(body: Body = () => undefined) => {
		let now = body;
		const calls: unknown[][] = [];
		const fn = Object.assign((...args: unknown[]) => (calls.push(args), now(...args)), {
			mock: { calls },
			mockImplementation: (next: Body) => ((now = next), fn),
			mockReturnValue: (value: unknown) => ((now = () => value), fn),
			mockResolvedValue: (value: unknown) => ((now = async () => value), fn),
			mockRestore: () => {},
			mockClear: () => void (calls.length = 0),
		});
		return fn;
	},
	{ restore: () => { for (const undo of restores.splice(0)) undo(); }, module: () => {} },
);
export const spyOn = (target: Record<string, unknown>, key: string): unknown => {
	const original = target[key] as Body;
	const fn = mock((...args) => original.apply(target, args));
	target[key] = fn;
	restores.push(() => (target[key] = original));
	return fn;
};
export const jest = { fn: mock, spyOn, useFakeTimers: () => jest, useRealTimers: () => jest, advanceTimersByTime: () => {}, restoreAllMocks: mock.restore };
export const vi = jest;

/** Runs what was defined since the last call and says how much of it threw. */
export async function run(): Promise<string> {
	const now = queue;
	queue = [];
	let failed = 0;
	for (const { body, scopes: around } of now) {
		const limit = new Promise((_, reject) => setTimeout(() => reject(new Error("too slow")), 5000).unref());
		try {
			await Promise.race([limit, (async () => {
				for (const scope of around) for (const hook of scope.before) await hook();
				await body(() => {});
			})()]);
		} catch {
			failed++;
		}
		try {
			for (const scope of around.toReversed()) for (const hook of scope.after) await hook();
		} catch {}
		mock.restore();
	}
	scopes[0] = { before: [], after: [] };
	return `${now.length} tests, ${failed} stopped early`;
}
