/** Runs upstream's build of the dashboard (`packages/stats/build.ts`) and packs the result for Blood. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { clientData, clientDataTests } from "./blood";
import { hashes, MANIFEST, sourceHashes } from "./manifest";
import { notices } from "./notices";
import { clientDir, type Tree } from "./tree";

/** Every generated file with its contents. Names are relative to `client/`. */
export async function bundle(tree: Tree): Promise<Map<string, Uint8Array>> {
	const stats = path.join(tree.root, "packages", "stats");
	const output = await Bun.build({
		entrypoints: [path.join(stats, "src/client/index.tsx")],
		root: tree.root,
		target: "browser",
		minify: true,
		sourcemap: "none",
		naming: "[name].[ext]",
		metafile: true,
		// Upstream does not set this; its own build has the same bytes.
		define: { "process.env.NODE_ENV": '"production"' },
		throw: false,
	});
	if (!output.success) throw new Error(output.logs.map(String).join("\n"));
	const built = new Map<string, Uint8Array<ArrayBuffer>>();
	for (const artifact of output.outputs) built.set(path.basename(artifact.path), new Uint8Array(await artifact.arrayBuffer()));
	const names = [...built.keys()].sort().join(" ");
	if (names !== "index.css index.js") throw new Error(`Expected index.css and index.js, got ${names}`);

	const page = /const indexHtml = `([^`]*)`;/.exec(fs.readFileSync(path.join(stats, "build.ts"), "utf8"))?.[1];
	if (!page || /\\|\$\{/.test(page)) throw new Error("Upstream's build.ts no longer holds index.html as plain text.");

	const inputs = Object.values(output.metafile!.outputs).flatMap(({ inputs }) => Object.entries(inputs).filter(([, use]) => use.bytesInOutput > 0).map(([file]) => file));
	const files = new Map<string, Uint8Array<ArrayBuffer>>([
		["index.html", new TextEncoder().encode(page)],
		["index.js", built.get("index.js")!],
		["index.css", built.get("index.css")!],
		["favicon.ico", new Uint8Array(fs.readFileSync(path.join(stats, "src/client/favicon.ico")))],
		["THIRD-PARTY-NOTICES.txt", new TextEncoder().encode(notices(tree.root, inputs))],
	]);
	for (const [name, bytes] of files)
		for (const leak of [tree.root, os.homedir(), clientDir])
			if (Buffer.from(bytes).includes(leak)) throw new Error(`${name} contains a path of this machine.`);

	const generated = new Map<string, Uint8Array>([...files].map(([name, bytes]) => [`dist/${name}`, bytes]));
	generated.set("../client_data.blood", new TextEncoder().encode(clientData(files)));
	generated.set("../client_data_tests.blood", new TextEncoder().encode(clientDataTests(files)));
	const manifest = {
		note: "Written by build/build.ts; checked by build/check.ts. Do not edit.",
		sources: sourceHashes(clientDir),
		files: hashes(generated),
	};
	generated.set(MANIFEST, new TextEncoder().encode(`${JSON.stringify(manifest, null, "\t")}\n`));
	return generated;
}
