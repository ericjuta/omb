/** Records what upstream's `find` asks its judge, answers and refuses, with a judge that follows rules. See ../PARITY.md for how to run it. */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { type JudgmentRequest, tokenUsage } from "@oh-my-pi/pi-ai";
import { toolWireSchema } from "@oh-my-pi/pi-ai/utils/schema/wire";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { ChainJudge } from "@oh-my-pi/pi-coding-agent/judgment";
import { FindTool } from "@oh-my-pi/pi-coding-agent/tools/jfind";
import { keywordsFromQuery } from "@oh-my-pi/pi-coding-agent/tools/jfind/keywords";
import { mergeHeat, selectWindows, sketch, windows } from "@oh-my-pi/pi-coding-agent/tools/jfind/passages";
import { eligibleFile, renderTree } from "@oh-my-pi/pi-coding-agent/tools/jfind/tree";

type Wave = "tree" | "files" | "file";
/** The first rule whose wave and text fit gives the probability; `null` is an answer of no use, a text a failure of the request. */
type Rule = [wave: Wave | "*", contains: string, answer: number | null | string];
/** Text, or a line that is repeated: `{i}` in it counts from 0. */
type Part = string | [text: string, count: number];
/** With `count` there are so many of it, and `{n}` in path and text counts from 0. `to` makes a link. */
interface FileSpec { path: string; parts?: Part[]; count?: number; to?: string }
interface Scenario { name: string; files: FileSpec[]; args: Record<string, unknown>; rules?: Rule[]; settings?: Record<string, unknown>; cwd?: string; whole?: boolean }

const text = (parts: Part[], n: number) =>
	parts.map(p => (typeof p === "string" ? p : Array.from({ length: p[1] }, (_, i) => p[0].replaceAll("{i}", String(i))).join(""))).join("").replaceAll("{n}", String(n));
const file = (p: string, ...parts: Part[]): FileSpec => ({ path: p, parts });

/** What a rule looks at: the name in the tree, or path and text of a passage. */
function subject(request: JudgmentRequest, key: string): [Wave, string] {
	const state = request.state as Record<string, any>;
	if ("tree" in state) return ["tree", String(state.tree).split("\n").find(l => l.includes(` ${key} `)) ?? ""];
	if ("files" in state) return ["files", `${state.files[state.passages[key][0]]}\n${state.passages[key][1]}`];
	return ["file", `${state.file}\n${state.passages[key]}`];
}

const retry = [
	file("src/retry.ts", ["const noise{i} = {i};\n", 250], "function retryBudget() { return attempts * 2; } // retry\n", ["const more{i} = {i};\n", 349]),
	file("src/other.ts", "export const unrelated = 1;\n"),
];
const retryRules: Rule[] = [["tree", " retry.ts", 0.9], ["tree", "", 0.1], ["files", "retryBudget", 0.8], ["files", "", 0.2], ["file", "retryBudget", 0.95], ["file", "", 0.3]];
const retryArgs = { query: "how is the retry budget computed?", grep_keywords: ["attempts"] };
const filler = (count: number): FileSpec => ({ path: "filler{n}.ts", count, parts: ["export const filler{n} = {n};\n"] });
const token = file("a.ts", "export function parseToken() { return 1; }\n");
const parsing = { query: "token parsing", grep_keywords: [] };
const refresh = { query: "token refresh", grep_keywords: ["refreshToken"] };
const authority = { query: "who is in charge of the quarterly rollout?", grep_keywords: [], path: "authority.md" };
const authorityRules: Rule[] = [["file", "Production Planning team", 0.9], ["*", "", 0.1]];
const wide = "x".repeat(4090);

const scenarios: Scenario[] = [
	{ name: "one passage of many files", files: [...retry, { ...filler(70), path: "pkg/filler{n}.ts" }], args: retryArgs, rules: retryRules },
	{ name: "whole requests", files: retry.slice(1).concat(file("lib/retry.ts", "// budget\nfunction retryBudget() {\n\treturn attempts * 2;\n}\n")), args: retryArgs, rules: retryRules, whole: true },
	{ name: "the sketches fail", files: [token], args: parsing, rules: [["files", "", "sketch backend down"], ["*", "", 0.7]] },
	{ name: "names without a useful answer", files: [token], args: parsing, rules: [["tree", "", null], ["files", "", "sketch backend down"], ["*", "", 0.7]] },
	{ name: "sketches and passages without a useful answer", files: [token, file("b.ts", "const token = 2;\n")], args: parsing, rules: [["files", "a.ts", null], ["file", "b.ts", null], ["*", "", 0.7]] },
	{ name: "probabilities out of range", files: [token, file("b.ts", "const token = 2;\n")], args: parsing, rules: [["file", "a.ts", 1.5], ["file", "b.ts", 1], ["*", "", 0.7]] },
	{ name: "every request fails", files: [file("auth.ts", "\t  return\trefreshToken(); \t\n")], args: refresh, rules: [["*", "", "402 billing account rejected"]] },
	{ name: "every request fails, many lines", files: [file("dense.ts", ["export const refreshToken{i} = {i};\n", 50]), file("sparse.ts", "export function refreshToken() { return 1; }\n")], args: refresh, rules: [["*", "", "402 billing account rejected"]] },
	{ name: "some passages fail", files: [file("a.ts", "const token = 1;\n"), file("b.ts", "const token = 2;\n")], args: parsing, rules: [["file", "a.ts", "verifier down"], ["*", "", 0.7]] },
	{ name: "all passages fail", files: [file("a.ts", "const token = 1;\n")], args: parsing, rules: [["file", "", "verifier down"], ["*", "", 0.7]] },
	{ name: "nothing matches", files: [file("a.ts", "export const unrelated = 1;\n")], args: parsing, rules: [["*", "", 0.05]] },
	{ name: "names match and nothing else", files: [filler(30)], args: parsing, rules: [["tree", "", 0.8], ["*", "", 0.05]] },
	{ name: "a named file, deep inside", files: [file("authority.md", [`section {i}: ${wide}\n`, 29], "The Production Planning team signs off on the release.")], args: authority, rules: authorityRules },
	{ name: "a named file with too many passages", files: [file("authority.md", [`section {i}: ${wide}\n`, 60])], args: authority, rules: authorityRules },
	{ name: "a named file with a long line", files: [file("authority.md", `short\n${"y".repeat(9000)}\n`)], args: authority, rules: authorityRules },
	{ name: "a named file that is too large", files: [file("authority.md", ["line of text\n", 30000])], args: authority, rules: authorityRules },
	{ name: "a named hidden file", files: [file(".github/ci.yml", "name: token\n")], args: { ...parsing, path: ".github/ci.yml" }, rules: [["*", "", 0.9]] },
	{ name: "a named empty file", files: [file("empty.ts", "")], args: { ...parsing, path: "empty.ts" }, rules: [["*", "", 0.9]] },
	{ name: "the usual threshold", files: [file("src/parse.ts", 'export function parseToken(text: string) { return text.split("."); }\n'), file("src/use.ts", 'import { parseToken } from "./parse";\nexport const parts = parseToken("a.b");\n')], args: { query: "where is the token parser defined?", grep_keywords: ["parseToken"] }, rules: [["file", "export function parseToken", 0.9], ["file", "", 0.3], ["*", "", 0.9]] },
	{ name: "a higher threshold", files: [file("src/parse.ts", 'export function parseToken(text: string) { return text.split("."); }\n'), file("src/use.ts", 'import { parseToken } from "./parse";\nexport const parts = parseToken("a.b");\n')], args: { query: "where is the token parser defined?", grep_keywords: ["parseToken"] }, rules: [["file", "export function parseToken", 0.9], ["file", "", 0.3], ["*", "", 0.9]], settings: { "find.hitThreshold": 0.5 } },
	{ name: "what is never listed", files: [
		file(".gitignore", "ignored/\n*.log\n!keep.log\n"), file("ignored/a.ts", "token\n"), file("x.log", "token\n"), file("keep.log", "token\n"), file("node_modules/m/i.js", "token\n"), file("dist/o.js", "token\n"), file("src/build/o.js", "token\n"),
		file(".hidden/a.ts", "token\n"), file("src/.b.ts", "token\n"), file("server.PEM", "token\n"), file("credentials", "token\n"), file("a.png", "token\n"), file("a.min.js", "token\n"), file("Cargo.lock", "token\n"), file("empty.ts", ""), file("Token.TS", "token\n"), file("src/ok.ts", "token\n"), file("min.js", "token\n"), file("src/.gitignore", "no.ts\n"), file("src/no.ts", "token\n"), file("Makefile", "token:\n"),
	], args: parsing, rules: [["*", "", 0.9]], whole: true },
	{ name: "no file at all", files: [file("node_modules/a.js", "token\n")], args: parsing },
	{ name: "no file in a folder", files: [file("a.ts", "token\n"), file("sub/x.png", "token\n")], args: { ...parsing, path: "sub" } },
	{ name: "a folder", files: [file("a.ts", "token\n"), file("sub/deep/x.ts", "token\n"), file("sub/y.ts", "token two\n")], args: { ...parsing, path: "sub/" }, rules: [["file", "y.ts", 0.8], ["*", "", 0.9]], whole: true },
	{ name: "a folder beside the working directory", files: [file("a.ts", "token\n"), file("other/x.ts", "token\n")], cwd: "work", args: { ...parsing, path: "../other" }, rules: [["*", "", 0.9]] },
	{ name: "an absolute path", files: [file("sub/x.ts", "token\n")], args: { ...parsing, path: "{root}/sub" }, rules: [["*", "", 0.9]] },
	{ name: "the working directory by name", files: [file("x.ts", "token\n")], args: { ...parsing, path: "." }, rules: [["*", "", 0.9]] },
	{ name: "a folder with blanks and a semicolon", files: [file("a b;c/x y.ts", "token\n")], args: { ...parsing, path: "a b;c" }, rules: [["*", "", 0.9]] },
	{ name: "a path that is not there", files: [token], args: { ...parsing, path: "nope" } },
	{ name: "a list of paths", files: [token], args: { ...parsing, path: "src;test" } },
	{ name: "an address of the web", files: [token], args: { ...parsing, path: "https://github.com/a/b" } },
	{ name: "a range of lines", files: [token], args: { ...parsing, path: "local://a.md:1-10" } },
	{ name: "a blank query", files: [token], args: { query: "  ", grep_keywords: [] } },
	{ name: "a query without words", files: [filler(180)], args: { query: "what does it do?", grep_keywords: [] }, rules: [["tree", "filler27.ts", 0.9], ["tree", "", 0.4], ["file", "filler27.ts", 0.9], ["*", "", 0.5]] },
	{ name: "quoted phrases and words twice", files: [file("a.ts", "// the Rate Limit\nrate limit rate\n"), file("limits.ts", "limits\n"), file("c.ts", "rate\nlimit\n")], args: { query: "\"Rate Limit\" of 'spawned' workers' limits", grep_keywords: ["LIMIT", " limit ", "", "spawn"] }, rules: [["*", "", 0.6]], whole: true },
	{ name: "characters of all kinds", files: [file("größe/Übung.ts", "// ΣΊΣΥΦΟΣ rollt\r\nconst größe = \"𝒜\";\r\n\r\nfin"), file("größe/b.ts", `${"λ".repeat(300)} größe\n`), file("z\u{1F600}.md", "größe\n")], args: { query: "Größe des Sisyphos", grep_keywords: ["Σίσυφος"] }, rules: [["*", "", 0.7]], whole: true },
	{ name: "many ranges", files: [file("big.ts", [`// {i} ${"pad ".repeat(1000)}\nfunction token{i}() {}\n`, 20])], args: parsing, rules: [["file", "token1()", 0.4], ["file", "token5()", 0.7], ["file", "token7()", 0.65], ["file", "token10()", 0.9], ["file", "token14()", 0.7], ["file", "token19()", 0.21], ["file", "", 0.1], ["*", "", 0.9]] },
	{ name: "a file with more passages than are read", files: [file("long.ts", [`// {i} ${"pad ".repeat(1500)}\n`, 40], "const token = 1;\n")], args: parsing, rules: [["file", "token", 0.9], ["file", "", 0.1], ["*", "", 0.9]] },
	{ name: "a file with more than is read of it", files: [file("huge.ts", "const token = 1;\n", ["// {i} filling line of a large file\n", 120000])], args: parsing, rules: [["file", "token", 0.9], ["file", "", 0.1], ["files", "token", 0.9], ["files", "", 0.1], ["*", "", 0.9]] },
	{ name: "a long line in a folder", files: [file("long.ts", `const token = "${"y".repeat(9000)}";\nconst after = 1;\n`)], args: parsing, rules: [["*", "", 0.9]], whole: true },
	{ name: "bytes that are no text", files: [file("a.txt", "token\0\n"), file("b.txt", ["token line of text\n", 600], "\0\n"), file("blank.txt", " \n\t\n")], args: parsing, rules: [["*", "", 0.9]] },
	{ name: "equal scores", files: [file("b.ts", "token\n"), file("a.ts", "token\n"), file("sub/a.ts", "token\n"), file("A.ts", "token\n")], args: parsing, rules: [["*", "", 0.5]] },
	{ name: "more passages than are judged in full", files: [{ path: "f{n}.ts", count: 20, parts: [[`token {n} ${"pad ".repeat(1900)}\n`, 3]] }], args: parsing, rules: [["files", "f3.ts", 0.95], ["files", "f7.ts", "lost"], ["files", "", 0.6], ["file", "f3.ts", 0.8], ["file", "", 0.3], ["*", "", 0.5]] },
	{ name: "a word many times in one line", files: [file("a.ts", `${"token ".repeat(50)}\n`), file("b.ts", ["token\n", 3])], args: parsing, rules: [["*", "", 0.9]], whole: true },
	{ name: "links", files: [file("real/a.ts", "token\n"), { path: "link.ts", to: "real/a.ts" }, { path: "folder", to: "real" }, { path: "gone.ts", to: "nowhere" }, file("empty.ts", ""), { path: "blank.ts", to: "empty.ts" }, { path: ".hidden.ts", to: "real/a.ts" }, { path: "private.pem", to: "real/a.ts" }, { path: "image.png", to: "real/a.ts" }], args: parsing, rules: [["*", "", 0.9]] },
	{ name: "a link as the path", files: [file("real/a.ts", "token\n"), { path: "folder", to: "real" }], args: { ...parsing, path: "folder" }, rules: [["*", "", 0.9]] },
];

const out: string[] = [];
const record = (v: unknown) => out.push(JSON.stringify(v));
const scratch = process.env.ORACLE_SCRATCH!;
let at = 0;
for (const s of scenarios) {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(scratch, "find-")));
	for (const f of s.files)
		for (let n = 0; n < (f.count ?? 1); n++) {
			const place = path.join(root, f.path.replaceAll("{n}", String(n)));
			fs.mkdirSync(path.dirname(place), { recursive: true });
			if (f.to) fs.symlinkSync(f.to, place);
			else fs.writeFileSync(place, text(f.parts!, n));
		}
	const cwd = path.join(root, s.cwd ?? "");
	fs.mkdirSync(cwd, { recursive: true });
	const requests: JudgmentRequest[] = [];
	ChainJudge.prototype.judge = async function (request: JudgmentRequest) {
		requests.push(request);
		await Promise.resolve();
		const answers: Record<string, unknown> = {};
		for (const key in request.questions as object) {
			const [wave, about] = subject(request, key);
			const answer = (s.rules ?? []).find(r => (r[0] === "*" || r[0] === wave) && about.includes(r[1]))?.[2];
			if (typeof answer === "string") throw new Error(answer);
			answers[key] = { type: "noul", noul: answer ?? Number.NaN };
		}
		return { api: "typesafe", provider: "fake", model: "fake", answers, usage: tokenUsage(100, 3, 0.001) } as never;
	} as never;
	const tool = new FindTool({ cwd, hasUI: false, getSessionFile: () => null, getSessionSpawns: () => "*", settings: Settings.isolated({ "find.enabled": "on", ...s.settings }), modelRegistry: {} } as never);
	const local = (v: unknown) => JSON.parse(JSON.stringify(v ?? null).replaceAll(root, "{root}"));
	const args = JSON.parse(JSON.stringify(s.args).replaceAll("{root}", root));
	let said: unknown;
	const told: string[] = [];
	try {
		const r = await tool.execute("x", args, undefined, u => told.push((u.content[0] as { text: string }).text));
		const details = local(r.details);
		details.elapsedMs = details.stats.apiMs = 0;
		said = { text: local((r.content[0] as { text: string }).text.replace(/ · [^·]* wall \/ .* api$/m, "")), details, isError: r.isError ?? false, useless: r.useless ?? false };
	} catch (e) {
		said = { error: (e as Error).name, message: local((e as Error).message) };
	}
	const asked = local(requests.map(r => {
		const state = r.state as Record<string, any>;
		if (s.whole) return { state: { ...state, ...(state.project ? { project: "{project}" } : {}) }, questions: r.questions };
		return "tree" in state ? { wave: "tree", keys: Object.keys(r.questions as object).length, tree: state.tree } : "files" in state ? { wave: "files", keys: Object.keys(r.questions as object).length, files: state.files } : { wave: "file", keys: Object.keys(r.questions as object).length, file: state.file };
	}));
	record({ kind: "call", ...s, asked, told, said });
	fs.rmSync(root, { recursive: true, force: true });
	at++;
}

for (const query of [
	"", "a", "where is the \"rate limit\" for spawned workers after 3 retries?", "it's an 'unclosed quote", "\"ab\" 'abc' \"\"", "don't can't won't", "classes boxes buses pass passing passed sing", "HTTP2 x86_64 snake_case_name kebab-case",
	"Größenänderungen Übungen ändern", "日本語 の テスト 検索", "one two three four 1234 12ab", "\"multi word\" then 'Second Phrase' rest", "𝒜𝒷𝒸𝒹 tests", "İstanbul İ", "édités E\u0301dite\u0301s", "\"  \" x",
]) record({ kind: "keywords", query, words: keywordsFromQuery(query) });

const names = [".env", "deploy/.env.production", ".env.example", ".env.Sample", "certs/server.PEM", "a.key", "x.Tfstate.backup", "node_modules/x/index.js", "a/node_modules", ".github/ci.yml", "src/a.ts", "vendor/a.go", "Vendor/a.go", "build", "build.rs", "a.min.js", "min.js", ".DS_Store", "x.SO", "so", "a.snap", "id_rsa", "id_rsa.pub", "ID_RSA", "go.sum", "src/credentials.json", "credentials.ts", "x.map", "a.lock", "Cargo.toml", ".gitignore", "a..ts", "out/x", "outer/x", "x.ipynb"];
for (const name of names) record({ kind: "eligible", name, plain: eligibleFile(name, 1, false), hidden: eligibleFile(name, 1, true), empty: eligibleFile(name, 0, true) });

const lists: [string, number][][] = [
	[["src/a/b/one.rs", 2048], ["README.md", 12], ["src/two.rs", 3 * 1024 * 1024]], [["a/b/c/d.ts", 1023]], [["a.ts", 1024], ["a/a.ts", 1075], ["a/b.ts", 1048575]],
	[["z/y/x/1.ts", 1], ["z/y/2.ts", 5e9], ["z/w/3.ts", 2e12], ["z/w/v/4.ts", 3e15]], [["B.ts", 1], ["a.ts", 2], ["C/a.ts", 3], ["c/a.ts", 4], ["ä.ts", 5]], [],
];
for (const list of lists) record({ kind: "tree", list, tree: renderTree(list.map(([rel, size]) => ({ rel, size, path: `/r/${rel}` })), i => `e${String(i).padStart(3, "0")}`) });

const sources: [string, number, string[], number[]][] = [
	[Array.from({ length: 12 }, (_, i) => `line${i} needle`).join("\n"), 64, ["needle"], [1]], ["a\r\nb\n\nneedle Needle\n", 20, ["needle", "b"], [2, 0.5]], [`${"λ".repeat(40)}\nx\n`, 30, ["λ"], [1]], ["", 10, [], []], ["\n\n\n", 8, ["x"], [1]],
	[Array.from({ length: 60 }, (_, i) => (i % 7 ? `filler ${i} (call)` : `the token ${i} and retry()`)).join("\n"), 120, ["token", "retry"], [3, 1.5]],
];
for (const [source, bytes, words, weights] of sources) {
	const all = windows(source, bytes, words, weights);
	const show = (p: { start: number; end: number; text: string; score: number }) => ({ start: p.start, end: p.end, text: p.text, score: p.score });
	record({ kind: "windows", source, bytes, words, weights, all: all.map(show), some: [1, 2, 4].map(n => selectWindows(all, n).map(p => p.start)), sketches: all.map(p => [30, 60, 200].map(n => sketch(p, words, weights, n))) });
}
const heats = [
	[[10, 20, 0.6, "a"], [21, 30, 0.9, "b"], [40, 50, 0.1, "cold"], [60, 70, 0.5, "c"]], [[5, 9, 0.3, "x"], [1, 4, 0.2, "y"], [11, 12, 0.3, "z"]], [[1, 5, 0, "zero"], [6, 5, 0.9, "backwards"]], [[1, 10, 0.5, "a"], [2, 3, 0.4, "b"], [12, 13, 0.5, "c"]],
] as [number, number, number, string][][];
for (const heat of heats) for (const threshold of [0, 0.2, 0.5]) record({ kind: "heat", heat, threshold, merged: mergeHeat(heat.map(([start, end, p, snippet]) => ({ start, end, p, snippet })), threshold) });

const tool = new FindTool({ cwd: scratch, settings: Settings.isolated({}) } as never);
record({ kind: "tool", name: tool.name, label: tool.label, description: tool.description, summary: tool.summary, strict: tool.strict, loadMode: tool.loadMode, parameters: toolWireSchema(tool as never) });
fs.writeFileSync(process.argv[2]!, `${out.join("\n")}\n`);
console.log(`${at} calls, ${out.length} lines`);
process.exit(0);
