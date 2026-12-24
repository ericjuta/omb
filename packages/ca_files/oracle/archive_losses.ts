/** Records what is left of modes, dates, links and empty directories when upstream writes one file into an archive. See ../PARITY.md for how to run it. */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { resetSettingsForTest, Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import type { ToolSession } from "@oh-my-pi/pi-coding-agent/tools";
import { WriteTool } from "@oh-my-pi/pi-coding-agent/tools/write";

const cwd = path.join(process.env.HOME!, "w");
fs.rmSync(cwd, { recursive: true, force: true });
fs.mkdirSync(path.join(cwd, "in", "empty"), { recursive: true });
fs.writeFileSync(path.join(cwd, "in", "run.sh"), "#!/bin/sh\necho hi\n", { mode: 0o755 });
fs.writeFileSync(path.join(cwd, "in", "plain.txt"), "plain\n", { mode: 0o600 });
fs.symlinkSync("run.sh", path.join(cwd, "in", "link"));
const made = Bun.spawnSync(["tar", "--sort=name", "--mtime=2001-02-03 04:05:06Z", "--owner=0", "--group=0", "--numeric-owner", "--format=ustar", "-cf", path.join(cwd, "a.tar"), "-C", path.join(cwd, "in"), "empty", "link", "plain.txt", "run.sh"]);
if (made.exitCode !== 0) throw new Error(made.stderr.toString());

/** Name, mode, kind, target and text of each member, and whether its date is still that of 2001. */
function members(file: string) {
	const b = fs.readFileSync(file);
	const field = (at: number, from: number, size: number) => b.toString("latin1", at + from, at + from + size).replace(/\0.*$/s, "").trim();
	const out: unknown[] = [];
	for (let at = 0; at + 512 <= b.length && b[at] !== 0; ) {
		const size = Number.parseInt(field(at, 124, 12) || "0", 8);
		out.push([field(at, 0, 100), Number.parseInt(field(at, 100, 8), 8).toString(8), field(at, 156, 1), field(at, 157, 100), b.toString("utf8", at + 512, at + 512 + size), Number.parseInt(field(at, 136, 12) || "0", 8) === 981173106 ? "old date" : "other date"]);
		at += 512 + Math.ceil(size / 512) * 512;
	}
	return out;
}
const before = { tar: fs.readFileSync(path.join(cwd, "a.tar")).toString("base64"), members: members(path.join(cwd, "a.tar")) };
resetSettingsForTest();
await Settings.init({ inMemory: true, cwd });
const session = { cwd, hasUI: false, enableLsp: false, getSessionFile: () => null, getSessionSpawns: () => "*", settings: Settings.isolated({}) } as unknown as ToolSession;
await new WriteTool(session).execute("w", { path: "a.tar:new.txt", content: "new\n" });
const record = { before: before.members, tar: before.tar, after: members(path.join(cwd, "a.tar")) };
fs.writeFileSync(process.argv[2]!, `${JSON.stringify(record)}\n`);
console.log(JSON.stringify({ before: record.before, after: record.after }, null, 1));
process.exit(0);
