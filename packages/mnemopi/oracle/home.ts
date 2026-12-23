/**
 * Preloaded into every process of the oracle, before anything of upstream: ends it unless the home directory is the
 * scratch one it was started with. Then the clock stands still at `OMB_NOW`, until a scenario moves it.
 */
import * as os from "node:os";
import * as path from "node:path";

const home = process.env.OMB_HOME;
if (!home || os.homedir() !== home || home === os.userInfo().homedir || !path.basename(path.dirname(home)).startsWith("omb-mnemopi-")) {
	console.error(`home directory ${os.homedir()} is not the scratch directory ${home}`);
	process.exit(1);
}

const RealDate = globalThis.Date;
const clock = { now: Number(process.env.OMB_NOW) };
(globalThis as Record<string, unknown>).ombClock = clock;

RealDate.now = () => clock.now;
globalThis.Date = new Proxy(RealDate, {
	construct: (target, args, self) => Reflect.construct(target, args.length === 0 ? [clock.now] : args, self),
	apply: () => new RealDate(clock.now).toString(),
});
