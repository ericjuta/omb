/**
 * Stands in for the loader of upstream's native addon (packages/natives/native/loader-state.js).
 *
 * The addon is 170 MB of Rust that omb replaces with Blood, so its functions are calls into omb:
 * a synchronous one blocks on `native`, an asynchronous one does not. Its classes
 * are handles of objects in omb (native-classes.ts), except the few that must work on this process.
 */
import nativeFunctions from "omb-native-functions";
import { nativeAsync, nativeClasses, nativeSync } from "./native-classes";
import { FileLock } from "./native-file-lock";
import { MessageCounter } from "./native-message-counter";
import { NativeProcess } from "./native-process";

const { sync, async } = nativeFunctions as { sync: readonly string[]; async: readonly string[] };

/** Text functions without state: the same arguments always give the same answer. */
const PURE = new Set([
	"countTokens",
	"diffWords",
	"highlightCode",
	"renderMermaidAscii",
	"sliceWithWidth",
	"supportsLanguage",
	"truncateToTokens",
	"truncateToWidth",
	"visibleWidth",
	"wrapTextWithAnsi",
]);
const CACHE_ENTRIES = 4096;
const CACHE_KEY_LENGTH = 16_384;
const cache = new Map<string, unknown>();

function pureCall(name: string, args: unknown[]): unknown {
	const key = `${name}\0${JSON.stringify(args)}`;
	if (key.length > CACHE_KEY_LENGTH) return nativeSync(name, args);
	if (cache.has(key)) {
		const known = cache.get(key);
		cache.delete(key);
		cache.set(key, known);
		return known;
	}
	const result = nativeSync(name, args);
	// Shared by every caller: a list is handed out as a copy so that none can change another's.
	if (cache.size >= CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
	cache.set(key, result);
	return result;
}

/** One column each and no escapes: what most measured text is. */
const PLAIN = /^[\x20-\x7e]*$/;

const LOCAL: Record<string, unknown> = {
	FileLock,
	MessageCounter,
	Process: NativeProcess,
	visibleWidth: (text: string, ...rest: unknown[]) =>
		PLAIN.test(text) ? text.length : pureCall("visibleWidth", [text, ...rest]),
	// Preparing work ahead of a call that now runs in omb.
	warmBlockParse: () => {},
	warmHighlighter: () => {},
	// Both are answers the addon itself gives when it has no such protection or finding.
	installSqliteLockShim: () => false,
	heldFileKind: () => null,
};

function buildBindings(): Record<string, unknown> {
	const bindings: Record<string, unknown> = { ...nativeClasses(), ...LOCAL };
	for (const name of sync) {
		if (Object.hasOwn(LOCAL, name)) continue;
		bindings[name] = PURE.has(name)
			? (...args: unknown[]) => {
					const result = pureCall(name, args);
					return Array.isArray(result) ? result.slice() : result;
				}
			: (...args: unknown[]) => {
					// A new setting can change any width.
					if (name.startsWith("set")) cache.clear();
					return nativeSync(name, args);
				};
	}
	for (const name of async) bindings[name] = (...args: unknown[]) => nativeAsync(name, args);
	return bindings;
}

let bindings: Record<string, unknown> | undefined;

export function loadNative(): Record<string, unknown> {
	return (bindings ??= buildBindings());
}

export function missingNativeExportMessage(name: string): string {
	return `Native "${name}" is not available in omb's extension host`;
}

export function missingNativeExport(name: string): () => never {
	return () => {
		throw new Error(missingNativeExportMessage(name));
	};
}

export function missingNativeClass(name: string): new () => never {
	const missing = class {
		constructor() {
			throw new Error(missingNativeExportMessage(name));
		}
	};
	Object.defineProperty(missing, "name", { value: name });
	return missing as unknown as new () => never;
}

export function nativeAddonStatus(): { state: "unavailable" } {
	return { state: "unavailable" };
}
