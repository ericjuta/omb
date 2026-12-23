/**
 * Values JSON cannot hold, as tag objects `{"__rpc": <tag>, ...}`.
 *
 * Upstream's RpcLink already tags functions, signals, promises, live objects and errors, and wraps
 * records that carry their own `__rpc` key in `esc`. It leaves to structured clone what this file
 * adds: `undef`, `num`, `big`, `date`, `bytes`, `map`, `set`, `re`. PROTOCOL.md section 3 is the
 * reference for both.
 */
export const TAG = "__rpc";

type Dict = Record<string, unknown>;

/** Typed arrays and buffers by the name that travels in a `bytes` tag; absent means `Uint8Array`. */
const VIEWS: Readonly<Record<string, new (buffer: ArrayBuffer) => ArrayBufferView>> = {
	Int8Array,
	Uint8ClampedArray,
	Int16Array,
	Uint16Array,
	Int32Array,
	Uint32Array,
	Float32Array,
	Float64Array,
	BigInt64Array,
	BigUint64Array,
	DataView,
};

function isRecord(value: object): value is Dict {
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
}

function packNumber(value: number): unknown {
	if (Number.isFinite(value) && !Object.is(value, -0)) return value;
	return { [TAG]: "num", v: Object.is(value, -0) ? "-0" : String(value) };
}

function base64(buffer: ArrayBufferLike, offset: number, length: number): string {
	return Buffer.from(buffer, offset, length).toString("base64");
}

/** `value` with every value JSON would lose replaced by its tag. Copies only what changes. */
export function pack(value: unknown): unknown {
	switch (typeof value) {
		case "undefined":
			return { [TAG]: "undef" };
		case "number":
			return packNumber(value);
		case "bigint":
			return { [TAG]: "big", v: value.toString() };
		case "function":
		case "symbol":
			throw new TypeError(`Cannot send a ${typeof value} to omb here`);
		case "object":
			return value === null ? null : packObject(value);
	}
	return value;
}

function packObject(value: object): unknown {
	if (Array.isArray(value)) {
		let copy: unknown[] | undefined;
		for (let i = 0; i < value.length; i++) {
			const item = value[i];
			const packed = pack(item);
			if (packed !== item && !copy) copy = value.slice(0, i);
			copy?.push(packed);
		}
		return copy ?? value;
	}
	if (isRecord(value)) {
		let copy: Dict | undefined;
		for (const key in value) {
			const item = value[key];
			// An absent field and an `undefined` one are the same to the other side.
			if (item === undefined) continue;
			const packed = pack(item);
			if (packed !== item) {
				copy ??= { ...value };
				copy[key] = packed;
			}
		}
		const result = copy ?? value;
		// JSON.stringify would call a `toJSON` that is data to us; none can be here, functions are refused.
		return result;
	}
	if (value instanceof Date) return { [TAG]: "date", v: Number.isNaN(value.getTime()) ? null : value.getTime() };
	if (value instanceof Map) return { [TAG]: "map", v: Array.from(value, ([k, v]) => [pack(k), pack(v)]) };
	if (value instanceof Set) return { [TAG]: "set", v: Array.from(value, pack) };
	if (value instanceof RegExp) return { [TAG]: "re", v: value.source, f: value.flags };
	if (ArrayBuffer.isView(value)) {
		const v = base64(value.buffer, value.byteOffset, value.byteLength);
		if (value instanceof Uint8Array) return { [TAG]: "bytes", v };
		return { [TAG]: "bytes", v, k: value.constructor.name };
	}
	if (value instanceof ArrayBuffer || value instanceof SharedArrayBuffer)
		return { [TAG]: "bytes", v: base64(value, 0, value.byteLength), k: "ArrayBuffer" };
	throw new TypeError(`Cannot send a ${value.constructor?.name ?? "class"} instance to omb`);
}

function unpackBytes(tag: Dict): unknown {
	const buffer = Buffer.from(String(tag.v), "base64");
	if (tag.k === undefined) return new Uint8Array(buffer);
	const own = new Uint8Array(buffer).buffer;
	if (tag.k === "ArrayBuffer") return own;
	const View = VIEWS[String(tag.k)];
	if (!View) throw new Error(`Unknown byte view ${String(tag.k)}`);
	return new View(own);
}

/** The inverse of {@link pack}, in place. Leaves upstream's own tags for RpcLink. */
export function unpack(value: unknown): unknown {
	if (typeof value !== "object" || value === null) return value;
	if (Array.isArray(value)) {
		for (let i = 0; i < value.length; i++) {
			const item: unknown = value[i];
			if (typeof item === "object" && item !== null) value[i] = unpack(item);
		}
		return value;
	}
	const record = value as Dict;
	switch (Object.hasOwn(record, TAG) ? record[TAG] : undefined) {
		case "undef":
			return undefined;
		case "num":
			return Number(record.v);
		case "big":
			return BigInt(String(record.v));
		case "date":
			return new Date(record.v === null ? Number.NaN : Number(record.v));
		case "bytes":
			return unpackBytes(record);
		case "map":
			return new Map((unpack(record.v) as Array<[unknown, unknown]>).map(([k, v]) => [k, v]));
		case "set":
			return new Set(unpack(record.v) as unknown[]);
		case "re":
			return new RegExp(String(record.v), String(record.f ?? ""));
		case "esc":
			// The wrapped record's own `__rpc` key is data.
			unpackFields(record.v as Dict);
			return record;
	}
	unpackFields(record);
	return record;
}

function unpackFields(record: Dict): void {
	for (const key in record) {
		const item = record[key];
		if (typeof item !== "object" || item === null) continue;
		const next = unpack(item);
		if (next !== item) record[key] = next;
	}
}

/** {@link pack} for data that bypasses RpcLink: also escapes records with their own `__rpc` key and carries errors. */
export function packData(value: unknown): unknown {
	return pack(escapeData(value));
}

function escapeData(value: unknown): unknown {
	if (typeof value !== "object" || value === null) return value;
	if (Array.isArray(value)) {
		const next = value.map(escapeData);
		return next.some((item, i) => item !== value[i]) ? next : value;
	}
	if (value instanceof Error)
		return { [TAG]: "err", name: value.name, message: value.message, ...(value.stack ? { stack: value.stack } : {}) };
	if (value instanceof Map) return new Map(Array.from(value, ([k, v]) => [escapeData(k), escapeData(v)]));
	if (value instanceof Set) return new Set(Array.from(value, escapeData));
	if (!isRecord(value)) return value;
	let copy: Dict | undefined;
	for (const key in value) {
		const next = escapeData(value[key]);
		if (next !== value[key]) (copy ??= { ...value })[key] = next;
	}
	const result = copy ?? value;
	return Object.hasOwn(value, TAG) ? { [TAG]: "esc", v: result } : result;
}
