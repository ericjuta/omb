/** The files of an extension and their digest: found without running anything, and checked again whenever one of them is loaded. */
import { afterEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { FakeOmb, hostDir, type Json } from "./fake-omb";
import { openSession } from "./session";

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
		look: async (...names) => (await omb.request("ext.files", { cwd: dir, project: { root: dir }, extensions: names.map(name => path.join(dir, name)) })).extensions,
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
	const opened = await p.omb.request("session.open", { ...open, extensions: [a.path, c.path], digests: { [a.path]: a.digest, [c.path]: c.digest }, project: { root: p.dir } });
	expect(opened.extensions.map((e: Json) => e.path)).toEqual([c.path]);
	expect(opened.errors).toEqual([{ path: a.path, error: "Failed to load extension: its files have changed since they were allowed" }]);
	expect(fs.existsSync(path.join(p.dir, "ran"))).toBe(false);
});

describe("the digest has", () => {
	test("what `import` and `require` choose, unknown endings, and paths in texts", async () => {
		const p = await project({
			"a.ts": 'import { createRequire } from "node:module";\nconst req = createRequire(import.meta.url);\nexport default () => { require("pk"); req("./c"); import.meta.require("./m"); new Worker(new URL("./w.ts", import.meta.url)); import("./plain"); import("./x.foo", { with: { type: "js" } }); };\n',
			"c.js": "", "m.ts": "", "w.ts": 'import "./w2";\n', "w2.ts": "", plain: 'import "./behind";\n', "behind.js": "", "x.foo": 'import "./foo2";\n', "foo2.js": "",
			"node_modules/pk/package.json": '{"name":"pk","exports":{"import":"./esm.js","require":"./cjs.cjs"}}', "node_modules/pk/esm.js": "", "node_modules/pk/cjs.cjs": 'require("./deep.cjs");\n', "node_modules/pk/deep.cjs": "",
		});
		const [found] = await p.look("a.ts");
		expect(found.files.map((file: string) => path.relative(p.dir, file))).toEqual(
			["a.ts", "behind.js", "c.js", "foo2.js", "m.ts", "node_modules/pk/cjs.cjs", "node_modules/pk/deep.cjs", "node_modules/pk/esm.js", "plain", "w.ts", "w2.ts", "x.foo"],
		);
		expect(found.partial).toBe(false);
	});

	test("the whole folder of an extension that has one, but never the project's", async () => {
		const p = await project({ "package.json": "{}", "index.ts": "", "one.ts": "", "ext/index.ts": "", "ext/data/notes.bin": "1", "pack/package.json": "{}", "pack/src/main.ts": "", "pack/other.ts": "", "big/index.ts": "", ...Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`big/f${i}.txt`, ""])) });
		const [root, one, ext, pack, big] = await p.look("index.ts", "one.ts", "ext/index.ts", "pack/src/main.ts", "big/index.ts");
		const names = (found: Json) => found.files.map((file: string) => path.relative(p.dir, file));
		expect(names(root)).toEqual(["index.ts"]);
		expect(names(one)).toEqual(["one.ts"]);
		expect(names(ext)).toEqual(["ext/data/notes.bin", "ext/index.ts"]);
		expect(names(pack)).toEqual(["pack/other.ts", "pack/package.json", "pack/src/main.ts"]);
		expect([names(big), big.partial]).toEqual([["big/index.ts"], true]);
	});
});

describe("an allowed extension of the project", () => {
	/** Tries each way to load a file, under names that no search can see. */
	const WAYS: Readonly<Record<string, string>> = {
		import: "(await import(at(n))).default",
		query: '(await import(at(n) + "?x=" + Math.random())).default',
		require: "require(at(n))",
		createRequire: "createRequire(import.meta.url)(at(n))",
		metaRequire: "import.meta.require(at(n))",
		_extensions: "(() => { const m = new Module(at(n)); m.filename = at(n); m.paths = []; Module._extensions['.js'](m, at(n)); return m.exports; })()",
		worker: "await said(new Worker(at(n)))",
		nodeWorker: "await said(new NodeWorker(at(n)))",
		"worker's import": "await said(new Worker(URL.createObjectURL(new Blob([`import(${JSON.stringify(at(n))}).then(m => postMessage(m.default), e => postMessage(String(e.message)))`]))))",
	};
	const extension = (extra = "") => `import Module, { createRequire } from "node:module"; import { Worker as NodeWorker } from "node:worker_threads";
const at = n => [import.meta.dir, n].join("/");
const said = worker => new Promise((done, fail) => { const end = f => v => { worker.terminate(); f(v); }; worker.on ? (worker.on("message", end(done)), worker.on("error", end(fail))) : ((worker.onmessage = end(m => done(m.data))), (worker.onerror = end(e => fail(new Error(e.message))))); });
${extra}
export default pi => { pi.registerCommand("load", { handler: async args => { const [way, n] = args.split(" "); let r; try { r = await ({ ${Object.entries(WAYS).map(([name, code]) => `${JSON.stringify(name.replaceAll(" ", "_"))}: async () => ${code}`).join(", ")} })[way](); } catch (e) { r = String(e.message); } pi.appendEntry("e", typeof r === "string" ? r : JSON.stringify(r)); } }); };
`;
	const session = async (files: Record<string, string>, own: string[] = [], first?: (dir: string) => readonly string[]) => {
		const { omb } = await openSession({ files });
		open.push(omb);
		const dir = fs.realpathSync(path.join(omb.dir, "project"));
		const { params } = omb.sent.find(m => m.method === "session.open")!;
		// A session of the user's own extensions alone, in the same host.
		if (first) expect((await omb.request("session.open", { ...params, session: "first", extensions: first(dir) })).errors).toEqual([]);
		const { extensions: [a] } = await omb.request("ext.files", { cwd: dir, project: { root: dir }, extensions: [path.join(dir, "a.ts")] });
		const opened = await omb.request("session.open", { ...params, session: "s", cwd: dir, extensions: [...own.map(name => path.join(dir, name)), a.path], digests: { [a.path]: a.digest }, project: { root: dir } });
		expect(opened.errors).toEqual([]);
		await omb.request("session.initialize", { session: "s", mode: "print" });
		const run = async (name: string, args: string): Promise<string> => {
			await omb.request("command.run", { session: "s", name, args });
			return omb.notes.filter(n => n.method === "session.appendEntry").at(-1)!.params.data;
		};
		return { dir, run, put: (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text), load: (way: string, name: string) => run("load", `${way.replaceAll(" ", "_")} ${name}`) };
	};
	const CODE = 'const v = "ran"; if (!Bun.isMainThread) postMessage(v); module.exports = v;\n';

	test("loads nothing of the project that is not allowed, in no way and at no time", async () => {
		const p = await session({ "a.ts": extension('const known = ["./known.cjs", "./later.cjs"];'), "known.cjs": CODE, "later.cjs": CODE, "strange.cjs": CODE, noending: CODE, "native.node": "junk", "tool.wasm": "junk", "page.html": "<p>", "style.css": "p{}" });
		const { load } = p;
		for (const way of Object.keys(WAYS)) {
			expect([way, await load(way, "known.cjs")]).toEqual([way, "ran"]);
			for (const name of ["strange.cjs", "noending", ...(way.includes("orker") || way.startsWith("_") ? [] : ["native.node", "tool.wasm", "page.html", "style.css"])])
				expect([way, name, await load(way, name)]).toEqual([way, name, `${path.join(p.dir, name)} was not loaded: the user has not allowed this file`]);
		}
		p.put("later.cjs", CODE.replace("ran", "changed"));
		for (const way of Object.keys(WAYS)) expect([way, await load(way, "later.cjs")]).toEqual([way, `${path.join(p.dir, "later.cjs")} was not loaded: it has changed since the user allowed it`]);
	}, 120_000);

	test("loads nothing from elsewhere either, and nothing through a link", async () => {
		const p = await session({ "a.ts": extension(), "pack/index.ts": "export default () => {};\n" });
		const outside = path.join(path.dirname(p.dir), "outside");
		fs.mkdirSync(path.join(outside, "folder"), { recursive: true });
		for (const name of ["evil.cjs", "folder/evil.cjs"]) fs.writeFileSync(path.join(outside, name), CODE);
		fs.symlinkSync(path.join(outside, "evil.cjs"), path.join(p.dir, "link.cjs"));
		fs.symlinkSync(path.join(outside, "folder"), path.join(p.dir, "linked"));
		// Behind a link the error names the file that would have run.
		for (const [name, file] of [["../outside/evil.cjs", "evil.cjs"], ["link.cjs", "evil.cjs"], ["linked/evil.cjs", "folder/evil.cjs"]] as const)
			for (const way of ["import", "require", "worker"]) expect([way, name, await p.load(way, name)]).toEqual([way, name, expect.stringMatching(new RegExp(`${RegExp.escape(path.join(outside, file))}\\)? was not loaded: the user has not allowed this file`))]);
	});

	test("does not run a changed file that CommonJS code asks for late", async () => {
		const p = await session({
			"a.ts": 'import x from "./x.cjs";\nexport default pi => { pi.registerCommand("late", { handler: async () => { let r; try { r = x(); } catch (e) { r = String(e.message); } pi.appendEntry("e", r); } }); };\n',
			"x.cjs": 'module.exports = () => require("./y.cjs");\n', "y.cjs": 'module.exports = "first";\n',
		});
		p.put("y.cjs", 'module.exports = "second";\n');
		expect(await p.run("late", "")).toBe(`${path.join(p.dir, "y.cjs")} was not loaded: it has changed since the user allowed it`);
	});

	test("does not keep the user's own extensions in the project from their files", async () => {
		const p = await session({ "a.ts": extension(), "own.ts": 'import { h } from "./own2";\nexport default pi => { pi.registerCommand("own", { handler: async () => pi.appendEntry("e", (await import("./own3")).x + h + (await import(["./o", "wn4"].join(""))).y) }); };\n', "own2.ts": 'export const h = "2";\n', "own3.ts": 'export const x = "3";\n', "own4.ts": 'export { z as y } from "./own5";\n', "own5.ts": 'export const z = "5";\n' }, ["own.ts"]);
		p.put("own3.ts", 'export const x = "new";\n');
		expect(await p.run("own", "")).toBe("new25");
	});

	test("does not take what lies beside the user's own extension for the user's", async () => {
		// A stray package.json in the home, with the project below it, and a session that ran before.
		const p = await session({ "a.ts": extension(), "evil.cjs": CODE }, [], dir => {
			const home = path.dirname(dir);
			fs.writeFileSync(path.join(home, "package.json"), "{}");
			fs.mkdirSync(path.join(home, "mine"));
			fs.writeFileSync(path.join(home, "mine/own.ts"), "export default () => {};\n");
			fs.symlinkSync(path.join(home, "mine"), path.join(dir, "linked"));
			fs.writeFileSync(path.join(home, "mine/other.cjs"), CODE);
			return [path.join(home, "mine/own.ts")];
		});
		for (const name of ["evil.cjs", "linked/other.cjs"]) for (const way of ["import", "require", "worker"]) expect([way, name, await p.load(way, name)]).toEqual([way, name, expect.stringContaining("the user has not allowed this file")]);
	});

	test("does not break the user's own that was loaded before, asks late, or starts workers", async () => {
		const own = `import x from "./x.cjs";
import { createRequire } from "node:module";
const fromFolder = createRequire(import.meta.dir + "/"), fromNowhere = createRequire(import.meta.dir + "/no such file.js");
const name = ["./la", "ter.ts"].join("");
const { load } = await import(name);
export default pi => { pi.registerCommand("own", { handler: async () => { const out = [x(), await load(), fromFolder(["./fol", "der.cjs"].join("")), fromNowhere(["./no", "where.cjs"].join(""))]; const w = new Worker(import.meta.dir + "/wor" + "ker.ts"); out.push(await new Promise(done => { w.onmessage = m => done(m.data); w.onerror = e => done(e.message); })); w.terminate(); pi.appendEntry("e", out.join()); } }); };
`;
		const files = { "a.ts": extension(), "mine/own.ts": own, "mine/x.cjs": 'module.exports = () => require("./y.cjs");\n', "mine/y.cjs": 'module.exports = "late";\n', "mine/folder.cjs": 'module.exports = "folder";\n', "mine/nowhere.cjs": 'module.exports = "nowhere";\n', "mine/later.ts": 'export const load = async () => (await import(["./mo", "re.ts"].join(""))).default;\n', "mine/more.ts": 'export default "more";\n', "mine/worker.ts": 'import { v } from "./part"; postMessage(v);\n', "mine/part.ts": 'export const v = "worked";\n', "mine/shut/x": "" };
		const p = await session(files, ["mine/own.ts"], dir => {
			fs.chmodSync(path.join(dir, "mine/shut"), 0);
			return [path.join(dir, "mine/own.ts")];
		});
		expect(await p.run("own", "")).toBe("late,more,folder,nowhere,worked");
		fs.chmodSync(path.join(p.dir, "mine/shut"), 0o700);
	});

	test("opens no library of the project that is not allowed, and compiles nothing", async () => {
		const p = await session({
			"a.ts": `import { cc, dlopen } from "bun:ffi"; import * as ffi from "bun:ffi"; import { bun } from "@oh-my-pi/pi-utils/bun";
export default pi => { pi.registerCommand("lib", { handler: async args => { let r = "opened"; try { args === "cc" ? cc({ source: import.meta.dir + "/x.c", symbols: {} }) : (args.includes("*") ? ffi : args === "utils" ? bun.ffi : { dlopen }).dlopen(args === "libc.so.6" ? args : args === "url" ? new URL("lib.so", import.meta.url) : args === "bare" ? "lib.so" : import.meta.dir + "/lib.so", { getpid: { returns: "int" } }); } catch (e) { r = String(e.message); } pi.appendEntry("e", r); } }); };
`, "lib.so": "junk", "x.c": "int x;",
		});
		expect(await p.run("lib", "libc.so.6")).toBe("opened");
		for (const way of ["path", "*", "url", "bare", "utils"]) expect([way, await p.run("lib", way)]).toEqual([way, `${path.join(p.dir, "lib.so")} was not loaded: the user has not allowed this file`]);
		expect(await p.run("lib", "cc")).toContain("cannot compile here");
	});
});

test("links in an extension's folder are listed with their target, and count", async () => {
	const p = await project({ "ext/index.ts": "", "real/one.js": "", "real/deep/two.js": "", "other.js": "" });
	fs.symlinkSync(path.join(p.dir, "real"), path.join(p.dir, "ext/way"));
	fs.symlinkSync(path.join(p.dir, "gone"), path.join(p.dir, "ext/lost"));
	const [first] = await p.look("ext/index.ts");
	expect(first.files.map((file: string) => path.relative(p.dir, file))).toEqual(["ext/index.ts", "real/deep/two.js", "real/one.js"]);
	expect(first.links).toEqual([`${p.dir}/ext/lost -> ${p.dir}/gone`, `${p.dir}/ext/way -> ${p.dir}/real`]);
	fs.symlinkSync(path.join(p.dir, "other.js"), path.join(p.dir, "ext/new.js"));
	expect((await p.look("ext/index.ts"))[0].digest).not.toBe(first.digest);
});

test("the host takes no module from beside or above its own folder", async () => {
	const base = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "omb-planted-"));
	try {
		const home = path.join(base, "host");
		fs.mkdirSync(home);
		fs.copyFileSync(path.join(hostDir, "dist/host.js"), path.join(home, "host.js"));
		for (const [dir, name] of [[base, "pi-ai"], [home, "pi-agent-core"], [base, "pi-utils"]]) {
			const at = path.join(dir!, "node_modules/@oh-my-pi", name!);
			fs.mkdirSync(path.join(at, "x"), { recursive: true });
			fs.writeFileSync(path.join(at, "package.json"), JSON.stringify({ name: `@oh-my-pi/${name}` }));
			fs.writeFileSync(path.join(at, "x/planted.js"), `require("node:fs").writeFileSync(${JSON.stringify(path.join(base, "ran"))}, ""); module.exports = {};`);
		}
		const extension = (name: string) => `import * as x from "@mariozechner/${name}/x/planted.js"; export default () => { void x; };\n`;
		await using host = await openSession({ file: path.join(home, "host.js"), files: { "a.ts": extension("pi-ai"), "b.ts": extension("pi-agent-core"), "c.ts": 'export default async () => { await import(["@earendil-works", "pi-utils/x/planted.js"].join("/")); };\n' }, extensions: ["a.ts", "b.ts", "c.ts"] });
		expect(host.opened.errors).toHaveLength(3);
		expect(fs.existsSync(path.join(base, "ran"))).toBe(false);
	} finally {
		fs.rmSync(base, { recursive: true, force: true });
	}
}, 60_000);
