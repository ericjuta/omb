/**
 * Prepares upstream's stats package so that it runs from a scratch directory: `<scratch>/upstream` gets copies of the
 * packages the server imports and a `node_modules` that leads to them. The checkout is only read.
 *
 * `OMP` names the checkout; the default is `~/.cache/omb/oh-my-pi`.
 */
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

export const VERSION = "19.8.11";

/** Workspace packages the stats server imports, by directory. */
const PACKAGES: Record<string, string> = {
	stats: "omp-stats",
	ai: "pi-ai",
	catalog: "pi-catalog",
	utils: "pi-utils",
	omptype: "omptype",
	wire: "pi-wire",
};

/**
 * Stands in for the native addon. The server uses only the file lock, which has no rival in a recording, and the
 * SQLite shim, which guards against other processes. Everything else throws.
 */
const NATIVES = {
	"index.js": `
export class FileLock {
	static held = new Set();
	static tryAcquire(path) {
		const lock = new FileLock();
		lock.path = path;
		lock.acquired = !FileLock.held.has(path);
		if (lock.acquired) FileLock.held.add(path);
		return lock;
	}
	static isHeld(path) { return FileLock.held.has(path); }
	release() { if (this.acquired) FileLock.held.delete(this.path); this.acquired = false; }
}
const missing = name => () => { throw new Error("not in the stand-in for pi-natives: " + name); };
export const renderMermaidAscii = missing("renderMermaidAscii");
export const appleFmAvailability = missing("appleFmAvailability");
export const appleFmCancel = missing("appleFmCancel");
export const appleFmGenerate = missing("appleFmGenerate");
export class Process {}
export class NativeOAuthCallback {}
`,
	"path.js": "export const expandWindowsLongPath = path => path;\n",
	"sqlite-locks.js": "export const installSqliteLockShim = () => true;\nexport const heldFileKind = () => null;\n",
};

/** The dashboard that the recordings serve: what upstream's build puts into `dist/client`, only smaller. */
export const CLIENT_FILES: Record<string, string> = {
	"index.html": '<!doctype html><html><head><link rel="stylesheet" href="/index.css"></head><body><div id="root"></div><script type="module" src="/index.js"></script></body></html>\n',
	"index.css": "body { margin: 0 }\n",
	"index.js": "document.title = 'omp stats';\n",
	"assets/logo.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>\n',
	"assets/data.json": "{}\n",
	"notes": "no extension\n",
};

export async function prepareUpstream(scratch: string): Promise<string> {
	const checkout = process.env.OMP ?? path.join(os.userInfo().homedir, ".cache/omb/oh-my-pi");
	const root = path.join(scratch, "upstream");
	const modules = path.join(root, "node_modules");
	await fs.mkdir(path.join(modules, "@oh-my-pi"), { recursive: true });
	for (const [directory, name] of Object.entries(PACKAGES)) {
		const from = path.join(checkout, "packages", directory);
		const to = path.join(root, "packages", directory);
		const manifest = await Bun.file(path.join(from, "package.json")).json();
		if (manifest.version !== VERSION) throw new Error(`${from} is ${manifest.version}, not ${VERSION}`);
		await fs.mkdir(to, { recursive: true });
		await fs.copyFile(path.join(from, "package.json"), path.join(to, "package.json"));
		await fs.cp(path.join(from, "src"), path.join(to, "src"), { recursive: true });
		await fs.symlink(to, path.join(modules, "@oh-my-pi", name));
	}
	const natives = path.join(modules, "@oh-my-pi/pi-natives");
	await fs.mkdir(natives);
	for (const [file, text] of Object.entries(NATIVES)) await Bun.write(path.join(natives, file), text);
	await Bun.write(
		path.join(natives, "package.json"),
		JSON.stringify({
			name: "@oh-my-pi/pi-natives",
			version: VERSION,
			type: "module",
			exports: { ".": "./index.js", "./path": "./path.js", "./sqlite-locks": "./sqlite-locks.js" },
		}),
	);
	// Only the WebSocket transports of providers use `ws`, and no provider is called.
	await Bun.write(path.join(modules, "ws/package.json"), JSON.stringify({ name: "ws", version: "0.0.0", type: "module", main: "index.js" }));
	await Bun.write(path.join(modules, "ws/index.js"), "export default class WebSocket {}\nexport { WebSocket };\n");
	// Loaders as upstream's bunfig.toml has them. Nothing may be fetched.
	await Bun.write(
		path.join(root, "bunfig.toml"),
		'telemetry = false\n[install]\nauto = "disable"\n[loader]\n".md" = "text"\n".py" = "text"\n".lark" = "text"\n',
	);
	await Bun.write(path.join(root, "package.json"), '{ "private": true, "type": "module" }\n');
	// Released builds of omp hold the dashboard as an archive in this file (upstream's `gen:stats` writes it).
	const archive = new Bun.Archive(CLIENT_FILES, { compress: "gzip" });
	await Bun.write(
		path.join(root, "packages/stats/src/embedded-client.generated.txt"),
		Buffer.from(await archive.bytes()).toString("base64"),
	);
	return root;
}
