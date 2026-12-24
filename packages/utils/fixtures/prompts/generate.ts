// Renders every upstream prompt with upstream's engine over generated parameters.
// Usage: scripts/offline OMP=<oh-my-pi checkout> bun packages/utils/fixtures/prompts/generate.ts out.json && gzip -9n out.json
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

if (!process.env.OMP) throw new Error("OMP must name the oh-my-pi checkout");
const R = `${process.env.OMP}/packages`;
const U = `${R}/utils/src`;
const W = fs.mkdtempSync(path.join(os.tmpdir(), "omb-prompts-"));
const tsrc = fs.readFileSync(`${U}/template.ts`, "utf8").replace("function parse(source: string)", "export function parse(source: string)");
fs.writeFileSync(`${W}/template.ts`, tsrc);
fs.writeFileSync(`${W}/prompt.ts`, fs.readFileSync(`${U}/prompt.ts`, "utf8").replace('"./lru"', JSON.stringify(`${U}/lru`)));
const T = await import(`${W}/template.ts`);
const P = await import(`${W}/prompt.ts`);
T.registerFilter("yield_schema", () => "schema\n  text");

type Shape = { kind: "any" | "list" | "dict"; fields: Map<string, Shape>; item?: Shape; pair?: boolean; lits: unknown[] };
const shape = (): Shape => ({ kind: "any", fields: new Map(), lits: [] });
let seed = 1;
const rnd = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };

function resolve(e: any, env: Map<string, Shape>, root: Shape): Shape | undefined {
	if (e.t === "name") {
		if (env.has(e.name)) return env.get(e.name);
		if (!root.fields.has(e.name)) root.fields.set(e.name, shape());
		return root.fields.get(e.name);
	}
	if (e.t === "attr") {
		const o = resolve(e.object, env, root); if (!o) return;
		o.kind = "dict"; if (!o.fields.has(e.name)) o.fields.set(e.name, shape()); return o.fields.get(e.name);
	}
	if (e.t === "index") { visit(e.index, env, root); const o = resolve(e.object, env, root); if (!o) return;
		if (e.index.t === "literal" && typeof e.index.value === "string") { o.kind = "dict"; if (!o.fields.has(e.index.value)) o.fields.set(e.index.value, shape()); return o.fields.get(e.index.value); }
		if (o.kind === "any") o.kind = "list"; return (o.item ??= shape()); }
	visit(e, env, root); return;
}
function visit(e: any, env: Map<string, Shape>, root: Shape): void {
	switch (e.t) {
		case "name": case "attr": case "index": resolve(e, env, root); return;
		case "not": case "negate": case "defined": visit(e.operand, env, root); return;
		case "binary": {
			const l = resolve(e.left, env, root), r = resolve(e.right, env, root);
			if (e.left.t === "literal" && r) r.lits.push(e.left.value); if (e.right.t === "literal" && l) l.lits.push(e.right.value);
			if (e.op === "+" || e.op === "-" ) { if (l && !l.lits.length) l.lits.push(3); if (r && !r.lits.length) r.lits.push(4); }
			if (e.op === "in" && r && r.kind === "any") { r.kind = "list"; if (e.left.t === "literal") (r.item ??= shape()).lits.push(e.left.value); }
			return;
		}
		case "conditional": visit(e.test, env, root); visit(e.consequent, env, root); if (e.alternate) visit(e.alternate, env, root); return;
		case "filter": { const i = resolve(e.input, env, root); if (i && e.name === "join") { i.kind = "list"; } if (i && e.name === "plural") i.lits.push(1, 2); for (const a of e.args) visit(a, env, root); return; }
		case "list": for (const i of e.items) visit(i, env, root); return;
		case "dict": for (const [k, v] of e.entries) { visit(k, env, root); visit(v, env, root); } return;
	}
}
function walk(nodes: any[], env: Map<string, Shape>, root: Shape): void {
	for (const n of nodes) switch (n.t) {
		case "output": visit(n.expr, env, root); break;
		case "if": for (const b of n.branches) { visit(b.test, env, root); walk(b.body, new Map(env), root); } walk(n.otherwise, new Map(env), root); break;
		case "for": {
			const it = resolve(n.iterable, env, root);
			const inner = new Map(env); const item = (it && it.item) || shape();
			if (it) { if (it.kind === "any") it.kind = n.targets.length === 2 ? "list" : "list"; it.item = item; if (n.targets.length === 2) it.pair = true; }
			if (n.targets.length === 2) { const k = shape(); inner.set(n.targets[0], k); const v = item.fields.get("#v") ?? shape(); item.fields.set("#v", v); inner.set(n.targets[1], v); } else inner.set(n.targets[0], item);
			inner.set("loop", shape());
			if (n.filter) visit(n.filter, inner, root); if (n.separator) visit(n.separator, env, root);
			walk(n.body, inner, root); walk(n.otherwise, env, root); break;
		}
		case "set": if (n.expr) visit(n.expr, env, root); else walk(n.body, env, root); env.set(n.name, shape()); break;
		case "filter": for (const a of n.args) visit(a, env, root); walk(n.body, env, root); break;
		case "block": walk(n.body, env, root); break;
	}
}
const TEXTS = ["alpha", "", "line one\nline two", "\n\npadded  \n\n\n# not a heading\n", "é😀 <b> & `x`", "```js\ncode\n```", "| a  |  b |", "  indented", "trailing \n", "{{ raw }}", "$1 & $ARGUMENTS"];
function make(s: Shape, mode: number, depth: number): unknown {
	const pick = mode === 1 ? 0 : rnd(12);
	if (mode === 2 && pick === 0) return undefined;
	if (mode === 2 && pick === 1) return null;
	if (s.kind === "dict") { const o: any = {}; for (const [k, f] of s.fields) { const v = make(f, mode, depth + 1); if (v !== undefined) o[k] = v; } return o; }
	if (s.kind === "list") {
		const n = mode === 1 ? 2 : rnd(4); const item = s.item ?? shape();
		if (s.pair) { const o: any = {}; for (let i = 0; i < n; i++) o[i === 1 ? "7" : `key${i}`] = make(item.fields.get("#v") ?? shape(), mode, depth + 1); return o; }
		return Array.from({ length: n }, () => { const v = make(item, mode, depth + 1); return v === undefined ? null : v; });
	}
	if (s.lits.length && rnd(4) !== 0) { const v = s.lits[rnd(s.lits.length)]; if (v !== undefined) return v; }
	const r = mode === 1 ? rnd(6) : rnd(16);
	if (r === 12) return true; if (r === 13) return false; if (r === 14) return [0, 1, 2.5, 1e21, -7][rnd(5)]; if (r === 15) return mode === 2 ? [1, "x"] : 12;
	return TEXTS[mode === 1 ? [0, 2, 3, 4, 5, 6][r] : r % TEXTS.length];
}
const files: string[] = [];
(function list(d: string) { for (const f of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { const p = path.join(d, f.name); if (f.isDirectory()) { if (f.name !== "node_modules") list(p); } else { const r = path.relative(R, p); if (/^[^/]+\/src\//.test(r) && /\/[^/]*prompts[^/]*(\/|$)/.test(r)) files.push(r); } } })(R);
const attempt = (f: () => string) => { try { return { ok: f() }; } catch (e: any) { return { err: e instanceof T.TemplateError ? e.message : `?? ${e?.stack}` }; } };
const out: any[] = []; let ok = 0, err = 0;
for (const f of files) {
	const source = fs.readFileSync(path.join(R, f), "utf8");
	const row: any = { file: f, source, formats: [P.format(source), P.format(source, { renderPhase: "pre-render" }), P.format(source, { renderPhase: "pre-render", replaceAsciiSymbols: true, normalizeRfc2119: true })], cases: [] };
	const root = shape(); root.kind = "dict";
	let t: any; const c = attempt(() => ((t = T.compile(source)), "")); if (c.err) { row.syntax = c.err; out.push(row); continue; }
	row.parameters = [...t.parameters]; row.blocks = [...t.blocks];
	walk(T.parse(source), new Map(), root);
	const run = (params: any, lenient: boolean) => { const r = attempt(() => t.render(params, { lenient }).text); if (r.ok !== undefined) ok++; else err++; row.cases.push({ params, lenient, ...r }); };
	run({}, false); run({}, true);
	if (root.fields.size) { for (let i = 0; i < 4; i++) run(make(root, 1, 0), false); for (let i = 0; i < 6; i++) run(make(root, 2, 0) ?? {}, i % 2 === 1); for (let i = 0; i < 4; i++) run(make(root, 3, 0), false); }
	out.push(row);
}
fs.writeFileSync(process.argv[2], JSON.stringify(out));
fs.rmSync(W, { recursive: true });
console.log(files.length, "files", out.filter(r => r.syntax).length, "syntax errors", ok, "rendered", err, "refused", fs.statSync(process.argv[2]).size, "bytes");
console.log(out.filter(r => r.syntax).map(r => r.file + ": " + r.syntax.slice(0, 100)).join("\n"));
