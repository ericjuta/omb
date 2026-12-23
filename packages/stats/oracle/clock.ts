/**
 * Preloaded into every recording process and its workers: `Date` stands still at `OMB_NOW`, `Math.random` repeats, and
 * a worker starts with this file too.
 */
import * as os from "node:os";
import * as path from "node:path";

// Before anything of upstream is loaded: the home directory must be the scratch one the process was started with.
const home = process.env.OMB_HOME;
if (!home || os.homedir() !== home || home === os.userInfo().homedir || !path.basename(path.dirname(home)).startsWith("omb-stats-")) {
	console.error(`home directory ${os.homedir()} is not the scratch directory ${home}`);
	process.exit(1);
}

const RealDate = globalThis.Date;
const RealWorker = globalThis.Worker;
const now = () => Number(process.env.OMB_NOW);

globalThis.Date = new Proxy(RealDate, {
	construct: (target, args, self) => Reflect.construct(target, args.length === 0 ? [now()] : args, self),
	apply: () => new RealDate(now()).toString(),
	get: (target, key, self) => (key === "now" ? now : Reflect.get(target, key, self)),
});

let seed = 1;
Math.random = () => {
	seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
	return (seed >>> 8) / 2 ** 24;
};

if (RealWorker) {
	globalThis.Worker = new Proxy(RealWorker, {
		construct: (target, [url, options]) => new target(url, { ...options, preload: [import.meta.path], env: { ...process.env } } as WorkerOptions),
	});
}
