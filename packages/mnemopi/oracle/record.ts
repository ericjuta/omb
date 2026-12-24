/**
 * Records what upstream's mnemopi does. See `README.md`.
 *
 *     S=$(mktemp -d); scripts/offline TMPDIR="$S" HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s \
 *       XDG_CACHE_HOME=$S/h OMP=<oh-my-pi checkout> bun packages/mnemopi/oracle/record.ts [<recording>...]
 *
 * Needs Bun 1.5.0. It refuses to run with the user's own home directory. Every recording is a process with a clean
 * environment and a home directory of its own under the system's temporary directory.
 */
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { prepareUpstream } from "./upstream";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

if (Bun.version !== "1.5.0") throw new Error(`Bun is ${Bun.version}, not 1.5.0`);
if (os.homedir() === os.userInfo().homedir) throw new Error("HOME is the user's own: start this as its first comment says");

/** Each is a file here that is given the upstream directory, its home, and the fixtures directory. */
const RECORDINGS = ["tools", "suite"];
// `bench` records nothing: it prints times.
export const NOW = Date.UTC(2026, 11, 22, 12, 0, 0);

const wanted = process.argv.slice(2);
const scratch = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "omb-mnemopi-")));
try {
	const upstream = await prepareUpstream(scratch);
	for (const name of wanted.length ? wanted : RECORDINGS) {
		const home = path.join(scratch, name);
		await fs.mkdir(home);
		const child = Bun.spawn(
			[process.execPath, "--preload", path.join(import.meta.dir, "home.ts"), path.join(import.meta.dir, `${name}.ts`), upstream, home, path.join(import.meta.dir, "../fixtures")],
			{
				cwd: upstream,
				env: {
					PATH: process.env.PATH ?? "", OMB_OFFLINE: process.env.OMB_OFFLINE ?? "", HOME: home, OMB_HOME: home, OMB_NOW: String(NOW), TZ: "UTC", BUN_ENV: "test",
					XDG_CONFIG_HOME: `${home}/c`, XDG_DATA_HOME: `${home}/d`, XDG_STATE_HOME: `${home}/s`, XDG_CACHE_HOME: `${home}/h`,
					MNEMOPI_DATA_DIR: `${home}/data`, ONLY: process.env.ONLY ?? "", RANDOM_SEED: process.env.RANDOM_SEED ?? "7", BENCH_ROWS: process.env.BENCH_ROWS ?? "",
				},
				stdout: "inherit", stderr: "inherit",
			},
		);
		if ((await child.exited) !== 0) throw new Error(`${name} failed`);
	}
} finally {
	await fs.rm(scratch, { recursive: true, force: true });
}
