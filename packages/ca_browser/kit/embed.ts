// Writes ../kit_data.blood from the sources of omp 19.9.1, which stay as they are:
//
//   scripts/offline bun --no-install packages/ca_browser/kit/embed.ts <omp 19.9.1>/packages/coding-agent/src/tools/browser <this checkout>/packages/ca_browser
//
// `PAGE_KIT` is what omp's `tern/page-kit.ts` makes at its start: its own code, the ARIA snapshot of Playwright and the
// functions that find elements by role, label and text. omp makes it from functions of modules that import Puppeteer. Here
// only those modules are read, without their imports, so nothing of omp runs but the functions that build this text.
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error("usage: embed.ts <omp>/packages/coding-agent/src/tools/browser <packages/ca_browser>");
const typescript = new Bun.Transpiler({ loader: "ts" });

/** What a module exports under `names`, read without its imports. `given` stands in for some of them. */
function take(file: string, names: string[], given: Record<string, unknown> = {}): Record<string, unknown> {
	const imported = new Set<string>();
	const code = typescript
		.transformSync(fs.readFileSync(path.join(from!, file), "utf8"))
		.replace(/^import\s+([\s\S]*?)\s*from\s*"[^"]*"(?:\s*with\s*\{[^}]*\})?;$/gm, (_all, what: string) => {
			for (const part of what.replace(/[{}]/g, ",").split(",")) {
				const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/).at(-1)!.replace(/^\*\s*/, "").trim();
				if (name) imported.add(name);
			}
			return "";
		})
		.replace(/^export\s+\{[\s\S]*?\};?$/gm, "")
		.replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|class))/gm, "");
	class Absent {}
	const known: Record<string, unknown> = {};
	for (const name of imported) known[name] = Absent;
	Object.assign(known, given);
	return new Function(...Object.keys(known), `${code}\nreturn { ${names.join(", ")} };`)(...Object.values(known));
}

const bundle = fs.readFileSync(path.join(from, "aria/aria-snapshot.bundle.txt"), "utf8");
const handlers = take("query-handlers.ts", ["roleRules", "SEMANTIC_QUERY_HANDLERS"]);
const { DEFAULT_STYLE_PROPERTIES } = take("queries.ts", ["DEFAULT_STYLE_PROPERTIES"]);
const { describeCover } = take("interactions.ts", ["describeCover"]);
const kit = take("tern/page-kit.ts", ["TERN_KIT_SOURCE"], { ariaBundle: bundle, ...handlers, DEFAULT_STYLE_PROPERTIES, describeCover }).TERN_KIT_SOURCE as string;
const form = take("forms.ts", ["FORM_SUMMARY_SOURCE"]).FORM_SUMMARY_SOURCE as string;
// Both must be programs, and the first must have all its parts.
new Function(kit);
new Function(`return (${form});`);
for (const part of ["__ompTernKit", "ariaSnapshot", "roleRules", "describeCover", "stencilFrame"]) if (!kit.includes(part)) throw new Error(`the page kit has no ${part}`);
if (/\bAbsent\b/.test(kit) || /\bAbsent\b/.test(form)) throw new Error("something that is left out is used in the page");

const ESCAPES: Record<string, string> = { "\\": "\\\\", '"': '\\"', $: "$$", "\n": "\\n", "\t": "\\t", "\r": "\\r" };
const literal = (text: string): string =>
	`"${[...text].map(c => ESCAPES[c] ?? (/^[\x20-\x7e]$/.test(c) || /^[\p{L}\p{N}\p{P}\p{S}]$/u.test(c) ? c : `\\u{${c.codePointAt(0)!.toString(16)}}`)).join("")}"`;
const out = [
	"/// What runs in a page, written by `kit/embed.ts` from omp 19.9.1 and unchanged. Do not edit.",
	"namespace omb_ca_browser",
];
for (const [name, text, about] of [
	["PAGE_KIT", kit, "`TERN_KIT_SOURCE` of `src/tools/browser/tern/page-kit.ts`, with Playwright's ARIA snapshot (`LICENSE-playwright`)"],
	["FORM_SUMMARY", form, "`FORM_SUMMARY_SOURCE` of `src/tools/browser/forms.ts`"],
] as const) {
	out.push("", `/// ${about}, SHA-256 ${createHash("sha256").update(text).digest("hex")}.`, `const ${name}: str = ${literal(text)}`);
}
fs.writeFileSync(path.join(to, "kit_data.blood"), `${out.join("\n")}\n`);
console.log(`${kit.length} and ${form.length} characters`);
