/**
 * Fails when a generated file does not belong to the sources beside it.
 *
 *   bun build/check.ts                                   compares hashes, and client_data.blood with dist/; needs no checkout
 *   bun build/check.ts --rebuild [options of build.ts]   builds again as well and compares every byte
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { bundle } from "./bundle";
import { hashes, MANIFEST, sourceHashes } from "./manifest";
import { clientDir, prepareTree } from "./tree";

const problems: string[] = [];
const read = (name: string): Buffer => fs.readFileSync(path.join(clientDir, name));

function compare(recorded: Record<string, string>, now: Record<string, string>): void {
	for (const name of new Set([...Object.keys(recorded), ...Object.keys(now)]))
		if (recorded[name] !== now[name]) problems.push(`${name}: ${recorded[name] === undefined ? "added" : now[name] === undefined ? "removed" : "changed"}`);
}

const manifest = JSON.parse(read(MANIFEST).toString()) as { sources: Record<string, string>; files: Record<string, string> };
const present = [...fs.readdirSync(path.join(clientDir, "dist")).map(name => `dist/${name}`).filter(name => name !== MANIFEST), "../client_data.blood", "../client_data_tests.blood"];
compare(manifest.sources, sourceHashes(clientDir));
compare(manifest.files, hashes(present.filter(name => fs.existsSync(path.join(clientDir, name))).map(name => [name, read(name)])));

if (problems.length === 0) {
	const blood = read("../client_data.blood").toString();
	const packed = new Map([...blood.matchAll(/^\/\/\/ `([^`]+)`, gzip in base64\.\nconst \w+: \[str; \d+\] = \[\n([^\]]*)\]/gm)].map(([, name, lines]) => [`dist/${name}`, lines!.replace(/[\s",]/g, "")]));
	for (const name of present.filter(name => name.startsWith("dist/"))) {
		const base64 = packed.get(name);
		if (base64 === undefined) problems.push(`../client_data.blood: lacks ${name}`);
		else if (!read(name).equals(Bun.gunzipSync(Buffer.from(base64, "base64")))) problems.push(`../client_data.blood: differs from ${name}`);
	}
}

if (process.argv.includes("--rebuild")) {
	const tree = prepareTree();
	try {
		for (const [name, bytes] of await bundle(tree))
			if (!fs.existsSync(path.join(clientDir, name)) || !read(name).equals(bytes)) problems.push(`${name}: a new build differs`);
	} finally {
		tree.dispose();
	}
}

if (problems.length > 0) {
	console.error(`The committed client is out of date; run build/build.ts:\n${problems.map(problem => `  ${problem}`).join("\n")}`);
	process.exit(1);
}
console.log("The client matches its sources.");
