/**
 * Records what the cells of a JavaScript kernel do to the text files of a checkout: each time the content before and after.
 * `kernel.ts` sends it to omb. Stands in for upstream's `eval/js/shared/file-tracking.ts`, which tells a daemon.
 *
 * Both contents are read at the operation itself. What somebody else writes into the same file between two of them is therefore in
 * neither, and where this module cannot tell who wrote something it records nothing. No cell may notice it: an error in here is
 * swallowed. `packages/ca_eval/kernel/changes.py` does the same for Python.
 *
 * Recorded are the functions of `node:fs`, its callbacks and its promises that name a file and leave it closed, `Bun.write`, and
 * `write`, `delete` and `unlink` of a `Bun.file()`. Not recorded are streams, writers, file handles, `Bun.$`, other processes, and
 * a package that imports `node:fs` by names: it has the functions that were there first.
 */
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/** The module object, whose functions can be replaced. */
const fs: typeof import("node:fs") = require("node:fs");
const { lstatSync, readdirSync, readFileSync } = fs;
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
/** Path, before, after. */
export type FileChange = [path: string, before: string | null, after: string | null];
interface Operation {
	readonly path: string;
	readonly before: Content;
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
		if (!about.isFile() || about.size > MOST_BYTES) return undefined;
		const data = readFileSync(file);
		return data.length > MOST_BYTES || data.includes(0) ? undefined : TEXT.decode(data);
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ENOTDIR" ? null : undefined;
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
function realPlace(target: unknown, follow: boolean): string | undefined {
	const given = target instanceof URL ? fileURLToPath(target) : Buffer.isBuffer(target) ? target.toString() : target;
	if (typeof given !== "string") return undefined;
	const file = path.isAbsolute(given) ? given : `${process.cwd()}/${given}`;
	if (follow) {
		try {
			return realpathSync(file);
		} catch {}
	}
	return path.join(realFolder(path.dirname(file)), path.basename(file));
}
function isInCheckout(folder: string): boolean {
	let known = checkouts.get(folder);
	if (known === undefined) {
		const above = path.dirname(folder);
		known = lstatSync(`${folder}/.git`, { throwIfNoEntry: false }) !== undefined || (above !== folder && isInCheckout(above));
		checkouts.set(folder, known);
	}
	return known;
}
const counts = (file: string) => !file.split("/").some(part => SKIPPED.has(part)) && isInCheckout(path.dirname(file));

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

function begin(files: string[]): Operation[] {
	const from = performance.now();
	if (spent > MOST_WORK_MS) return [];
	const held = [...new Set(files)].map(file => {
		let now = live.get(file);
		if (now) {
			now.count++;
			now.isAlone = false;
		} else {
			now = { path: file, before: contentOf(file), began: from, count: 1, isAlone: true };
			live.set(file, now);
		}
		return now;
	});
	spent += performance.now() - from;
	return held;
}
/** `written`: what the operation was to write, if that is known. */
function finish(held: Operation[], written?: (before: string | null) => string | undefined): void {
	const from = performance.now();
	try {
		for (const now of held) {
			if (--now.count > 0) continue;
			live.delete(now.path);
			if (now.before === undefined || from - now.began > MOST_MS) continue;
			const after = contentOf(now.path);
			if (after === undefined || after === now.before) continue;
			const wanted = now.isAlone ? written?.(now.before) : undefined;
			if (wanted === undefined || wanted === after) note(now.path, now.before, after);
		}
	} catch {}
	spent += performance.now() - from;
}
function note(file: string, before: string | null, after: string | null): void {
	const last = latest.get(file);
	const follows = last !== undefined && last[2] === before;
	const size = (after?.length ?? 0) + (follows ? 0 : (before?.length ?? 0));
	if (kept + size > MOST_TEXT) return;
	kept += size;
	if (follows) {
		last[2] = after;
		return;
	}
	const change: FileChange = [file, before, after];
	latest.set(file, change);
	changes.push(change);
}

type Targets = (args: unknown[], self: unknown) => (string | undefined)[];
type Written = (args: unknown[], before: string | null) => string | undefined;

const followed: Targets = ([file]) => [realPlace(file, true)];
const entry: Targets = ([file]) => [realPlace(file, false)];
const copied: Targets = ([, to]) => [realPlace(to, true)];
const linked: Targets = ([, to]) => [realPlace(to, false)];
const removed: Targets = ([file]) => {
	const from = realPlace(file, false);
	return from !== undefined && counts(from) ? below(from).map(name => from + name) : [];
};
const moved: Targets = ([a, b]) => {
	const [from, to] = [realPlace(a, false), realPlace(b, false)];
	if (from === undefined || to === undefined || !(counts(from) || counts(to))) return [];
	return below(from).flatMap(name => [from + name, to + name]);
};
const copiedTree: Targets = ([a, b]) => {
	const [from, to] = [realPlace(a, false), realPlace(b, false)];
	return from !== undefined && to !== undefined && counts(to) ? below(from).map(name => to + name) : [];
};

/** The text of the data that is given to a write, when the write takes it as it is. */
function textOf(data: unknown, options: unknown): string | undefined {
	const encoding = typeof options === "string" ? options : ((options as { encoding?: unknown } | undefined)?.encoding ?? "utf8");
	if (typeof options === "object" && options && "flag" in options) return undefined;
	if (typeof data === "string") return encoding === "utf8" || encoding === "utf-8" ? data.toWellFormed() : undefined;
	return data instanceof Uint8Array ? TEXT.decode(data) : undefined;
}
const plainOptions = (options: unknown) => (typeof options === "function" ? undefined : options);
const whole: Written = args => textOf(args[1], plainOptions(args[2]));
const appended: Written = (args, before) => {
	const text = textOf(args[1], plainOptions(args[2]));
	return text === undefined ? undefined : (before ?? "") + text;
};

const FUNCTIONS: Readonly<Record<string, readonly [Targets, Written?]>> = {
	writeFile: [followed, whole],
	appendFile: [followed, appended],
	truncate: [followed],
	copyFile: [copied],
	unlink: [entry],
	link: [linked],
	rename: [moved],
	rm: [removed],
	cp: [copiedTree],
};

/** The file of a `Bun.file()`, or a path. */
function bunTarget(target: unknown): unknown {
	return target instanceof Blob ? ("bucket" in target ? undefined : target.name) : target;
}

/** Puts the recording functions in the place of the real ones. For a process that runs cells and nothing else. */
export function recordChanges(): void {
	if (isInstalled) return;
	isInstalled = true;
	for (const [name, [targets, written]] of Object.entries(FUNCTIONS)) {
		record(fs, name, targets, written, true);
		record(fs, `${name}Sync`, targets);
		record(fs.promises, name, targets, written);
	}
	record(Bun, "write", ([file]) => [realPlace(bunTarget(file), true)], args => (typeof args[1] === "string" ? args[1].toWellFormed() : undefined));
	const file = Object.getPrototypeOf(Bun.file("."));
	record(file, "write", (_, self) => [realPlace(bunTarget(self), true)], args => (typeof args[0] === "string" ? args[0].toWellFormed() : undefined));
	for (const name of ["delete", "unlink"]) record(file, name, (_, self) => [realPlace(bunTarget(self), false)]);
}

function record(owner: object, name: string, targets: Targets, written?: Written, takesCallback = false): void {
	const real: unknown = Reflect.get(owner, name);
	if (typeof real !== "function") return;
	const recorded = function (this: unknown, ...args: unknown[]): unknown {
		let held: Operation[] = [];
		try {
			held = begin(targets(args, this).filter(file => file !== undefined && counts(file)) as string[]);
		} catch {}
		if (held.length === 0) return Reflect.apply(real, this, args);
		const given = [...args];
		const done = () => finish(held, written && (before => written(given, before)));
		const callback = takesCallback ? args.at(-1) : undefined;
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
