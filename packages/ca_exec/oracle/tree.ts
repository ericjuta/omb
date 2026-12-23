import * as fs from "node:fs";
import * as path from "node:path";

/** The tree that `paths.ts` records in. `path_tests.blood` makes the same one. */
export const FILES: [string, string][] = [
	["a.ts", "one\ntwo\n"], ["src/a.ts", "x\n"], ["src/b.ts", "x\n"], ["app/[id]/page.tsx", "x\n"], ["notes", "base\n"], ["log:raw", "x\n"], ["log", "x\n"],
	["a b.txt", "x\n"], ["dir/a b.txt", "x\n"], ["dir/x(1).txt", "x\n"], ["cafe\u0301.txt", "x\n"], ["it\u2019s.txt", "x\n"], ["d\u2019e\u0301cran.txt", "x\n"],
	["Shot 1.00.00\u202fAM.png", "x\n"], ["a;b", "x\n"], ["a;b:1-2", "x\n"], ["www.foo/x", "x\n"], ["deep/er/only.md", "x\n"], [".hidden/SKILL.md", "x\n"],
	[".gitignore", "ignored.txt\n"], [".git/config", "x\n"], ["build/ignored.txt", "x\n"], ["other/dir/x", "x\n"],
];
/** `@WS@` is the directory of the tree. */
export const LINKS: [string, string][] = [["link", "@WS@/other/dir"], ["dangling", "@WS@/nowhere"], ["dangling:1-2", "nowhere"], ["self", "self"], ["out", "/usr"]];
/** What some addresses lead to. */
export const URLS: Record<string, string> = {
	"local://ok": "file", "local://dir": "directory", "local://denied": "denied", "local://absent": "absent", "local://": "directory",
};

/** Makes the tree in `ws`. */
export function makeTree(ws: string): void {
	for (const [name, text] of FILES) {
		fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true });
		fs.writeFileSync(path.join(ws, name), text);
	}
	for (const [name, target] of LINKS) fs.symlinkSync(target.replace("@WS@", ws), path.join(ws, name));
}
