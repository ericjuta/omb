/** Loads dist/page-deps.js, which lies beside host.js, the first time something in it is used. */
import * as path from "node:path";

let loaded: Record<string, unknown> | undefined;

export function pageDep(name: string): any {
	loaded ??= require(path.join(import.meta.dir, "page-deps.js")) as Record<string, unknown>;
	const value = loaded[name];
	if (value === undefined) throw new Error(`page-deps.js has no ${name}`);
	// Text is the module itself: a default import of a CommonJS module from an ES package is all of it.
	return typeof value === "object" ? { __esModule: true, ...value } : value;
}
