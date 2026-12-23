/**
 * Writes the table rows of upstream's own `vim.test.ts`: a text, then keys and what they leave.
 *
 *   bun oracle/cases.ts <oh-my-pi checkout> > fixtures/upstream_cases.jsonl
 */
import { plugin } from "bun";
import * as os from "node:os";
import * as path from "node:path";

// Upstream opens files under the home directory as it loads. Bun keeps the HOME it started with, so it must be set outside.
const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || path.relative(path.resolve(scratch), os.homedir()).startsWith("..")) {
	console.error("start this with `env -i`, and with ORACLE_SCRATCH, HOME and the XDG directories in a scratch directory");
	process.exit(2);
}

const file = path.resolve(process.argv[2]!, "packages/coding-agent/test/ui/composer/vim.test.ts");
const groups: string[] = [];
const it = () => {};
it.each = () => () => {};
Object.assign(globalThis, {
	vimCases: {
		it,
		describe(name: string, body: () => void) {
			groups.push(name);
			body();
			groups.pop();
		},
		rows(rows: [string, string, unknown[], string?][]) {
			for (const [name, text, steps, mode] of rows) console.log(JSON.stringify({ name: `${groups.at(-1)}: ${name}`, text, steps, mode }));
		},
	},
});
plugin({
	name: "cases",
	setup(build) {
		build.onLoad({ filter: /composer\/vim\.test\.ts$/ }, async () => ({
			contents: (await Bun.file(file).text())
				.replace(/import \{[^}]*\} from "bun:test";/, "const { describe, it, rows: dump } = globalThis.vimCases;")
				.replace(/for \(const \[name, text, steps, mode\] of rows\) it\(.*/, "dump(rows);"),
			loader: "ts",
		}));
	},
});
await import(file);
