/**
 * Records upstream's `lsp/{utils,edits,format-options,uri}.ts` for `oracle_tests.blood`: one JSON line for each case with its
 * `kind`, what goes in, and `out`. Run it in packages/ca_lsp:
 *
 * S=$(mktemp -d); mkdir $S/home; ../../scripts/offline PATH=$(dirname $(which bun)):/usr/bin:/bin ORACLE_SCRATCH=$S HOME=$S/home \
 *   UPSTREAM=<oh-my-pi> bun --no-install oracle/words.ts > fixtures/words.jsonl
 *
 * The four files run as they are, copied to the scratch directory beside small stand-ins for what they import: a path relative to a
 * directory, the words of an error, and the symbols of the theme `unicode`.
 */
import * as fs from "node:fs";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "../../scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);
const S = process.env.ORACLE_SCRATCH!;
const SRC = `${process.env.UPSTREAM}/packages/coding-agent/src`;
const put = (name: string, text: string) => {
	fs.mkdirSync(path.dirname(`${S}/up/${name}`), { recursive: true });
	fs.writeFileSync(`${S}/up/${name}`, text);
};
for (const f of ["utils", "edits", "format-options", "uri"]) put(`lsp/${f}.ts`, fs.readFileSync(`${SRC}/lsp/${f}.ts`, "utf8"));
put("lsp/types.ts", "export {};");
put("utils/lang-from-path.ts", "export const detectLanguageId = () => 'plaintext';");
put("commit/selective/journal.ts", "export const readSnapshot = async () => undefined;");
put("tools/tool-errors.ts", "export class ToolError extends Error { name = 'ToolError' }");
put(
	"tools/path-utils.ts",
	`import * as path from "node:path";
	export const resolveToCwd = (f: string, cwd: string) => path.resolve(cwd, f);
	export const specialFileKind = () => undefined;
	export const formatPathRelativeToCwd = (f: string, cwd: string) => {
		const full = path.resolve(cwd, f), rel = path.relative(path.resolve(cwd), full);
		return rel === "" ? "." : rel.startsWith("..") ? full : rel;
	};`,
);
put(
	"node_modules/@oh-my-pi/pi-utils/index.ts",
	`import * as fs from "node:fs";
	export const isEnoent = (e: any) => e?.code === "ENOENT";
	export const isEexist = (e: any) => e?.code === "EEXIST";
	export const logger = { debug() {}, warn() {} };
	export const truncate = (s: string) => s;
	export const pathExists = async (p: string) => fs.existsSync(p);
	export const getEditorConfigFormatting = () => ({});`,
);
put(
	"node_modules/@oh-my-pi/pi-tui/theme/runtime.ts",
	`const symbols: Record<string, string> = ${JSON.stringify(JSON.parse(fs.readFileSync(`${process.env.UPSTREAM}/packages/tui/src/theme/data/symbols.json`, "utf8")).presets.unicode)};
	export const currentTheme = () => ({ symbols: { symbol: (k: string) => symbols[k] ?? "?" + k }, nav: { cursor: "❯" } });`,
);
const utils = await import(`${S}/up/lsp/utils.ts`);
const edits = await import(`${S}/up/lsp/edits.ts`);
const uri = await import(`${S}/up/lsp/uri.ts`);
const format = await import(`${S}/up/lsp/format-options.ts`);

type Json = any;
const lines: string[] = [];
const record = (kind: string, given: Json, out: Json) => lines.push(JSON.stringify({ kind, ...given, out: out ?? null }));
const attempt = async (f: () => Json): Promise<Json> => {
	try {
		return { ok: (await f()) ?? null };
	} catch (e: any) {
		return { error: e.message.replaceAll(S, "$S") };
	}
};
let seed = 20261226;
const random = () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const below = (n: number) => Math.floor(random() * n);
const pick = <T>(items: readonly T[]): T => items[below(items.length)];
const some = <T>(count: number, make: () => T): T[] => Array.from({ length: count }, make);
const maybe = (chance: number, value: Json) => (random() < chance ? value : {});

// Texts and changes.
const WORDS = ["a", "", "  x = 1", "héé 𝄞 z", "\tif (y) {", "}", "日本", "end\r", "foo(bar)"];
const text = () => some(1 + below(6), () => pick(WORDS)).join("\n") + pick(["", "\n"]);
const place = (n: number) => ({ line: below(n), character: below(9) });
/** A position in the text, not in the middle of a character. */
const placeIn = (content: string) => {
	const rows = content.split("\n");
	const line = below(rows.length);
	const at = below(rows[line].length + 1);
	return { line, character: /[\udc00-\udfff]/.test(rows[line][at] ?? "") ? at + 1 : at };
};
const range = (n: number, content?: string) => {
	const some = () => (content === undefined ? place(n) : placeIn(content));
	const a = some();
	const b = random() < 0.3 ? a : some();
	const later = a.line > b.line || (a.line === b.line && a.character > b.character);
	return later ? { start: b, end: a } : { start: a, end: b };
};
const change = (content?: string) => ({ range: range(7, content), newText: pick(["", "N", "new\n", "ü", "x\ny"]), ...maybe(0.02, { insertTextFormat: 2 }) });
for (let i = 0; i < 400; i++) {
	const content = text();
	// One in ten names places that are not there.
	const list = some(1 + below(3), () => change(i % 10 ? content : undefined));
	if (random() < 0.15) list.push(list[0]);
	record("apply", { content, edits: list }, await attempt(() => edits.applyTextEditsToString(content, list)));
}
for (let i = 0; i < 100; i++) {
	const [a, b] = [range(3), range(3)];
	record("overlap", { a, b }, edits.rangesOverlap(a, b));
}

// Addresses.
const PATHS = ["/a/b.ts", "/a b/c#d.ts", "/ü/日本.rs", "/x/100%/y?z", "/w/[id]/{p}.tsx", "/q/a+b&c=d;e,f@g!h$i'j(k)*~_-.x"];
for (const p of PATHS) record("to_uri", { path: p }, uri.fileToUri(p));
for (const u of [...PATHS.map(p => uri.fileToUri(p)), ...PATHS.map(p => `file://${p}`), "file:///a%2", "file:///%zz", "file:///a/%E4%B8", "file://localhost/a/b", "file://host/a/b", "untitled:x", "file:///a/../b/./c", "file:///a%20b", "jdt://x/y", "file://"]) {
	record("from_uri", { uri: u }, uri.uriToFile(u));
}

// Diagnostics.
const MESSAGES = ["unused", "for further information visit https://x\nbad", "two\nlines", "  spaces ", "http://a.b", "Zeta", "alpha", "é"];
const diagnostic = () => ({
	range: range(4),
	message: pick(MESSAGES),
	...maybe(0.8, { severity: 1 + below(4) }),
	...maybe(0.5, { source: pick(["ts", "rustc", ""]) }),
	...maybe(0.5, { code: pick([1, 0, "E1", "", 2307]) }),
});
for (let i = 0; i < 120; i++) {
	const [a, b] = [some(below(5), diagnostic), some(below(5), diagnostic)];
	if (a.length && random() < 0.4) b.push(structuredClone(a[0]));
	const at = random() < 0.2 ? undefined : { line: below(4), ...maybe(0.5, { character: below(9) }) };
	const formatted = [...a, ...b].map((d: Json) => utils.formatDiagnostic(d, "src/x.ts"));
	record("diagnostics", { a, b, at: at ?? null }, {
		unique: utils.uniqueSortedDiagnostics([...a, ...b]),
		merged: utils.mergeDiagnosticLists(a, b),
		formatted,
		summary: utils.formatDiagnosticsSummary([...a, ...b]),
		counted: utils.summarizeDiagnosticMessages(formatted),
		action: utils.codeActionDiagnostics([...a, ...b], at),
	});
}

// Symbols, actions and hovers.
const NAMES = ["isInt", "parseInt", "Schema", "x", "Ünit", "toString"];
const symbol = (depth: number): Json => {
	const r = range(30);
	return { name: pick(NAMES), kind: 1 + below(27), range: r, selectionRange: { start: r.start, end: r.start }, ...maybe(0.3, { detail: pick(["fn()", ""]) }), ...(depth > 0 && random() < 0.6 ? { children: some(below(4), () => symbol(depth - 1)) } : {}) };
};
const info = () => ({ name: pick(NAMES), kind: 1 + below(26), ...maybe(0.5, { containerName: pick(["Schema", "", "util"]) }), location: { uri: pick(["file:///w/a.ts", "file:///o/b.ts", "file:///w/int/c.ts"]), range: range(9) } });
for (let i = 0; i < 60; i++) {
	const tree = some(1 + below(3), () => symbol(3));
	const needle = pick(["int", "s", "ünit", "zz"]);
	record("tree", { tree, needle }, { all: tree.flatMap(s => utils.formatDocumentSymbol(s)), matching: utils.formatMatchingDocumentSymbols(tree, needle) });
	const flat = some(below(6), info);
	const query = pick(["int", " Schema ", "", "b.ts"]);
	record("flat", { flat, query }, { fitting: utils.filterWorkspaceSymbols(flat, query), unique: utils.dedupeWorkspaceSymbols(flat), shown: flat.map(s => utils.formatSymbolInformation(s, "/w")) });
}
const action = () => pick([{ title: "Fix", kind: "quickfix", isPreferred: true }, { title: "Cmd", command: "do.it" }, { title: "Sort", kind: "source.organizeImports", disabled: { reason: "none" } }, { title: "Plain" }]);
for (let i = 0; i < 40; i++) {
	const [a, b] = [some(below(4), action), some(below(4), action)];
	record("actions", { a, b }, { shown: a.map((x, k) => utils.formatCodeAction(x, k)), merged: utils.mergeCodeActions(structuredClone(a), b) });
}
for (const c of ["plain", { kind: "markdown", value: "**x**" }, { language: "ts", value: "let x" }, ["a", { language: "ts", value: "b" }], [], ""]) record("hover", { contents: c }, utils.extractHoverText(c));

// A name in a file.
const SOURCE = "const targetValue = 1;\nfunction target() {}\ntarget(target);\n\t𝄞 $x #priv Target\n\n  über x\n";
fs.mkdirSync(`${S}/files`, { recursive: true });
fs.writeFileSync(`${S}/files/a.ts`, SOURCE);
for (const spec of ["target", "target#2", "target#9", "TARGET", "targetValue", "missing", "#priv", "$x", "x", "über", "Target#1", "arg", "(target", "target#0", ""]) {
	record("find", { spec }, await attempt(() => utils.findSymbolInFile(`${S}/files/a.ts`, spec)));
	for (const line of [1, 2, 3, 4, 5, 6, 99]) record("column", { line, spec }, await attempt(() => utils.resolveSymbolColumn(`${S}/files/a.ts`, line, spec || undefined)));
}
// Where a name is when it is not on the line that was asked about.
const DATA = `const key = "${"abcdef01".repeat(1000)}";\nundefine();\n`;
const MISSES: [string, number, string][] = [
	["run();\nstop();\n", 2, "run"],
	["run();\n\nrun();\n\nrun(); run();\n\nrun();\nrun();", 6, "run"],
	["run();\nrunner();\n\nrerun();\n", 3, "run"],
	["RUNNER();\n\nRUN();\n", 2, "run"],
	["RUN();\n\n\nrun();\n", 2, "run"],
	["run();\n\nrun();\n", 10, "run"],
	["\n\nrun();\n", 1, "run#2"],
	["def test_real_packet_counts():\n", 1, "test_real"],
	["rerun();\n\n\nTestRunner();\n", 3, "run"],
	["const café = 1;\n", 1, "ca"],
	["x\n  (foo) => bar\n", 1, ") =>"],
	[DATA, 1, "def"],
];
fs.mkdirSync(`${S}/misses`);
for (const [i, [content, line, spec]] of MISSES.entries()) {
	const file = `${S}/misses/${i}`;
	fs.writeFileSync(file, content);
	record("miss", { content, line, spec }, await attempt(() => utils.resolveSymbolColumn(file, line, spec)));
}
for (const [line, around] of [[1, 1], [3, 1], [7, 2], [9, 1], [2, 0]]) record("around", { line, around }, await utils.readLocationContext(`${S}/files/a.ts`, line, around));

// How a text is indented.
const ROWS = ["a", "  b", "    c", "\td", "\t\te", " f", "   g", "", "/** x", " * y", " */", "/* z */", "      h"];
for (let i = 0; i < 150; i++) {
	const content = some(below(9), () => pick(ROWS)).join("\n");
	record("indent", { content }, format.detectIndentFromContent(content));
}

// Edits of a workspace: what they say, and what is on the disk afterwards.
const FILES = ["a.ts", "b.ts", "d/c.ts", "new.ts", "d/new.ts"];
const tree = (dir: string): Json => Object.fromEntries((fs.readdirSync(dir, { recursive: true, withFileTypes: true }) as fs.Dirent[]).filter(e => e.isFile()).map(e => [path.relative(dir, `${e.parentPath}/${e.name}`), fs.readFileSync(`${e.parentPath}/${e.name}`, "utf8")]).sort());
for (let i = 0; i < 250; i++) {
	const dir = `${S}/w${i}`;
	fs.mkdirSync(`${dir}/d`, { recursive: true });
	for (const f of ["a.ts", "b.ts", "d/c.ts"]) fs.writeFileSync(`${dir}/${f}`, `one ${f}\ntwo\n`);
	const at = () => `file://${dir}/${pick(FILES)}`;
	const small = () => ({ range: { start: { line: 0, character: 0 }, end: { line: 0, character: below(4) } }, newText: pick(["X", "Y\n"]) });
	const step = () =>
		pick([
			() => ({ textDocument: { uri: at(), version: null }, edits: some(1 + below(2), small) }),
			() => ({ textDocument: { uri: at(), version: 1 }, edits: [small()] }),
			() => ({ kind: "create", uri: at(), ...maybe(0.5, { options: { [pick(["overwrite", "ignoreIfExists"])]: true } }) }),
			() => ({ kind: "rename", oldUri: at(), newUri: at(), ...maybe(0.5, { options: { [pick(["overwrite", "ignoreIfExists"])]: true } }) }),
			() => ({ kind: "delete", uri: at(), ...maybe(0.5, { options: { ignoreIfNotExists: true } }) }),
		])();
	const edit = random() < 0.2 ? { changes: { [at()]: [small()], [at()]: some(below(3), small) } } : { documentChanges: some(1 + below(4), step) };
	const said = utils.formatWorkspaceEdit(edit, dir);
	const done = await attempt(async () => (await edits.applyWorkspaceEdit(edit, dir)).applied);
	const hide = (v: Json) => JSON.parse(JSON.stringify(v).replaceAll(dir, "$S"));
	record("workspace", { edit: hide(edit) }, hide({ said, done, tree: tree(dir) }));
}
process.stdout.write(`${lines.join("\n")}\n`);
