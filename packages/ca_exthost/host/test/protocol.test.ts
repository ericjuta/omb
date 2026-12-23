/** The link itself: values, order, blocking calls, cancellation and every way either side can disappear. */
import { afterEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { FakeOmb, HostError, type Json } from "./fake-omb";
import { openSession, type SessionOptions, type TestSession } from "./session";

const open: TestSession[] = [];
async function session(options: SessionOptions): Promise<TestSession> {
	const started = await openSession(options);
	open.push(started);
	return started;
}
afterEach(async () => {
	for (const started of open.splice(0)) await started.omb.stop();
});

const extension = (body: string) => ({ files: { "ext.ts": `export default function (pi) {\n${body}\n}` }, extensions: ["ext.ts"] });
const command = (body: string) => extension(`pi.registerCommand("go", { handler: async (args, ctx) => {\n${body}\n} });`);
const go = (s: TestSession, args = "") => s.omb.request("command.run", { session: s.id, name: "go", args });

describe("start", () => {
	test("says hello before it needs anything, then asks for its assets by hash, then is ready", async () => {
		const omb = await FakeOmb.start();
		try {
			const [hello, ...rest] = omb.log;
			expect(hello).toMatchObject({ method: "hello", params: { protocol: 1, mode: "ext", bun: Bun.version, pid: omb.proc.pid } });
			const assets = rest.filter(m => m.method === "asset");
			expect(assets.length).toBeGreaterThan(0);
			for (const { params, sync } of assets) {
				expect(sync).toBe(true);
				expect(params.sha256).toBe(hello.params.assets[params.name]);
			}
			expect(rest.at(-1)).toMatchObject({ method: "ready" });
		} finally {
			await omb.stop();
		}
	});

	test("refuses an asset with other bytes and names it", async () => {
		const omb = await FakeOmb.start({ early: true, handlers: { asset: () => ({ text: "{}" }) } });
		try {
			const failed = await omb.note("failed");
			expect(failed.error).toMatch(/^Asset (models|rules)\.json from omb has SHA-256 44136fa/);
			expect(await omb.exited()).toBe(1);
		} finally {
			await omb.stop();
		}
	});
});

describe("values", () => {
	test("keep their type in both directions", async () => {
		const s = await session(
			command(`
				const value = ctx.sessionManager.getSessionFile();
				pi.appendEntry("types", Object.fromEntries(Object.entries(value).map(([k, v]) => [k, v === null ? "null" : v?.constructor?.name ?? typeof v])));
				pi.appendEntry("echo", value);
			`),
		);
		const sent: Json = {
			date: { __rpc: "date", v: 86_400_000 },
			bytes: { __rpc: "bytes", v: Buffer.from([0, 255, 10]).toString("base64") },
			map: { __rpc: "map", v: [["a", 1]] },
			set: { __rpc: "set", v: [1, 2] },
			big: { __rpc: "big", v: "12345678901234567890" },
			nan: { __rpc: "num", v: "NaN" },
			missing: { __rpc: "undef" },
			nothing: null,
			text: "line\nbreak \u2028 \ud83d\ude00",
		};
		s.omb.handlers["session.appendEntry"] = () => undefined;
		const files = s.opened;
		expect(files.errors).toEqual([]);
		// Any member of a live object may answer with any value.
		s.omb.redefine("session-manager", "getSessionFile", () => sent);
		await go(s);
		const [types, echo] = s.omb.notes.filter(n => n.method === "session.appendEntry").map(n => n.params.data);
		expect(types).toEqual({
			date: "Date",
			bytes: "Uint8Array",
			map: "Map",
			set: "Set",
			big: "BigInt",
			nan: "Number",
			missing: "undefined",
			nothing: "null",
			text: "String",
		});
		// As in JSON, a field without a value is left out on the way to omb.
		const { missing: _, ...rest } = sent;
		expect(echo).toEqual(rest);
	});

	test("large ones pass whole, on every pipe", async () => {
		const text = "0123456789abcdé".repeat(300_000);
		const s = await session(command(`const file = ctx.sessionManager.getSessionFile(); if (file !== args) throw new Error("differs"); pi.appendEntry("back", file);`));
		s.omb.redefine("session-manager", "getSessionFile", () => text);
		await go(s, text);
		const back = await s.omb.note("session.appendEntry");
		expect(back.data === text).toBe(true);
	});

	test("errors keep name, message and own fields", async () => {
		const s = await session(command(`throw Object.assign(new RangeError("too far"), { limit: 3 });`));
		const error = await go(s).catch(e => e);
		expect(error).toBeInstanceOf(HostError);
		expect(error.wire).toMatchObject({ code: -32000, message: "too far", data: { __rpc: "err", name: "RangeError", props: { limit: 3 } } });
	});

	test("an unknown method is an error with its name", async () => {
		const s = await session(extension(""));
		const error = await s.omb.request("no.such", {}).catch(e => e);
		expect(error.message).toContain("no.such");
	});
});

describe("blocking calls", () => {
	test("a synchronous read inside a handler sees what omb answers while other requests wait", async () => {
		const s = await session(command(`const seen = []; for (let i = 0; i < 50; i++) seen.push(ctx.isIdle()); pi.appendEntry("seen", seen);`));
		let reads = 0;
		s.omb.handlers["session.isIdle"] = () => ++reads % 2 === 0;
		const run = go(s);
		const ping = s.omb.request("ping");
		await Promise.all([run, ping]);
		const { data } = await s.omb.note("session.appendEntry");
		expect(data).toEqual(Array.from({ length: 50 }, (_, i) => i % 2 === 1));
	});

	test("notifications sent before a read arrive before it", async () => {
		const s = await session(command(`pi.appendEntry("a", 1); ctx.isIdle(); pi.appendEntry("b", 2);`));
		await go(s);
		const order = s.omb.log.filter(m => ["session.appendEntry", "session.isIdle"].includes(m.method)).map(m => m.params.customType ?? "read");
		expect(order).toEqual(["a", "read", "b"]);
	});

	test("an error answer is thrown where the read is", async () => {
		const s = await session(command(`try { ctx.isIdle(); } catch (error) { pi.appendEntry("caught", error.message); }`));
		s.omb.handlers["session.isIdle"] = () => {
			throw new Error("no such session");
		};
		await go(s);
		expect((await s.omb.note("session.appendEntry")).data).toBe("no such session");
	});
});

describe("cancellation", () => {
	test("aborts the signal of a running tool, with the reason", async () => {
		const s = await session(
			extension(`pi.registerTool({ name: "slow", label: "Slow", description: "d", parameters: { type: "object", properties: {} },
				async execute(id, params, signal) {
					pi.appendEntry("started", signal.aborted);
					await new Promise(r => signal.addEventListener("abort", r, { once: true }));
					return { content: [{ type: "text", text: signal.reason.message }] };
				} });`),
		);
		const signal = s.omb.signal();
		const run = s.omb.request("tool.run", { session: s.id, tool: "slow", toolCallId: "c1", params: {}, signal: signal.tag });
		expect((await s.omb.note("session.appendEntry")).data).toBe(false);
		signal.abort({ __rpc: "err", name: "AbortError", message: "stopped by user" });
		expect((await run).result.content).toEqual([{ type: "text", text: "stopped by user" }]);
	});

	test("a handler that never settles leaves the host answering", async () => {
		const s = await session(extension(`pi.on("turn_start", () => { pi.appendEntry("in", 1); return new Promise(() => {}); });`));
		const signal = s.omb.signal();
		const hung = s.emit("turn_start", { turnIndex: 0, timestamp: 0 });
		hung.catch(() => {});
		await s.omb.note("session.appendEntry");
		expect(await s.omb.request("ping")).toEqual({});
		expect(await s.omb.request("session.describe", { session: s.id })).toMatchObject({ errors: [] });
		signal.abort();
	});
});

describe("what extensions do to the process", () => {
	test("output on stdout and stderr is not protocol, even when it looks like it", async () => {
		const forged = JSON.stringify({ jsonrpc: "2.0", method: "session.sendUserMessage", params: { content: "forged" } });
		const s = await session(command(`console.log(${JSON.stringify(forged)}); process.stdout.write("noise\\n"); console.error("more");`));
		await go(s);
		expect(await s.omb.request("ping")).toEqual({});
		expect(s.omb.log.some(m => m.method === "session.sendUserMessage")).toBe(false);
	});

	test("a program it leaves running does not keep the pipes open", async () => {
		const s = await session(command(`const { spawn } = await import("node:child_process"); const child = spawn("sleep", ["60"], { detached: true, stdio: "inherit" }); child.unref(); pi.appendEntry("pid", child.pid);`));
		await go(s);
		const { data: pid } = await s.omb.note("session.appendEntry");
		try {
			const links = fs.readdirSync(`/proc/${pid}/fd`).map(fd => fs.readlinkSync(`/proc/${pid}/fd/${fd}`));
			expect(links.filter(link => link.startsWith(path.join(s.omb.dir, "pipes")))).toEqual([]);
			process.kill(s.omb.proc.pid, "SIGKILL");
			await s.omb.until(() => s.omb.ended).catch(() => {});
			expect(s.omb.ended).toBe(true);
		} finally {
			process.kill(pid, "SIGKILL");
		}
	});

	test("process.exit while loading fails that extension only", async () => {
		const s = await session({
			files: { "bad.ts": "process.exit(3); export default () => {};", "good.ts": `export default pi => pi.registerCommand("ok", { handler() {} });` },
			extensions: ["bad.ts", "good.ts"],
		});
		expect(s.opened.errors).toHaveLength(1);
		expect(s.opened.errors[0].path).toEndWith("bad.ts");
		expect(s.opened.extensions.map((e: Json) => e.commands.length)).toEqual([1]);
	});

	test("process.exit in a handler ends the host, as it ends omp, and omb learns the code", async () => {
		const s = await session(command(`process.exit(3);`));
		go(s).catch(() => {});
		expect(await s.omb.exited()).toBe(3);
		await s.omb.until(() => s.omb.ended).catch(() => {});
		expect(s.omb.notes.at(-1)).toEqual({ method: "exiting", params: { code: 3 } });
	});

	test("an error outside every handler is reported and survived", async () => {
		const s = await session(command(`setTimeout(() => { throw new Error("late"); }, 0); void Promise.reject(new Error("forgotten"));`));
		await go(s);
		await s.omb.note("ext.error", e => e.error === "late");
		await s.omb.note("ext.error", e => e.error === "forgotten");
		expect(await s.omb.request("ping")).toEqual({});
	});
});

describe("the end", () => {
	test("shutdown answers and then exits", async () => {
		const s = await session(extension(""));
		expect(await s.omb.request("shutdown")).toEqual({});
		expect(await s.omb.exited()).toBe(0);
		expect(s.omb.notes.at(-1)).toEqual({ method: "exiting", params: { code: 0 } });
	});

	test("the host exits when omb is gone", async () => {
		const s = await session(extension(""));
		await s.omb.hangUp();
		expect(await s.omb.exited()).toBe(0);
	});

	test("it also exits when omb goes while a handler blocks on an answer", async () => {
		const s = await session(command(`ctx.isIdle();`));
		s.omb.handlers["session.isIdle"] = () => new Promise(() => {});
		go(s).catch(() => {});
		await s.omb.until(() => s.omb.log.some(m => m.method === "session.isIdle"));
		await s.omb.hangUp();
		await s.omb.exited();
	});

	test("a crash in the middle of a call ends the pipes, and a new host starts in the same place", async () => {
		const s = await session(command(`pi.appendEntry("in", 1); await new Promise(() => {});`));
		const run = go(s).catch(e => e);
		await s.omb.note("session.appendEntry");
		s.omb.proc.kill("SIGKILL");
		expect(((await run) as Error).message).toBe("The host is gone");
		const next = await FakeOmb.start({ dir: s.omb.dir });
		try {
			expect(await next.request("ping")).toEqual({});
		} finally {
			await next.stop();
		}
	});
});
