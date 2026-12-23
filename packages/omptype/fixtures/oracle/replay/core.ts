// Records what upstream's tests do with the library, with upstream's answers.
import { IR_BRAND } from "../real/ir";
import { OmpErrors, OmpError } from "../real/errors";
import * as fs from "node:fs";

type Any = any;
export const log: { name: string; events: Any[] }[] = [{ name: "", events: [] }];
let depth = 0; // >0 while inside library code, whose own calls are not events
const push = (e: Any) => { if (depth === 0) log[log.length - 1].events.push(e); };
const handles = new WeakMap<object, { proxy: Any; id: number }>();
const raws = new WeakMap<object, Any>();
const ids = new WeakMap<object, number>();
let nextId = 1;
const fns: Any[] = [];
const fnIds = new WeakMap<object, { id: number; rec: Any }>();

/** Data properties only: reading a getter could evaluate a scope early. */
const vals = (o: Any): Any[] => Reflect.ownKeys(o).map(k => Object.getOwnPropertyDescriptor(o, k)!).filter(d => "value" in d && d.enumerable).map(d => d.value);
const isObj = (v: unknown): v is object => (typeof v === "object" && v !== null) || typeof v === "function";
const isSchema = (v: Any) => isObj(v) && IR_BRAND in (v as object);
const plain = (v: Any) => { const p = Object.getPrototypeOf(v); return p === Object.prototype || p === null; };

// Symbols compare by identity: a second symbol with the same description gets a number.
const symbols: symbol[] = [];
function symbolText(v: symbol): string {
	if (!symbols.includes(v)) symbols.push(v);
	const same = symbols.filter(x => String(x) === String(v)).indexOf(v);
	return same === 0 ? String(v) : `${String(v)}#${same}`;
}
export function encode(v: Any, seen: object[] = []): Any {
	if (v === undefined) return { $undefined: 0 };
	if (v === null || typeof v === "boolean") return v;
	if (typeof v === "string") return v.isWellFormed() ? v : { $illformed: [...Array(v.length).keys()].map(i => v.charCodeAt(i)) };
	if (typeof v === "number") return Number.isFinite(v) && !Object.is(v, -0) ? v : { $number: Object.is(v, -0) ? "-0" : String(v) };
	if (typeof v === "bigint") return { $bigint: String(v) };
	if (typeof v === "symbol") return { $symbol: symbolText(v) };
	const id = ids.get(v); if (id !== undefined) return { $ref: id };
	const h = handles.get(v); if (h) return { $ref: h.id };
	if (seen.includes(v)) return { $cycle: seen.length - seen.indexOf(v) };
	const s = [...seen, v];
	if (v instanceof OmpErrors) return { $errors: String(v), alt: undefined, list: [...v].map((e: Any) => ({ path: [...e.path].map(String).join("/"), message: e.message, code: e.code, expected: e.expected, actual: e.actual, problem: e.problem })) };
	if (v instanceof OmpError) return { $errors: v.message };
	if (typeof v === "function") {
		const f = fnIds.get(v); if (f) return { $fn: f.id };
		if (/^class[\s{]/.test(Function.prototype.toString.call(v)) || (v.prototype && Object.getOwnPropertyNames(v.prototype).length > 1)) return { $ctor: chain(v.prototype) };
		return { $function: v.name };
	}
	if (v instanceof Date) return { $date: Number.isNaN(v.valueOf()) ? "invalid" : v.toISOString() };
	if (v instanceof RegExp) return { $regex: [v.source, v.flags] };
	if (Array.isArray(v)) { const out: Any[] = []; for (let i = 0; i < v.length; i++) out.push(encode(v[i], s)); const extra = Reflect.ownKeys(v).filter(k => k !== "length" && !(typeof k === "string" && /^\d+$/.test(k))); if (extra.length) return { $array: [out, Object.fromEntries(extra.map(k => [typeof k === "symbol" ? symbolText(k) : k, encode((v as Any)[k], s)]))] }; return out; }
	const fields: Any = {};
	if (typeof FormData !== "undefined" && v instanceof FormData) { const list: Any[] = []; for (const [k, x] of v.entries()) list.push([k, x instanceof Blob ? { $instance: ["Blob", "File", "Object"], fields: {} } : encode(x, s)]); return { $instance: chain(Object.getPrototypeOf(v)), entries: list }; }
	for (const k of Reflect.ownKeys(v)) { const d = Object.getOwnPropertyDescriptor(v, k)!; if (!d.enumerable) continue; fields[typeof k === "symbol" ? symbolText(k) : k] = encode(v[k], s); }
	if (v instanceof Blob) return { $instance: ["Blob", "File", "Object"], fields: {} };
	if (plain(v)) return fields;
	return { $instance: chain(Object.getPrototypeOf(v)), text: v instanceof URL ? v.href : undefined, fields };
}
function chain(p: Any): string[] { if (p === File.prototype) return ["Blob", "File", "Object"]; const out: string[] = []; for (let q = p; q; q = Object.getPrototypeOf(q)) out.push(q.constructor?.name ?? ""); return out; }

/** Test callback → recording callback given to the library. */
function wrapFn(f: Any): Any {
	const known = fnIds.get(f); if (known) return (known as Any).g;
	const rec: Any = { id: fns.length, name: f.name, calls: [] };
	fns.push(rec);
	const body = function (this: Any, ...args: Any[]) {
		const ops: Any[] = [];
		const passed = args.map(a => (isCtx(a) ? spyCtx(a, ops) : wrapDeep(a)));
		const call: Any = { in: args.length === 0 ? null : args.map((a, i) => (i === 1 && isCtx(a) ? (a.path ? { $ctx: a.path.map(String) } : null) : encodeDeep(a))) };
		const d = depth; depth = 0;
		if (JSON.stringify(call.in).includes('{"$ref":')) push({ op: "enter", fn: rec.id, in: call.in });
		try {
			const out = f.apply(this, passed);
			call.out = encodeDeep(out);
			if (ops.length) call.ops = ops;
			return unwrapDeep(out, new Map(), false);
		} catch (e: Any) { call.err = err(e); if (ops.length) call.ops = ops; throw e; }
		finally { depth = d; if (!rec.calls.some((c: Any) => JSON.stringify(c) === JSON.stringify(call))) rec.calls.push(call); }
	};
	const g: Any = f.prototype ? body : (...a: Any[]) => body(...a);
	Object.defineProperty(g, "name", { value: f.name });
	const entry = { id: rec.id, rec, g };
	fnIds.set(f, entry as Any); fnIds.set(g, entry as Any);
	return g;
}
const isCtx = (a: Any) => (isObj(a) && !isSchema(a) && typeof (a as Any).addIssue === "function") || isObj(a) && !isSchema(a) && typeof (a as Any).error === "function" && typeof (a as Any).reject === "function";
function spyCtx(ctx: Any, ops: Any[]) {
	return new Proxy(ctx, { get(_t, k) { const v = ctx[k]; if (typeof v !== "function") return v; return (...a: Any[]) => { ops.push([k, ...a.map(x => encode(x))]); return v.apply(ctx, a); }; } });
}
const err = (e: Any) => (e?.arkErrors || e?.errors instanceof OmpErrors ? { name: e.name, message: e.message, invalid: true } : { name: e?.name ?? "", message: e?.message ?? String(e) });

function isUserClass(f: Any) { return typeof f === "function" && (/^class[\s{]/.test(Function.prototype.toString.call(f)) || (f.prototype && /\[native code\]/.test(Function.prototype.toString.call(f))) || (f.prototype && Object.getOwnPropertyNames(f.prototype).length > 1)); }
/** Arguments from the test: handles → raw values, callbacks → recording callbacks. */
export function unwrapDeep(v: Any, seen = new Map<Any, Any>(), wrapFns = true): Any {
	if (!isObj(v)) return v;
	if (raws.has(v)) return raws.get(v);
	if (seen.has(v)) return seen.get(v);
	if (typeof v === "function") return isUserClass(v) || isSchema(v) || !wrapFns ? v : wrapFn(v);
	if (Array.isArray(v)) { let changed = false; const out = v.map(x => { const y = unwrapDeep(x, seen, wrapFns); if (y !== x) changed = true; return y; }); return changed ? out : v; }
	if (!plain(v)) return v;
	seen.set(v, v);
	let changed = false; const out: Any = {};
	for (const k of Reflect.ownKeys(v)) { const x = v[k]; const y = unwrapDeep(x, seen, wrapFns); if (y !== x) changed = true; out[k] = y; }
	return changed ? out : v;
}
function wrapDeep(v: Any): Any {
	if (!isObj(v)) return v;
	if (isSchema(v)) return handle(v);
	if (Array.isArray(v) && v.some(x => isObj(x) && (isSchema(x) || (plain(x) && vals(x).some(isSchema))))) return v.map(wrapDeep);
	if (!Array.isArray(v) && plain(v) && vals(v).some(isSchema)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrapDeep(x)]));
	return v;
}
export function encodeDeep(v: Any): Any { return encode(v); }

function handle(raw: Any): Any {
	const known = handles.get(raw); if (known) return known.proxy;
	const id = nextId++;
	const proxy = member(raw, id, "");
	handles.set(raw, { proxy, id }); raws.set(proxy, raw); ids.set(proxy, id); 
	return proxy;
}
const SKIP = new Set(["ir", "$", "infer", "inferIn", "t", "resolver", "run", "then"]);
/** The raw value behind root/path, as something the test can use. */
function give(value: Any, root: number, path: string, self: Any): Any {
	if (!isObj(value) || value instanceof OmpErrors) return value;
	if (raws.has(value)) return value;
	const known = handles.get(value); if (known) return known.proxy;
	if (isSchema(value)) { const p = handle(value); push({ op: "get", on: root, key: path, res: handles.get(value)!.id }); return p; }
	if (Object.getOwnPropertySymbols(value).some(s => String(s).includes("omptype.generic")) && !isSchema(value)) { const p = handle(value); push({ op: "get", on: root, key: path, res: handles.get(value)!.id }); return p; }
	if (typeof value === "function" && isUserClass(value)) return value;
	if (typeof value === "function" || (plain(value) && vals(value).some(x => typeof x === "function"))) return member(value, root, path, self);
	return value;
}
function member(raw: Any, root: number, path: string, self?: Any): Any {
	const target = () => {};
	const p: Any = new Proxy(target, {
		apply(_t, thisArg, args) {
			const e: Any = { op: "call", on: root, m: path, args: args.map(a => null) };
			const real = args.map(a => unwrapDeep(a));
			e.args = args.map(encodeDeep);
			if (path === "map" || path === "distribute") push({ op: "begin", on: root, m: path });
			const d = depth; depth = 1;
			let out: Any, thrown: Any, threw = false;
			try { out = Reflect.apply(raw, self ?? unwrapDeep(thisArg), real); } catch (x) { thrown = x; threw = true; } finally { depth = d; }
			if (threw) { e.err = err(thrown); push(e); throw thrown; }
			const wrapped = result(out, path === "assert" || path === "from" || (path === "" && (isSchema(raw) || root > 0)));
			e.res = encodeDeep(out);
			push(e);
			return wrapped;
		},
		has: (_t, k) => k in raw,
		get(_t, k) {
			if (typeof k === "symbol") return raw[k];
			const d = depth; depth = 1; let value: Any;
			try { value = raw[k]; } finally { depth = d; }
			if (SKIP.has(k)) return value;
			const full = path === "" ? k : `${path}.${k}`;
			const given = give(value, root, full, raw);
			if (given === value && !(typeof value === "function") && value !== undefined && !["length", "name", "prototype", "constructor", "toJSON"].includes(k)) push({ op: "get", on: root, key: full, val: encodeDeep(value) });
			return given;
		},
		ownKeys: () => Reflect.ownKeys(raw).filter(k => Object.prototype.propertyIsEnumerable.call(raw, k)),
		getOwnPropertyDescriptor(_t, k) { return Object.hasOwn(raw, k) ? { value: p[k], enumerable: Object.prototype.propertyIsEnumerable.call(raw, k), configurable: true, writable: true } : undefined; },
		getPrototypeOf: () => Object.getPrototypeOf(raw),
	});
	raws.set(p, raw);
	return p;
}
function result(out: Any, data = false): Any {
	if (!isObj(out) || out instanceof OmpErrors) return out;
	if (raws.has(out)) return out;
	if (isSchema(out) || typeof out === "function") return isUserClass(out) && !isSchema(out) ? out : handle(out);
	if (data) return out;
	if (Array.isArray(out)) return wrapDeep(out);
	if (Object.getOwnPropertySymbols(out).some(s => String(s).includes("moduleScope"))) return handle(out);
	if (plain(out) && vals(out).some(x => typeof x === "function" || isSchema(x))) return handle(out);
	if (plain(out) && vals(out).some(x => isObj(x) && plain(x) && vals(x).some(y => isSchema(y)))) return handle(out);
	return out;
}
/** A library export the test uses. Root ids are negative. */
export function root(raw: Any, id: number): Any { const p = member(raw, id, ""); return p; }
export function save() {
	const file = process.env.REC_OUT!;
	fs.writeFileSync(file, JSON.stringify({ tests: log, fns }));
}
import { afterAll } from "bun:test";
afterAll(save);
