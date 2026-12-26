/**
 * Records what the cells of a JavaScript kernel do to the text files of a checkout: each time the content before and after.
 * `kernel.ts` sends it to omb. Stands in for upstream's `eval/js/shared/file-tracking.ts`, which tells a daemon.
 *
 * Both contents are read at the operation itself. What somebody else writes into the same file between two of them is therefore in
 * neither, and where this module cannot tell who wrote something it records nothing. No cell may notice it: an error in here is
 * swallowed. `packages/ca_eval/kernel/changes.py` does the same for Python.
 *
 * Recorded are the functions of `node:fs`, its callbacks and its promises that name a file and leave it closed, `Bun.write`, and
 * `write`, `delete` and `unlink` of a `Bun.file()`. Of what goes on while other code runs, only what left the very content that was
 * to be expected. Not recorded are streams, writers, file handles, `Bun.$`, other processes, and a package that imports `node:fs` by
 * names: it has the functions that were there first.
 */
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/** The module object, whose functions can be replaced. */
const fs: typeof import("node:fs") = require("node:fs");
const { lstatSync, readdirSync, readFileSync, readlinkSync } = fs;
const realpathSync = fs.realpathSync.native;

const MOST_BYTES = 4 << 20;
/** For one operation on a directory. */
const MOST_FILES = 200;
/** In one message, in UTF-16 units. */
const MOST_TEXT = 32 << 20;
/** How long an operation may take when somebody else can have written meanwhile. */
const MOST_MS = 2000;
/** How long all the reading for one message may take. */
const MOST_WORK_MS = 2000;
const SKIPPED: ReadonlySet<string> = new Set([".git", ".jj", "__pycache__", "node_modules", "site-packages", "dist-packages"]);
const TEXT = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** A text, `null` for no file, and `undefined` for what is no text. */
type Content = string | null | undefined;
/**
 * `written` has the paths as the cell wrote them, and `others` what else the content is or was called: omb looks whether one of the
 * names, or a link on the way, is private.
 */
export type FileChange = [path: string, before: string | null, after: string | null, written: string[], others: string[]];
interface Place {
	readonly path: string;
	readonly written: string;
	readonly others?: string[];
}
/** A file that is about to change. `wanted` answers what it will hold, before the change. */
interface Target extends Place {
	readonly wanted?: (before: string | null) => Content;
}
interface Operation {
	readonly path: string;
	readonly before: Content;
	readonly wanted: Content;
	readonly names: Set<string>;
	readonly others: Set<string>;
	readonly began: number;
	count: number;
	isAlone: boolean;
}

const live = new Map<string, Operation>();
const latest = new Map<string, FileChange>();
const checkouts = new Map<string, boolean>();
let changes: FileChange[] = [];
let kept = 0;
let spent = 0;
let isInstalled = false;

/** What was recorded since the last time. */
export function takeChanges(): FileChange[] {
	const taken = changes.filter(([, before, after]) => before !== after);
	changes = [];
	latest.clear();
	checkouts.clear();
	kept = 0;
	spent = 0;
	return taken;
}

function contentOf(file: string): Content {
	try {
		const about = lstatSync(file, { throwIfNoEntry: false });
		if (!about) return null;
		return about.isFile() && about.size <= MOST_BYTES ? textOf(readFileSync(file)) : undefined;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ENOTDIR" ? null : undefined;
	}
}
function textOf(data: Uint8Array): string | undefined {
	try {
		return data.length > MOST_BYTES || data.includes(0) ? undefined : TEXT.decode(data);
	} catch {
		return undefined;
	}
}

function realFolder(folder: string): string {
	try {
		return realpathSync(folder);
	} catch {
		const above = path.dirname(folder);
		return above === folder ? folder : path.join(realFolder(above), path.basename(folder));
	}
}
/** Where a path leads. Its last part may itself be a link, which only an operation on its target follows. */
function place(target: unknown, follow: boolean): Place | undefined {
	const given = target instanceof URL ? fileURLToPath(target) : Buffer.isBuffer(target) ? target.toString() : target;
	if (typeof given !== "string") return undefined;
	const written = path.isAbsolute(given) ? given : `${process.cwd()}/${given}`;
	if (follow) {
		try {
			return { path: realpathSync(written), written };
		} catch {}
	}
	return { path: path.join(realFolder(path.dirname(written)), path.basename(written)), written };
}
const add = (where: Place, name: string): Place => ({ path: where.path + name, written: where.written + name });
function isInCheckout(folder: string): boolean {
	let known = checkouts.get(folder);
	if (known === undefined) {
		const above = path.dirname(folder);
		known = lstatSync(`${folder}/.git`, { throwIfNoEntry: false }) !== undefined || (above !== folder && isInCheckout(above));
		checkouts.set(folder, known);
	}
	return known;
}
const counts = (where: Place) => !where.path.split("/").some(part => SKIPPED.has(part)) && isInCheckout(path.dirname(where.path));

/** What to add to `file` for each file in it; nothing to add for a file. */
function below(file: string): string[] {
	if (!lstatSync(file).isDirectory()) return [""];
	const out: string[] = [];
	const walk = (added: string) => {
		for (const entry of readdirSync(file + added, { withFileTypes: true })) {
			if (!entry.isDirectory()) out.push(`${added}/${entry.name}`);
			else if (!SKIPPED.has(entry.name)) walk(`${added}/${entry.name}`);
			if (out.length > MOST_FILES) throw new RangeError();
		}
	};
	walk("");
	return out;
}

/** Reads the files before something is done to them. `isLater`: other code runs before it is done. */
function begin(targets: Target[], isLater: boolean): Operation[] {
	const from = performance.now();
	const held: Operation[] = [];
	let size = 0;
	for (const { path: file, written, others = [], wanted } of targets) {
		if (held.some(now => now.path === file)) continue;
		if (spent + performance.now() - from > MOST_WORK_MS || size > MOST_TEXT) {
			drop(held);
			held.length = 0;
			break;
		}
		let now = live.get(file);
		if (now) {
			now.count++;
			now.isAlone = false;
		} else {
			const before = contentOf(file);
			now = {
				path: file,
				before,
				wanted: isLater && before !== undefined ? expected(wanted, before) : undefined,
				names: new Set(),
				others: new Set(),
				began: from,
				count: 1,
				isAlone: true,
			};
			live.set(file, now);
			size += before?.length ?? 0;
		}
		now.names.add(written);
		for (const name of others) now.others.add(name);
		held.push(now);
	}
	spent += performance.now() - from;
	return held;
}
function expected(wanted: Target["wanted"], before: string | null): Content {
	try {
		return wanted?.(before);
	} catch {
		return undefined;
	}
}
/** Nothing is known of these operations. What else goes on in their files is not recorded either. */
function drop(held: Operation[]): void {
	for (const now of held) {
		if (--now.count === 0) live.delete(now.path);
		else now.isAlone = false;
	}
}
function finish(held: Operation[], isLater: boolean): void {
	const from = performance.now();
	try {
		for (const now of held) {
			if (--now.count > 0) continue;
			live.delete(now.path);
			if (now.before === undefined || from - now.began > MOST_MS || spent + performance.now() - from > MOST_WORK_MS) continue;
			if (isLater && (!now.isAlone || now.wanted === undefined)) continue;
			const after = contentOf(now.path);
			if (after !== undefined && after !== now.before && !(isLater && after !== now.wanted)) note(now, now.before, after);
		}
	} catch {}
	spent += performance.now() - from;
}
function note(now: Operation, before: string | null, after: string | null): void {
	const last = latest.get(now.path);
	const follows = last !== undefined && last[2] === before;
	const size = (after?.length ?? 0) + (follows ? 0 : (before?.length ?? 0));
	if (kept + size > MOST_TEXT) return;
	kept += size;
	if (follows) {
		last[2] = after;
		last[3] = [...new Set([...last[3], ...now.names])];
		last[4] = [...new Set([...last[4], ...now.others])];
		return;
	}
	const change: FileChange = [now.path, before, after, [...now.names], [...now.others]];
	latest.set(now.path, change);
	changes.push(change);
}

type Targets = (args: unknown[], self: unknown) => (Target | undefined)[];

/** The text that `data` becomes in a file, as far as that is plain. */
function dataText(data: unknown, options?: unknown): string | undefined {
	if (typeof options === "object" && options && "flag" in options) return undefined;
	const encoding = typeof options === "string" ? options : (options as { encoding?: unknown } | undefined)?.encoding;
	if (typeof data === "string") return encoding == null || /^utf-?8$/i.test(String(encoding)) ? data.toWellFormed() : undefined;
	if (data instanceof ArrayBuffer) return textOf(new Uint8Array(data));
	return ArrayBuffer.isView(data) ? textOf(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)) : undefined;
}
const optionsOf = (given: unknown) => (typeof given === "function" ? undefined : given);
const to = (where: Place | undefined, wanted?: Target["wanted"]): Target[] => (where ? [{ ...where, wanted }] : []);

const whole: Targets = ([file, data, options]) => to(place(file, true), () => dataText(data, optionsOf(options)));
const appended: Targets = ([file, data, options]) =>
	to(place(file, true), before => {
		const text = dataText(data, optionsOf(options));
		return text === undefined ? undefined : (before ?? "") + text;
	});
const truncated: Targets = ([file]) => to(place(file, true));
const removedOne: Targets = ([file]) => to(place(file, false), () => null);
/** A path, and what it becomes with each link that it leads through. */
function way(written: string): string[] {
	const out = [written];
	const next = (file: string): string | undefined => {
		const parts = file.split("/").filter(name => name !== "" && name !== ".");
		let before = "";
		for (const [i, name] of parts.entries()) {
			const rest = parts.slice(i + 1);
			if (name === "..") return [path.dirname(before || "/"), ...rest].join("/");
			try {
				const target = readlinkSync(`${before}/${name}`);
				return [...(path.isAbsolute(target) ? [] : [before]), target, ...rest].join("/");
			} catch {
				before += `/${name}`;
			}
		}
	};
	for (let now = next(written); now !== undefined && out.length <= 40; now = next(now)) out.push(now);
	return out;
}
/** All names of a content that is moved or copied. The links to it are followed now: the cell may remove them. */
function called(old: Place, now: Place): string[] {
	const last = latest.get(old.path);
	return [...way(old.written), now.written, ...(last ? [...last[3], ...last[4]] : [])];
}
const copyOf = (from: Place | undefined, into: Place | undefined): Target[] =>
	from && into ? [{ ...into, others: called(from, into), wanted: () => contentOf(from.path) }] : [];
const copied: Targets = ([a, b]) => copyOf(place(a, true), place(b, true));
const linked: Targets = ([a, b]) => copyOf(place(a, false), place(b, false));
const removed: Targets = ([file]) => {
	const from = place(file, false);
	return from && counts(from) ? below(from.path).map(name => ({ ...add(from, name), wanted: () => null })) : [];
};
const moved: Targets = ([a, b]) => {
	const [from, into] = [place(a, false), place(b, false)];
	if (!from || !into || !(counts(from) || counts(into))) return [];
	return below(from.path).flatMap(name => {
		const [old, now] = [add(from, name), add(into, name)];
		const others = called(old, now);
		return [
			{ ...old, others, wanted: () => null },
			{ ...now, others, wanted: () => contentOf(old.path) },
		];
	});
};
const copiedTree: Targets = ([a, b]) => {
	const [from, into] = [place(a, false), place(b, false)];
	return from && into && counts(into) ? below(from.path).flatMap(name => copyOf(add(from, name), add(into, name))) : [];
};

/** The file of a `Bun.file()`, or a path. */
function bunTarget(target: unknown): unknown {
	return target instanceof Blob ? ("bucket" in target ? undefined : (target as { name?: unknown }).name) : target;
}
function bunWritten(file: unknown, data: unknown): Target[] {
	const source = data instanceof Blob ? bunTarget(data) : undefined;
	const into = place(bunTarget(file), true);
	return source === undefined ? to(into, () => dataText(data)) : copyOf(place(source, true), into);
}

const FUNCTIONS: Readonly<Record<string, Targets>> = {
	writeFile: whole,
	appendFile: appended,
	truncate: truncated,
	copyFile: copied,
	unlink: removedOne,
	link: linked,
	rename: moved,
	rm: removed,
	cp: copiedTree,
};

/** Puts the recording functions in the place of the real ones. For a process that runs cells and nothing else. */
export function recordChanges(): void {
	if (isInstalled) return;
	isInstalled = true;
	for (const [name, targets] of Object.entries(FUNCTIONS)) {
		record(fs, name, targets, "callback");
		record(fs, `${name}Sync`, targets, "sync");
		record(fs.promises, name, targets, "promise");
	}
	record(Bun, "write", ([file, data]) => bunWritten(file, data), "promise");
	const file = Object.getPrototypeOf(Bun.file("."));
	record(file, "write", ([data], self) => bunWritten(self, data), "promise");
	for (const name of ["delete", "unlink"]) record(file, name, (_, self) => to(place(bunTarget(self), false), () => null), "promise");
}

function record(owner: object, name: string, targets: Targets, ends: "sync" | "callback" | "promise"): void {
	const real: unknown = Reflect.get(owner, name);
	if (typeof real !== "function") return;
	const isLater = ends !== "sync";
	const recorded = function (this: unknown, ...args: unknown[]): unknown {
		let held: Operation[] = [];
		try {
			held = begin(targets(args, this).filter(where => where !== undefined && counts(where)) as Target[], isLater);
		} catch {}
		if (held.length === 0) return Reflect.apply(real, this, args);
		const done = () => finish(held, isLater);
		const callback = ends === "callback" ? args.at(-1) : undefined;
		if (typeof callback === "function") {
			args[args.length - 1] = function (this: unknown, ...result: unknown[]) {
				done();
				return Reflect.apply(callback, this, result);
			};
		}
		let result: unknown;
		try {
			result = Reflect.apply(real, this, args);
		} catch (error) {
			done();
			throw error;
		}
		if (typeof callback === "function") return result;
		if (result instanceof Promise) {
			return result.then(
				value => {
					done();
					return value;
				},
				error => {
					done();
					throw error;
				},
			);
		}
		done();
		return result;
	};
	Object.defineProperties(recorded, Object.getOwnPropertyDescriptors(real));
	Reflect.set(owner, name, recorded);
}

/** `namespace`, which `import` gave for `specifier`, as a cell should see it. Bun made it before the functions were replaced. */
export function trackedBuiltin(specifier: string, namespace: unknown): unknown {
	const name = specifier.replace(/^node:/, "");
	if (!isInstalled || (name !== "fs" && name !== "fs/promises")) return namespace;
	const module = name === "fs" ? fs : fs.promises;
	return { ...(namespace as object), ...module, default: module };
}

/** Upstream calls it for a cell that has a touch log. omb gives none. */
export function trackRun(): void {}
