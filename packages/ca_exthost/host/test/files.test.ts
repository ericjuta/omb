/** The files of an extension and their digest: found without running anything, and checked again before it runs. */
import { afterEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { FakeOmb, type Json } from "./fake-omb";

const open: FakeOmb[] = [];
afterEach(async () => {
	for (const omb of open.splice(0)) await omb.stop();
});

async function project(files: Record<string, string>): Promise<{ omb: FakeOmb; dir: string; put(name: string, text: string): void; look(...names: string[]): Promise<Json[]> }> {
	const omb = await FakeOmb.start();
	open.push(omb);
	const dir = path.join(fs.realpathSync(omb.dir), "project");
	const put = (name: string, text: string): void => {
		fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
		fs.writeFileSync(path.join(dir, name), text);
	};
	for (const [name, text] of Object.entries(files)) put(name, text);
	return {
		omb,
		dir,
		put,
		look: async (...names) => (await omb.request("ext.files", { cwd: dir, extensions: names.map(name => path.join(dir, name)) })).extensions,
	};
}
const RUNS = 'require("node:fs").writeFileSync(__dirname + "/ran", "");\n';

describe("the files of an extension", () => {
	test("are found over every kind of import, and none runs", async () => {
		const p = await project({
			"a.ts": `${RUNS}import { b } from "./b";\nimport type { T } from "./types";\nimport data from "./data.json";\nconst c = require("./c.cjs");\nexport { d } from "./sub";\nexport default async () => { await import("./lazy.js"); await import("pkg"); require.resolve("./gone"); };\n`,
			"b.ts": `${RUNS}import "./b2.mjs";\nexport const b = 1;\n`,
			"b2.mjs": 'import "node:path"; import "bun"; import "@oh-my-pi/pi-coding-agent"; import "./a";\n',
			"types.ts": "export type T = 1;\n",
			"data.json": "{}\n",
			"c.cjs": `${RUNS}require("./c2");\n`,
			"c2.js": "module.exports = 1;\n",
			"sub/index.ts": 'export { d } from "./d";\n',
			"sub/d.tsx": "export const d = <b/>;\n",
			"lazy.js": "",
			"node_modules/pkg/package.json": '{"name":"pkg","main":"main.js"}',
			"node_modules/pkg/main.js": 'module.exports = require("./more");\n',
			"node_modules/pkg/more.js": "",
			"other.ts": RUNS,
		});
		const [found] = await p.look("a.ts");
		const names = found.files.map((file: string) => path.relative(p.dir, file));
		for (const name of ["a.ts", "b.ts", "b2.mjs", "data.json", "c.cjs", "c2.js", "sub/index.ts", "sub/d.tsx", "lazy.js", "node_modules/pkg/main.js", "node_modules/pkg/more.js"]) expect(names).toContain(name);
		expect(names).not.toContain("other.ts");
		expect(names).not.toContain("ran");
		expect(fs.existsSync(path.join(p.dir, "ran"))).toBe(false);
		expect(found.digest).toMatch(/^[0-9a-f]{64}$/);
	});

	test("change the digest with any content, and with a file that appears", async () => {
		const p = await project({ "a.ts": 'import "./b"; import "./later"; export default () => {};\n', "b.ts": 'const c = require("./c.cjs");\n', "c.cjs": "1;\n", "other.ts": "" });
		const digest = async () => (await p.look("a.ts"))[0].digest;
		const seen = [await digest()];
		expect(await digest()).toBe(seen[0]);
		p.put("other.ts", "2;\n");
		expect(await digest()).toBe(seen[0]);
		for (const [name, text] of [["a.ts", 'import "./b"; import "./later"; export default () => 1;\n'], ["c.cjs", "2;\n"], ["later.ts", ""], ["later.ts", "1;\n"]] as const) {
			p.put(name, text);
			const next = await digest();
			expect(seen).not.toContain(next);
			seen.push(next);
		}
	});

	test("are told apart, also when one cannot be read or parsed", async () => {
		const p = await project({ "broken.ts": "export default function (\n", "fine.ts": "" });
		const [broken, gone, fine] = await p.look("broken.ts", "gone.ts", "fine.ts");
		expect(broken.digest).toBeDefined();
		expect(gone.digest).toBeUndefined();
		expect(gone.error).toContain("ENOENT");
		expect(fine.files).toHaveLength(1);
	});
});

test("an extension whose files changed after they were looked at does not run", async () => {
	const p = await project({ "a.ts": `import "./b";\nexport default () => {};\n`, "b.ts": "", "c.ts": "export default () => {};\n" });
	const [a, c] = await p.look("a.ts", "c.ts");
	p.put("b.ts", RUNS);
	const open = { settings: null, sessionManager: null, modelRegistry: null, session: "s", cwd: p.dir, agentDir: p.dir };
	const opened = await p.omb.request("session.open", { ...open, extensions: [a.path, c.path], digests: { [a.path]: a.digest, [c.path]: c.digest } });
	expect(opened.extensions.map((e: Json) => e.path)).toEqual([c.path]);
	expect(opened.errors).toEqual([{ path: a.path, error: "Failed to load extension: its files have changed since they were allowed" }]);
	expect(fs.existsSync(path.join(p.dir, "ran"))).toBe(false);
});
