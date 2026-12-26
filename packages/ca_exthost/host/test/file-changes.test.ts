/** What the recorder of a JavaScript kernel (`src/file-changes.ts`) says of a cell's writes, and that the cell notices nothing. */
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { recordChanges, takeChanges, trackedBuiltin } from "../src/file-changes";

const fs: typeof import("node:fs") = require("node:fs");
const real = { ...fs, promises: { ...fs.promises }, bunWrite: Bun.write };
const top = real.realpathSync(real.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "omb-changes-")));
const root = `${top}/work`;
real.mkdirSync(`${root}/.git`, { recursive: true });
real.mkdirSync(`${root}/node_modules`);
real.mkdirSync(`${top}/out`);
const at = (name: string) => `${root}/${name}`;
const taken = () => takeChanges().map(([file, before, after]) => [path.relative(root, file), before, after]);
const foreign = (name: string, text: string) => spawnSync("sh", ["-c", 'printf %s "$1" > "$2"', "sh", text, at(name)]);
recordChanges();
process.on("exit", () => real.rmSync(top, { recursive: true, force: true }));

test("what somebody else writes between two writes of a cell is in neither", async () => {
	fs.writeFileSync(at("a"), "1\n");
	fs.appendFileSync(at("a"), "2\n");
	foreign("a", "foreign\n1\n2\n");
	await fs.promises.appendFile(at("a"), "3\n");
	expect(taken()).toEqual([
		["a", null, "1\n2\n"],
		["a", "foreign\n1\n2\n", "foreign\n1\n2\n3\n"],
	]);
	// An operation during which somebody else wrote does not say what its cell wrote.
	const slow = fs.promises.writeFile(at("a"), "mine\n");
	const until = Date.now() + 200;
	while (Date.now() < until);
	foreign("a", "theirs\n");
	await slow;
	expect(taken()).toEqual([]);
	// The same for what other code can run beside: it counts only when the file holds what was to be expected.
	const beside = async (write: () => Promise<unknown>) => {
		const done = write();
		const end = Date.now() + 100;
		while (Date.now() < end);
		foreign("a", "theirs again\n");
		await done;
		return taken();
	};
	fs.writeFileSync(at("t"), "t");
	taken();
	expect(await beside(() => fs.promises.copyFile(at("t"), at("a")))).toEqual([]);
	expect(await beside(() => Bun.write(at("a"), new TextEncoder().encode("bytes")))).toEqual([]);
	expect(await beside(() => Bun.write(at("a"), new Response("unknown")))).toEqual([]);
	expect(await beside(() => fs.promises.truncate(at("a"), 1))).toEqual([]);
	expect(await beside(() => fs.promises.rename(at("t"), at("a")))).toEqual([["t", "t", null]]);
	const both = [fs.promises.writeFile(at("a"), "one"), fs.promises.appendFile(at("a"), "two")];
	await Promise.all(both);
	expect(taken()).toEqual([]);
});

test("every way to change a file by its name", async () => {
	const { writeFile } = trackedBuiltin("node:fs/promises", await import("node:fs/promises")) as typeof import("node:fs/promises");
	await writeFile(at("p"), new TextEncoder().encode("p"));
	await new Promise<void>((done, failed) => fs.writeFile(at("c"), "c", error => (error ? failed(error) : done())));
	await promisify(fs.appendFile)(at("c"), "d");
	await Bun.write(at("b"), "b");
	await Bun.write(Bun.file(at("b2")), Bun.file(at("b")));
	await Bun.file(at("b3")).write("b3");
	fs.copyFileSync(at("c"), at("c2"));
	fs.linkSync(at("c"), at("c3"));
	fs.truncateSync(at("c2"), 1);
	expect(taken()).toEqual([
		["p", null, "p"],
		["c", null, "cd"],
		["b", null, "b"],
		["b2", null, "b"],
		["b3", null, "b3"],
		["c2", null, "c"],
		["c3", null, "cd"],
	]);
	fs.renameSync(at("p"), at("q"));
	await Bun.file(at("b")).delete();
	await fs.promises.unlink(at("b2"));
	fs.rmSync(at("b3"));
	expect(taken()).toEqual([
		["p", "p", null],
		["q", null, "p"],
		["b", "b", null],
		["b2", "b", null],
		["b3", "b3", null],
	]);
	fs.mkdirSync(at("d/e"), { recursive: true });
	fs.writeFileSync(at("d/e/f"), "f");
	fs.cpSync(at("d"), at("d2"), { recursive: true });
	fs.renameSync(at("d"), at("d3"));
	await fs.promises.rm(at("d2"), { recursive: true });
	expect(taken()).toEqual([["d3/e/f", null, "f"]]);
});

test("what is no text of a checkout, and what stays open, is not recorded", async () => {
	fs.writeFileSync(at("bin"), new Uint8Array([0, 1]));
	fs.writeFileSync(at("latin"), new Uint8Array([255]));
	fs.writeFileSync(at("big"), "x".repeat((4 << 20) + 1));
	fs.writeFileSync(`${top}/out/x`, "x");
	fs.writeFileSync(at("node_modules/x"), "x");
	const file = fs.openSync(at("fd"), "w");
	fs.writeFileSync(file, "x");
	fs.closeSync(file);
	fs.symlinkSync("fd", at("link"));
	fs.unlinkSync(at("link"));
	fs.readFileSync(at("fd"));
	expect(taken()).toEqual([]);
	fs.symlinkSync("fd", at("link"));
	fs.writeFileSync(at("link"), "y");
	fs.writeFileSync(`${root}/d3/../fd`, "z");
	// omb looks at the names that the cell used.
	expect(takeChanges()).toEqual([[at("fd"), "x", "z", [at("link"), `${root}/d3/../fd`], []]]);
});

test("the reading for one operation has an end", async () => {
	fs.mkdirSync(at("many"));
	for (let i = 0; i < 40; i++) real.writeFileSync(at(`many/${i}`), "y".repeat(2 << 20));
	fs.renameSync(at("many"), at("many2"));
	expect(taken()).toEqual([]);
	fs.writeFileSync(at("many2/0"), "small");
	expect(taken()).toHaveLength(1);
});

test("a cell sees the functions and errors that it would see without", async () => {
	expect([fs.writeFileSync.name, fs.writeFileSync.length, Bun.write.name]).toEqual([real.writeFileSync.name, real.writeFileSync.length, real.bunWrite.name]);
	expect(fs.promises.writeFile(at("w"), "w")).toBeInstanceOf(Promise);
	const failure = async (write: () => unknown) => {
		try {
			await write();
		} catch (error) {
			return String(error);
		}
	};
	const bad: [string, unknown, unknown?][] = [[at("no/x"), "x"], [root, "x"], [at("x"), undefined], [at("x"), "x", "no code"], [at("x"), "x", { flag: "q" }], [`${root}/\0`, "x"]];
	for (const args of bad) {
		expect(await failure(() => fs.writeFileSync(...(args as [string, string])))).toEqual(await failure(() => real.writeFileSync(...(args as [string, string]))));
		expect(await failure(() => fs.promises.writeFile(...(args as [string, string])))).toEqual(await failure(() => real.promises.writeFile(...(args as [string, string]))));
	}
	expect(await failure(() => (fs.writeFileSync as () => void)())).toEqual(await failure(() => (real.writeFileSync as () => void)()));
	// Whoever forgets a failed write hears of it as before. The test runner would take such a rejection for its own.
	const forgets = `const { recordChanges } = await import(${JSON.stringify(path.join(import.meta.dir, "../src/file-changes.ts"))});
		recordChanges();
		process.on("unhandledRejection", error => console.log(error.code));
		require("node:fs").promises.writeFile(${JSON.stringify(at("no/x"))}, "x");`;
	expect(spawnSync(process.execPath, ["-e", forgets], { encoding: "utf8" }).stdout).toBe("ENOENT\n");
});
