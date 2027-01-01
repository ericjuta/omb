/** What the oracle asks upstream's file tools. The Blood tests repeat it from the fixture. */

import { encodeArchive } from "@oh-my-pi/pi-utils/ar";
import { MEDIA, PROFILES } from "./media_files";
import { BINARIES } from "./binary_files";

/** A file: its text, or how to make it. `sql` makes a database. */
export type Entry = string | { lines: number; prefix?: string; eol?: string; pad?: number } | { base64: string } | { sql: string } | { link: string } | { dir: true } | { text: string; days: number };
export type Step = { tool: "read" | "write" | "edit" | "grep" | "glob" | "ast_grep" | "ast_edit" | "resolve"; args: Record<string, unknown> };
export type Scenario = { name: string; settings?: Record<string, unknown>; tree: Record<string, Entry>; steps: Step[]; show?: string[]; vision?: true };

const read = (path: string, more: Record<string, unknown> = {}): Step => ({ tool: "read", args: { path, ...more } });
const write = (path: string, content: string): Step => ({ tool: "write", args: { path, content } });
const grep = (pattern: string, path?: string, more: Record<string, unknown> = {}): Step => ({ tool: "grep", args: { pattern, ...(path === undefined ? {} : { path }), ...more } });
const glob = (path?: string, more: Record<string, unknown> = {}): Step => ({ tool: "glob", args: { ...(path === undefined ? {} : { path }), ...more } });
const edit = (args: Record<string, unknown>): Step => ({ tool: "edit", args });

const CODE = `import { a } from "./a";
import { b } from "./b";

export function first(x: number): number {
	const y = a(x);
	if (y > 3) {
		return b(y);
	}
	const z = y * 2;
	return z;
}

export class Thing {
	name = "thing";
	run(): void {
		console.log(this.name);
		for (let i = 0; i < 3; i++) {
			console.log(i);
		}
		console.log("done");
	}
}
`;
const BIG_CODE = Array.from({ length: 30 }, (_, i) => `export function f${i}(x: number): number {\n\tconst a = x + ${i};\n\tconst b = a * 2;\n\tconst c = b - 1;\n\tconst d = c + a;\n\tconst e = d * d;\n\treturn e;\n}\n`).join("\n");
const WIDE = `short\n${"x".repeat(900)}\nmiddle\n${"é".repeat(600)}\nlast\n`;
const MODES = ["replace", "hashline", "sloppy"] as const;
const SELECTORS = [
	"", ":1", ":3", ":3-6", ":6-", ":-3", ":2+3", ":1-2,9-10", ":1-2,-2", ":raw", ":raw:4-6", ":4-6:raw", ":raw:-2", ":500", ":20-30", ":21-22,40-50", ":90-95,99-",
	":raw:500", ":0", ":10-5", ":3:5", ":3:1", ":raw:raw", ":conflict", ":L4-L6", ":4..6",
];

export const SCENARIOS: Scenario[] = [];

for (const mode of MODES) {
	SCENARIOS.push({
		name: `selectors ${mode}`, settings: { "edit.mode": mode, "read.summarize.enabled": false },
		tree: { "src/code.ts": CODE }, steps: SELECTORS.map(sel => read(`src/code.ts${sel}`)),
	});
}
SCENARIOS.push({
	name: "selectors without line numbers", settings: { "edit.mode": "replace", readLineNumbers: false, "read.summarize.enabled": false },
	tree: { "src/code.ts": CODE }, steps: SELECTORS.map(sel => read(`src/code.ts${sel}`)),
});
for (const mode of ["replace", "hashline"]) {
	SCENARIOS.push({
		name: `texts of all shapes ${mode}`, settings: { "edit.mode": mode },
		tree: {
			"empty.txt": "", "one.txt": "one", "newline.txt": "\n", "two.txt": "a\nb\n", "blank-end.txt": "a\n\n\n", "crlf.txt": "a\r\nb\r\nc", "cr.txt": "a\rb\rc\n",
			"bom.txt": "\uFEFFfirst\nsecond\n", "wide.txt": WIDE, "tabs.txt": "\ta\n\t\tb\n", "emoji.txt": "😀 smile\n日本語\n",
			"latin1.txt": { base64: Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a, 0x78, 0x0a]).toString("base64") },
			"nul.bin": { base64: Buffer.from([0x61, 0x00, 0x62, 0x0a, 0x00, 0x01]).toString("base64") },
			"with space.txt": "space\n", "a:3": "literal colon\n", "notes.md": "# Title\n\ntext\n", "sub/deep/only.txt": "deep\n",
		},
		steps: [
			"empty.txt", "empty.txt:raw", "empty.txt:5", "one.txt", "one.txt:raw", "newline.txt", "newline.txt:raw", "two.txt", "two.txt:2", "two.txt:3", "blank-end.txt", "crlf.txt", "crlf.txt:raw",
			"crlf.txt:2-3", "cr.txt", "bom.txt", "bom.txt:raw", "wide.txt", "wide.txt:2", "wide.txt:raw", "wide.txt:2:raw", "wide.txt:1-2,4-5", "tabs.txt", "emoji.txt", "emoji.txt:2", "latin1.txt", "latin1.txt:raw", "nul.bin",
			"nul.bin:raw", "with space.txt", "a:3", "notes.md", "only.txt", "deep/only.txt", "missing.txt", "missing.txt:3", "two.txt;one.txt", "two.txt:1; missing.txt", "two.txt/x", "./two.txt", "sub/../two.txt",
		].map(p => read(p)),
	});
	SCENARIOS.push({
		name: `long files ${mode}`, settings: { "edit.mode": mode },
		tree: { "long.txt": { lines: 5000 }, "heavy.txt": { lines: 400, pad: 400 }, "oneline.txt": { lines: 1, pad: 70000 }, "mixed.txt": { lines: 3, pad: 60000 } },
		steps: [
			"long.txt", "long.txt:4990-", "long.txt:-3", "long.txt:raw", "long.txt:raw:4999-", "long.txt:100-3500", "long.txt:1-10,4000-4010", "long.txt:2900+300", "heavy.txt", "heavy.txt:raw", "heavy.txt:50-", "heavy.txt:100-390",
			"heavy.txt:1-100,200-300", "oneline.txt", "oneline.txt:raw", "mixed.txt", "mixed.txt:2", "mixed.txt:raw:2-2", "mixed.txt:2-3",
			"long.txt:5,4000-", "long.txt:5,4800-", "long.txt:5,4701-", "long.txt:raw:5,4000-", "long.txt:5,1000-4500", "long.txt:5,1000-3999",
		].map(p => read(p)),
	});
	SCENARIOS.push({
		name: `larger than memory allows ${mode}`, settings: { "edit.mode": mode },
		tree: { "huge.txt": { lines: 90000, pad: 60 }, "hugewide.txt": { lines: 9000, pad: 900 }, "hugeline.txt": { lines: 2, pad: 3000000 } },
		steps: ["huge.txt", "huge.txt:50000-50010", "huge.txt:-5", "huge.txt:raw:89999-", "huge.txt:200000", "huge.txt:1-3,80000-80002", "huge.txt:1-3,80000-", "huge.txt:1-3,89900-", "hugewide.txt:10-20", "hugewide.txt:-2", "hugeline.txt", "hugeline.txt:2", "hugeline.txt:raw"].map(p => read(p)),
	});
	SCENARIOS.push({
		name: `outlines ${mode}`, settings: { "edit.mode": mode },
		tree: { "big.ts": BIG_CODE, "broken.ts": `${BIG_CODE}\nfunction ( {`, "big.txt": BIG_CODE, "src/small.ts": CODE },
		steps: ["big.ts", "big.ts:3-5", "big.ts:raw:3-5", "broken.ts", "src/small.ts", "big.ts:1-3,100-"].map(p => read(p)),
	});
}
SCENARIOS.push({
	name: "ranges beside the path", settings: { "edit.mode": "replace", "read.summarize.enabled": false }, tree: { "src/code.ts": CODE },
	steps: [
		{ offset: 3, limit: 2 }, { offset: "4" }, { limit: 3 }, { offset: -3 }, { offset: 0 }, { offset: -3, limit: 2 }, { limit: "all" }, { start_line: 2, end_line: 4 }, { startLine: 2, endLine: -1 }, { start_line: 5, end_line: 2 },
		{ start_line: 2, limit: 3 }, { view_range: [2, 5] }, { view_range: [2, -1] }, { range: "3 - 6" }, { lines: "L2-L4" }, { lines: "nonsense" }, { range: { start: 2, end: 3 } }, { range: { offset: 2, limit: 2 } }, { raw: true }, { raw: "false" },
		{ raw: "maybe" }, { raw: true, offset: 2, limit: 1 }, { start_line: 1, startLine: 5 }, { offset: 3, limit: 2, range: "3-4" }, { offset: 3, limit: 2, range: "3-9" }, { offset: null, limit: null }, { offset: 1.5 },
	].map(more => read("src/code.ts", more)).concat([read("src/code.ts:3-4", { offset: 3, limit: 2 }), read("src/code.ts:3-4", { offset: 9 }), read("src/code.ts:conflicts", { offset: 9 }), read("src/code.ts:raw", { offset: 9 }), read("a;b", { offset: 9 })]),
});
SCENARIOS.push({
	name: "directories", tree: {
		"empty": { dir: true }, "a.txt": "a\n", "b.bin": { lines: 100 }, ".hidden": "h\n", "node_modules/x/y.js": "1\n", "link": { link: "a.txt" }, "dangling": { link: "nowhere" },
		...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`many/f${i}.txt`, "x\n"])), "src/one/two/three.txt": "3\n",
	},
	steps: [".", "empty", "many", "many/", "src", ".:2-4", ".:-2", ".:900", ".:1-2,4-5", ".:raw", "link", "dangling"].map(p => read(p)),
});
SCENARIOS.push({
	name: "same read again", settings: { "edit.mode": "replace" }, tree: { "a.txt": "a\n" },
	steps: [read("a.txt"), read("a.txt"), read("a.txt"), read("a.txt"), read("a.txt:raw"), read("a.txt:raw"), read("a.txt:raw"), write("a.txt", "b\n"), read("a.txt"), read("a.txt;a.txt")],
});
for (const mode of ["replace", "hashline"]) {
	SCENARIOS.push({
		name: `writes ${mode}`, settings: { "edit.mode": mode },
		tree: { "crlf.txt": "a\r\nb\r\n", "bom.txt": "\uFEFFa\n", "both.txt": "\uFEFFa\r\n", "bin": { base64: "AAEC" }, "dir": { dir: true }, "real.txt": "real\n", "link.txt": { link: "real.txt" }, "long.txt": { lines: 5000 }, "gen.ts": "// @generated by tool\nx\n", "tab.tsv": "1:one\n2:two\n" },
		steps: [
			write("new.txt", "hello\n"), write("deep/er/new.txt", "x"), write("empty.txt", ""), write("new.txt", "changed"), write("crlf.txt", "x\ny\n"), write("crlf.txt", "x\r\ny\n"), write("bom.txt", "z\n"), write("both.txt", "z\nq\n"), write("bin", "text\n"),
			write("dir", "x"), write("link.txt", "through\n"), write("run.sh", "#!/bin/sh\necho\n"), write("run.sh", "#!/bin/sh\necho 2\n"), write("attr.rs", "#![allow(x)]\n"), write("src/foo.tsx:1-20", ""), write("src/foo.tsx:1-20", "x\n"),
			write("a.txt:1-2;b.txt:3", "x"), write("bogus://x", "x"), write("Local:/x", "x"), write("gen.ts", "y\n"), write("[new.txt#1A2B]", "headed\n"), write("new.txt:raw", "whole\n"), write("new.txt:3-4", "x\n"),
			write("long.txt", "line 1\nline 2\n\n[Showing lines 1-2 of 5000. Use :3- to continue]"), write("never.txt", "line 1\n\n[Showing lines 1-2 of 5000. Use :3- to continue]"),
			write("wide.txt", "aaa…\n[Some lines truncated to 512 chars. Use :raw]"), write("tab.tsv", "1:uno\n2:dos\n"), write("tab.tsv", "[tab.tsv#ABCD]\n1:uno\n2:dos\n"), read("tab.tsv"), write("tab.tsv", "1:one\n2:two\n3:three\n"), write("../outside.txt", "out\n"),
			write("a.txt:conflict://1", "x"), write("", "x"),
		],
		show: ["new.txt", "crlf.txt", "bom.txt", "both.txt", "real.txt", "run.sh", "tab.tsv", "gen.ts", "long.txt", "../outside.txt", "bin"],
	});
}
SCENARIOS.push({
	name: "edits by replacement", settings: { "edit.mode": "replace" }, tree: { "src/code.ts": CODE, "crlf.txt": "a\r\nb\r\n", "dup.txt": "x\nx\n", "deep/only.txt": "one\n", "gen.ts": "// @generated by tool\nx\n" },
	steps: [
		edit({ path: "src/code.ts", old_string: "const z = y * 2;", new_string: "const z = y * 3;" }), edit({ path: "src/code.ts", old_string: "not there", new_string: "x" }), edit({ path: "dup.txt", old_string: "x", new_string: "y" }),
		edit({ path: "dup.txt", old_string: "x", new_string: "y", replace_all: true }), edit({ path: "crlf.txt", old_string: "b", new_string: "c\nd" }), edit({ path: "only.txt", old_string: "one", new_string: "two" }), edit({ path: "missing.txt", old_string: "one", new_string: "two" }),
		edit({ path: "gen.ts", old_string: "x", new_string: "y" }), edit({ path: "bogus://x", old_string: "x", new_string: "y" }), edit({ path: "src/code.ts", old_string: "}\n}\n", new_string: "}\n" }), edit({ path: "src", old_string: "x", new_string: "y" }),
	],
	show: ["src/code.ts", "dup.txt", "crlf.txt", "deep/only.txt"],
});
SCENARIOS.push({
	name: "edits by patch", settings: { "edit.mode": "apply_patch" }, tree: { "a.txt": "one\ntwo\nthree\n", "b.txt": "b\n", "c.txt": "c\n" },
	steps: [
		edit({ input: "*** Begin Patch\n*** Update File: a.txt\n@@\n one\n-two\n+TWO\n three\n*** Add File: new/n.txt\n+n\n*** Delete File: b.txt\n*** End Patch\n" }),
		edit({ input: "*** Begin Patch\n*** Update File: c.txt\n*** Move to: moved/c.txt\n@@\n-c\n+C\n*** End Patch\n" }), edit({ input: "*** Begin Patch\n*** Delete File: gone.txt\n*** End Patch\n" }), edit({ input: "nonsense" }),
	],
	show: ["a.txt", "b.txt", "c.txt", "new/n.txt", "moved/c.txt"],
});
SCENARIOS.push({
	name: "edits by tag without reading", settings: { "edit.mode": "hashline" }, tree: { "a.txt": "one\ntwo\nthree\n" },
	steps: [edit({ input: "[a.txt#0000]\nSWAP 2.=2:\n+TWO" }), edit({ input: "" })], show: ["a.txt"],
});

const NOTEBOOK = JSON.stringify({ cells: [{ cell_type: "code", metadata: {}, outputs: [], execution_count: null, source: ["import needle\n", "print(1)\n"] }, { cell_type: "markdown", metadata: {}, source: ["# needle here"] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
const MANY = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`many/f${String(i).padStart(2, "0")}.txt`, `needle ${i}\nother\nneedle again\n`]));
const HAY: Record<string, Entry> = {
	...MANY, ".gitignore": "ignored/\n*.log\n", "ignored/x.txt": "secret word\nneedle\n", "out.log": "needle\n", ".hidden/h.txt": "needle hidden\n",
	"src/code.ts": CODE, "src/deep/er/code.ts": "export const needle = 1;\nconst other = 2;\n", "src/code.test.ts": "needle();\n", "app/[id]/page.tsx": "needle page\n", "with space/a b.txt": "needle spaced\n",
	"hot.txt": { lines: 70, prefix: "hot needle" }, "wide.txt": `${"a".repeat(700)}needle${"b".repeat(700)}\nshort needle\n${"c".repeat(900)}\n`, "bin.dat": { base64: Buffer.from("abc\0needle\n").toString("base64") },
	"crlf.txt": "one\r\nneedle two\r\nthree\r\n", "book.ipynb": NOTEBOOK, "bad.ipynb": "{ needle", "notes:1-2": "needle in a colon file\n", "!bang.txt": "needle bang\n", "empty.txt": "", "ünï.txt": "nädel needle\n",
	"node_modules/p/i.js": "needle\n", "link.txt": { link: "src/code.test.ts" }, "linked": { link: "src/deep" }, "tab.txt": "\tneedle\u001b[31mred\n",
};
for (const [mode, settings] of [["hashline", { "edit.mode": "hashline" }], ["replace", { "edit.mode": "replace", "grep.contextBefore": 0, "grep.contextAfter": 0 }]] as const) {
	SCENARIOS.push({
		name: `grep ${mode}`, settings, tree: HAY,
		steps: [
			grep("needle"), grep("needle", ".", { skip: 20 }), grep("needle", ".", { skip: 500 }), grep("needle", "many"), grep("needle", "many/f01.txt"), grep("needle", "hot.txt"), grep("needle", "hot.txt:10-12,60"),
			grep("needle", "hot.txt:60-"), grep("needle", "hot.txt;src"), grep("needle", "hot.txt:1-3;src"), grep("needle", "*.ts"), grep("needle", "src/*.ts"), grep("needle", "src/**/*.ts"), grep("needle", "src;!**/*.test.ts"), grep("needle", "!many"), grep("needle", "!./many;!hot.txt"),
			grep("NEEDLE", "src"), grep("NEEDLE", "src", { case: false }), grep("needle", "ignored"), grep("secret word"), grep("secret word", ".", { gitignore: false }), grep("needle", "missing.txt"), grep("needle", "missing.txt;src"), grep("needle", "missing.txt;gone"),
			grep("needle", "wide.txt"), grep("short", "wide.txt"), grep("needle", "bin.dat"), grep("needle", "crlf.txt"), grep("one\\r?\\nneedle", "crlf.txt"), grep("first\\([^)]*\\): number \\{\\n\\tconst y", "src/code.ts"), grep("needle", "book.ipynb"), grep("needle", "bad.ipynb"), grep("needle", "book.ipynb:1-3"),
			grep("needle", "notes:1-2"), grep("needle", "!bang.txt"), grep("needle", "app/[id]/page.tsx"), grep("needle", "app/*/page.tsx"), grep("needle", "with space"), grep("needle", "with space/a b.txt"), grep("needle", "ünï.txt"), grep("needle", "link.txt"), grep("needle", "linked"), grep("needle", "node_modules"), grep("needle", "tab.txt"),
			grep("fetch("), grep("a{x"), grep("(?<=nee)dle", "src"), grep("(needle)\\1", "src"), grep("[", "src"), grep("", "src"), grep("  ", "src"), grep("needle", ""), grep("needle", "src/code.ts:raw"), grep("needle", "src/*.ts:1-2"), grep("needle", "src:1-2"), grep("needle", "gone:1-2"), grep("needle", "/"),
			grep("needle", "src", { skip: -1 }), grep("needle", "src", { skip: null }), grep("needle", "src", { skip: 0.5 }), grep("needle", "empty.txt"), grep("this|needle", "src/code.ts:14-18"), grep("x", "src/code.ts"), grep("needle", '["src","many/f02.txt"]'), grep("needle", "many/f01.txt many/f02.txt"), grep("needle", "many/f01.txt,many/f02.txt"),
			grep("nothing|++attempt", "src"), grep("needle|++x", "src;missing.txt"), grep("needle", "@WS@/src"), grep("needle", "./src/"), grep("needle", "src/code.test.ts;src"), grep("^$", "src"), grep("needle", "../ws/src"),
		],
	});
}
SCENARIOS.push({
	name: "glob", tree: {
		...MANY, ".gitignore": "ignored/\n*.log\n", "ignored/x.txt": "x", "out.log": "x", ".hidden/h.txt": "x", "src/code.ts": CODE, "src/deep/er/code.ts": "x", "src/code.test.ts": "x", "app/[id]/page.tsx": "x", "with space/a b.txt": "x",
		"new.ts": { text: "x", days: 1 }, "src/newest.ts": { text: "x", days: 0.5 }, "old.ts": { text: "x", days: 9 }, "!bang.txt": "x", "ünï.txt": "x", "node_modules/p/i.js": "x", "link.ts": { link: "src/code.ts" }, "linked": { link: "src/deep" }, "dangling": { link: "nowhere" }, "empty": { dir: true },
		...Object.fromEntries(Array.from({ length: 230 }, (_, i) => [`lots/n${i}.md`, ""])),
	},
	steps: [
		glob(), glob("."), glob("*.ts"), glob("src/*.ts"), glob("src/**/*.ts"), glob("src"), glob("src/"), glob("**/"), glob("*/"), glob("src/code.ts"), glob("link.ts"), glob("linked"), glob("dangling"), glob("missing"), glob("missing/*.ts"), glob("missing;src/*.ts"), glob("missing;gone"),
		glob("*.ts", { limit: 2 }), glob("lots/*.md", { limit: 500 }), glob("lots/*.md", { limit: 150 }), glob("lots/*.md;src/*.ts", { limit: 3 }), glob("*", { hidden: false }), glob("**/*.txt", { gitignore: false }), glob("*.log"), glob("*.log", { gitignore: false }), glob("ignored/*"),
		glob("*.ts;!**/*.test.ts"), glob("!many;!lots"), glob("src/**;!deep"), glob("!bang.txt"), glob("node_modules/**/*.js"), glob("**/i.js"), glob("app/[id]/page.tsx"), glob("app/*/page.tsx"), glob("with space/*"), glob("a b.txt"), glob("a?b.txt"), glob("*.ts *.tsx"), glob("src/*.ts many/f0*.txt"),
		glob("{code,newest}.ts"), glob("{x}*.md"), glob("lots/n{1,2}.md"), glob("lots/n[0-3].md"), glob("[[]"), glob("["), glob("/"), glob("//"), glob(""), glob("", {}), glob("*.zzz"), glob("@WS@/src/*.ts"), glob("../ws/src/*.ts"), glob("empty"), glob("empty/*"),
		{ tool: "glob", args: { pattern: "*.ts" } }, { tool: "glob", args: { pattern: "*.ts", path: "src" } }, { tool: "glob", args: { path: "src", query: "x", y: 1 } }, { tool: "glob", args: { pattern: 3 } },
	],
});

const two = (n: number, extra = "") => `<<<<<<< HEAD\nconst a${n} = 1;\n=======\nconst a${n} = 2;${extra}\n>>>>>>> feature/x\n`;
const three = `<<<<<<<\nleft {\n||||||| base\nold {\n=======\nright {\n>>>>>>>\n`;
const CONFLICTED = `start\n${two(1)}middle one\nmiddle two\n${three}  body\n}\n${two(2, "\nmore")}end one\nend two\n`;
for (const mode of ["hashline", "replace"]) {
	SCENARIOS.push({
		name: `conflicts ${mode}`, settings: { "edit.mode": mode },
		tree: {
			"a.ts": CONFLICTED, "crlf.txt": CONFLICTED.replaceAll("\n", "\r\n"), "many.txt": Array.from({ length: 12 }, (_, i) => `gap ${i}\n${two(i)}`).join(""), "clean.txt": "<<<<<<< a\nno end\n=======\n", "tail.txt": "x\n<<<<<<< a\n=======\n>>>>>>> b",
			"long.txt": `<<<<<<< a\n${"o\n".repeat(20)}=======\n${"o\n".repeat(20)}>>>>>>> b\n`, "bom.txt": `\uFEFFhead\n${two(7)}`, "nested.txt": `<<<<<<< a\n<<<<<<< b\n1\n=======\n2\n>>>>>>> c\n=======\n>>>>>>> d\n`, "wide.txt": `<<<<<<< a\n${"w".repeat(900)}\n=======\nn\n>>>>>>> b\n`,
		},
		steps: [
			read("conflict://1"), read("a.ts"), read("a.ts:1-8"), read("a.ts:raw"), read("a.ts:raw:1-7"), read("a.ts:conflicts"), read("clean.txt"), read("clean.txt:conflicts"), read("many.txt:1-20"), read("many.txt:conflicts"), read("long.txt"), read("nested.txt"), read("wide.txt"), read("bom.txt"),
			read("conflict://1"), read("conflict://1/ours"), read("conflict://1/theirs"), read("conflict://1/base"), read("conflict://2/base"), read("conflict://2:2-3"), read("conflict://2:raw"), read("conflict://99"), read("conflict://*"), read("conflict://x"), read("conflict://0"), read("conflict://1/mine"), read("conflict://*/ours"), read("a.ts:conflict://1"),
			write("conflict://1/ours", "x"), write("conflict://99", "x"), write("conflict://1", "@base"), write("conflict://1", `${two(1)}`), write("conflict://1", "// both\n@ours\n@theirs\n"), read("a.ts:conflicts"), write("conflict://1", "again"), write("conflict://2", "merged {\n  body\n}\n"), write("a.ts:conflict://3", "@both"), read("a.ts"),
			write("conflict://*", "4: @ours\n5: @theirs"), write("conflict://*", "4: @ours\n4: @theirs"), write("conflict://*", "6: @ours\nsomething else"), write("conflict://*", "999: @ours"), write("conflict://*", "#6 = @both\n7: @theirs"), read("many.txt:conflicts"), write("conflict://*", "@base"), write("conflict://*", "8: some text\n9: other text"), read("crlf.txt:conflicts"), read("tail.txt:conflicts"),
			write("conflict://*", "@theirs"), write("conflict://*", "@ours"), read("tail.txt"), read("crlf.txt:raw"),
		],
		show: ["a.ts", "crlf.txt", "many.txt", "tail.txt", "long.txt", "bom.txt", "nested.txt", "wide.txt"],
	});
}

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const packed = async (format: "zip" | "tar" | "tar.gz" | "tar.zst" | "asar", members: Record<string, string | Uint8Array>): Promise<Entry> => ({ base64: Buffer.from(await encodeArchive(format, new Map(Object.entries(members)))).toString("base64") });
const MEMBERS = {
	"readme.md": "# Title\n\ntext\n", "src/code.ts": CODE, "src/deep/a.txt": "one\ntwo\nthree\n", "with space.txt": "space\n", "empty.txt": "", "bin.dat": new Uint8Array([1, 0, 2]), "pic.png": new Uint8Array(PNG), "latin.txt": new Uint8Array([0x63, 0xe9]),
	"bom.txt": "\uFEFFfirst\nsecond\n", "odd?q.txt": "odd\n", "7": "seven\n", ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`lots/${String(i).padStart(2, "0")}.txt`, `file ${i}\n`])),
};
const WORD = "http://schemas.openxmlformats.org";
const DOCX = await packed("zip", {
	"[Content_Types].xml": `<?xml version="1.0"?><Types xmlns="${WORD}/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
	"_rels/.rels": `<?xml version="1.0"?><Relationships xmlns="${WORD}/package/2006/relationships"><Relationship Id="r1" Type="${WORD}/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
	"word/document.xml": `<?xml version="1.0"?><w:document xmlns:w="${WORD}/wordprocessingml/2006/main"><w:body>${["Hello there", "Second paragraph", "Third one"].map(t => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`,
});
for (const mode of ["hashline", "replace"]) {
	SCENARIOS.push({
		name: `archives ${mode}`, settings: { "edit.mode": mode },
		tree: {
			"a.zip": await packed("zip", MEMBERS), "a.tar": await packed("tar", MEMBERS), "a.tar.gz": await packed("tar.gz", { "x/y.txt": "why\n" }), "a.asar": await packed("asar", { "x/y.txt": "why\n" }), "sub/only.zip": await packed("zip", { "in.txt": "inside\n" }),
			"none.zip": await packed("zip", {}), "broken.zip": "PK no archive", "text.lib": "* a model\n.model x\n", "d.docx": DOCX, "broken.docx": "nothing", "dir.zip/x.txt": "in a folder\n", "a.zip:1-2": "literal\n", "one.txt.gz": { base64: Buffer.from(Bun.gzipSync(Buffer.from("squeezed\nlines\n"))).toString("base64") },
		},
		steps: [
			"a.zip", "a.zip:", "a.zip:src", "a.zip:src/", "a.zip:/src/deep", "a.zip:lots", "a.zip:lots:5-8", "a.zip:lots:28-", "a.zip:lots:-3", "a.zip:lots:99-", "a.zip:lots:1-2,5-6", "a.zip:3-4", "a.zip:raw", "a.zip:-2", "a.zip:readme.md", "a.zip:src/code.ts", "a.zip:src/code.ts:3-6", "a.zip:src/code.ts:raw", "a.zip:src/code.ts:raw:2-3",
			"a.zip:src/code.ts:1-2,8-9", "a.zip:src/code.ts:-2", "a.zip:src/code.ts:500", "a.zip:src/deep/a.txt", "a.zip:src/deep/../deep/a.txt", "a.zip:../x", "a.zip:gone.txt", "a.zip:gone.txt:3", "a.zip:with space.txt", "a.zip:empty.txt", "a.zip:bin.dat", "a.zip:bin.dat:raw", "a.zip:pic.png", "a.zip:pic.png:raw", "a.zip:latin.txt", "a.zip:bom.txt",
			"a.zip:bom.txt:raw", "a.zip:odd?q.txt", "a.zip:7", "a.zip:src/code.ts:conflicts", "a.zip:src/code.ts:0", "a.zip:1-2", "a.tar", "a.tar:src/deep/a.txt", "a.tar:src/deep/a.txt:2", "a.tar.gz", "a.tar.gz:x/y.txt", "a.asar:x", "a.asar:x/y.txt", "only.zip", "only.zip:in.txt", "only.zip:in.txt:raw", "gone.zip", "gone.zip:x", "none.zip", "broken.zip", "broken.zip:x",
			"text.lib", "text.lib:2", "d.docx", "d.docx:2", "d.docx:raw", "d.docx:1,5", "d.docx:word/document.xml", "d.docx:word", "d.docx:gone", "broken.docx", "broken.docx:x", "dir.zip", "dir.zip/x.txt", "one.txt.gz", "one.txt.gz:one.txt", "a.zip:readme.md;a.tar:gone", "a.zip;a.tar:7", "a.zip/src",
		].map(p => read(p)),
	});
}
SCENARIOS.push({
	name: "writes into archives", settings: { "edit.mode": "hashline" },
	tree: { "a.zip": await packed("zip", { "keep.txt": "keep\n", "old.txt": "old\n", "bin": new Uint8Array([0, 1, 2]), "long.txt": "line 1\nline 2\nline 3\n" }), "a.tar": await packed("tar", { "keep.txt": "keep\n" }), "a.asar": await packed("asar", { "k": "k" }), "broken.zip": "nothing", "x.7z": "x", "link.zip": { link: "a.zip" } },
	steps: [
		write("a.zip:new/n.txt", "new\n"), write("a.zip:old.txt", "changed\n"), read("a.zip"), read("a.zip:old.txt"), read("a.zip:keep.txt"), read("a.zip:bin"), write("a.zip:./new//m.txt", "m"), write("a.zip:../out.txt", "x"), write("a.zip:dir/", "x"), write("a.zip:", "x"), write("a.zip:src/a.ts:1-20", ""), write("a.zip:old.txt", ""), read("a.zip:old.txt"),
		write("a.zip:src/b.ts:1-20", "text"), read("a.zip:src"), write("a.tar:t.txt", "tar\n"), read("a.tar"), read("a.tar:keep.txt"), write("fresh/b.tar.gz:in/x.txt", "x\n"), read("fresh/b.tar.gz:in/x.txt"), write("c.tar.zst:x", "z\n"), read("c.tar.zst:x"), write("a.asar:y/z", "asar"), read("a.asar"), write("n.zip:only", "1"), read("n.zip"),
		write("broken.zip:x", "x"), write("x.7z:y", "x"), write("new.rar:y", "x"), write("link.zip:via", "link\n"), read("a.zip:via"), read("link.zip:keep.txt"), write("a.zip:long.txt", "line 1\n\n[Showing lines 1-1 of 3. Use :2- to continue]"), write("a.zip:made.txt", "line 1\n\n[Showing lines 1-1 of 3. Use :2- to continue]"),
		write("a.zip:tagged.txt", "[tagged.txt#ABCD]\n1:one\n2:two\n"), read("a.zip:tagged.txt"), write("[a.zip:headed.txt#ABCD]", "h"),
	],
	show: ["broken.zip", "x.7z"],
});
const SHOP = `
CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, age REAL, pic BLOB, "odd name" TEXT);
INSERT INTO users VALUES (1, 'Ann', 30.5, x'0102', 'a'), (2, 'Bob|pipe', NULL, NULL, 'two\nlines'), (3, 'Zoë 日本', 1e21, zeroblob(2048), 'tab\there'), (9007199254740993, 'big', -0.0, NULL, NULL);
CREATE TABLE nokey (a, b); INSERT INTO nokey VALUES (1, 'x'), ('text', 2.5);
CREATE TABLE codes (code TEXT PRIMARY KEY, value INT) WITHOUT ROWID; INSERT INTO codes VALUES ('a:b', 1), ('c', 2);
CREATE TABLE pair (a INT, b INT, PRIMARY KEY (a, b)); INSERT INTO pair VALUES (1, 2);
CREATE TABLE bare (a) ; CREATE TABLE norow (a TEXT, b TEXT, PRIMARY KEY (b)) WITHOUT ROWID;
CREATE TABLE shadow (rowid TEXT, a); INSERT INTO shadow VALUES ('r', 1);
CREATE TABLE many (id INTEGER PRIMARY KEY, word TEXT); WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1500) INSERT INTO many SELECT i, 'word ' || i FROM n;
CREATE TABLE gen (a INT, b INT GENERATED ALWAYS AS (a * 2)); INSERT INTO gen (a) VALUES (4);
CREATE TABLE wide (${Array.from({ length: 24 }, (_, i) => `column_${i} TEXT`).join(", ")}); INSERT INTO wide (column_0, column_5) VALUES ('first', 'sixth'), ('again', '${"w".repeat(200)}');
CREATE TABLE digits ("2" TEXT, "1" TEXT, z TEXT); INSERT INTO digits VALUES ('two', 'one', 'zed');
CREATE TABLE child (id INTEGER PRIMARY KEY, user INTEGER REFERENCES users(id)); INSERT INTO child VALUES (1, 1);
CREATE VIEW seen AS SELECT name FROM users; CREATE INDEX words ON many (word);`;
SCENARIOS.push({
	name: "databases", settings: { "edit.mode": "hashline" },
	tree: { "shop.db": { sql: SHOP }, "none.sqlite": { sql: "PRAGMA user_version = 1" }, "stats.sqlite3": { sql: `${SHOP} ANALYZE; UPDATE sqlite_stat1 SET stat = '90000 1' WHERE tbl = 'many'; UPDATE sqlite_stat1 SET stat = 'junk' WHERE tbl = 'codes';` }, "state.vscdb": { sql: "CREATE TABLE item (key TEXT UNIQUE, value BLOB); INSERT INTO item VALUES ('k', 'v')" }, "sub/deep.db": { sql: "CREATE TABLE t (a); INSERT INTO t VALUES (1)" }, "text.db": "no database\n", "cut.db": { base64: Buffer.from("SQLite format 3\0broken").toString("base64") }, "crowd.db": { sql: Array.from({ length: 520 }, (_, i) => `CREATE TABLE t${i} (a);`).join("") } },
	steps: [
		"shop.db", "shop.db:", "none.sqlite", "stats.sqlite3", "state.vscdb", "state.vscdb:item", "state.vscdb:item:1", "state.vscdb?q=SELECT key FROM item", "deep.db", "deep.db:t", "text.db", "text.db:x", "cut.db", "crowd.db", "gone.db", "gone.db:t", "shop.db:users", "shop.db:gone", "shop.db:nokey", "shop.db:codes", "shop.db:pair", "shop.db:bare", "shop.db:gen", "shop.db:wide",
		"shop.db:digits", "shop.db:digits:1", "shop.db:many", "shop.db:seen", "shop.db:sqlite_master", "shop.db:users:1", "shop.db:users:2", "shop.db:users:3", "shop.db:users:9007199254740993", "shop.db:users:99", "shop.db:users:x", "shop.db:users: 1", "shop.db:users:1.5", "shop.db:users:99999999999999999999", "shop.db:nokey:1", "shop.db:nokey:x", "shop.db:codes:a:b", "shop.db:codes:zz", "shop.db:pair:1", "shop.db:norow:x", "shop.db:shadow:1",
		"shop.db:gen:1", "shop.db:users:1?limit=3", "shop.db:users?limit=2", "shop.db:users?limit=2&offset=2", "shop.db:users?offset=99", "shop.db:users?limit=0", "shop.db:users?limit=x", "shop.db:users?limit=", "shop.db:users?offset=-1", "shop.db:users?limit=2.9", "shop.db:many?limit=9999", "shop.db:many?limit=3&order=word:desc", "shop.db:many?order=id:sideways", "shop.db:many?order=gone", "shop.db:users?order=name", "shop.db:users?where=age > 1", "shop.db:users?where=age%20IS%20NULL",
		"shop.db:many?where=id > 1490", "shop.db:many?where=id%25100=0&limit=4&order=id:DESC", "shop.db:many?where=word LIKE 'word 1%'&limit=2", "shop.db:users?where=1; DROP TABLE users", "shop.db:users?where=1 -- x", "shop.db:users?where=1 LIMIT 5", "shop.db:users?where=name = 'limit; --'", "shop.db:users?where=gone = 1", "shop.db:users?where=id = ?", "shop.db:users?where=", "shop.db:users?what=1", "shop.db:users?limit=1&what=1", "shop.db?limit=1",
		"stats.sqlite3:many?limit=3", "stats.sqlite3:many?limit=3&where=id > 3", "shop.db?q=SELECT name, age FROM users", "shop.db?q=SELECT 1 + 1 AS two", "shop.db?q=SELECT 1+1 AS two", "shop.db?q=SELECT 1%2B1", "shop.db?q=SELECT 1 AS x, 2 AS x", "shop.db?q=SELECT 1 AS x, 2 AS x&limit=5", "shop.db?q=SELECT * FROM many", "shop.db?q=SELECT * FROM many&limit=2&offset=3", "shop.db?q=SELECT * FROM many;  &limit=2", "shop.db?q=SELECT * FROM many -- all&limit=2", "shop.db?q=PRAGMA table_info(users)&limit=2&offset=1", "shop.db?q=PRAGMA user_version",
		"shop.db?q=DELETE FROM users", "shop.db?q=CREATE TABLE evil (a)", "shop.db?q=SELECT gone", "shop.db?q=SELECT ?", "shop.db?q=", "shop.db?q= ", "shop.db?q=;", "shop.db?q=-- nothing", "shop.db?q=SELECT 1; SELECT 2", "shop.db?q=ATTACH 'other.db' AS o", "shop.db?q=SELECT 1&what=2", "shop.db:users?q=SELECT 1", "shop.db?q=SELECT * FROM users WHERE 0", "shop.db?q=SELECT 'a' AS \"b|c\", x'00ff' AS blob, 1.0 AS r, 9223372036854775807 AS big, 'q' || char(27) || '[31m' AS esc",
		"shop.db?q=BEGIN", "shop.db?q=VACUUM", "shop.db?q=SELECT 1&limit=0", "shop.db:raw", "shop.db:1-3", "shop.db:users:raw", "shop.db;state.vscdb:item",
	].map(p => read(p)),
});
SCENARIOS.push({
	name: "writes into databases", settings: { "edit.mode": "hashline" }, tree: { "shop.db": { sql: SHOP }, "over.db": { sql: "CREATE TABLE t (a)" }, "text.db": "no database\n", "pic.db:users": "a file\n" },
	steps: [
		write("shop.db:users", "{name: 'Cy', age: 5}"), write("shop.db:users", '{"id": 50, "name": "Dee", "age": 1e2, "odd name": null}'), read("shop.db:users:50"), write("shop.db:users:50", "{ name: 'Dora', /* c */ age: +0x10, }"), read("shop.db:users:50"), write("shop.db:users:50", ""), read("shop.db:users:50"), write("shop.db:users:50", " \n"), write("shop.db:users", ""), write("shop.db:users:1", "{gone: 1}"),
		write("shop.db:users:1", "{}"), write("shop.db:nokey", "{}"), write("shop.db:users:1", "{name: {a: 1}}"), write("shop.db:users:1", "{name: [1]}"), write("shop.db:users:1", "[1]"), write("shop.db:users:1", "3"), write("shop.db:users:1", "null"), write("shop.db:users:1", "{name: "), write("shop.db:users:1", "{name 1}"), write("shop.db:users:x", "{name: 1}"), write("shop.db:users:77", "{name: 'none'}"),
		write("shop.db:gone", "{a: 1}"), write("over.db", "{a: 1}"), read("over.db"), write("shop.db:", "{a: 1}"), write("shop.db:users:", "{a: 1}"), write("shop.db:users?limit=1", "{a: 1}"), write("shop.db?q=DELETE FROM users", "{a: 1}"), write("gone.db:users", "{a: 1}"), write("text.db:users", "x"), write("pic.db:users", "changed\n"),
		write("shop.db:nokey", "{a: 1e10, b: true}"), write("shop.db:nokey", "{a: NaN, b: Infinity}"), write("shop.db:nokey", "{a: -0, b: 0.1}"), write("shop.db:nokey", "{b: 9007199254740993, a: 'x\\ny \\u00e9'}"), read("shop.db?q=SELECT rowid, a, typeof(a) AS ta, b, typeof(b) AS tb FROM nokey"), write("shop.db:nokey:1", "{a: 'set'}"), read("shop.db:nokey:1"), write("shop.db:nokey:1", ""), write("shop.db:nokey:1", ""),
		write("shop.db:codes:a:b", "{value: 7}"), read("shop.db:codes:a:b"), write("shop.db:codes:c", ""), read("shop.db:codes"), write("shop.db:codes", "{code: 'a:b', value: 1}"), write("shop.db:pair:1", "{b: 3}"), write("shop.db:pair", "{a: 1, b: 2}"), write("shop.db:child", "{user: 12345}"), write("shop.db:users:1", ""), write("shop.db:child:1", ""), write("shop.db:users:1", ""),
		write("shop.db:shadow:1", "{a: 2}"), write("shop.db:shadow:1", ""), write("shop.db:gen", "{b: 1}"), write("shop.db:gen", "{a: 21}"), read("shop.db:gen"), write("shop.db:users:2", "{id: 200}"), write("shop.db:users:200", "{name: '😀', name: 'last'}"), read("shop.db:users"), write("shop.db:sqlite_master", "{type: 'x'}"), write("shop.db:seen", "{name: 'x'}"), read("shop.db"),
	],
	show: ["text.db", "pic.db:users"],
});

const astGrep = (pat: string, path?: string, more: Record<string, unknown> = {}): Step => ({ tool: "ast_grep", args: { pat, ...(path === undefined ? {} : { path }), ...more } });
const astEdit = (ops: [string, string][], ...paths: string[]): Step => ({ tool: "ast_edit", args: { ops: ops.map(([pat, out]) => ({ pat, out })), paths } });
const resolve: Step = { tool: "resolve", args: {} };
const LOGS: Record<string, Entry> = {
	"src/a.ts": "console.log(one);\nconst x = foo(1, 2);\nfunction f() {\n\tconsole.log(two, three);\n\treturn foo(\n\t\t3,\n\t\t4,\n\t);\n}\n", "src/b.ts": "import { q } from \"old\";\nconsole.log();\nfoo(5, 5);\n", "src/deep/c.js": "foo(6, 7);\n", "src/broken.ts": "function ( {\nfoo(1, 1)\n",
	"py/d.py": "print('a')\nfoo(1, 2)\n", "h/e.h": "int foo(int a);\n", "notes.txt": "foo(1, 2)\n", "ignored/i.ts": "foo(8, 9);\n", ".gitignore": "ignored/\n", "node_modules/m/m.js": "foo(0, 0);\n", ".hid/h.ts": "foo(2, 2);\n", "wide.ts": `foo(1, "${"é".repeat(200)}");\n`, "many.ts": Array.from({ length: 120 }, (_, i) => `foo(${i}, ${i % 3});\n`).join(""), "crlf.ts": "foo(1, 2);\r\nfoo(3, 4);\r\n", "data.json": "{\"a\": 1, \"b\": [2]}\n", "empty": { dir: true },
};
for (const mode of ["hashline", "replace"]) {
	SCENARIOS.push({
		name: `structure search ${mode}`, settings: { "edit.mode": mode }, tree: LOGS,
		steps: [
			astGrep("console.log($$$)"), astGrep("console.log($$$ARGS)", "src"), astGrep("foo($A, $B)", "src"), astGrep("foo($A, $A)", "src/**/*.ts"), astGrep("foo($A, $B)", "src/a.ts"), astGrep("foo($A, $B)", "src/a.ts;src/b.ts"), astGrep("foo($A, $B)", "src;py"), astGrep("foo($A, $B)", "many.ts"), astGrep("foo($A, $B)", "many.ts", { skip: 50 }), astGrep("foo($A, $B)", "many.ts", { skip: 100 }),
			astGrep("foo($A, $B)", "many.ts", { skip: 500 }), astGrep("foo($A, $B)", "many.ts;src", { skip: 40 }), astGrep("foo($A, $B)", "many.ts;src", { skip: 120 }), astGrep("foo($A, $B)", "crlf.ts"), astGrep("foo($A, $B)", "ignored"), astGrep("foo($A, $B)", "node_modules/**/*.js"), astGrep("foo($A, $B)", "notes.txt"), astGrep("foo($A, $B)", "notes.txt", { lang: "ts" }), astGrep("print($X)", "py"), astGrep("int foo($$$);", "h", { lang: "cpp" }),
			astGrep("foo($A, $B)", "src", { lang: "nope" }), astGrep("foo($A, $B)", "missing"), astGrep("foo($A, $B)", "missing;src"), astGrep("foo($A, $B)", "empty"), astGrep("foo(", "src"), astGrep("  ", "src"), astGrep("$$", "src"), astGrep("class $_ { $$$ }", "src"), astGrep("\"a\": $V", "data.json"), astGrep("foo($A, $B)", "wide.ts"), astGrep("foo($A, $B)", "src", { skip: -1 }), astGrep("foo($A, $B)", "src", { skip: 1.5 }),
			astGrep("function f() { $$$BODY }", "src/a.ts"), astGrep("foo($A, $B)", "[", {}), astGrep("import { $$$N } from $M", "src/*.ts"), astGrep("foo($A, $B)", "src/"), astGrep("foo($A, $B)", "@WS@/src/deep"), astGrep("foo($A, $B)", "../ws/src/b.ts"), astGrep("foo($A, $B)", '["src/a.ts","src/deep"]'), astGrep("foo($A, $B)", "local://x"), astGrep("foo($A, $B)", ".hid"),
		],
	});
	SCENARIOS.push({
		name: `structure edits ${mode}`, settings: { "edit.mode": mode }, tree: LOGS,
		steps: [
			astEdit([["foo($A, $B)", "bar($B, $A)"]], "src/a.ts"), resolve, resolve, read("src/a.ts"), astEdit([["foo($A, $B)", "bar($B, $A)"], ["console.log($$$)", ""]], "src"), resolve, read("src/b.ts"), astEdit([["foo($A, $B)", "bar($B)"]], "src", "py"), astEdit([["foo($A, $B)", "bar($B)"]], "many.ts", "py/d.py"), resolve, read("py/d.py"), astEdit([["nothing($A)", "x"]], "src"), astEdit([["foo($A, $B)", "x"]], "empty"), astEdit([["foo($A, $B)", "x"]], "missing"),
			astEdit([["foo($A, $B)", "x"]], "notes.txt"), astEdit([["", "x"]], "src"), astEdit([["a", "x"], ["a", "y"]], "src"), astEdit([["foo(", "x"]], "crlf.ts"), astEdit([["foo($A, $B)", "foo($A)"], ["foo(3, $B)", "z"]], "crlf.ts"), astEdit([["foo($A, $B)", "foo($A)"]], "crlf.ts"), write("crlf.ts", "foo(1, 2);\n"), resolve, astEdit([["foo($A, $B)", "foo($A)"]], "wide.ts"), write("wide.ts", "nothing();\n"), resolve,
			astEdit([["foo($A, $B)", "foo($A)"]], "https://example.com/a.ts"), astEdit([["foo($A, $B)", "foo($A)"]], "skill://x/a.ts"), astEdit([["foo($A, $A)", "same($A)"]], ".hid/h.ts", ".hid"), resolve, read(".hid/h.ts"),
		],
		show: ["src/a.ts", "src/b.ts", "src/broken.ts", "src/deep/c.js", "py/d.py", "many.ts", "crlf.ts", "wide.ts", ".hid/h.ts", "ignored/i.ts", "notes.txt"],
	});
}

const JSON_FILES: Record<string, Entry> = {
	"data.json": `{"items":[{"id":1,"name":"a:b"},{"id":2,"name":"é & \\"q\\""},{"id":3}],"big":12345678901234567890,"n":7,"e":[],"o":{}}\n`, "list.json": `[${Array.from({ length: 250 }, (_, i) => `{"i":${i}}`).join(",")}]`,
	"lines.jsonl": '{"a":1}\n{"a":"two"}\n{"a":null}\n', "mixed.jsonl": '1\n{"a":2}\n"x"\n', "config.json.bak": '{"ok":true}', "config": ' \n {"ok":true}', "bad.json": "not JSON", "cut.json": '{"a":1}\n{"a":', "notes.txt": "no json\n", "empty.json": "", "bom.json": "\ufeff{\"a\":1}",
	"sub/deep.json": '{"deep":[1,2,3]}', "what.json?q=.a": "a file of that name\n", "pic.json": { base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" }, "long.json": `{"t":"${"y".repeat(70000)}","rows":[${Array.from({ length: 4000 }, (_, i) => i).join(",")}]}`, "a.zip": await packed("zip", { "in.json": '{"z":[1,2]}', "dir/x.json": "{}", "bin.json": "\0\0" }),
};
SCENARIOS.push({
	name: "json filters", settings: { "edit.mode": "hashline" }, tree: JSON_FILES,
	steps: [
		"data.json?q=.items", "data.json?q=.items[0].name", "data.json?q=.items[].name&raw=true", "data.json?q=.items[1]&compact=1", "data.json?q=.big", "data.json?q=.e,.o,.n", "data.json?compact=TRUE", "data.json?raw=true", "data.json?q=", "data.json?query=.n", "data.json?q=.n%25 3", "data.json?q=.n % 3", "data.json?q=.n+1", "data.json?q=.n%2B1", "data.json?q=.items|length", "data.json?q=.gone", "data.json?q=.items | map(select(.id > 1)) | .[].id",
		"data.json?q=.items&limit=1", "data.json?q=.items&limit=1&offset=1", "data.json?q=.items&limit=5&offset=2", "data.json?q=.items&offset=9", "data.json?q=.items[]&limit=2", "data.json?q=.items[]&limit=2&offset=2", "data.json?q=.items[]&offset=8", "data.json?q=.items[]&limit=2&raw=true&compact=true", "data.json?q=.items[].name&limit=2&raw=1", "data.json?q=.n%25 3 %26 1&limit=1", "data.json?q=.items&limit=0", "data.json?q=.items&limit=x", "data.json?q=.items&limit=2.9&offset=-1", "data.json?q=.items&limit= 2x", "data.json?q=.items[]%2C.items[]&limit=2&q=.x&limit=5",
		"list.json", "list.json?limit=3", "list.json?limit=5000", "list.json?q=.[]&offset=100", "list.json?q=.[]&offset=240", "list.json?q=.[]&offset=250", "list.json?q=.[]&limit=250", "lines.jsonl?q=.a", "lines.jsonl?q=.a&limit=1&offset=1", "lines.jsonl?q=.a&limit=3", "lines.jsonl?q=[.a]&offset=0", "mixed.jsonl?q=.a", "mixed.jsonl?q=.a&limit=5", "mixed.jsonl?q=.a?",
		"config.json.bak?q=.ok", "config?q=.ok", "config?raw", "bad.json?q=.", "cut.json?q=.a", "cut.json?q=.a&limit=1", "notes.txt?q=.a", "notes.txt?what=1", "empty.json?q=.", "bom.json?q=.a", "deep.json?q=.deep", "deep.json?q=.deep:2", "deep.json?q=.deep:raw", "gone.json?q=.a", "what.json?q=.a", "data.json?q=.items[", "data.json?q=error(\"no\")", "data.json?q=error({a:1})", "data.json?q=.items.x", "data.json?q=$x", "data.json?q=1,error(\"late\")", "data.json?q=\"\\(1;2)\"",
		"data.json?q=.items:2-3", "data.json?q=.items:raw", "data.json?q=.items:raw:2-3", "data.json?q=.items:99", "data.json?q=.items[0:2]", "data.json?q=.items|.[0:1]:1", "long.json?q=.t", "long.json?q=.rows", "long.json?q=.rows[]", "long.json?q=.rows&limit=2&offset=3998", "long.json?q=.rows:3990-", "data.json?q=.n;lines.jsonl?q=.a", "data.json?q=.n; gone.json?q=.a", "data.json?q=def f(a;b): a; f(.n;2)", "sub?q=.", "local://data.json?q=.n",
		"a.zip:in.json?q=.z", "a.zip:in.json?q=.z[]:2", "a.zip:in.json?q=.z&limit=1", "a.zip:dir?q=.", "a.zip:bin.json?q=.", "a.zip:gone.json?q=.", "a.zip:in.json?what=1", "data.json?q=[limit(3;repeat(1))]", "data.json?q=repeat(1)&limit=3", "data.json?q=input", "data.json?q=input_filename|length>0", "data.json?q=.n|debug", "data.json?q=.items[]|tojson", "data.json?q=[.items[]|.id]|add/length", "data.json?q=1e1000,-0,1.10,100000000000000000000", "data.json?q=\"\\u0000\\ud83d\\ude00\"",
	].map(p => read(p)),
});

const program = (name: string): Entry => ({ base64: BINARIES[name]!.toString("base64") });
SCENARIOS.push({
	name: "executables", settings: { "edit.mode": "hashline", "disassembler.backend": "none" },
	tree: {
		"tool": program("elf"), "app": program("universal"), "lib.dylib": program("macho"), "x.exe": program("pe"), "sub/deep.bin": program("elf"), "tool:imports": "a file of that name\n", "saved.i64": "database", "Saved.IDB": "database", "saved.bndb": { sql: "create table t(a); insert into t values(1);" },
		"A.class": { base64: Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 65, 0, 0, 0, 0]).toString("base64") }, "mz.txt": "MZ is how this text starts\n", "short.bin": { base64: "f0VMRg==" }, "cut.bin": { base64: BINARIES.elf!.subarray(0, 200).toString("base64") }, "tool.txt": "text\n",
	},
	steps: [
		"tool", "tool:2-3", "tool:2-2", "tool:99", "tool:1,3", "tool:conflicts", "./tool:img", "./tool:main", "./tool:main:asm", "./tool:imports", "./tool:exports", "./tool:exports:2-3", "./tool:xrefs:main", "./tool:@x86_64", "@WS@/tool", "@WS@/tool:main", "./sub/deep.bin", "sub/deep.bin:main", "deep.bin", "deep.bin:main", "tool?q=x",
		"app", "./app:@x86_64", "./app:@arm64", "./app:@arm64:2-4", "./app:@arm64:main", "./app:@ppc", "./app:@", "./app:@:main", "./app:2:main", "lib.dylib", "lib.dylib:@arm64", "x.exe", "x.exe:main", "saved.i64", "Saved.IDB", "saved.bndb", "saved.bndb:t", "saved.i64:raw", "saved.i64:@arm64", "saved.i64:main",
		"A.class", "A.class:main", "mz.txt", "mz.txt:main", "short.bin", "short.bin:main", "cut.bin", "cut.bin:2", "tool.txt:main", "tool;tool.txt", "tool:", "./tool::", "./tool:main:", "./gone:main",
	].map(p => read(p)),
});
SCENARIOS.push({
	name: "searches in a new session", settings: {}, tree: { "a.txt": "x\n" },
	steps: [glob("local://*.md"), glob("local://"), glob("local://sub/*.md"), glob("local://gone.md"), grep("x", "local://"), grep("x", "local://gone.md"), write("local://n.md", "x\n"), glob("local://*.md"), grep("x", "local://")],
});

SCENARIOS.push({
	name: "profiles", settings: { "edit.mode": "hashline" }, tree: PROFILES,
	steps: ["run.cpuprofile", "run.cpuprofile:1-2", "run.cpuprofile:raw", "BOM.CPUPROFILE", "bad.cpuprofile", "none.cpuprofile", "app.sample.txt", "app.sample.txt:3", "bad.sample.txt"].map(p => read(p)),
});
// What needs no ffmpeg comes first, so that a machine without it can repeat that part.
SCENARIOS.push({
	name: "names of recordings", settings: {}, tree: { "a.mp4": "no video", "b:5.mp4": "x", "sound.wav": "", "dir.mp4": { dir: true } },
	steps: ["a.mp4:200-50", "a.mp4:5-x:transcript", "sound.wav:5:transcript", "a.mp4:raw", "a.mp4:nope", "a.mp4:-5", "a.mp4:conflicts", "missing.mp4:01:23", "missing.mp4", "missing.mp4:5", "dir.mp4", "a.mp4?q=what", "sound.wav:x", "gone.wav", "gone.wav?q=what"].map(p => read(p)),
});
SCENARIOS.push({
	name: "sound and moving pictures", settings: {}, tree: MEDIA,
	steps: ["clip.mp4", "clip.mp4:0:01", "clip.mp4:1.5", "clip.mp4:3", "clip.mp4:f3", "clip.mp4:500", "clip.mp4:99s", "deep.mp4:1s", "deep.mp4", "sub/deep.mp4:0", "tone.wav", "tone.wav:raw", "tone.wav:2-3", "deep.wav", "talk.webm", "tone.wav?q=what is said", "clip.mp4;tone.wav"].map(p => read(p)),
});

SCENARIOS.push({
	name: "files that Tern shows", settings: {}, tree: { "pic.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>\n', "m.gltf": "{}\n", "fake.png": "no picture\n", "sub/deep.svg": "<svg/>\n", "a.txt": "x\n" },
	steps: ["pic.svg", "pic.svg:1", "pic.svg:raw", "@WS@/pic.svg", "deep.svg", "m.gltf", "m.gltf:1-1", "fake.png", "a.txt", "pic.svg;a.txt"].map(p => read(p)),
});

const DOT = { base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" };
SCENARIOS.push({
	name: "questions about pictures", settings: { "images.noAutoResize": true }, vision: true,
	tree: { "a.png": DOT, "sub/deep.png": DOT, "screen.json.bak": DOT, "x.json": DOT, "d.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="7"><rect width="12" height="7" fill="red"/></svg>', "text.txt": "x\n", "fake.png": "no picture\n", "dir": { dir: true }, "q.png?q=x": "a file\n", "n.ipynb": '{"cells":[]}', "v.mp4": "no video" },
	steps: ["a.png?q=what is it", "a.png?q=what+is%3Fit%26", "a.png?q=", "a.png?x=1", "a.png?x=1&q=both", "a.png:raw?q=x", "a.png:img?q=x", "a.png:3?q=x", "deep.png?q=x", "screen.json.bak?q=x", "x.json?q=.a", "d.svg?q=x", "text.txt?q=x", "fake.png?q=x", "dir?q=x", "gone.png?q=x", "q.png?q=x", "n.ipynb?q=x", "v.mp4?q=x", "@WS@/a.png?q=absolute", "a.png?q=x;text.txt", "a.png?q=one, two?"].map(p => read(p)),
});
