/**
 * Runs upstream's own tests over copies of its sources that write down what each test does (`trace.ts`), into
 * `fixtures/suite.jsonl.gz`: one line per test. `suite_tests.blood` does the same with omb's port and compares.
 *
 * A test whose record is too large, or that is about something the port does in another way, goes to
 * `fixtures/suite_skipped.txt` with the reason.
 */
import * as fs from "node:fs/promises";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const [upstream, home, fixtures] = process.argv.slice(2) as [string, string, string];
const PACKAGE = path.join(upstream, "packages/mnemopi");
const TRACE = path.join(PACKAGE, "trace.ts");
const TMP = path.join(home, "tmp");

await fs.copyFile(path.join(import.meta.dir, "trace.ts"), TRACE);
await fs.mkdir(TMP);

/** The runtime options are noted with every step instead. */
const UNTRACED = new Set(["withMnemopiRuntimeOptions", "getMnemopiRuntimeOptions", "envString"]);

function edited(text: string, from: string, to: string, file: string): string {
	if (!text.includes(from)) throw new Error(`${file} has no ${from}`);
	return text.replaceAll(from, to);
}

for await (const file of new Bun.Glob("**/*.ts").scan(path.join(PACKAGE, "src"))) {
	if (file.startsWith("migrations/") || file.endsWith("index.ts") && !file.startsWith("core/beam/")) continue;
	const at = path.join(PACKAGE, "src", file);
	let text = await Bun.file(at).text();
	const tail: string[] = [];
	const names = new Set<string>();
	text = text.replace(/^export (async )?function (\w+)(?=[<(])/gm, (whole, async = "", name) => {
		if (UNTRACED.has(name)) return whole;
		names.add(name);
		return `${async}function ${name}__impl`;
	});
	for (const name of names) tail.push(`export function ${name}(...args: any[]): any { return ombTrace("${name}", undefined, args, () => (${name}__impl as any)(...args)); }`);
	text = text.replace(/^export class (\w+)(?![^\n]*extends Error)/gm, (_, name) => {
		tail.push(`const ${name}__traced = ombTraceClass("${name}", ${name});\nexport { ${name}__traced as ${name} };`);
		return `class ${name}`;
	});
	if (file === "core/embeddings.ts") {
		text = edited(text, "return fetch(input, init);", "return ombTraceFetch(fetch, input as any, init);", file);
		text = edited(text, "collectMatrix(await activeProvider.embed(texts))", 'ombTraceModel("provider", texts, (async () => collectMatrix(await activeProvider.embed(texts)))())', file);
		text = edited(text, "collectMatrix(await providerOverride.embed(texts))", 'ombTraceModel("provider", texts, (async () => collectMatrix(await providerOverride!.embed(texts)))())', file);
		text = edited(text, "collectMatrix(model.embed(texts.slice(0, size)))", 'ombTraceModel("local", texts.slice(0, size), collectMatrix(model.embed(texts.slice(0, size))))', file);
		text = edited(text, "collectMatrix(model.embed(part))", 'ombTraceModel("local", part, collectMatrix(model.embed(part)))', file);
	}
	if (file === "core/local-llm.ts") {
		text = edited(text, "return fetchImpl(input, init);", "return ombTraceFetch(fetchImpl as any, input as any, init);", file);
		text = edited(text, "const raw = await completion(prompt, {", 'const raw = await ((p: any, o: any) => ombTraceModel("complete", [p, o], (async () => completion(p, o))()))(prompt, {', file);
	}
	if (file === "core/embeddings.ts") {
		text = edited(text, "return await provider.available();", 'return await ombTraceModel("available", null, (async () => provider.available!())());', file);
		text = edited(text, "const loading = localModelInitializer({", 'const loading = ((o: any) => ombTraceModel("load", o.model, (async () => localModelInitializer(o))()))({', file);
	}
	if (file === "util/ids.ts") {
		text = edited(text, "const idSeed = crypto.getRandomValues(new Uint32Array(2));", "const idSeed = [1, 2];", file);
		tail.push("(globalThis as any).ombResetIds = () => { idCounter = 0; };");
	}
	if (file === "core/llm-backends.ts") text = edited(text, "await backend.complete(prompt, opts)", 'await ombTraceModel("host", [prompt, opts], (async () => backend.complete(prompt, opts))())', file);
	const shebang = text.startsWith("#!") ? text.slice(0, text.indexOf("\n") + 1) : "";
	text = text.slice(shebang.length);
	if (file === "core/runtime-options.ts") tail.push("(globalThis as any).ombRuntime = getMnemopiRuntimeOptions;");
	await Bun.write(at, `${shebang}import { trace as ombTrace, traceClass as ombTraceClass, traceFetch as ombTraceFetch, traceModel as ombTraceModel } from "${TRACE}";\n${text}\n${tail.join("\n")}\n`);
}

const OUT = path.join(home, "suite.jsonl");
await Bun.write(
	path.join(PACKAGE, "bun_test.ts"),
	`import * as real from "bun:test";
import { appendFileSync } from "node:fs";
import * as path from "node:path";
import { finish } from ${JSON.stringify(TRACE)};
export * from "bun:test";
const suites: string[] = [];
const counts = new Map<string, number>();
function traced(name: string, fn: (...args: any[]) => unknown) {
	const file = path.basename(Bun.main);
	return async (...args: any[]) => {
		let failed: unknown;
		try { return await fn(...args); } catch (error) { failed = error; throw error; }
		finally {
			const n = (counts.get(name) ?? 0) + 1;
			counts.set(name, n);
			appendFileSync(${JSON.stringify(OUT)}, finish(file, n > 1 ? \`\${name} (\${n})\` : name, failed) + "\\n");
		}
	};
}
function wrap(run: any): any {
	const out = (name: string, fn: any, options?: any) => run(name, traced(name, fn), options);
	return Object.assign(out, {
		each: (table: any) => (name: string, fn: any, options?: any) => run.each(table)(name, traced(name, fn), options),
		skipIf: (skip: any) => wrap(run.skipIf(skip)),
		if: (yes: any) => wrap(run.if(yes)),
		skip: run.skip,
		todo: run.todo,
	});
}
export const test = wrap(real.test);
export const it = wrap(real.it);
`,
);
await fs.copyFile(path.join(import.meta.dir, "random.test.ts"), path.join(PACKAGE, "test/random.test.ts"));
for await (const file of new Bun.Glob("**/*.ts").scan(path.join(PACKAGE, "test"))) {
	const at = path.join(PACKAGE, "test", file);
	await Bun.write(at, (await Bun.file(at).text()).replace(/from "bun:test"/g, `from "${PACKAGE}/bun_test.ts"`));
}

/** What the port leaves out on purpose, or does in tests of its own. */
const LEFT_OUT: [file: RegExp, reason: string][] = [
	[/^(native-vector-parity|embed-session-budget|fastembed-runtime|local-embedding-padding|corrupt-model-retry)/, "about the native addon or the ONNX runtime"],
	[/^(statement-lifetime|loop-phase-coverage)/, "about objects of Bun"],
];
const MAX = 300_000;

const files = (await fs.readdir(path.join(PACKAGE, "test"))).filter(name => name.endsWith(".test.ts")).sort();
const only = process.env.ONLY;
const packed = (text: string) => Bun.gzipSync(Buffer.from(text), { level: 9 });
const kept: string[] = [];
const random: string[] = [];
const skipped: string[] = [];
for (const file of files) {
	const reason = LEFT_OUT.find(([pattern]) => pattern.test(file))?.[1];
	if (reason) { skipped.push(`${file}\t*\t${reason}`); continue; }
	if (only && !file.includes(only)) continue;
	await fs.rm(OUT, { force: true });
	const child = Bun.spawn(
		[process.execPath, "test", "--preload", path.join(import.meta.dir, "home.ts"), "--preload", path.join(PACKAGE, "test/setup.ts"), "--timeout", "60000", path.join(PACKAGE, "test", file)],
		{ cwd: PACKAGE, env: { ...process.env, TMPDIR: TMP }, stdout: "pipe", stderr: "pipe" },
	);
	const [stderr] = await Promise.all([new Response(child.stderr).text(), new Response(child.stdout).text(), child.exited]);
	const summary = /(\d+) pass[\s\S]*?(\d+) fail/.exec(stderr);
	const lines = (await Bun.file(OUT).exists()) ? (await Bun.file(OUT).text()).trimEnd().split("\n") : [];
	console.log(`${file}: ${lines.length} recorded, ${summary ? `${summary[1]} pass ${summary[2]} fail` : stderr.slice(-800)}`);
	if (summary && summary[2] !== "0") console.log(only ? stderr.slice(0, 4000) : stderr.split("\n").filter(l => /rror:|\(fail\)/.test(l)).slice(0, 12).join("\n"));
	for (const line of lines) {
		const { name, steps, models, failed } = JSON.parse(line);
		if (failed) skipped.push(`${file}\t${name}\tfails under the recorder: ${failed.split("\n")[0]}`);
		else if (line.length > MAX) skipped.push(`${file}\t${name}\trecord of ${line.length} bytes`);
		else if (!steps.length && !models.length) skipped.push(`${file}\t${name}\tno call recorded`);
		else (file === "random.test.ts" ? random : kept).push(line);
	}
}
if (!only) {
	await Bun.write(path.join(fixtures, "suite.jsonl.gz"), packed(`${kept.join("\n")}\n`));
	await Bun.write(path.join(fixtures, "random.jsonl.gz"), packed(`${random.join("\n")}\n`));
	await Bun.write(path.join(fixtures, "suite_skipped.txt"), `${skipped.join("\n")}\n`);
}
if (only === "random") await Bun.write(path.join(fixtures, "random.jsonl.gz"), packed(`${random.join("\n")}\n`));
console.log(`${kept.length} kept, ${skipped.length} skipped`);
