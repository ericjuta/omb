/**
 * Prepares upstream's ai package so that it runs from a scratch directory: `<scratch>/upstream` gets copies
 * of the packages it imports and a `node_modules` that leads to them. The checkout is only read.
 *
 *     bun oracle/upstream.ts <oh-my-pi checkout> <scratch>
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";

const [checkout, scratch] = process.argv.slice(2);
if (!checkout || !scratch) throw new Error("usage: upstream.ts <oh-my-pi checkout> <scratch>");

/** Stands in for the native addon, which no provider needs here. */
const NATIVES: Record<string, string> = {
	"index.js": `
export class FileLock {
	static tryAcquire(path) { return new FileLock(); }
	acquired = true;
	release() {}
}
const missing = name => () => { throw new Error("not in the stand-in for pi-natives: " + name); };
export const renderMermaidAscii = missing("renderMermaidAscii");
export const appleFmAvailability = missing("appleFmAvailability");
export const appleFmCancel = missing("appleFmCancel");
export const appleFmGenerate = missing("appleFmGenerate");
export class Process { static fromPid(pid) { return { terminate: async () => { try { process.kill(pid); } catch {} } }; } }
export class NativeOAuthCallback {}
`,
	"path.js": "export const expandWindowsLongPath = path => path;\n",
	"sqlite-locks.js": "export const installSqliteLockShim = () => true;\nexport const heldFileKind = () => null;\n",
};

const root = path.join(scratch, "upstream");
const modules = path.join(root, "node_modules");
await fs.rm(root, { recursive: true, force: true });
await fs.mkdir(path.join(modules, "@oh-my-pi"), { recursive: true });
for (const directory of ["ai", "catalog", "utils", "omptype", "wire"]) {
	const to = path.join(root, "packages", directory);
	await fs.cp(path.join(checkout, "packages", directory), to, { recursive: true, filter: from => !from.includes("/node_modules") });
	const { name } = await Bun.file(path.join(to, "package.json")).json();
	await fs.symlink(to, path.join(modules, name));
}
for (const [file, text] of Object.entries(NATIVES)) await Bun.write(path.join(modules, "@oh-my-pi/pi-natives", file), text);
await Bun.write(
	path.join(modules, "@oh-my-pi/pi-natives/package.json"),
	JSON.stringify({ name: "@oh-my-pi/pi-natives", version: "0.0.0", type: "module", exports: { ".": "./index.js", "./path": "./path.js", "./sqlite-locks": "./sqlite-locks.js" } }),
);
await Bun.write(path.join(modules, "ws/package.json"), JSON.stringify({ name: "ws", version: "0.0.0", type: "module", main: "index.js" }));
await Bun.write(path.join(modules, "ws/index.js"), "export default class WebSocket {}\nexport { WebSocket };\n");
// One test describes its tool with this library.
await Bun.write(path.join(modules, "@sinclair/typebox/package.json"), JSON.stringify({ name: "@sinclair/typebox", version: "0.0.0", type: "module", main: "index.js" }));
await Bun.write(
	path.join(modules, "@sinclair/typebox/index.js"),
	'export const Type = { String: () => ({ type: "string" }), Object: properties => ({ type: "object", properties, required: Object.keys(properties) }) };\n',
);
// Loaders as upstream's bunfig.toml has them. Nothing may be fetched.
await Bun.write(path.join(root, "bunfig.toml"), 'telemetry = false\n[install]\nauto = "disable"\n[loader]\n".md" = "text"\n".py" = "text"\n".lark" = "text"\n');
await Bun.write(path.join(root, "package.json"), '{ "private": true, "type": "module" }\n');
