/** Small extensions, as people write them, and calls of their tools. Files that begin with `_` are only imported. */
interface Case {
	readonly files: Record<string, string>;
	readonly calls: readonly (readonly [tool: string, args: unknown])[];
}
const text = (value: string) => `{ content: [{ type: "text", text: ${value} }] }`;
const tool = (name: string, fields: string) => `pi.registerTool({ name: "${name}", label: "The ${name}", description: "Does ${name}.", ${fields} });`;
const extension = (...lines: string[]) => `export default function (pi) {\n\t${lines.join("\n\t")}\n}\n`;
const any = "parameters: pi.zod.object({ a: pi.zod.any() })";

export const CASES: Readonly<Record<string, Case>> = {
	schemas: {
		files: {
			"a.ts": extension(
				tool("zod", `parameters: pi.zod.object({ path: pi.zod.string().describe("Where"), n: pi.zod.number().int().default(3), kind: pi.zod.enum(["x", "y"]).optional() }), approval: "read", execute: async (id, p) => (${text("JSON.stringify(p) + id")})`),
				tool("box", `parameters: pi.typebox.Type.Object({ list: pi.typebox.Type.Array(pi.typebox.Type.String()), on: pi.typebox.Type.Optional(pi.typebox.Type.Boolean()) }), execute: async (_id, p) => (${text("JSON.stringify(p)")})`),
				tool("plain", `parameters: { type: "object", properties: { q: { type: "string" } }, required: ["q"] }, execute: async (_id, p) => (${text("JSON.stringify(p)")})`),
				tool("none", `parameters: pi.zod.object({}), execute: async (_id, p) => (${text("JSON.stringify(p)")})`),
			),
		},
		calls: [
			["zod", { path: "p", n: 4, kind: "x" }], ["zod", { path: "p" }], ["zod", { path: "p", n: "5" }], ["zod", { n: 1 }], ["zod", { path: "p", kind: "z" }], ["zod", { path: "é\u0000🎉\n" }],
			["box", { list: ["a"], on: true }], ["box", { list: '["a","b"]' }], ["box", { list: "a" }], ["box", {}], ["box", { list: [], more: 1 }],
			["plain", { q: "x" }], ["plain", {}], ["plain", { q: null }], ["none", {}], ["none", { x: 1 }],
			["zod", { path: "p", __rpc: "fn", id: 1 }], ["plain", { q: "x", deep: { __rpc: "undef" } }],
		],
	},
	approvals: {
		files: {
			"a.ts": extension(
				...[["silent", ""], ["read", 'approval: "read",'], ["write", 'approval: "write",'], ["exec", 'approval: "exec",'], ["wrong", 'approval: "READ",'], ["object", 'approval: { tier: "write", reason: "r" },'], ["half", "approval: { override: true },"], ["asks", 'approval: args => args.a === "safe" ? "read" : { tier: "exec", reason: String(args.a) },'], ["nothing", "approval: () => undefined,"]]
					.map(([name, approval]) => tool(name!, `${any}, ${approval} execute: async () => (${text('"ok"')})`)),
			),
		},
		calls: [["silent", { a: 1 }], ["read", { a: 1 }], ["write", { a: 1 }], ["exec", { a: 1 }], ["wrong", { a: 1 }], ["object", { a: 1 }], ["half", { a: 1 }], ["asks", { a: "safe" }], ["asks", { a: "other" }], ["nothing", { a: 1 }]],
	},
	results: {
		files: {
			"a.ts": extension(
				tool("give", `${any}, execute: async (_id, p) => { const v = {
					details: { ${"content: [{ type: 'text', text: 'd' }]"}, details: { n: 1, u: undefined, d: new Date(0), bad: new Date(NaN), m: new Map([[1, 2]]), s: new Set([1]), nan: NaN, zero: -0, b: new Uint8Array([1, 2]), r: /x/g, f() {}, l: [undefined, 1, () => 1], e: new Error("x"), nested: { __rpc: "undef" } } },
					list: { content: [{ type: "text", text: "a" }, { type: "image", data: "AAAA", mimeType: "image/png" }], details: [1] },
					failed: { content: [{ type: "text", text: "no" }], isError: true },
					empty: { content: [] },
					long: { content: [{ type: "text", text: "€".repeat(30000) }] },
				}; return v[p.a]; }`),
				tool("fail", `${any}, execute: async (_id, p) => { if (p.a === "string") throw "a string"; if (p.a === "type") null.x; if (p.a === "cause") throw new Error("outer", { cause: new Error("inner") }); if (p.a === "empty") throw new Error(""); if (p.a === "undefined") throw undefined; throw new RangeError("too far"); }`),
				tool("report", `${any}, async execute(_id, p, signal, onUpdate, ctx) { for (let i = 0; i < 3; i++) { onUpdate(${text("`step ${i}`")}); await Bun.sleep(1); } ctx.addAdditionalContext("one"); ctx.addAdditionalContext("two"); return ${text("String(signal.aborted)")}; }`),
			),
		},
		calls: [["give", { a: "details" }], ["give", { a: "list" }], ["give", { a: "failed" }], ["give", { a: "empty" }], ["give", { a: "long" }], ["fail", { a: "string" }], ["fail", { a: "type" }], ["fail", { a: "cause" }], ["fail", { a: "empty" }], ["fail", { a: "undefined" }], ["fail", { a: "range" }], ["report", { a: 1 }]],
	},
	context: {
		files: {
			"_help.ts": 'export const helped = "helped";\n',
			"a.ts": `import { helped } from "./_help";\nimport * as path from "node:path";\n${extension(
				tool("where", `${any}, execute: async (_id, p, _s, _u, ctx) => (${text("JSON.stringify([ctx.cwd, process.cwd() === ctx.cwd || p.a, path.basename('/x/y'), helped, ctx.hasUI, ctx.isProjectTrusted()])")})`),
				tool("run", `${any}, execute: async (_id, p) => { const r = await pi.exec("sh", ["-c", p.a]); return ${text("JSON.stringify([r.stdout, r.stderr, r.code, r.killed])")}; }`),
				tool("count", `${any}, execute: async () => { globalThis.counted = (globalThis.counted ?? 0) + 1; return ${text("String(globalThis.counted)")}; }`),
			)}`,
		},
		calls: [["where", { a: true }], ["run", { a: "echo out; echo err >&2; exit 3" }], ["run", { a: "pwd" }], ["count", { a: 1 }], ["count", { a: 1 }]],
	},
	broken: {
		files: {
			"a.ts": "export default function (pi) {\n",
			"b.ts": "export const nothing = 1;\n",
			"c.ts": 'export default () => { throw new Error("in the factory"); };\n',
			"d.ts": 'import "./gone";\nexport default () => {};\n',
			"e.ts": 'export default async pi => { await Bun.sleep(5); throw new TypeError("later"); };\n',
			"f.ts": 'throw new Error("at the top");\n',
			"g.ts": extension(tool("works", `${any}, execute: async () => (${text('"still here"')})`)),
			"h.js": `module.exports = pi => { ${tool("common", `${any}, execute: async () => (${text('"js"')})`)} };\n`,
		},
		calls: [["works", { a: 1 }], ["common", { a: 1 }]],
	},
	twice: {
		files: {
			"a.ts": extension(tool("same", `${any}, execute: async () => (${text('"first"')})`), tool("only", `${any}, execute: async () => (${text('"only"')})`)),
			"b.ts": extension(tool("same", `${any}, execute: async () => (${text('"b, first"')})`), tool("same", `${any}, execute: async () => (${text('"b, second"')})`)),
		},
		calls: [["same", { a: 1 }], ["only", { a: 1 }]],
	},
};
