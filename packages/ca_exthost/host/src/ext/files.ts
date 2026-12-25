/**
 * Which files an extension consists of, found without running any of them, and their digest. omb asks the user once about the
 * extensions of a project, for this content.
 *
 * Two walks are joined: that of upstream's loader, which knows what it rewrites, and a plain one over every import, `require`
 * and `import()` with a fixed name. What code reads or imports under a name it computes is not seen.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { __collectLegacyPiExtensionSourcesForTests as upstreamGraph } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/legacy-pi-compat";

/** More than any extension has. Beyond it nobody can say what is approved. */
const MOST_FILES = 5000;
const MOST_BYTES = 256 * 1024 * 1024;

const LOADERS: Readonly<Record<string, "js" | "jsx" | "ts" | "tsx">> = {
	".js": "js", ".cjs": "js", ".mjs": "js", ".jsx": "jsx", ".ts": "ts", ".cts": "ts", ".mts": "ts", ".tsx": "tsx",
};

export interface ExtensionFiles {
	readonly path: string;
	/** SHA-256 over the names and contents of `files` and the names in `missing`; absent when there is an `error`. */
	readonly digest?: string;
	/** Real paths, sorted. */
	readonly files?: readonly string[];
	/** Imports with no file, as `importer: name`. */
	readonly missing?: readonly string[];
	readonly error?: string;
}

const sha256 = (bytes: string | Uint8Array): string => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

function importsOf(file: string, source: string): string[] {
	const loader = LOADERS[path.extname(file).toLowerCase()];
	if (!loader) return [];
	try {
		// `scan` leaves out imports that are only used as types, `scanImports` does not.
		return new Bun.Transpiler({ loader }).scanImports(source).map(found => found.path);
	} catch {
		// It does not parse, so it does not run either, and its content is in the digest.
		return [];
	}
}

/** The file behind an import; `null` for modules of Bun, Node and omp, `undefined` when there is none. */
function resolve(name: string, importer: string): string | null | undefined {
	if (/^(node|bun|data|https?):/.test(name) || name === "bun") return null;
	try {
		const found = Bun.resolveSync(name, path.dirname(importer));
		return path.isAbsolute(found) ? fs.realpathSync(found) : null;
	} catch {
		return undefined;
	}
}

async function filesOf(entry: string, cwd: string): Promise<ExtensionFiles> {
	const start = fs.realpathSync(path.resolve(cwd, entry));
	const queue = [start];
	try {
		queue.push(...(await upstreamGraph(start)).keys());
	} catch {
		// The loader refuses it with a message of its own; the plain walk still says what is there.
	}
	const digests = new Map<string, string>();
	const missing = new Set<string>();
	let bytes = 0;
	for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
		if (digests.has(file)) continue;
		const content = fs.readFileSync(file);
		bytes += content.length;
		if (digests.size >= MOST_FILES || bytes > MOST_BYTES) throw new Error("It has too many files to be checked");
		digests.set(file, sha256(content));
		for (const name of importsOf(file, content.toString("utf8"))) {
			const found = resolve(name, file);
			if (found) queue.push(found);
			else if (found === undefined) missing.add(`${file}: ${name}`);
		}
	}
	const files = [...digests.keys()].sort();
	const lost = [...missing].sort();
	return { path: entry, digest: sha256(JSON.stringify([start, files.map(file => [file, digests.get(file)]), lost])), files, missing: lost };
}

export async function extensionFiles(entry: string, cwd: string): Promise<ExtensionFiles> {
	try {
		return await filesOf(entry, cwd);
	} catch (error) {
		return { path: entry, error: error instanceof Error ? error.message : String(error) };
	}
}
