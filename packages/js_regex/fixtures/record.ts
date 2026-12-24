// Records what Bun's RegExp does into the files the tests read. Run it again after a Bun upgrade:
//   scripts/offline bun packages/js_regex/fixtures/record.ts <oh-my-pi checkout> <scratch folder>
// `random.txt` and `upstream.txt` run upstream's own test file with its comparisons replaced by
// recorders; nothing but its regex sources is loaded.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const [checkout, scratch] = process.argv.slice(2);
if (!checkout || !scratch) throw new Error("usage: record.ts <oh-my-pi checkout> <scratch folder>");
const here = import.meta.dir;
const utils = join(checkout, "packages/utils");
mkdirSync(join(scratch, "src"), { recursive: true });
cpSync(join(utils, "src/regex"), join(scratch, "src/regex"), { recursive: true });
writeFileSync(join(scratch, "src/logger.ts"), "export const debug = () => {};\n");
const { LinearRegExp } = await import(join(scratch, "src/regex/linear-regexp.ts"));

const esc = (text: string) => JSON.stringify(text).slice(1, -1);
const save = (name: string, lines: string[]) => writeFileSync(join(here, name), `${lines.join("\n")}\n`);

/** Byte offset of every UTF-16 position; the middle of a pair is two bytes in. */
function offsets(text: string): number[] {
	const out = [0];
	let at = 0;
	for (let i = 0; i < text.length; i++) {
		const unit = text.charCodeAt(i);
		const next = text.charCodeAt(i + 1);
		if (unit >= 0xd800 && unit < 0xdc00 && next >= 0xdc00 && next < 0xe000) {
			out.push(at + 2, at + 4);
			at += 4;
			i++;
		} else {
			at += unit < 0x80 ? 1 : unit < 0x800 ? 2 : 3;
			out.push(at);
		}
	}
	return out;
}

class Cases {
	readonly lines: string[] = [];
	#text = "";
	constructor(readonly most = Number.POSITIVE_INFINITY) {}

	title(title: string): void {
		this.lines.push(`#${title}`);
	}

	pattern(source: string, flags: string): void {
		const linear = new LinearRegExp(source, flags);
		const stream = linear.stream() ? (linear.streamsExactly ? "1" : "0") : "-";
		this.lines.push(`P\t${esc(source)}\t${flags}\t${stream}`);
	}

	text(source: string, flags: string, text: string, froms: readonly number[] | "every" = [0], prefixes = false): void {
		const at = offsets(text);
		this.lines.push(text === this.#text && text.length > 40 ? "T\t^" : `T\t${esc(text)}`);
		this.#text = text;
		for (const from of froms === "every" ? at.keys() : froms) {
			this.lines.push(`M\t${at[from]}\t${this.#matches(source, flags, text, from, at)}`);
		}
		if (!prefixes) return;
		const regex = new RegExp(source, flags.replace("g", ""));
		let bits = "";
		for (let end = 0; end <= text.length; end++) {
			regex.lastIndex = 0;
			bits += regex.test(text.slice(0, end)) ? "1" : "0";
		}
		this.lines.push(`S\t${bits}`);
	}

	#matches(source: string, flags: string, text: string, from: number, at: number[]): string {
		const regex = new RegExp(source, `${flags.replace("d", "")}d`);
		const many = regex.global || regex.sticky;
		const out: string[] = [];
		regex.lastIndex = from;
		while (out.length < this.most) {
			const match = regex.exec(text);
			if (!match) {
				out.push("!");
				break;
			}
			out.push(Array.from(match.indices!, span => (span ? `${at[span[0]]},${at[span[1]]}` : "-")).join(" "));
			if (!many) break;
			if (match[0] === "") {
				const code = text.codePointAt(regex.lastIndex);
				regex.lastIndex += (regex.unicode || regex.unicodeSets) && code !== undefined && code > 0xffff ? 2 : 1;
			}
		}
		return out.join("|");
	}
}

// Upstream's test file, with recorders for its helpers.
const upstream = readFileSync(join(utils, "test/linear-regexp.test.ts"), "utf8")
	.replace(/^import .*$/gm, "")
	.replace(/\nfunction expectParity\([\s\S]*?\n}\n/, "\n")
	.replace(/\nfunction expectStreamParity\([\s\S]*?\n}\n/, "\n");
const annexB = upstream.match(/const sources =\s*String\.raw`([\s\S]*?)`\.split\(\s*" ",?\s*\);\s*const texts = (\[[\s\S]*?\n\t\t\]);/)!;
const longText = upstream.match(/const random = rng\(0x1234567\);[\s\S]*?for \(const \[source, flagSet\] of (\[[\s\S]*?\n\t\t\])\) \{/)!;
const body = `
import { canUseNativeExec } from "./src/regex/native-exec";
import { CharClasses } from "./src/regex/nfa";
import { parsePattern } from "./src/regex/parse";
import { LinearRegExp } from "./src/regex/linear-regexp";
type EngineLimits = any;
const out: any = (globalThis as any).cases;
const anything: any = new Proxy(function () {}, {
	get: (_, key) => (key === Symbol.toPrimitive ? () => "" : anything),
	apply: () => anything,
});
const expect: any = () => anything;
const describe = (_: string, run: () => void) => run();
const elsewhere = /on matches, captures|every Annex B|coerces lastIndex/;
const it: any = (title: string, run: () => void) => {
	if (elsewhere.test(title)) return;
	out.title(title);
	run();
};
it.each = (rows: any[]) => (title: string, run: any) => {
	out.title(title);
	for (const row of rows) run(...row);
};
function expectParity(source: string, flags: string, texts: any, froms: any = [0], limits?: any): any {
	out.pattern(source, flags);
	for (const text of [texts].flat() as string[]) out.text(source, flags, text, froms);
	return new LinearRegExp(source, flags, limits);
}
function expectStreamParity(_: any, source: string, flags: string, text: string): void {
	out.pattern(source, flags);
	out.text(source, flags, text, [0], true);
}
${upstream}
export { INPUT_UNITS, pattern, pick, rng };
export function long(cases: any): void {
	${longText[0].slice(0, longText[0].indexOf("for (const [source"))}
	for (const [source, flags] of ${longText[1]} as string[][]) {
		cases.pattern(source, flags);
		cases.text(source, flags, text);
	}
}
export const annexTexts = ${annexB[2]};
`;
writeFileSync(join(scratch, "upstream.ts"), body);
const cases = new Cases();
(globalThis as any).cases = cases;
const { INPUT_UNITS, pattern, pick, rng, long, annexTexts } = await import(join(scratch, "upstream.ts"));
cases.title("long");
long(cases);
cases.title("annexb");
for (const source of annexB[1]!.split(" ")) {
	for (const flags of ["", "g", "y", "gi"]) {
		cases.pattern(source, flags);
		for (const text of annexTexts) cases.text(source, flags, text);
	}
}
save("upstream.txt", cases.lines);

const random = new Cases(20);
{
	const next = rng(0x9e3779b9);
	for (let round = 0; round < 800; round++) {
		const source = pattern(next, next() < 0.4);
		const flags = ["i", "m", "s", "y", "g"].filter(() => next() < 0.3).join("");
		random.pattern(source, flags);
		for (let sample = 0; sample < 12; sample++) {
			const text = Array.from({ length: Math.floor(next() * 11) }, () => pick(next, INPUT_UNITS)).join("");
			random.text(source, flags, text, [0], true);
		}
	}
}
save("random.txt", random.lines);

// The same for `u` and `v`, which upstream's generator leaves out.
const unicode = new Cases(20);
{
	const atoms = String.raw`a,b,A,k,K,ſ,_, ,.,\n,\s,\S,\w,\W,\d,\u212A,😀,\u{1F600},\uD83D,\uDE00,[ab],[^a],[^\n],[\s\S],[^],[],[😀-😂],[a😀],[^😀],\p{Lu},\P{Lu},[^\P{Lu}],\p{L},𐐀,é`.split(",");
	const sets = String.raw`[\w--k],[\p{L}&&[^a-z]],[\q{ab|a}],[\q{ab|a|}],[\q{😀a|😀|b}],[\p{Emoji}--[0-9]],\p{RGI_Emoji},[\p{RGI_Emoji}\q{ab|b}],[^[^k]]`.split(",");
	const quantifiers = ["*", "+", "?", "{0,2}", "{1,3}", "{2}", "{1,}", "*?", "+?", "??", "{0,2}?", "{1,}?"];
	const units = [..."abAkK\u212Aſ_ \n\u20281é", "\uD83D", "\uDE00", "😀", "😁", "𐐀", "𐐨"];
	const next = rng(4242);
	for (let round = 0; round < 600; round++) {
		const flags = ["i", "m", "s", "y", "g"].filter(() => next() < 0.35).join("") + pick(next, ["u", "v", "v"]);
		const nonRegular = next() < 0.4;
		let groups = 0;
		const node = (depth: number): string => {
			const roll = next();
			const some = (least: number, more: number) =>
				Array.from({ length: least + Math.floor(next() * more) }, () => node(depth - 1));
			if (depth <= 0 || roll < 0.35) {
				if (nonRegular && groups && next() < 0.15) return `\\${1 + Math.floor(next() * groups)}(?:)`;
				if (next() < 0.12) return pick(next, ["^", "$", "\\b", "\\B"]);
				const atom = flags.includes("v") && next() < 0.3 ? pick(next, sets) : pick(next, atoms);
				return next() < 0.35 ? atom + pick(next, quantifiers) : atom;
			}
			if (roll < 0.55) return some(2, 3).join("");
			if (roll < 0.7) return `(?:${some(2, 2).join("|")})`;
			if (nonRegular && roll < 0.8) return `${pick(next, ["(?=", "(?!", "(?<=", "(?<!"])}${node(depth - 1)})`;
			if (roll > 0.95) return `${pick(next, ["(?i:", "(?-i:", "(?s:", "(?m:"])}${node(depth - 1)})`;
			const capture = next() < 0.5;
			if (capture) groups++;
			return `(${capture ? "" : "?:"}${node(depth - 1)})${pick(next, quantifiers)}`;
		};
		const source = node(3);
		unicode.pattern(source, flags);
		for (let sample = 0; sample < 12; sample++) {
			unicode.text(source, flags, Array.from({ length: Math.floor(next() * 9) }, () => pick(next, units)).join(""), [0], true);
		}
	}
}
save("unicode.txt", unicode.lines);

// The matching tests of upstream's `regex-jit.test.ts`.
const jit = new Cases();
jit.title("mixed UTF-16 and ASCII inputs keep native captures and offsets");
for (const unit of ["x", "é", "🦀", "\ud800"]) {
	const value = unit.repeat(163);
	const source = String.raw`(?<=key=)([^;]+)(?=;)`;
	for (const prefix of ["", "x".repeat(32 * 1024 - 1)]) {
		jit.pattern(source, "gd");
		jit.text(source, "gd", `${prefix}${value}key=${value};${value}key=${value};`);
	}
}
jit.title("a same-length rewrite of the text the kernels hold is searched as itself");
{
	const source = String.raw`(?:key|token)=[a-z]+;`;
	const filler = "lorem ipsum dolor sit amet ".repeat(40);
	const original = `${filler}key=alpha;${filler}token=beta;${filler}key=gamma;${filler}`;
	const starts = [0, filler.length - 512, filler.length + 5, 2 * filler.length, original.length - 40];
	jit.pattern(source, "g");
	jit.text(source, "g", original, starts);
	for (const [before, after] of [
		["key=alpha;", "key=ALPHA;"],
		["dolor sit amet token=beta;", "key=new;  amet token=beta;"],
		["token=beta;", "token=bet;;"],
		["amet key=gamma;", "amex key=gamma;"],
		["lorem", "LOREM"],
	]) {
		jit.text(source, "g", original.replace(before!, after!), starts);
	}
}
jit.title("a transition cache that starts over mid-scan leaves no kernel from the old numbering in use");
{
	const source = String.raw`[a-f]{1,3}x|[b-g]{2,4}y|[c-h]{3,5}z`;
	const next = rng(0x2545f491);
	jit.pattern(source, "g");
	for (let round = 0; round < 40; round++) {
		const letters = Array.from({ length: 300 + Math.floor(next() * 300) }, () => "abcdefgh"[Math.floor(next() * 8)]);
		jit.text(source, "g", `${letters.join("")}${"xyz"[round % 3]}`);
	}
}
save("jit.txt", jit.lines);

// Everything else around a match.
const api: string[] = [];
const texts = ["", "abc", "a1 b c2", "john smith", "aaa", "a,b;c", "😀x😀", "é1é2", "  a  b ", "2024-05-06", "foo.bar.baz", "\u2028x\n"];
const patterns: [string, string][] = [
	[String.raw`(\w)(\d)?`, "g"], [String.raw`(\w)(\d)?`, ""], ["x*", "g"], ["x*", ""], ["", "g"], ["", "gu"],
	[String.raw`(?<y>\d+)-(?<m>\d+)`, ""], [String.raw`(?<y>\d+)-(?<m>\d+)`, "g"], [String.raw`\s*`, "g"], [String.raw`\s+`, ""],
	["[,;]", ""], ["([,;])", "g"], ["(a)|(b)", "g"], ["(?:(?<v>a)|(?<v>b))", "g"], ["a", "y"], ["a", "gy"], [String.raw`\w`, "y"],
	["[^a]", "g"], ["[^a]", "gu"], [".", "gu"], [".", "g"], [String.raw`\b`, "g"], ["(?=b)", "g"], [String.raw`\.`, "g"],
	["(a)(b)(c)(d)?(e)?(f)?(g)?(h)?(i)?(j)?", "g"], ["$", "gm"], ["^", "gm"], ["(😀)", "g"],
];
const templates = [
	"[$&]", "$1$2", "$2-$1", "$$", "$", "$0", "$10$11", "$01", "$00", "$3", "$`|$'", "$<v>", "$<y>/$<m>", "$<nope>", "$<v", "é$1😀", "$x",
	"$&$&", "",
];
for (const [source, flags] of patterns) {
	for (const text of texts) {
		const regex = () => new RegExp(source, flags);
		for (const template of templates) {
			api.push(["R", esc(source), flags, esc(text), esc(template), esc(text.replace(regex(), template).toWellFormed())].join("\t"));
		}
		for (const limit of [undefined, 0, 1, 2, 3]) {
			const parts = text.split(regex(), limit).map(part => esc((part ?? "").toWellFormed()));
			api.push(["X", esc(source), flags, esc(text), limit ?? "", parts.length ? parts.join("\x01") : "\x02"].join("\t"));
		}
	}
}
for (const text of [
	"", "abc", "1a", "_a", "a.b*c", "a-b", "é", "😀", " x\t\n\r\v\f", "\u00a0\u2028\ufeff", "~`!@#$%^&*()_+-=[]{}|\\:;\"'<>,./?", "Zz09",
]) {
	api.push(["E", esc(text), esc(RegExp.escape(text))].join("\t"));
}
for (const [source, flags] of [
	["a", ""], ["[^]", "g"], ["a/b", ""], ["a\\/b", ""], ["[/]", ""], ["\n", ""], ["\\\n", ""], ["\u2028\r", ""], ["", ""], ["[\\]/]/", ""],
	["a", "ygimsd"], ["a", "vg"],
] as const) {
	const regex = new RegExp(source, flags);
	api.push(["G", esc(source), flags, esc(regex.source), regex.flags].join("\t"));
}
save("api.txt", api);

const outcome = (source: string, flags: string): string => {
	try {
		new RegExp(source, flags);
		return "ok";
	} catch (error) {
		return (error as Error).message;
	}
};
const syntax: string[] = [];
{
	const pieces = String.raw`( ) (?: (?= (?! (?<= (?<! (?<a> (?<b> (?<é> (?i: (?-i: (?i-s: (?ii: (? (?< | * + ? {2} {1,2} {3,1} {1, { } [ ] [^ - ^ $ . \ \b \B \d \W \1 \2 \9 \0 \07 \12 \x41 \x4 \u0041 \u{41} \u{110000} \u \ud83d\ude00 \cA \c \c1 \c_ \k \k<a> \k<b> \k<a \p{L} \P{L} \p{Lx} \p \p{RGI_Emoji} \P{RGI_Emoji} \q{ab|c} \q{a} \q{} \- \_ \/ \a \e \] \} \& & && -- !! ~ : , a b z 0 9 😀 é [a-z] [a-\d] [z-a] [\b] [[a]&&b] [a--b] [\B] / a a a b ) ) ]`.split(" ");
	const next = rng(12345);
	const seen = new Set<string>();
	while (syntax.length < 6000) {
		const source = Array.from({ length: 1 + Math.floor(next() * 6) }, () => pick(next, pieces)).join("");
		const flags = pick(next, ["", "", "i", "u", "v", "u", "v", "iv"]);
		if (seen.has(`${flags}/${source}`)) continue;
		seen.add(`${flags}/${source}`);
		syntax.push([esc(source), flags, outcome(source, flags)].join("\t"));
	}
	for (const flags of ["gg", "uv", "x", "gi ", "dgimsuy", "I"]) syntax.push(["a", flags, outcome("a", flags)].join("\t"));
}
save("syntax.txt", syntax);

// Every `v` class of up to four of these pieces: the ASCII characters it holds as a number, or the error.
const classes: string[] = [];
{
	const pieces = ["a", "b", "x-z", String.raw`\w`, "[a-m]", "&&", "--"];
	const visit = (body: string, more: number) => {
		const source = `[${body}]`;
		let result = outcome(source, "v");
		if (result === "ok") {
			const regex = new RegExp(source, "v");
			let held = 0n;
			for (let code = 0; code < 128; code++) if (regex.test(String.fromCharCode(code))) held |= 1n << BigInt(code);
			result = `${held & 0xffffffffffffffffn} ${held >> 64n}`;
		}
		classes.push(`${esc(source)}\t${result}`);
		if (more > 0) for (const piece of pieces) visit(body + piece, more - 1);
	};
	visit("", 4);
}
save("classes.txt", classes);

// Sets as a count of ranges and a hash of their ends.
const digest = (ranges: number[][]): string => {
	let hash = 14695981039346656037n;
	for (const end of ranges.flat()) hash = BigInt.asUintN(64, (hash ^ BigInt(end)) * 1099511628211n);
	return `${ranges.length} ${hash}`;
};
const low = Array.from({ length: 0xd800 }, (_, code) => String.fromCharCode(code)).join("");
const high = Array.from({ length: 0x110000 - 0xe000 }, (_, code) => String.fromCodePoint(0xe000 + code)).join("");
const units = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code));
function members(atom: string, flags: string): number[][] {
	const ranges: number[][] = [];
	const add = (first: number, last: number) => {
		const previous = ranges.at(-1);
		if (previous && previous[1] === first - 1) previous[1] = last;
		else ranges.push([first, last]);
	};
	const one = new RegExp(`^(?:${atom})$`, flags);
	if (!/[uv]/.test(flags)) {
		for (let unit = 0; unit < 0x10000; unit++) if (one.test(units[unit]!)) add(unit, unit);
		return ranges;
	}
	const runs = new RegExp(`(?:${atom})+`, `${flags}g`);
	for (const run of low.matchAll(runs)) add(run.index, run.index + run[0].length - 1);
	for (let unit = 0xd800; unit < 0xe000; unit++) if (one.test(units[unit]!)) add(unit, unit);
	const point = (index: number) => (index < 0x2000 ? 0xe000 + index : 0x10000 + (index - 0x2000) / 2);
	for (const run of high.matchAll(runs)) add(point(run.index), point(run.index + run[0].length) - 1);
	return ranges;
}
const names = readFileSync(join(here, "../unicode.blood"), "utf8");
const list = (name: string) => names.match(new RegExp(`${name}: str = "([^"]*)"`))![1]!.split(" ").flatMap(entry => entry.split("="));
const properties = [...list("CATEGORY_NAMES"), ...list("BINARY_NAMES")];
for (const name of list("SCRIPT_NAMES")) properties.push(`Script=${name}`, `scx=${name}`);
save("properties.txt", properties.map(name => `${name}\t${digest(members(`\\p{${name}}`, "u"))}`));

const sets: string[] = [];
const plain = String.raw`a k s K S _ . \d \D \s \S \w \W [a-z] [^a-z] [^k] [^\w] [\W] [^\W] [\s\S] [^] [] é É ß ẞ Ω Å ſ К ǅ µ ŉ İ ı [à-ÿ] [^à-ÿ] [Ā-ž] [Ͱ-Ͽ] [Α-Ω] ᾳ ᾼ ΐ ﬅ Ꭰ ꭰ Ა ა ϴ θ ϐ ι ᾀ \u1c8a \ua7cb \u2028 [k-\u212a] [^é] [^ẞß] [\u0100-\uffff]`.split(" ");
const points = String.raw`[\x00-\u{10ffff}] \p{L} \P{L} \p{Lu} \P{Lu} [^\p{Lu}] [^\P{Lu}] [\P{Lu}] \p{Ll} \P{Ll} \p{Lt} [\p{Lu}\p{Ll}] \P{Script=Greek} \p{Cs} \P{ASCII} 𐐀 𐐨 [𐐀-𐐧] [^𐐀] \u{1f600}`.split(" ");
const operations = String.raw`[\p{L}--[a-z]] [\p{L}&&[^a-z]] [[\p{L}--[a-z]]&&[^\p{Script=Greek}]] [^\p{L}--[a-z]] [\w--k] [\w&&K] [[^k]&&\p{L}] [^[^k]] [\q{a|k}] [\q{a|k}--\q{K}] [[a-z]--[aeiou]--[xyz]] [\p{Lowercase}&&\p{Script=Latin}] [\P{Lu}&&\p{L}] [\P{Lu}--\p{Ll}]`.split(" ");
for (const [atoms, modes] of [
	[plain, ["", "i", "u", "iu", "v", "iv"]],
	[points, ["u", "iu", "v", "iv"]],
	[operations, ["v", "iv"]],
] as const) {
	for (const atom of atoms) for (const flags of modes) sets.push(`${esc(atom)}\t${flags}\t${digest(members(atom, flags))}`);
}
save("sets.txt", sets);
