// Writes generated YAML settings files, a changed copy of what they hold, and what upstream's
// reconcileYamlConfig makes of them. Run from upstream's packages/coding-agent:
//   <omb>/scripts/offline HOME=<scratch> bun <this file> <out.json> [count]
import "./offline_only";
import { YAML } from "bun";
import { reconcileYamlConfig } from "@oh-my-pi/pi-coding-agent/config/yaml-reconcile";
import { stringifyYamlConfig } from "@oh-my-pi/pi-utils/yaml-config";

let state = 0x2545f491;
function rnd(n: number): number {
	state ^= state << 13;
	state ^= state >>> 17;
	state ^= state << 5;
	return (state >>> 0) % n;
}
function pick<T>(xs: readonly T[]): T {
	return xs[rnd(xs.length)] as T;
}
const words = ["alpha", "b", "provider/model:high", "x y", "~/dir", "déjà", "10m", "a#b", "git push --force*", "é😀"];
const texts = [
	"true", "null", "12", "0x1f", "1.50", "", " lead", "trail ", "a: b", "- x", "# no", "it's", 'say "hi"', "both ' and \"",
	"line one\nline two", "line one\nline two\n", "\nstart", "tail\n\n", "  in\nout", "tab\there", "nul\u0001bell\u0007", "\u00a0nbsp",
	"%dir", "---", "*star", "&amp", "!bang", "?", "-", "? q", "k:", "[a]", "{a}", "a, b", "@at", "`tick`", "1e3", ".5", "+1", "~", "yes",
	"no", "on", "long ".repeat(30), "a\n\nb\nc", "x \ny", "x\n y", "a \\ b", "\u2028sep", "0o17", "-.inf", ".nan", "a\r\nb",
];
const comments = ["# note", "#tight", "#", "# two  words", "## head"];

function scalarSource(depth: number): string {
	switch (rnd(17)) {
		case 0: return "true";
		case 1: return "False";
		case 2: return pick(["12", "-3", "+7", "0x1F", "0o17", "1.50", "1e3", "2.5E-3", ".5", "1.", "007", ".inf", "-0"]);
		case 3: return pick(["null", "~", ""]);
		case 4: return JSON.stringify(pick(texts));
		case 5: return `'${pick(texts).replace(/'/g, "''").replace(/[\n\r\u0001\u0007]/g, " ")}'`;
		case 6: return `[${Array.from({ length: rnd(4) }, () => pick(["a", "1", "'q'", '"d"', "x y", "k: v"])).join(pick([", ", ","]))}]`;
		case 7: return pick(["{}", "{ a: 1 }", "{a: 1, b: [x, y]}", "{ a, b: 2 }", "[]", "[ ]"]);
		case 8: return `|${pick(["", "-", "+"])}\n${pad(depth + 1)}first\n${pad(depth + 1)}  more\n${rnd(2) ? "\n" : ""}${pad(depth + 1)}last`;
		case 9: return `>${pick(["", "-", "+"])}\n${pad(depth + 1)}first\n${pad(depth + 1)}second\n\n${pad(depth + 1)}  more\n${pad(depth + 1)}last`;
		case 10: return `plain text\n${pad(depth + 1)}goes on`;
		case 11: return `"quoted text\n${pad(depth + 1)}goes on \\\n${pad(depth + 1)}here"`;
		case 12: return `[\n${pad(depth + 1)}a, # one\n${pad(depth + 1)}b\n${pad(depth)}]`;
		default: return pick(words);
	}
}
let step = 2;
let level = false;
function pad(depth: number): string {
	return " ".repeat(depth * step);
}
function noise(depth: number): string {
	let out = "";
	while (rnd(4) === 0) out += rnd(2) ? "\n" : `${pad(rnd(5) === 0 ? 0 : depth)}${pick(comments)}\n`;
	return out;
}
function tail(): string {
	return rnd(4) === 0 ? `${pick([" ", "   "])}${pick(comments)}` : "";
}
const names = ["modelRoles", "theme", "dark", "retry", "a", "b", "c d", '"q"', "'s'", "x-y", "1", "true", "path/*", "é", "null"];
function mapping(depth: number): string {
	let out = "";
	const used = new Set<string>();
	const n = 1 + rnd(4);
	for (let i = 0; i < n; i++) {
		const name = pick(rnd(8) ? names.slice(0, 10) : names);
		if (used.has(name)) continue;
		used.add(name);
		out += noise(depth);
		const kind = depth < 3 ? rnd(6) : 5;
		if (kind <= 1) out += `${pad(depth)}${name}:${tail()}\n${mapping(depth + 1)}`;
		else if (kind === 2) out += `${pad(depth)}${name}:${tail()}\n${sequence(level ? depth : depth + 1)}`;
		else {
			const s = scalarSource(depth);
			out += `${pad(depth)}${name}:${s ? " " : ""}${s}${s.includes("\n") && !s.endsWith("]") ? "" : tail()}\n`;
		}
	}
	return out;
}
function sequence(depth: number): string {
	let out = "";
	const n = 1 + rnd(3);
	for (let i = 0; i < n; i++) {
		out += noise(depth);
		if (rnd(3) === 0) out += `${pad(depth)}- match: ${pick(words)}${tail()}\n${pad(depth)}  approval: deny\n`;
		else {
			const s = scalarSource(depth);
			out += `${pad(depth)}-${s ? " " : ""}${s}${s.includes("\n") ? "" : tail()}\n`;
		}
	}
	return out;
}
function newValue(depth: number): unknown {
	switch (rnd(10)) {
		case 0: return pick([true, false]);
		case 1: return pick([0, 7, -2, 1.5, 1e21, 1000, 0.000001, 31]);
		case 2: return null;
		case 3: return Array.from({ length: rnd(3) }, () => (depth > 2 ? "x" : newValue(depth + 1)));
		case 4: {
			const out: Record<string, unknown> = {};
			if (depth <= 2) for (let i = rnd(3); i > 0; i--) out[pick(["k", "z", "a b", "m: n", "9"])] = newValue(depth + 1);
			return out;
		}
		case 5: case 6: return pick(texts);
		default: return pick(words);
	}
}
function isRecord(x: unknown): x is Record<string, unknown> {
	return typeof x === "object" && x !== null && !Array.isArray(x);
}
function change(value: Record<string, unknown>, depth: number): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const [key, v] of Object.entries(value)) {
		const roll = rnd(8);
		if (roll === 0) continue;
		if (roll <= 2) out[key] = newValue(depth);
		else out[key] = isRecord(v) && rnd(2) ? change(v, depth + 1) : v;
	}
	if (rnd(3) === 0) out[pick(["added", "theme", "a", "w x", "5", "", "null"])] = newValue(depth);
	return out;
}
const special = [
	"", "\n", "# only a comment\n", "---\na: 1\n", "# c\n---\na: 1\n...\n", "a: 1\n...\n# end\n", "%YAML 1.2\n---\na: 1\n",
	"shared: &r\n  x: a/b\nroles: *r\n", "&top\na: 1\n", "a: !!str 12\nb: !custom x\nc: !!int 3\n", "- a\n- b\n", "just text\n",
	"? a\n: 1\n? b\n", "a: 1\nb: 2", "a:\n  - b\n  -\n  - c: 1\n\n\n# tail\n", "a: 1 # x\n\n# y\n\n# z\nb: 2\n", "a:   1\nb  : 2\n",
	"a: { x: 1, # c\n  y: 2 }\n", "<<: {a: 1}\nb: 2\n", "a: 1\na: 2\n", "a:\n    b: 1\n    c:\n        - 1\n", "a: [1, 2\n", "a:\n\tb: 1\n",
	"a: 1\r\nb: 2\r\n", "\ufeffa: 1\n", "a: 'x\n\n  y'\n", "a: |2\n    x\n   y\n", "a: 2026-01-01\n", "a: &x 1\nb: *x\n", "a: &x\nb: 1\n",
	"{a: 1, b: 2}\n", "a: ! 5\n", "a: \"\\x41\\u00e9\\U0001F600\\/\\_\"\n", "? [a, b]\n: 1\nc: 2\n", "a:\n- 1\n# mid\n- 2\nb: 1\n",
];
const count = Number(process.argv[3] ?? 600);
const cases: { source: string; held?: string; error?: string; target: unknown; out: string }[] = [];
let plain = 0;
for (let i = 0; cases.length < count; i++) {
	step = pick([2, 2, 2, 4, 3]);
	level = rnd(3) === 0;
	let source = i < special.length * 2 ? (special[i >> 1] as string) : `${noise(0)}${mapping(0)}${noise(0)}`;
	if (i >= special.length * 2 && rnd(12) === 0) source = source.trimEnd();
	let held: unknown;
	let error: string | undefined;
	try {
		held = YAML.parse(source);
	} catch (e) {
		held = {};
		error = String(e);
	}
	const target = change(isRecord(held) ? held : {}, 0);
	const roundTrips = Bun.deepEquals(JSON.parse(JSON.stringify(target)), target);
	if (!roundTrips) continue;
	const out = reconcileYamlConfig("config.yml", source, target);
	if (out === stringifyYamlConfig(target)) plain++;
	cases.push({ source, ...(error === undefined ? { held: JSON.stringify(held) } : { error }), target, out });
}
await Bun.write(process.argv[2] as string, `[\n${cases.map(c => JSON.stringify(c)).join(",\n")}\n]\n`);
console.log(cases.length, "cases,", plain, "rewritten or same as plain");
