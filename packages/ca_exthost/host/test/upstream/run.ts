/**
 * Runs upstream's extension tests on the host's version of upstream's modules (preload.ts), and its
 * examples and client identities in the bundle. expected.json names the files and every test that is not ported.
 *
 *   bun test/upstream/run.ts [--upstream <checkout>] [--tree <prepared copy>] [--only <part of a file name>]
 *
 * Downloads upstream's dependencies and native addon from npm; no test needs a provider or a credential.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { sha256 } from "../../build/manifest";
import { scratchEnv } from "../../build/scratch";
import { hostDir, option, pin, prepareTree, run } from "../../build/tree";

interface Expected {
	/** Test files, and how many of their tests must pass. */
	readonly files: Record<string, number>;
	/** Tests in those files that are not ported, by file, name and reason. */
	readonly dropped: Record<string, Record<string, string>>;
	/** Files of extension features that cannot run without omp's engine, and why. */
	readonly notRun: Record<string, string>;
}

const expected = JSON.parse(fs.readFileSync(path.join(import.meta.dir, "expected.json"), "utf8")) as Expected;
const tree = prepareTree();
const scratch = fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "omb-exthost-home-"));
// Upstream's tests start `bun` by name, and none may see the user's files.
const env = {
	...scratchEnv(scratch),
	PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`,
	TMPDIR: path.join(scratch, "tmp"),
	OMB_UPSTREAM_TREE: tree.root,
};
/** Upstream's code runs without a network and without the environment of the caller; PORTING.md says why. */
const offline = (command: string[]): string[] => [path.resolve(hostDir, "../../../scripts/offline"), ...Object.entries(env).map(([name, value]) => `${name}=${value}`), ...command];

fs.mkdirSync(env.TMPDIR);

async function prepareTests(): Promise<void> {
	const addon = path.join(tree.root, pin.addon.path);
	if (!fs.existsSync(addon)) {
		const answer = await fetch(pin.addon.url);
		if (!answer.ok) throw new Error(`${pin.addon.url}: HTTP ${answer.status}`);
		const archive = path.join(scratch, "addon.tgz");
		await Bun.write(archive, answer);
		run(["tar", "-xzf", archive, "-C", scratch, pin.addon.member], scratch);
		fs.copyFileSync(path.join(scratch, pin.addon.member), addon);
	}
	if (sha256(fs.readFileSync(addon)) !== pin.addon.sha256) throw new Error("The native addon differs from the hash in upstream.json");
	if (!fs.existsSync(path.join(tree.root, "packages/coding-agent/src/export/html/viewer.generated.json"))) {
		run([process.execPath, "run", "gen:export-viewer"], path.join(tree.root, "packages/collab-web"), env);
		run([process.execPath, "run", "gen:embedded"], path.join(tree.root, "packages/browser-relay"), env);
	}
	const work = path.join(tree.root, "packages/omb-exthost/src");
	fs.rmSync(work, { recursive: true, force: true });
	fs.cpSync(path.join(hostDir, "src"), work, { recursive: true });
}

/** Problems with one file; prints its counts. */
function check(name: string, passes: number, dropped: Record<string, string>): string[] {
	const { exitCode, stdout, stderr } = Bun.spawnSync(
		offline([process.execPath, "test", "--preload", path.join(import.meta.dir, "preload.ts"), "--timeout", "300000", `./${name}`]),
		{ cwd: path.join(tree.root, "packages/coding-agent"), stdout: "pipe", stderr: "pipe" },
	);
	const output = `${stdout}${stderr}`;
	// Bun repeats the failures at the end.
	const failed = [...new Set(Array.from(output.matchAll(/^\(fail\) (.*?)(?: \[[\d.]+ms\])?$/gm), match => match[1]!))];
	const passed = Number(/^ *(\d+) pass$/m.exec(output)?.[1] ?? 0);
	const surprises = failed.filter(test => !(test in dropped)).map(test => `${name}: ${test} failed`);
	if (passed < passes) surprises.push(`${name}: ${passed} passed, ${passes} expected (exit code ${exitCode})`);
	console.log(`${surprises.length === 0 ? "ok  " : "FAIL"} ${name}: ${passed} passed, ${failed.length} not ported`);
	if (surprises.length > 0) console.log(output);
	return surprises;
}

const problems: string[] = [];
try {
	await prepareTests();
	const only = option("only");
	let total = 0;
	for (const [name, passes] of Object.entries(expected.files)) {
		if (only && !name.includes(only)) continue;
		total += passes;
		problems.push(...check(name, passes, expected.dropped[name] ?? {}));
	}
	for (const suite of ["examples", "identity"]) {
		if (only && !suite.includes(only)) continue;
		const { exitCode, stderr } = Bun.spawnSync(offline([process.execPath, "test", "--timeout", "300000", path.join(import.meta.dir, `${suite}.test.ts`)]), { cwd: hostDir, stdout: "pipe", stderr: "pipe" });
		console.log(stderr.toString().trim());
		if (exitCode !== 0) problems.push(`${suite} failed`);
	}
	console.log(problems.length === 0 ? `All ${total} ported upstream tests passed` : `\n${problems.join("\n")}`);
} finally {
	tree.dispose();
	fs.rmSync(scratch, { recursive: true, force: true });
}
process.exit(problems.length === 0 ? 0 : 1);
