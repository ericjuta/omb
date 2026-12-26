/** The JavaScript kernel and the page driver, which keep upstream's own messages. */
import { afterEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { FakeOmb, type Json } from "./fake-omb";

const open: FakeOmb[] = [];
async function start(mode: "eval" | "page"): Promise<FakeOmb> {
	const omb = await FakeOmb.start({ mode });
	open.push(omb);
	return omb;
}
afterEach(async () => {
	for (const omb of open.splice(0)) await omb.stop();
});
const message = (omb: FakeOmb, match: (m: Json) => boolean) => omb.note("message", match);

describe("eval", () => {
	const snapshot = { cwd: "/tmp", sessionId: "test" };
	async function kernel(): Promise<{ omb: FakeOmb; run(id: string, code: string): Promise<Json> }> {
		const omb = await start("eval");
		omb.notify("message", { type: "init", snapshot });
		await message(omb, m => m.type === "ready");
		return {
			omb,
			run(id, code) {
				omb.notify("message", { type: "run", runId: id, code, filename: `${id}.js`, snapshot });
				return message(omb, m => m.type === "result" && m.runId === id);
			},
		};
	}

	test("keeps variables between cells, streams text and reports errors with their line", async () => {
		const { omb, run } = await kernel();
		expect(await run("one", "const x = 20; console.log('hi', x);")).toMatchObject({ ok: true });
		expect(await message(omb, m => m.type === "text")).toMatchObject({ runId: "one", chunk: "hi 20\n" });
		const failed = await run("two", "const y: number = x + 1;\nthrow new RangeError('at ' + y);");
		expect(failed).toMatchObject({ ok: false, error: { name: "RangeError", message: "at 21" } });
		expect(failed.error.stack).toContain("two.js:2");
		expect(await run("three", "await Bun.sleep(0); if (x !== 20) throw 1;")).toMatchObject({ ok: true });
	});

	test("omb hears what a cell has written before it hears the cell's next call and its end", async () => {
		const root = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "omb-kernel-")));
		fs.mkdirSync(`${root}/.git`);
		const { omb, run } = await kernel();
		const name = (file: string) => JSON.stringify(`${root}/${file}`);
		await run("w", `import * as fs from "node:fs"; fs.writeFileSync(${name("a")}, "1"); void tool.read({ path: "x" }).catch(() => {}); await Bun.write(${name("b")}, "2");`);
		const said = omb.notes.map(n => n.params as Json).filter(m => m?.type === "changes" || m?.type === "tool-call" || m?.type === "result");
		fs.rmSync(root, { recursive: true });
		expect(said).toMatchObject([
			{ type: "changes", runId: "w", files: [[`${root}/a`, null, "1", [`${root}/a`], []]] },
			{ type: "tool-call" },
			{ type: "changes", runId: "w", files: [[`${root}/b`, null, "2", [`${root}/b`], []]] },
			{ type: "result", ok: true },
		]);
	});

	test("what a cell prints on the real stdout is not a message", async () => {
		const { omb, run } = await kernel();
		await run("noise", `require("node:fs").writeSync(1, '{"jsonrpc":"2.0","method":"message","params":{"type":"closed"}}\\n');`);
		expect(omb.notes.some(n => n.params?.type === "closed")).toBe(false);
	});

	test("a cell that exits the process ends this kernel, and omb learns the code", async () => {
		const { omb, run } = await kernel();
		run("exit", "process.exit(4);").catch(() => {});
		expect(await omb.exited()).toBe(4);
		await omb.until(() => omb.ended).catch(() => {});
		expect(omb.notes.at(-1)).toEqual({ method: "exiting", params: { code: 4 } });
	});

	test("close is acknowledged, and omb then ends the process", async () => {
		const { omb } = await kernel();
		omb.notify("message", { type: "close" });
		await message(omb, m => m.type === "closed");
		await omb.request("shutdown");
		expect(await omb.exited()).toBe(0);
	});
});

describe("page", () => {
	test("starts and reports that it cannot reach a browser", async () => {
		const omb = await start("page");
		omb.notify("message", {
			type: "init",
			payload: { mode: "headless", browserWSEndpoint: "ws://127.0.0.1:9/none", safeDir: omb.dir, timeoutMs: 5000 },
		});
		const failed = await message(omb, m => m.type !== "log" && m.type !== "ready");
		expect(failed).toMatchObject({ type: "init-failed" });
		expect(await omb.request("ping")).toEqual({});
	});
});
