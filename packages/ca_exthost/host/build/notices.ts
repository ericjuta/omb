/** Collects the licence of every package whose code is in the bundle. */
import * as fs from "node:fs";
import * as path from "node:path";

/** Packages that publish no licence file: their licence field and where the text comes from. */
export function writeNotices(root: string, metas: readonly Bun.BuildMetafile[], target: string): void {
	const packages = new Map<string, string>();
	/** omb's sources, as build.ts puts them into the tree. */
	const own = path.join(root, "packages", "omb-exthost") + path.sep;
	for (const output of metas.flatMap(meta => Object.values(meta.outputs))) {
		for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
			if (bytesInOutput === 0) continue;
			// Written by build/plugins.ts.
			if (/^omb-[a-z-]+:/.test(input)) continue;
			// Bun gives the inputs relative to the working directory.
			const file = path.resolve(input);
			if (file.startsWith(own)) continue;
			let dir = path.dirname(file);
			while (dir.startsWith(root) && !isPackage(dir)) dir = path.dirname(dir);
			if (!dir.startsWith(root)) throw new Error(`No package for ${input}, so its licence is unknown`);
			const manifest = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
			packages.set(`${manifest.name}@${manifest.version}`, fs.realpathSync(dir));
		}
	}
	const upstreamLicense = fs.readFileSync(path.join(root, "LICENSE"), "utf8");
	const sections: string[] = [];
	const texts = new Map<string, string[]>();
	for (const [id, dir] of [...packages].sort(([a], [b]) => (a < b ? -1 : 1))) {
		const files = fs.readdirSync(dir).filter(name => /^(licen[cs]e|notice|copying|third[-_]party)/i.test(name) && fs.statSync(path.join(dir, name)).isFile()).sort();
		let text = files.map(name => fs.readFileSync(path.join(dir, name), "utf8").trim()).join("\n\n");
		if (!text) {
			if (id.startsWith("@oh-my-pi/")) text = upstreamLicense.trim();
			else {
				const manifest = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
				const author = typeof manifest.author === "string" ? manifest.author : (manifest.author?.name ?? "the authors");
				const readme = fs.readdirSync(dir).find(name => /^readme/i.test(name));
				const fromReadme = readme ? /#+\s*licen[cs]e[\s\S]*$/i.exec(fs.readFileSync(path.join(dir, readme), "utf8"))?.[0] : undefined;
				text = `Licence: ${manifest.license ?? "not stated"}. Author: ${author}. The package ships no licence file.${fromReadme ? `\n\n${fromReadme.trim()}` : ""}`;
			}
		}
		texts.set(text, [...(texts.get(text) ?? []), id]);
	}
	for (const [text, ids] of texts) sections.push(`${"=".repeat(80)}\n${ids.join("\n")}\n${"-".repeat(80)}\n${text}\n`);
	fs.writeFileSync(
		target,
		`Third-party software in host.js and page-deps.js\n\nhost.js and page-deps.js contain code from oh-my-pi and the packages below, unmodified except as described in\nbuild/rules.ts and minified. Written by build/notices.ts.\n\n${sections.join("\n")}`,
	);
}

function isPackage(dir: string): boolean {
	try {
		const manifest = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
		return typeof manifest.name === "string" && typeof manifest.version === "string";
	} catch {
		return false;
	}
}
