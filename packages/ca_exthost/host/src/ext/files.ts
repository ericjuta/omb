/**
 * Which files an extension consists of, found without running any of them, and their digest. omb asks the user once about the
 * extensions of a project, for this content.
 *
 * They are the files that upstream's loader finds, those behind every import, `require` and relative path in a text of the source, and
 * all in the extension's own folder when it has one. What is still missed is refused when it is loaded (`guard.ts`).
 */
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { __collectLegacyPiExtensionSourcesForTests as upstreamGraph } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/legacy-pi-compat";

/** More than any extension has. Beyond it nobody can say what is allowed. */
const MOST_FILES = 5000;
const MOST_BYTES = 256 * 1024 * 1024;
/** Of a folder with more, only the files count that are found through the source. */
const MOST_IN_FOLDER = 2000;
const MOST_BYTES_IN_FOLDER = 64 * 1024 * 1024;

const LOADERS: Readonly<Record<string, "js" | "jsx" | "ts" | "tsx">> = {
	".jsx": "jsx", ".ts": "ts", ".cts": "ts", ".mts": "ts", ".tsx": "tsx",
};
/** Bun does not take these for code. */
const DATA = /\.(?:json|jsonc|json5|toml|ya?ml|txt|md|html?|css|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|pdf|zip|gz|wasm|node|so|db|sqlite|lockb?|map)$/i;

export interface ExtensionFiles {
	readonly path: string;
	/** SHA-256 over the names and contents of `files`, the `links` and the names in `missing`; absent when there is an `error`. */
	readonly digest?: string;
	/** Real paths, sorted. */
	readonly files?: readonly string[];
	/** Imports with no file, as `importer: name`. */
	readonly missing?: readonly string[];
	/** Links in its folder, as `link -> file or folder`. */
	readonly links?: readonly string[];
	/** Its folder has too many files, so not all of them are in `files`. */
	readonly partial?: boolean;
	readonly error?: string;
}
export interface FoundFiles extends ExtensionFiles {
	/** SHA-256 of each file. */
	readonly hashes: ReadonlyMap<string, string>;
	/** The folder that belongs to the extension alone. */
	readonly folder?: string;
}

const sha256 = (bytes: string | Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

function importsOf(file: string, source: string): string[] {
	if (DATA.test(file)) return [];
	try {
		// `scan` leaves out imports that are only used as types, `scanImports` does not.
		return new Bun.Transpiler({ loader: LOADERS[path.extname(file).toLowerCase()] ?? "js" }).scanImports(source).map(found => found.path);
	} catch {
		// It does not parse, so it does not run either, and its content is in the digest.
		return [];
	}
}
/** Relative paths in any text: what `createRequire`, `import.meta.require`, `new URL` and workers are given. */
const pathsOf = (file: string, source: string): string[] => (DATA.test(file) ? [] : Array.from(source.matchAll(/["'`](\.{1,2}\/[^"'`\n\\${}]+)["'`]/g), match => match[1]!));

/** The files behind an import, which `import` and `require` can choose differently; `null` for modules of Bun, Node and omp. */
function resolve(name: string, importer: string): string[] | null {
	if (/^(node|bun|data|https?):/.test(name) || name === "bun") return null;
	const found = new Set<string>();
	let isModule = false;
	for (const find of [() => Bun.resolveSync(name, path.dirname(importer)), () => createRequire(importer).resolve(name)]) {
		try {
			const at = find();
			if (path.isAbsolute(at)) found.add(fs.realpathSync(at));
			else isModule = true;
		} catch {
			// The other way may find it.
		}
	}
	return found.size === 0 && isModule ? null : [...found];
}

/** The folder of a package or of an `index` file, unless it is the project itself or above it. */
function folderOf(entry: string, root: string | undefined): string | undefined {
	const isInside = (dir: string): boolean => root === undefined || (dir !== root && !root.startsWith(dir === "/" ? dir : `${dir}/`));
	for (let dir = path.dirname(entry); dir !== path.dirname(dir) && isInside(dir); dir = path.dirname(dir)) if (fs.existsSync(path.join(dir, "package.json"))) return dir;
	const dir = path.dirname(entry);
	return /^index\.[cm]?[jt]sx?$/.test(path.basename(entry)) && isInside(dir) ? dir : undefined;
}

/** All files below a folder and behind the links in it, or nothing when there are too many. */
function filesBelow(folder: string): { files: string[]; links: string[] } | undefined {
	const files: string[] = [];
	const links: string[] = [];
	const seen = new Set<string>();
	let bytes = 0;
	const queue = [folder];
	for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
		if (seen.has(at)) continue;
		seen.add(at);
		const stat = fs.statSync(at);
		if (stat.isFile()) {
			files.push(at);
			bytes += stat.size;
		} else if (stat.isDirectory())
			for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
				const name = path.join(at, entry.name);
				if (entry.name === ".git") continue;
				if (!entry.isSymbolicLink()) queue.push(name);
				else if (fs.existsSync(name)) {
					links.push(`${name} -> ${fs.realpathSync(name)}`);
					queue.push(fs.realpathSync(name));
				} else links.push(`${name} -> ${fs.readlinkSync(name)}`);
			}
		if (seen.size + queue.length > MOST_IN_FOLDER * 2 || files.length > MOST_IN_FOLDER || bytes > MOST_BYTES_IN_FOLDER) return undefined;
	}
	return { files, links: links.sort() };
}

async function filesOf(entry: string, cwd: string, root: string | undefined): Promise<FoundFiles> {
	const start = fs.realpathSync(path.resolve(cwd, entry));
	const queue = [start];
	try {
		queue.push(...(await upstreamGraph(start)).keys());
	} catch {
		// The loader refuses it with a message of its own; the plain walk still says what is there.
	}
	const folder = folderOf(start, root);
	const inFolder = folder === undefined ? { files: [], links: [] } : filesBelow(folder);
	queue.push(...(inFolder?.files ?? []));
	const hashes = new Map<string, string>();
	const missing = new Set<string>();
	let bytes = 0;
	for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
		if (hashes.has(file)) continue;
		if (!fs.statSync(file).isFile()) continue;
		const content = fs.readFileSync(file);
		bytes += content.length;
		if (hashes.size >= MOST_FILES || bytes > MOST_BYTES) throw new Error("It has too many files to be checked");
		hashes.set(file, sha256(content));
		const source = content.toString("utf8");
		for (const name of importsOf(file, source)) {
			const found = resolve(name, file);
			if (found?.length === 0) missing.add(`${file}: ${name}`);
			queue.push(...(found ?? []));
		}
		for (const name of pathsOf(file, source)) queue.push(...(resolve(name, file) ?? []));
	}
	const files = [...hashes.keys()].sort();
	const lost = [...missing].sort();
	const links = inFolder?.links ?? [];
	const partial = inFolder === undefined;
	return { path: entry, digest: sha256(JSON.stringify([start, files.map(file => [file, hashes.get(file)]), lost, links, partial])), files, missing: lost, links, partial, hashes, folder };
}

/** `root` is the project's: its folder is not the extension's own. */
export async function extensionFiles(entry: string, cwd: string, root?: string): Promise<FoundFiles> {
	try {
		return await filesOf(entry, cwd, root);
	} catch (error) {
		return { path: entry, error: error instanceof Error ? error.message : String(error), hashes: new Map() };
	}
}
