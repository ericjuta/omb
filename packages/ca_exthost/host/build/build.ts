/**
 * Builds dist/host.js from the pinned upstream checkout. See ../README.md.
 *
 *   bun build/build.ts [--upstream <checkout>] [--tree <prepared copy>] [--report] [--meta <file>]
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { sha256, writeManifest } from "./manifest";
import { writeNotices } from "./notices";
import { bundlePlugins, type Report } from "./plugins";
import { DISGUISE_STRINGS } from "./provider-rules";
import { requireScratchHome, scratchEnv } from "./scratch";
import { defaultUpstream, hostDir, option, pin, prepareTree } from "./tree";

// The build runs a script of upstream's, so it starts itself again without the user's home and environment.
if (!process.env.OMB_SCRATCH_HOME) {
	const home = fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "omb-exthost-home-"));
	const upstream = option("tree") || option("upstream") ? [] : ["--upstream", defaultUpstream()];
	const { exitCode } = Bun.spawnSync([process.execPath, import.meta.path, ...process.argv.slice(2), ...upstream], {
		env: { ...scratchEnv(home), TMPDIR: home, OMB_BUILD_USER_HOME: os.homedir() },
		stdio: ["ignore", "inherit", "inherit"],
	});
	fs.rmSync(home, { recursive: true, force: true });
	process.exit(exitCode);
}
requireScratchHome();

const distDir = path.join(hostDir, "dist");
const tree = prepareTree();
try {
	const lock = path.join(tree.root, "bun.lock");
	if (sha256(fs.readFileSync(lock)) !== sha256(fs.readFileSync(path.join(hostDir, "bun.lock"))))
		throw new Error("The checkout's bun.lock is not the one committed here.");
	for (const [name, asset] of Object.entries(pin.assets)) {
		if (sha256(fs.readFileSync(path.join(tree.root, asset.path))) !== asset.sha256)
			throw new Error(`${name} differs from the hash in upstream.json`);
	}
	// Inside the tree, so upstream's packages and lock file resolve every import.
	const work = path.join(tree.root, "packages", "omb-exthost");
	fs.rmSync(work, { recursive: true, force: true });
	fs.cpSync(path.join(hostDir, "src"), path.join(work, "src"), { recursive: true });

	const report: Report = { engine: {}, provider: {}, disguise: {}, forwarded: {}, tools: {}, missing: [], offered: [] };
	const bundle = async (entry: string, plugins: Bun.BunPlugin[]): Promise<{ text: string; meta: Bun.BuildMetafile }> => {
		const output = await Bun.build({
			entrypoints: [path.join(work, "src", entry)],
			root: tree.root,
			target: "bun",
			format: "esm",
			minify: { whitespace: true, syntax: true, identifiers: true, keepNames: true },
			metafile: true,
			naming: "[name].[ext]",
			plugins,
			define: { "process.env.PI_BUNDLED": '"true"', "process.env.NODE_ENV": '"production"' },
			throw: false,
		});
		if (!output.success) throw new Error(output.logs.map(log => `${log.position?.file ?? ""}:${log.position?.line ?? ""} ${log.message}`).join("\n"));
		if (output.outputs.length !== 1) throw new Error(`Expected one file, got ${output.outputs.map(o => o.path).join(", ")}`);
		const text = await output.outputs[0]!.text();
		for (const leak of [tree.root, process.env.OMB_BUILD_USER_HOME!, hostDir]) {
			const at = text.indexOf(leak);
			if (at >= 0) throw new Error(`Machine path in ${entry}: ${text.slice(Math.max(0, at - 80), at + 120)}`);
		}
		const disguises = DISGUISE_STRINGS.filter(string => text.includes(string));
		if (disguises.length > 0) throw new Error(`${entry} contains strings of Claude Code: ${disguises.map(d => `${d} (…${text.slice(Math.max(0, text.indexOf(d) - 60), text.indexOf(d) + 60)}…)`).join("\n")}`);
		return { text, meta: output.metafile! };
	};
	const host = await bundle("main.ts", await bundlePlugins(tree.root, work, pin, report));
	const pageDeps = await bundle("page-deps.ts", []);
	fs.mkdirSync(distDir, { recursive: true });
	host.text = withoutFfiImports(host.text);
	fs.writeFileSync(path.join(distDir, "host.js"), host.text);
	fs.writeFileSync(path.join(distDir, "page-deps.js"), pageDeps.text);
	// Bun loads modules in no fixed order.
	const sorted = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1)));
	for (const kind of ["engine", "provider", "disguise", "forwarded", "tools"] as const) report[kind] = sorted(report[kind]);
	report.offered.sort();
	report.missing.sort();
	fs.writeFileSync(path.join(distDir, "exports.json"), `${JSON.stringify(report, null, "\t")}\n`);
	writeNotices(tree.root, [host.meta, pageDeps.meta], path.join(distDir, "THIRD-PARTY-NOTICES.txt"));
	writeManifest(hostDir);
	for (const [name, { text }] of Object.entries({ "host.js": host, "page-deps.js": pageDeps })) console.log(`dist/${name} ${Buffer.byteLength(text)} bytes`);
	const meta = option("meta");
	if (meta) fs.writeFileSync(meta, JSON.stringify(host.meta));
	if (process.argv.includes("--report")) printWeights(host.meta);
} finally {
	tree.dispose();
}

/**
 * Whoever first imports `bun:ffi` fixes what every later import gets, and then the guard (`src/ext/guard.ts`) could not put its own
 * functions there. So the program takes them without an import.
 */
function withoutFfiImports(text: string): string {
	const taken: string[] = [];
	const rest = text.replace(/(?<![\w$.])import\{([^{}]+)\}from"bun:ffi";/g, (_, names: string) => {
		taken.push(...names.split(",").map(name => name.replace(" as ", ":")));
		return "";
	});
	if (taken.length === 0 || /\bfrom"bun:ffi"/.test(rest)) throw new Error("The imports of bun:ffi have another form now");
	const head = "// @bun\n";
	if (!rest.startsWith(head)) throw new Error("The bundle begins in another way now");
	return `${head}var{${taken.join(",")}}=process.getBuiltinModule("bun:ffi");\n${rest.slice(head.length)}`;
}

function printWeights(meta: Bun.BuildMetafile): void {
	const by = new Map<string, number>();
	for (const out of Object.values(meta.outputs))
		for (const [file, { bytesInOutput }] of Object.entries(out.inputs)) {
			const key =
				/node_modules\/(?:\.bun\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/.exec(file)?.[1] ??
				/packages\/([^/]+\/src\/[^/]+(?:\/[^/]+)?)/.exec(file)?.[1] ??
				file;
			by.set(key, (by.get(key) ?? 0) + bytesInOutput);
		}
	for (const [key, size] of [...by].sort((a, b) => b[1] - a[1]).slice(0, 60)) console.log(`${(size / 1024).toFixed(0)}K\t${key}`);
}
