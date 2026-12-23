/** Collects the licence of every package whose code is in the bundle. */
import * as fs from "node:fs";
import * as path from "node:path";

/** `inputs` are paths as Bun's metafile has them, relative to the working directory. */
export function notices(root: string, inputs: readonly string[]): string {
	const packages = new Map<string, string>();
	for (const input of inputs) {
		const dir = packageDir(root, path.resolve(input));
		const { name, version } = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
		packages.set(`${name}@${version}`, dir);
	}
	const upstream = fs.readFileSync(path.join(root, "LICENSE"), "utf8").trim();
	const byText = new Map<string, string[]>();
	for (const [id, dir] of [...packages].sort(([a], [b]) => (a < b ? -1 : 1))) {
		const files = fs.readdirSync(dir).filter(name => /^(licen[cs]e|notice|copying|third[-_]party)/i.test(name)).sort();
		const text = files.map(name => fs.readFileSync(path.join(dir, name), "utf8").trim()).join("\n\n") || (id.startsWith("@oh-my-pi/") ? upstream : "");
		if (!text) throw new Error(`${id} ships no licence file: add its text here.`);
		byText.set(text, [...(byText.get(text) ?? []), id]);
	}
	const sections = [...byText].map(([text, ids]) => `${"=".repeat(80)}\n${ids.join("\n")}\n${"-".repeat(80)}\n${text}\n`);
	return `Third-party software in the stats dashboard\n\nindex.html, index.js, index.css and favicon.ico come from oh-my-pi. index.js also contains code of the other\npackages below. Nothing was changed except by bundling and minifying.\n\n${sections.join("\n")}`;
}

/** The nearest directory above `file` whose package.json names a package and its version. */
function packageDir(root: string, file: string): string {
	for (let dir = path.dirname(file); dir.startsWith(root); dir = path.dirname(dir)) {
		const manifest = path.join(dir, "package.json");
		if (!fs.existsSync(manifest)) continue;
		const { name, version } = JSON.parse(fs.readFileSync(manifest, "utf8"));
		if (name && version) return dir;
	}
	throw new Error(`No package holds ${file}`);
}
