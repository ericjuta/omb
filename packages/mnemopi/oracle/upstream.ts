/**
 * Prepares upstream's mnemopi package so that it runs from a scratch directory: `<scratch>/upstream` gets copies of
 * the packages it imports and a `node_modules` that leads to them. The checkout `OMP` is only read.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";

export const VERSION = "19.8.11";

const PACKAGES: Record<string, string> = {
	mnemopi: "pi-mnemopi",
	ai: "pi-ai",
	catalog: "pi-catalog",
	utils: "pi-utils",
	omptype: "omptype",
	wire: "pi-wire",
};

/**
 * Stands in for the native addon, whose release holds these two functions as Rust. They follow `mmr.rs` and
 * `vectors.rs` of `crates/natives` for texts that are lower case already and rows of equal length.
 */
const NATIVES = {
	"index.js": `
const words = text => new Set(text.split(/\\s+/).filter(Boolean));
const jaccard = (a, b) => {
	if (a.size === 0 || b.size === 0) return 0;
	let both = 0;
	for (const word of a) if (b.has(word)) both++;
	return both / (a.size + b.size - both);
};
export function mmrRerankIndices(contents, scores, lambda, limit) {
	const sets = contents.map(words);
	const picked = [0];
	const rest = contents.map((_, i) => i).slice(1);
	while (rest.length > 0 && picked.length < limit) {
		let best = 0;
		let bestScore = Number.NEGATIVE_INFINITY;
		rest.forEach((row, at) => {
			const near = Math.max(0, ...picked.map(p => jaccard(sets[row], sets[p])));
			const score = lambda * scores[row] - (1 - lambda) * near;
			if (score > bestScore) { bestScore = score; best = at; }
		});
		picked.push(rest.splice(best, 1)[0]);
	}
	return picked.slice(0, limit);
}
export function vectorIndexTopK(matrix, dimensions, query, k) {
	const rows = [];
	const queryNorm = Math.sqrt(query.reduce((sum, x) => sum + x * x, 0));
	for (let row = 0; row * dimensions < matrix.length; row++) {
		let dot = 0;
		let square = 0;
		for (let i = 0; i < dimensions; i++) {
			const x = matrix[row * dimensions + i];
			dot += x * (query[i] ?? 0);
			square += x * x;
		}
		rows.push([row, square > 0 ? dot / (Math.sqrt(square) * queryNorm) : 0]);
	}
	rows.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
	const top = rows.slice(0, k);
	return { indices: top.map(r => r[0]), scores: top.map(r => r[1]) };
}
const missing = name => () => { throw new Error("not in the stand-in for pi-natives: " + name); };
export const renderMermaidAscii = missing("renderMermaidAscii");
export const appleFmAvailability = missing("appleFmAvailability");
export const appleFmCancel = missing("appleFmCancel");
export const appleFmGenerate = missing("appleFmGenerate");
export const cosineSimilarityPairs = missing("cosineSimilarityPairs");
export class Process {}
export class FileLock { static tryAcquire() { return { acquired: true, release() {} }; } static isHeld() { return false; } }
export class NativeOAuthCallback {}
`,
	"path.js": "export const expandWindowsLongPath = path => path;\n",
	"sqlite-locks.js": "export const installSqliteLockShim = () => true;\nexport const heldFileKind = () => null;\n",
};

export async function prepareUpstream(scratch: string): Promise<string> {
	const checkout = process.env.OMP;
	if (!checkout) throw new Error("OMP must name the oh-my-pi checkout");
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
		if (directory === "mnemopi") await fs.cp(path.join(from, "test"), path.join(to, "test"), { recursive: true });
		await fs.symlink(to, path.join(modules, "@oh-my-pi", name));
	}
	const natives = path.join(modules, "@oh-my-pi/pi-natives");
	await fs.mkdir(natives);
	for (const [file, text] of Object.entries(NATIVES)) await Bun.write(path.join(natives, file), text);
	await Bun.write(
		path.join(natives, "package.json"),
		JSON.stringify({ name: "@oh-my-pi/pi-natives", version: VERSION, type: "module", exports: { ".": "./index.js", "./path": "./path.js", "./sqlite-locks": "./sqlite-locks.js" } }),
	);
	// Only providers use `ws`, and none is called.
	await Bun.write(path.join(modules, "ws/package.json"), JSON.stringify({ name: "ws", version: "0.0.0", type: "module", main: "index.js" }));
	await Bun.write(path.join(modules, "ws/index.js"), "export default class WebSocket {}\nexport { WebSocket };\n");
	await Bun.write(path.join(root, "bunfig.toml"), 'telemetry = false\n[install]\nauto = "disable"\n[loader]\n".md" = "text"\n".py" = "text"\n".lark" = "text"\n');
	await Bun.write(path.join(root, "package.json"), '{ "private": true, "type": "module" }\n');
	return root;
}
