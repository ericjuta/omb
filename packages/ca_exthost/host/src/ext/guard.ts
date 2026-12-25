/**
 * Decides which files this process may load as modules.
 *
 * The rule: once an extension of a project runs, a file is only loaded if the user has allowed it, with the content it had then, or
 * if it belongs to an extension that the user has chosen himself. Everything else is refused, wherever it lies and however late it is
 * asked for. Modules of Bun and of this program are no files.
 */
import { MissingModuleError } from "../engine";

/** Goes into workers as JSON. Real paths throughout. */
interface GuardData {
	/** SHA-256 of the content that is allowed, by file. */
	readonly allowed: Record<string, string>;
	/** Files of the user's own extensions, and what these import. */
	readonly own: Record<string, true>;
	/** Folders that belong to one of them alone. */
	readonly ownFolders: string[];
	/** This program. It may be loaded, but what it loads is checked like all else. */
	readonly program: string;
}
const data: GuardData = { allowed: {}, own: {}, ownFolders: [], program: import.meta.path };
let installed = false;

/** Workers run the source of this function, so it uses nothing from outside of itself. */
function guard(data: GuardData): void {
	const fs = process.getBuiltinModule("node:fs");
	const path = process.getBuiltinModule("node:path");
	const module = process.getBuiltinModule("node:module") as any;
	const threads = process.getBuiltinModule("node:worker_threads") as any;
	/** Without the query that a module can be asked for with. */
	const plain = (name: string): string => (name.includes("?") && !fs.existsSync(name) ? name.slice(0, name.indexOf("?")) : name);
	const real = (name: string): string | undefined => {
		try {
			return fs.realpathSync(plain(name));
		} catch {
			return undefined; // Bun says that it is not there.
		}
	};
	const isOwn = (file: string): boolean => Object.hasOwn(data.own, file) || data.ownFolders.some(folder => file.startsWith(`${folder}/`));
	const check = (name: string): void => {
		const file = real(name);
		if (file === undefined || file === data.program || isOwn(file)) return;
		const shown = plain(name) === file ? file : `${plain(name)} (${file})`;
		if (!Object.hasOwn(data.allowed, file)) throw new Error(`${shown} was not loaded: the user has not allowed this file`);
		if (new Bun.CryptoHasher("sha256").update(fs.readFileSync(file)).digest("hex") !== data.allowed[file]) throw new Error(`${shown} was not loaded: it has changed since the user allowed it`);
	};
	/** For upstream's evaluator of CommonJS modules, which reads files itself. */
	(globalThis as any).__ombCheckFile = check;

	let isResolving = false;
	Bun.plugin({
		name: "omb:guard",
		setup(build) {
			// Without an answer the next hook, or Bun itself, goes on.
			build.onLoad({ filter: /./, namespace: "file" }, args => void check(args.path) as never);
			// Bun does not ask that hook about every file: not about those without an ending, native addons, and some with a query.
			// And only here it is known who asks.
			build.onResolve({ filter: /./ }, ({ path: name, importer, kind }) => {
				if (isResolving || !importer || kind === "require-resolve" || module.isBuiltin(name)) return undefined;
				let found: string;
				isResolving = true;
				try {
					const from = plain(importer);
					found = kind.startsWith("require") ? module.createRequire(from).resolve(name) : Bun.resolveSync(name, path.dirname(from));
				} catch {
					return undefined;
				} finally {
					isResolving = false;
				}
				if (!path.isAbsolute(found)) return undefined;
				const by = real(importer);
				const file = real(found);
				if (by !== undefined && file !== undefined && isOwn(by)) data.own[file] = true;
				else check(found);
				return undefined;
			});
		},
	});

	const guarded = (Real: any): any =>
		class Worker extends Real {
			constructor(file: unknown, options: any = {}) {
				const name = String(file);
				if (!options?.eval && !/^(?:blob|data):/.test(name)) check(name.startsWith("file:") ? Bun.fileURLToPath(name) : path.resolve(name));
				const preload = `data:text/javascript,${encodeURIComponent(`(${guard.toString()})(${JSON.stringify(data)})`)}`;
				super(file, { ...options, preload: [preload, ...[options?.preload ?? []].flat()] });
			}
		};
	globalThis.Worker = guarded(globalThis.Worker);
	threads.Worker = guarded(threads.Worker);
	const dlopen = process.dlopen;
	process.dlopen = (target: object, file: string, ...rest: any[]) => {
		check(file);
		return (dlopen as any).call(process, target, file, ...rest);
	};
	// Loaders in the style of `require` hooks call these with a file of their choice.
	for (const [ending, load] of Object.entries<any>(module._extensions))
		module._extensions[ending] = function (this: unknown, target: unknown, file: string) {
			check(file);
			return load.call(this, target, file);
		};
	module.syncBuiltinESMExports();
}

function install(): void {
	if (installed) return;
	installed = true;
	guard(data);
}

/** The user has allowed these files with this content. */
export function allowFiles(hashes: ReadonlyMap<string, string>): void {
	for (const [file, hash] of hashes) data.allowed[file] = hash;
	install();
}

/** These belong to an extension that the user has chosen; `folder` is its own. */
export function chooseFiles(files: Iterable<string>, folder: string | undefined): void {
	for (const file of files) data.own[file] = true;
	if (folder !== undefined && !data.ownFolders.includes(folder)) data.ownFolders.push(folder);
}

/**
 * For every process, also without a project's extension: this program has all its modules in itself. What it still asks for by
 * name would come from a `node_modules` beside or above its folder, which others may write to.
 */
export function keepToBundle(): void {
	Bun.plugin({
		name: "omb:bundle",
		setup(build) {
			build.onResolve({ filter: /^(?!omp-legacy-pi-bundled:)[^./]/ }, ({ path: name, importer }) => {
				if (importer?.split("?")[0] !== import.meta.path || process.getBuiltinModule("node:module").isBuiltin(name) || name === "bun" || name.startsWith("bun:")) return undefined;
				throw new MissingModuleError(name);
			});
		},
	});
}
