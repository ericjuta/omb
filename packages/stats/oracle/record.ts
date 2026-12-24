/**
 * Records what upstream's stats server answers over made-up sessions. See `README.md`.
 *
 *     S=$(mktemp -d); scripts/offline HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s \
 *       XDG_CACHE_HOME=$S/h OMP=<oh-my-pi checkout> bun packages/stats/oracle/record.ts [<recording>...]
 *
 * Needs Bun 1.5.0. The checkout is only read; all else happens in a new directory under the system's temporary
 * directory. With names, only those recordings are made. It refuses to run with the user's own home directory, and
 * starts every recording as a process with a clean environment and a home directory of its own.
 */
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { FIXTURES, NOW, writeSessions } from "./sessions";
import { writeState } from "./state";
import { CLIENT_FILES, prepareUpstream } from "./upstream";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

if (Bun.version !== "1.5.0") throw new Error(`Bun is ${Bun.version}, not 1.5.0`);

if (os.homedir() === os.userInfo().homedir) throw new Error("HOME is the user's own: start this as its first comment says");

/** Recording → time zone. `zone` runs once for each further zone. */
const RECORDINGS: [name: string, zone: string][] = [
	["main", "America/New_York"],
	["live", "America/New_York"],
	["failing", "America/New_York"],
	["judge", "America/New_York"],
	["broker", "America/New_York"],
	["empty", "America/New_York"],
	["hosts", "America/New_York"],
	["legacy", "America/New_York"],
	["zone", "Asia/Kolkata"],
	["zone", "America/Santiago"],
];

const wanted = process.argv.slice(2);
const scratch = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "omb-stats-")));
try {
	await writeSessions();
	await fs.rm(path.join(FIXTURES, "state"), { recursive: true, force: true });
	await writeState();
	const upstream = await prepareUpstream(scratch);
	const out = path.join(scratch, "out");
	let runs = 0;
	for (const [name, zone] of RECORDINGS) {
		if (wanted.length && !wanted.includes(name)) continue;
		const home = path.join(scratch, `home${runs++}`);
		await fs.mkdir(home);
		const started = performance.now();
		const child = Bun.spawn(
			[process.execPath, "--preload", path.join(import.meta.dir, "clock.ts"), path.join(import.meta.dir, "scenario.ts"), name, upstream, home, out],
			{
				cwd: upstream,
				// Nothing of the caller's environment: no key, no profile, no directory of omp. HOME must be set here:
				// Bun's `os.homedir()` keeps the value a process starts with. `clock.ts` checks it first of all.
				env: {
					PATH: process.env.PATH ?? "",
					OMB_OFFLINE: process.env.OMB_OFFLINE ?? "",
					HOME: home,
					XDG_CONFIG_HOME: path.join(home, "c"),
					XDG_DATA_HOME: path.join(home, "d"),
					XDG_STATE_HOME: path.join(home, "s"),
					XDG_CACHE_HOME: path.join(home, "h"),
					TMPDIR: scratch,
					TZ: zone,
					LANG: "en_US.UTF-8",
					LC_ALL: "en_US.UTF-8",
					NO_COLOR: "1",
					OMB_NOW: String(NOW),
					OMB_HOME: home,
				},
				stdout: "inherit",
				stderr: "inherit",
			},
		);
		if ((await child.exited) !== 0) throw new Error(`${name} failed`);
		console.error(`${name} ${zone}: ${Math.round(performance.now() - started)} ms`);
	}
	if (!wanted.length) for (const made of ["answers", "tables", "legacy", "client"]) await fs.rm(path.join(FIXTURES, made), { recursive: true, force: true });
	await fs.cp(out, FIXTURES, { recursive: true });
	for (const [file, text] of Object.entries(CLIENT_FILES)) await Bun.write(path.join(FIXTURES, "client", file), text);
} finally {
	await fs.rm(scratch, { recursive: true, force: true });
}
