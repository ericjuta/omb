// Runs upstream's TtsrManager on made-up rules and streams, and records what it answers to each step.
//
//   scripts/offline bun --no-install packages/ca_ttsr/oracle/matcher.ts <directory of the installed omp 19.8.11> packages/ca_ttsr/fixtures/matcher.json
//
// The dice are seeded, so the fixture comes out the same each time.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
const [omp, fixture] = process.argv.slice(2);
execFileSync(`${import.meta.dir}/../../../scripts/offline`, ["--check"], { stdio: "inherit" });
const src = `${omp}/node_modules/@oh-my-pi/pi-coding-agent/src`;
const { TtsrManager } = await import(`${src}/export/ttsr.ts`);
const { TtsrToolInspector } = await import(`${src}/session/ttsr-outputs.ts`);

let seed = 20261224;
const dice = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
const one = <T>(list: readonly T[]): T => list[dice(list.length)];
const some = <T>(odds: number, make: () => T): T | undefined => (dice(odds) === 0 ? make() : undefined);

const CONDITIONS = [
	"FORBIDDEN", "TOKEN_\\w+\\(", "(?i)probe", "(?m)^let ", "BEGIN\\s+END", "foo$", "(?m)foo$", "\\bfoo\\b", "foo(?!bar)", "(?<!no )foo", "(\\w)\\1x", "(?s)a.b", "[^x]foo",
	"(?=[\\s\\S]*foo)(?=[\\s\\S]*bar)", "(", "é+ß", "^start", "x{2,}y", "\\d{3}\\n", "[\\s]foo", "foo|bar\\nbaz", "(?<q>['\"])foo\\k<q>", "\\u0066oo", "[\\x00-\\x20]end", "\\cJfoo", "(?:)", "😀.",
];
const PIECES = ["foo", "bar", "foobar", " ", "\n", "FORB", "IDDEN", "TOKEN_a", "(", "probe", "let ", "BEGIN", "END", "aa", "x", "xy", "no ", "a\nb", "123\n", "é", "ß", "😀", "'foo'", "start", "end", "\\n", "word word ", "\t\t", "line of text\n"];
const SCOPES = ["text", "thinking", "tool", "toolcall", "tool:edit", "edit", "tool:edit(*.ts)", "write(src/**)", "tool(*.md)", "tool:", "a b", " TEXT ", "Tool:Edit( *.ts )", "bash()", "(x)", "tool:edit(a)b", ""];
const GLOBS = ["*.ts", "src/**", "**/*.md", "!*.ts", " ", "a.ts"];
const CONTEXTS = [
	{ source: "text" }, { source: "text" }, { source: "thinking" }, { source: "tool", toolName: "edit", filePaths: ["src/a.ts", "/w/src/a.ts"], streamKey: "toolcall:1" }, { source: "tool", toolName: "Edit ", filePaths: ["b\\c.md"] },
	{ source: "tool", toolName: "write", streamKey: "toolcall:2#src/b.ts", filePaths: ["src/b.ts"] }, { source: "tool", toolName: "bash", streamKey: "toolcall:2" }, { source: "tool" },
];
const several = (list: readonly string[], most: number) => Array.from({ length: 1 + dice(most) }, () => one(list));

const cases: unknown[] = [];
for (let n = 0; n < 400; n++) {
	const settings = { interruptMode: one(["always", "always", "never", "prose-only", "tool-only"]), repeatMode: one(["once", "after-gap"]), repeatGap: dice(4) };
	const rules = Array.from({ length: 1 + dice(4) }, (_, i) => ({
		name: `r${i}`, path: `/w/r${i}.md`, content: "c", condition: several(CONDITIONS, 2), scope: some(2, () => several(SCOPES, 2)), globs: some(5, () => several(GLOBS, 2)),
		interruptMode: some(4, () => one(["never", "always", "prose-only", "tool-only"])), repeatMode: some(4, () => one(["once", "after-gap", "always"])),
		_source: { provider: "native", providerName: "native", path: `/w/r${i}.md`, level: "project" },
	}));
	const manager = new TtsrManager({ enabled: true, ...settings });
	const added = rules.map(rule => manager.addRule(rule as never));
	const steps: unknown[] = [];
	// Every tenth case is long, so that searches are put off.
	const filler = n % 10 === 0 ? (dice(2) ? "const value = compute(input);\n" : "one long line ").repeat(400) : "";
	let snapshot = "";
	for (let s = 0; s < 24; s++) {
		const context = CONTEXTS[n % 2 ? dice(2) : dice(CONTEXTS.length)] as { source: "text" };
		const kind = dice(12);
		const text = (s === 0 ? filler : "") + several(PIECES, 3).join("");
		if (kind === 0) { manager.resetBuffer(); steps.push({ do: "reset" }); continue; }
		if (kind === 1) { manager.incrementMessageCount(); steps.push({ do: "turn" }); continue; }
		const check = one([{}, {}, { final: false }, { final: true }, { final: true, deferredOnly: true }]) as { final?: boolean; deferredOnly?: boolean };
		const whole = kind < 5;
		if (whole) snapshot = dice(3) ? snapshot + text : text;
		const matches = whole ? manager.checkSnapshot(snapshot, context, { final: false, ...check }) : manager.checkDelta(text, context, check);
		const names = matches.map((rule: { name: string }) => rule.name);
		const excerpts = names.map((name: string) => manager.matchExcerpt(name, context) ?? null);
		const said = names.length > 0 && dice(3) === 0;
		if (said) manager.markInjected(matches);
		steps.push({ do: whole ? "snapshot" : "delta", text: whole ? snapshot : text, context, check: check.deferredOnly ? "settle" : check.final ? "final" : "partial", names, excerpts, said, edits: manager.interruptsToolStream("edit") });
	}
	cases.push({ settings, rules, added, steps });
}

// What rules see of a call.
const tools = [
	{ name: "write", matcherDigest: (a: { content?: unknown }) => (typeof a.content === "string" ? a.content : undefined) },
	{ name: "edit", matcherPaths: (a: { files?: string[] }) => a.files, matcherEntries: (a: { files?: string[] }) => a.files?.map(path => ({ path, digest: `in ${path}` })) },
];
const calls: unknown[] = [];
for (const args of [
	{}, { path: "a.ts" }, { path: " ./src/a.ts " }, { file_path: "/w/x/../b.md", content: "text" }, { PATH: "..", paths: ["c", 5, "d\\e.ts", ""] }, { path: "/elsewhere/a" }, { files: ["src/a.ts", "b"] }, { files: [] },
	{ path: "", filepaths: ["z/"] }, { path: ".", other: { path: "no" } }, { path: 5, content: 7 }, { path: "..x/a" }, { path: "ä/ö.ts" },
])
	for (const [name, id] of [["write", "c1"], ["edit", "c2"], ["other", ""]]) {
		const inspector = new TtsrToolInspector(() => tools as never, () => "/w");
		const call = { type: "toolCall", id, name, arguments: args } as never;
		const context = inspector.matchContext(call, 3);
		const entries = inspector.entries(call);
		calls.push({ name, id, args, key: context.streamKey, paths: context.filePaths ?? null, digest: inspector.digest(call) ?? null, files: (entries ?? []).map((e: { path: string }) => { const c = inspector.perFileContext(context, e.path); return { key: c.streamKey, paths: c.filePaths }; }) });
	}
fs.writeFileSync(fixture, JSON.stringify({ cases, calls }, undefined, 0).replaceAll('{"settings"', '\n{"settings"').replaceAll('{"name":"write","id"', '\n{"name":"write","id"') + "\n");
const steps = cases.flatMap(c => (c as { steps: { names?: string[] }[] }).steps);
console.log(cases.length, "cases,", steps.length, "steps,", steps.filter(s => s.names?.length).length, "with matches,", calls.length, "calls,", fs.statSync(fixture).size, "bytes");
