/**
 * Decides which files this process may load as modules.
 *
 * The rule: once an extension of a project runs, a file is only loaded if the user has allowed it, with the content it had then, or
 * if a file of an extension that the user has chosen himself asks for it. Everything else is refused, wherever it lies and however late it
 * is asked for. Modules of Bun and of this program are no files.
 *
 * Who asks is known from the start, so the hooks are there before the first extension is loaded, and refuse nothing until then.
 */
import { MissingModuleError } from "../engine";

/** Goes into workers as JSON. Real paths throughout. */
interface GuardData {
	/** SHA-256 of the content that is allowed, by file. */
	readonly allowed: Record<string, string>;
	/** The user's own extensions, and what these have asked for. */
	readonly own: Record<string, true>;
	/** Whether an extension of a project runs. */
	refuses: boolean;
	/** This program. It may be loaded, but what it loads is checked like all else. */
	readonly program: string;
}
const data: GuardData = { allowed: {}, own: {}, refuses: false, program: import.meta.path };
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
	const isOwn = (file: string | undefined): boolean => file !== undefined && Object.hasOwn(data.own, file);
	/** The file whose code calls one of the functions below. */
	const caller = (): string | undefined => {
		for (const [, at] of (new Error().stack ?? "").matchAll(/(?:\(|at |file:\/\/)(\/[^()\n]*?):\d+(?::\d+)?\)?$/gm)) if (plain(at!) !== data.program) return at;
		return undefined;
	};
	/** `createRequire` takes any name, also that of a folder. */
	const asker = (importer: string): string | undefined => {
		const file = real(importer);
		return file !== undefined && fs.statSync(file).isFile() ? importer : caller();
	};
	/** `by` is the file that asks, where it is known. */
	const check = (name: string, by?: string): void => {
		const file = real(name);
		if (file === undefined || file === data.program || isOwn(file)) return;
		if (by !== undefined && isOwn(real(by))) {
			data.own[file] = true;
			return;
		}
		if (!data.refuses) return;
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
				if (isResolving || !importer || (!data.refuses && !isOwn(real(asker(importer) ?? ""))) || kind === "require-resolve" || module.isBuiltin(name)) return undefined;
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
				if (path.isAbsolute(found)) check(found, asker(importer));
				return undefined;
			});
		},
	});

	/** Also of a `URL` and a `Bun.file()`. */
	const pathOf = (file: any): string => {
		const name = String(file instanceof Blob ? (file as { name?: string }).name : file);
		return name.startsWith("file:") ? Bun.fileURLToPath(name) : path.resolve(name);
	};
	const guarded = (Real: any): any =>
		class Worker extends Real {
			constructor(file: unknown, options: any = {}) {
				const name = String(file);
				if (!options?.eval && !/^(?:blob|data):/.test(name)) check(pathOf(file), caller());
				const preload = `data:text/javascript,${encodeURIComponent(`(${guard.toString()})(${JSON.stringify(data)})`)}`;
				super(file, { ...options, preload: [preload, ...[options?.preload ?? []].flat()] });
			}
		};
	globalThis.Worker = guarded(globalThis.Worker);
	threads.Worker = guarded(threads.Worker);
	const dlopen = process.dlopen;
	process.dlopen = (target: object, file: string, ...rest: any[]) => {
		check(pathOf(file), caller());
		return (dlopen as any).call(process, target, file, ...rest);
	};
	// Bun looks for a library by its bare name in the working directory too. Where there is none it is one of the system's.
	const ffi = module.createRequire(data.program)("bun:ffi");
	const { dlopen: open, cc } = ffi;
	ffi.dlopen = (file: unknown, ...rest: unknown[]) => {
		check(pathOf(file), caller());
		return open(file, ...rest);
	};
	ffi.cc = (options: unknown) => {
		if (data.refuses && !isOwn(real(caller() ?? ""))) throw new Error("bun:ffi cannot compile here: omb does not see which files the compiler reads, and the user has not allowed them");
		return cc(options);
	};
	// Loaders in the style of `require` hooks call these with a file of their choice.
	for (const [ending, load] of Object.entries<any>(module._extensions))
		module._extensions[ending] = function (this: unknown, target: unknown, file: string) {
			check(file, caller());
			return load.call(this, target, file);
		};
	module.syncBuiltinESMExports();
}

/** Before the first extension is loaded. */
export function watchLoading(): void {
	if (installed) return;
	installed = true;
	guard(data);
}

/** The user has allowed these files with this content. */
export function allowFiles(hashes: ReadonlyMap<string, string>): void {
	for (const [file, hash] of hashes) data.allowed[file] = hash;
	data.refuses = true;
}

/** The user has chosen this extension himself. */
export function chooseFile(file: string): void {
	data.own[file] = true;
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
