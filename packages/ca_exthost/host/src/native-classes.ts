/**
 * The native addon's classes. Their instances live in omb: `native.new` or any native answer
 * `{"$native": class, "id": n}` names one, `native.member` uses it, and `native.free` follows when
 * this process has forgotten it.
 */
import nativeSurface from "omb-native-functions";
import { call, callSync, notify } from "./host";

interface NativeClass {
	/** Members by how they answer; static ones are functions named `Class.member`. */
	readonly sync: readonly string[];
	readonly async: readonly string[];
	readonly getters: readonly string[];
	readonly staticSync: readonly string[];
	readonly staticAsync: readonly string[];
}

const REF = "$native";
const ids = new WeakMap<object, number>();
const classes = new Map<string, new (...args: unknown[]) => object>();
const forgotten = new FinalizationRegistry<number>(id => notify("native.free", { id }));

function adopt(instance: object, id: number): void {
	ids.set(instance, id);
	forgotten.register(instance, id);
}

function toRef(value: unknown, depth = 2): unknown {
	if (typeof value !== "object" || value === null) return value;
	const id = ids.get(value);
	if (id !== undefined) return { [REF]: value.constructor.name, id };
	if (depth === 0 || Object.getPrototypeOf(value) !== Object.prototype) return value;
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toRef(item, depth - 1)]));
}

/** An answer with the instance it names, or as it is. */
function fromRef(value: unknown): unknown {
	if (typeof value !== "object" || value === null || !Object.hasOwn(value, REF)) return value;
	const { [REF]: name, id } = value as { [REF]: string; id: number };
	const instance = Object.create(classes.get(name)!.prototype) as object;
	adopt(instance, id);
	return instance;
}

/** Arguments with every native instance in them, also inside an options record, as a reference. */
const refs = (args: unknown[]): unknown[] => args.map(arg => toRef(arg));

export const nativeSync = (name: string, args: unknown[]): unknown => fromRef(callSync("native", { name, args: refs(args) }));
export const nativeAsync = async (name: string, args: unknown[]): Promise<unknown> =>
	fromRef(await call("native", { name, args: refs(args) }));

function define(name: string, members: NativeClass): new (...args: unknown[]) => object {
	const { [name]: Class } = {
		[name]: class {
			constructor(...args: unknown[]) {
				adopt(this, callSync("native.new", { class: name, args: refs(args) }) as number);
			}
		},
	} as Record<string, new (...args: unknown[]) => object>;
	const params = (self: object, member: string, args: unknown[]) => {
		const id = ids.get(self);
		if (id === undefined) throw new TypeError(`Illegal invocation of ${name}.${member}`);
		return { id, member, args: refs(args) };
	};
	const method = (value: unknown) => ({ value, writable: true, configurable: true });
	for (const member of members.sync)
		Object.defineProperty(
			Class!.prototype,
			member,
			method(function (this: object, ...args: unknown[]) {
				return fromRef(callSync("native.member", params(this, member, args)));
			}),
		);
	for (const member of members.async)
		Object.defineProperty(
			Class!.prototype,
			member,
			method(async function (this: object, ...args: unknown[]) {
				return fromRef(await call("native.member", params(this, member, args)));
			}),
		);
	for (const member of members.getters)
		Object.defineProperty(Class!.prototype, member, {
			configurable: true,
			get(this: object) {
				return fromRef(callSync("native.member", { ...params(this, member, []), get: true }));
			},
		});
	for (const member of members.staticSync) Object.defineProperty(Class, member, method((...args: unknown[]) => nativeSync(`${name}.${member}`, args)));
	for (const member of members.staticAsync) Object.defineProperty(Class, member, method((...args: unknown[]) => nativeAsync(`${name}.${member}`, args)));
	return Class!;
}

export function nativeClasses(): Record<string, unknown> {
	for (const [name, members] of Object.entries(nativeSurface.classes as unknown as Record<string, NativeClass>))
		classes.set(name, define(name, members));
	return Object.fromEntries(classes);
}
