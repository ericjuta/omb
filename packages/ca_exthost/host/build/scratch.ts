/** Upstream's code runs only with a home of its own, never with the user's: in the build and in the tests. */
import * as os from "node:os";
import * as path from "node:path";

const XDG = { XDG_CONFIG_HOME: "c", XDG_DATA_HOME: "d", XDG_STATE_HOME: "s", XDG_CACHE_HOME: "h" };

/**
 * The whole environment of a process that runs upstream's code: nothing else is inherited. It has to be given from
 * outside, because Bun reads the home directory when it starts and ignores later changes of HOME.
 */
export function scratchEnv(home: string): Record<string, string> {
	return {
		PATH: process.env.PATH ?? "",
		HOME: home,
		OMB_SCRATCH_HOME: home,
		...Object.fromEntries(Object.entries(XDG).map(([name, dir]) => [name, path.join(home, dir)])),
	};
}

/** Ends this process unless {@link scratchEnv} made its environment. Call it before any upstream module loads. */
export function requireScratchHome(): void {
	const home = process.env.OMB_SCRATCH_HOME;
	const wrong = !home || os.homedir() !== home || Object.entries(XDG).some(([name, dir]) => process.env[name] !== path.join(home, dir));
	if (!wrong) return;
	console.error("Upstream's code must not run with the user's home directory: start it through build/build.ts or test/upstream/run.ts");
	process.exit(1);
}
