/** Records what upstream makes of paths. The Blood tests repeat the calls in a tree of the same shape. */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { InternalUrlRouter } from "@oh-my-pi/pi-coding-agent/internal-urls";
import { type InternalUrlFilesystem, joinUrlPath, UrlFsError } from "@oh-my-pi/pi-coding-agent/internal-urls/url-filesystem";
import * as p from "@oh-my-pi/pi-coding-agent/tools/path-utils";
import { splitTopLevelDelimitedPath, toPathList } from "@oh-my-pi/pi-coding-agent/utils/render-utils";
import { Dice } from "../../ca_contract_data/oracle/calls";
import { makeTree, URLS } from "./tree";

const out = process.argv[2]!;
const cwd = path.join(process.env.HOME!, "ws");
makeTree(cwd);

/** Files of the host, and a few addresses with fixed answers. */
const filesystem = {
	async stat(input: string) {
		if (!input.includes("://")) {
			try {
				const s = await fs.promises.stat(input);
				return { type: s.isDirectory() ? "directory" : s.isFile() ? "file" : "other", size: s.size, mtimeMs: 0 };
			} catch (error) {
				throw new UrlFsError((error as NodeJS.ErrnoException).code!, (error as Error).message);
			}
		}
		const type = URLS[input];
		if (type === undefined) throw new UrlFsError("ENOENT", `Not found: ${input}`);
		if (type === "denied") throw new UrlFsError("EACCES", `Refused: ${input}`);
		return type === "absent" ? { type: "file", size: 4, mtimeMs: 0, absent: true } : { type, size: 0, mtimeMs: 0 };
	},
} as unknown as InternalUrlFilesystem;

const lines: string[] = [];
const router = InternalUrlRouter.instance();
const specs = [...router.specs()].map(([scheme, s]) => ({
	scheme, backing: s.backing, selectors: s.selectors, portAuthority: s.portAuthority === true, pathAuthority: s.pathAuthority === true,
	immutable: s.immutable, readTier: s.readTier ?? "read", singleSlashAlias: s.singleSlashAlias === true, via: s.write?.via ?? null,
}));
lines.push(`specs\t[]\t${JSON.stringify(specs)}`);

async function call<A extends unknown[]>(name: string, f: (...args: A) => unknown, ...args: A): Promise<void> {
	let result: unknown;
	try {
		result = await f(...args);
	} catch (error) {
		result = { error: `${(error as Error).name}: ${(error as Error).message}` };
	}
	if (result instanceof Set) result = [...result];
	lines.push(`${name}\t${JSON.stringify(args)}\t${JSON.stringify(result, (_, v) => (v instanceof Set ? [...v] : v)) ?? "null"}`);
}

const scope = (paths: string[], options: object) =>
	p.resolveToolSearchScope({ rawPaths: paths, cwd, internalUrlAction: "search", filesystem, multipathStatHint: " (hint)", ...options });

async function one(text: string): Promise<void> {
	await call("expandPath", p.expandPath, text);
	await call("normalizeUrl", t => router.normalize(t), text);
	await call("splitUrl", t => router.split(t), text);
	await call("resolveToCwd", t => p.resolveToCwd(t, cwd), text);
	await call("format", t => p.formatPathRelativeToCwd(t, cwd), text);
	await call("parseSearchPath", p.parseSearchPath, text);
	await call("parseFindPattern", p.parseFindPattern, text);
	await call("splitLiteral", t => p.splitPathAndSelPreferringLiteral(t, cwd), text);
	await call("resolveReadPath", t => p.resolveReadPath(t, cwd), text);
	await call("splitDelimited", t => p.splitDelimitedPathEntry(t, cwd), text);
	await call("scope", t => scope([t], {}), text);
}
async function rest(text: string): Promise<void> {
	await call("isUrl", p.isInternalUrlPath, text);
	await call("isGlob", t => router.isGlob(t), text);
	await call("readTier", t => router.readTier(t), text);
	await call("fileWritable", t => router.fileWritable(t), text);
	await call("peelWrite", t => router.peelWriteSelector(t, "write"), text);
	await call("shellDirectory", t => p.resolveShellDirectory(t, cwd), text);
	await call("formatSlash", t => p.formatPathRelativeToCwd(t, cwd, { trailingSlash: true }), text);
	await call("confine", t => p.confineToWorkspace(t, cwd), text);
	await call("probe", t => p.probeLiteralPathExists(t, cwd), text);
	await call("splitMixed", t => p.splitDelimitedPathEntry(t, cwd, { splitter: p.parseFindPattern, exclusionParts: true, mixedLocalPaths: filesystem }), text);
	await call("splitUrls", t => p.splitMixedUrlPathList(t, cwd, s => /^https?:/.test(s) || p.isInternalUrlPath(s)), text);
	await call("tail", p.parseTailCount, text);
	await call("pathList", toPathList, text);
	for (const mode of ["comma", "semicolon", "whitespace", "mixed"] as const) await call(`split.${mode}`, t => splitTopLevelDelimitedPath(t, mode), text);
	await call("tier", t => p.searchPathTier({ path: t }), text);
	await call("noRoot", t => p.assertNotFilesystemRoot([t]), text);
}

const PATHS = `
a.ts|./a.ts|../x|/|//|///|/.|/usr/..|/usr/../**/*.ts|~|~/x|~name/x|@a.ts|@/abs|@~|@~/x|@src/a.ts|@local://n.md|:/abs/x|:../rel|:./a.ts|:~/x|:raw|:name.txt|:C:\\repo\\f|:.\\src|:..\\s|:\\\\server\\share
file:///etc/x|FILE:///a%20b|file://localhost/x|file://host/x|file:///a%2Fb|file:///a%zz|file:///a%ff|file:///a/../b/./c|file:///a/%2e%2e/b|file://C:/x|file:///C|/x|file:///x?q#f|file://|file:///|file:///a\\b| file:///x
local:/x|local://x|/home/me/local://x.md|C:\\r\\local://x|https://h/local://x|dir/local:/x|LOCAL:/X|local:///x|local://|/a/local://|/a/b/ssh://h/x|skill://a:b/SKILL.md|skill:/a
ssh://host:22|ssh://host/x:5-10|ssh://[::1]/a*|ssh://h/a[1].md:3|issue://?search=fix*|memory://root/?.md|local://*.md|local://a/%2A%5B/x*.md|local://%zz*|local://%ff/*|local://%41%zz*x|local://a#b*|mcp://x:1-3|proc://1/kill:raw|local://f:raw|local://f:1-20|local://f:conflicts|agent://x:-10|cfg://a.b|unknown://x|urn:x:y
notes:1-2|notes|notes:raw|log:raw|log|missing:1-2|dangling:1-2|dangling|a b.txt|dir/a\\ b.txt|a\\ b.txt|dir/x\\(1\\).txt|dir/x(1).txt|cafe\u0301.txt|caf\u00e9.txt|it's.txt|d'\u00e9cran.txt|Shot 1.00.00 AM.png|Shot 1.00.00 PM.png|a\u00a0b.txt|a\u202fb.txt
app/[id]/page.tsx|app/[id]/*.tsx|app/[x]/page.tsx|src/*.ts|src/**/*.ts|*.ts|**/*.json|src/|src/*/|*/|src\\**\\*.ts|C:\\w\\*.ts|{a,b}.ts|src/{a,b}.ts;a.ts
a.ts;src/a.ts|a.ts; src/a.ts|a.ts, src/a.ts|a.ts src/a.ts|a.ts src/none.ts|none.ts, a.ts|none.ts none2.ts|a.ts,|a.ts;|;a.ts|a.ts;;src/a.ts|a.ts\\,src/a.ts|a.ts\\;src/a.ts|src/{a,b}.ts, a.ts|*.ts *.md|src/*deep research*.md|"a.ts"|"a.ts; src/a.ts"|"a.ts" "src/a.ts"|a;b|a;b:1-2|a;b:2,:5|notes:1-2,:-1|a.ts:1-2 src/a.ts|a.ts/x src/a.ts|a.ts/x|noread/x|noread/x a.ts
local://ok;local://dir|local://ok;a.ts|local://no;a.ts|local://no;*.ts|local://denied;a.ts|local://absent;a.ts|local://dir/*;a.ts|local://ok/*;a.ts|local://report;|local://x;!*.ts|local://x;!*.ts;a.ts|https://x/a;a.ts|https://x/a;v=1|https://x;local://ok|omp://;a.ts:1-3|local://a;b
www.foo|www.foo/x|www.none|http://x/y|https:/h/x|ftp://h/x|ws://h|link|link/x|link/../a.ts|out/x|out|self|self/x|src/new/deep/x|src/../a.ts|src/../../x|.|..|...|..x|./..x|""|" "| a.ts |-60|-0|-1-2|-|-99999999999999999999|["a.ts","b.ts"]|["a",1]|[]|[a|["ssh:\\/\\/h"]
`.split(/[\n|]/).filter((_, i, a) => i > 0 && i < a.length - 1);
PATHS.push("", "file:///C|/x", "x".repeat(300), `${"y".repeat(200)}.ts; ${"z".repeat(200)}.ts`, "a\nb", "a.ts\u3000src/a.ts", "a.ts\u0085b", "\ufeffa.ts");

for (const text of PATHS) {
	await one(text);
	await rest(text);
}

const dice = new Dice(11);
const PIECES = [
	"a.ts", "src/", "src/a.ts", "a", "b", "/", "../", "./", "~", "@", ":", ";", ",", " ", "*", "**/", "?", "[id]", "{a,b}", "{", "}", "\\", "\\ ", "\"", "'",
	"local://", "local:/", "ssh://h/", "ssh://h", "skill://", "https://x/", "file://", "file:///", "%41", "%2A", "%zz", "%2e%2e", "#", "?q=1", ":1-2", ":raw", ":5", ",:7",
	"-3", "notes", "log", "dir/", "\u00a0", "\u00e9", "e\u0301", "\u{1f600}", "ok", "C:", "!", "link/", "out/", "app/",
];
for (let i = 0; i < 900; i++) {
	const text = dice.text(PIECES, 7);
	await one(text);
	if (i % 3 === 0) await rest(text);
}

const LISTS = [
	["a.ts", "src/a.ts"], [".", "src/a.ts"], ["src", "src/a.ts"], [".", "out"], ["src/*.ts", "a.ts"], ["src/*.ts", "app"], ["a.ts", "none"], ["none", "none2"], ["a.ts", "a.ts"],
	["local://ok", "a.ts"], ["local://dir", "local://dir/*.md"], ["local://no", "a.ts"], ["local://denied", "a.ts"], ["ssh://h/x"], ["https://x"], ["", "a"], ["src/../src", "src/a.ts"],
	["app/[id]/page.tsx", "src/*.ts"], ["/.", "a.ts"], ["/usr/..", "src"], [".git/config", "."], ["www.foo", "a.ts"], ["src/", "app/"], ["*.ts", "*.md"], ["src", "app", "a.ts"],
];
for (const list of LISTS) {
	for (const options of [{}, { fanOutFileTargets: true, surfaceExactFilePaths: true }, { fileWritableOnly: true, internalUrlAction: "rewrite" }]) {
		await call("scopes", scope, list, options);
	}
	for (const [suffix, fan] of [[null, false], ["*.ts", false], ["/x/*", true]] as const) {
		await call("explicit", (l, s, f) => p.resolveExplicitSearchPaths(l, cwd, filesystem, s ?? undefined, f), list, suffix, fan);
	}
	await call("explicitFind", l => p.resolveExplicitFindPatterns(l, cwd), list);
	await call("partition", l => p.partitionExistingPaths(l, cwd, p.parseSearchPath, filesystem), list);
	await call("expand", l => p.expandDelimitedPathEntries(l, cwd), list);
}
for (const base of ["local://", "local://a", "local://a/", "/x", "/x/", "ssh://h"]) {
	for (const rel of ["", "b", "b/c d", "a%b#c?", "/abs", "local://z", "\u00e9/[x]", "..", "a\\b"]) {
		await call("resultPath", p.resolveSearchResultPath, base, rel);
		await call("joinUrl", joinUrlPath, base, rel);
		await call("relativeResult", p.relativeSearchResultPath, base, rel.startsWith("local") ? rel : `/x/${rel}`);
	}
}
for (const a of [null, "", "a/", "a", "a//"]) for (const b of [null, "", "/b", "b", "//b"]) {
	await call("combine", (x, y) => p.combineSearchGlobs(x ?? undefined, y ?? undefined), a, b);
}
for (const text of ["a.ts", "link/x", "link", "dangling", "dangling/x", "src/none/deep", "noread/x/y", "self", "out/new", "a.ts/x"]) {
	for (const follow of [true, false]) await call("syscall", (t, f) => p.resolveSyscallTarget(path.join(cwd, t), f), text, follow);
}
for (const text of ["page.tsx", "[id]/page.tsx", "a.ts", "src/a.ts", "./only.md", "nope", "", "/", "deep\\only.md", "ignored.txt", "only.md/", "SKILL.md"]) {
	await call("suffix", t => p.findUniqueWorkspaceSuffix(t, cwd), text);
}
for (const [mode, kind] of [[0o100644, 0], [0o040755, 0], [0o020666, 0], [0o060600, 0], [0o010644, 0], [0o140755, 0]] as const) {
	const type = mode & 0o170000;
	const stat = {
		isFile: () => type === 0o100000, isDirectory: () => type === 0o040000, isCharacterDevice: () => type === 0o020000,
		isBlockDevice: () => type === 0o060000, isFIFO: () => type === 0o010000, isSocket: () => type === 0o140000,
	} as unknown as fs.Stats;
	await call("special", () => p.specialFileKind(stat), mode + kind);
}

const text = lines.join("\n").replaceAll(cwd, "@WS@").replaceAll(process.env.HOME!, "/home/user").replaceAll(path.dirname(process.env.HOME!), "@ROOT@").replaceAll(path.dirname(process.env.HOME!).slice(1), "@REL@");
await Bun.write(path.join(out, "paths.txt"), `${text}\n`);
console.log(`paths.txt: ${lines.length} calls`);
process.exit(0);
