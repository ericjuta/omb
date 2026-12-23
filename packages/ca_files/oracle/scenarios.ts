/** What the oracle asks upstream's read, write and edit. The Blood tests repeat it from the fixture. */

/** A file: its text, or how to make it. */
export type Entry = string | { lines: number; prefix?: string; eol?: string; pad?: number } | { base64: string } | { link: string } | { dir: true };
export type Step = { tool: "read" | "write" | "edit"; args: Record<string, unknown> };
export type Scenario = { name: string; settings?: Record<string, unknown>; tree: Record<string, Entry>; steps: Step[]; show?: string[] };

const read = (path: string, more: Record<string, unknown> = {}): Step => ({ tool: "read", args: { path, ...more } });
const write = (path: string, content: string): Step => ({ tool: "write", args: { path, content } });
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
		].map(p => read(p)),
	});
	SCENARIOS.push({
		name: `larger than memory allows ${mode}`, settings: { "edit.mode": mode },
		tree: { "huge.txt": { lines: 90000, pad: 60 }, "hugewide.txt": { lines: 9000, pad: 900 }, "hugeline.txt": { lines: 2, pad: 3000000 } },
		steps: ["huge.txt", "huge.txt:50000-50010", "huge.txt:-5", "huge.txt:raw:89999-", "huge.txt:200000", "huge.txt:1-3,80000-80002", "hugewide.txt:10-20", "hugewide.txt:-2", "hugeline.txt", "hugeline.txt:2", "hugeline.txt:raw"].map(p => read(p)),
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
