/** Whatever an extension does, its host is gone soon after omb is. */
import { afterEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { hostFile } from "./fake-omb";
import { openSession, type TestSession } from "./session";
import { scratchEnv } from "../build/scratch";

const open: TestSession[] = [];
afterEach(async () => {
	for (const started of open.splice(0)) await started.omb.stop();
});

const LOOPS: Record<string, string> = {
	"a loop": "for (;;) {}",
	"a loop that allocates": "let a = []; for (;;) { a.push({ x: 1 }); if (a.length > 1e6) a = []; }",
	"a program it waits for": 'const { spawnSync } = require("node:child_process"); for (;;) spawnSync("sleep", ["2"]);',
	"a loop after reading stdin": 'process.stdin.on("data", () => {}); process.stdin.resume(); await Bun.sleep(50); for (;;) {}',
	"a loop after closing stdin": "process.stdin.destroy(); await Bun.sleep(50); for (;;) {}",
};

describe("the host ends with omb", () => {
	for (const [name, body] of Object.entries(LOOPS)) {
		test(`in ${name}`, async () => {
			const s = await openSession({
				files: { "ext.ts": `export default pi => { pi.registerCommand("go", { handler: async (args, ctx) => { pi.appendEntry("began", {}); ${body} } }); }` },
				extensions: ["ext.ts"],
			});
			open.push(s);
			s.omb.request("command.run", { session: s.id, name: "go", args: "" }).catch(() => {});
			await s.omb.note("session.appendEntry");
			await Bun.sleep(300);
			expect(s.omb.proc.exitCode).toBeNull();
			const before = performance.now();
			await s.omb.dropLife();
			await s.omb.proc.exited;
			expect(s.omb.proc.signalCode).toBe("SIGKILL");
			expect(performance.now() - before).toBeLessThan(3000);
		});
	}

	test("together with the programs that an extension has started", async () => {
		const s = await openSession({
			files: { "ext.ts": `import { spawn } from "node:child_process";
				export default pi => { pi.registerCommand("go", { handler: async () => {
					const inside = spawn("sh", ["-c", "sleep 60 & echo $!; wait"], { stdio: ["ignore", "pipe", "ignore"] });
					inside.stdout.once("data", data => pi.appendEntry("began", [inside.pid, Number(String(data))]));
				} }); }` },
			extensions: ["ext.ts"],
		});
		open.push(s);
		await s.omb.request("command.run", { session: s.id, name: "go", args: "" });
		const pids: number[] = (await s.omb.note("session.appendEntry")).data;
		const alive = (pid: number) => {
			try {
				return !/^State:\s+Z/m.test(fs.readFileSync(`/proc/${pid}/status`, "utf8"));
			} catch {
				return false;
			}
		};
		expect(pids.map(alive)).toEqual([true, true]);
		await s.omb.dropLife();
		await s.omb.proc.exited;
		for (let i = 0; i < 40 && pids.some(alive); i++) await Bun.sleep(50);
		expect(pids.map(alive)).toEqual([false, false]);
	});

	test("before omb has opened a pipe", async () => {
		const dir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/var/tmp", "omb-exthost-life-"));
		try {
			for (const name of ["in", "out", "ans"]) Bun.spawnSync(["mkfifo", path.join(dir, name)]);
			const host = Bun.spawn([process.execPath, hostFile, "ext", dir], { cwd: dir, env: scratchEnv(dir), stdin: "pipe", stdout: "ignore", stderr: "ignore" });
			await Bun.sleep(1500);
			expect(host.exitCode).toBeNull();
			await host.stdin.end();
			await host.exited;
			expect(host.signalCode).toBe("SIGKILL");
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
