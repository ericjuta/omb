/**
 * Keeps code of the project from running that the user has not allowed. A project's extension is allowed with the content of its
 * files; from then on every module that this process loads is looked at when it is read, however it is asked for and however late.
 * A file of the project that is not among the allowed ones, or that has other content by now, is an error that names it.
 */

/** Goes into workers as JSON. Real paths throughout. */
interface GuardData {
	/** SHA-256 of the content that is allowed, by file. */
	readonly allowed: Record<string, string>;
	/** Files that the user's own extensions have in the project: he has chosen them, whatever is in them. */
	readonly chosen: Record<string, true>;
	/** Everything below one of these belongs to the project. */
	readonly folders: string[];
	/** The same, but what is below `spare` does not. */
	readonly roots: Array<{ readonly root: string; readonly spare?: string }>;
}

/** Where the project is; `spare` is the user's home when the project contains it. */
export interface ProjectPlace {
	readonly root: string;
	readonly spare?: string;
}

const data: GuardData = { allowed: {}, chosen: {}, folders: [], roots: [] };
let installed = false;

/** Workers run the source of this function, so it uses nothing from outside of itself. */
function guard(data: GuardData): void {
	const fs = process.getBuiltinModule("node:fs");
	const path = process.getBuiltinModule("node:path");
	const module = process.getBuiltinModule("node:module");
	const threads = process.getBuiltinModule("node:worker_threads") as any;
	const isBelow = (file: string, folder: string): boolean => file === folder || file.startsWith(folder.endsWith("/") ? folder : `${folder}/`);
	const isOfProject = (file: string): boolean =>
		data.folders.some(folder => isBelow(file, folder)) || data.roots.some(({ root, spare }) => isBelow(file, root) && !(spare && isBelow(file, spare)));
	const plain = (name: string): string => (name.includes("?") && !fs.existsSync(name) ? name.slice(0, name.indexOf("?")) : name);
	const check = (name: string): void => {
		let file = plain(name);
		try {
			file = fs.realpathSync(file);
		} catch {
			return; // Bun says that it is not there.
		}
		if (Object.hasOwn(data.chosen, file)) return;
		if (!Object.hasOwn(data.allowed, file)) {
			if (isOfProject(file)) throw new Error(`${file} was not loaded: it is in the project, and the user has not allowed it`);
			return;
		}
		if (new Bun.CryptoHasher("sha256").update(fs.readFileSync(file)).digest("hex") !== data.allowed[file])
			throw new Error(`${file} was not loaded: it has changed since the user allowed it`);
	};

	let isResolving = false;
	Bun.plugin({
		name: "omb:guard",
		setup(build) {
			// Without an answer the next hook, or Bun itself, goes on.
			build.onLoad({ filter: /./, namespace: "file" }, args => void check(args.path) as never);
			// Bun does not ask that hook about every file: not about those without an ending, native addons, and some with a query.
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
				if (path.isAbsolute(found)) check(found);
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
	module.syncBuiltinESMExports();
}

function install(): void {
	if (installed) return;
	installed = true;
	guard(data);
}

/** From now on nothing of the project loads that is neither allowed nor chosen. */
export function guardProject({ root, spare }: ProjectPlace): void {
	if (!data.roots.some(place => place.root === root && place.spare === spare)) data.roots.push({ root, spare });
	install();
}

/** The user has allowed these files with this content. `folder` is the extension's own. */
export function allowFiles(hashes: ReadonlyMap<string, string>, folder: string | undefined): void {
	for (const [file, hash] of hashes) data.allowed[file] = hash;
	if (folder !== undefined && !data.folders.includes(folder)) data.folders.push(folder);
	install();
}

/** These belong to an extension that the user has chosen. */
export function chooseFiles(files: Iterable<string>): void {
	for (const file of files) data.chosen[file] = true;
}
