/**
 * Imported before anything of upstream: ends the process unless its home is a scratch directory and it has
 * no network. Upstream opens files under the home directory as soon as it is loaded, and on a cloud machine
 * it gets real credentials from the metadata service, whatever the home and the environment are. Without
 * a given version of Codex, it asks the npm registry for the newest one.
 *
 * Bun keeps the home the process was started with, so `HOME` must be set outside, in an empty environment,
 * and below the working directory, which is a copy of upstream:
 *
 *   <omb>/scripts/offline PI_AI_CODEX_CLIENT_VERSION=0.172.0 NODE_ENV=test HOME=$PWD/home XDG_CONFIG_HOME=$PWD/home/c XDG_DATA_HOME=$PWD/home/d \
 *     XDG_STATE_HOME=$PWD/home/s XDG_CACHE_HOME=$PWD/home/h bun --no-install packages/agent/oracle/loop.ts <fixture>
 */
import * as os from "node:os";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const inside = (place: string | undefined) => place !== undefined && path.resolve(place).startsWith(process.cwd() + path.sep);
const places = [os.homedir(), ...["CONFIG", "DATA", "STATE", "CACHE"].map(name => process.env[`XDG_${name}_HOME`])];
if (!places.every(inside)) {
	console.error("The home directory is not a scratch directory: see scratch_home.ts");
	process.exit(2);
}
const addresses = Object.values(os.networkInterfaces()).flatMap(list => list ?? []);
if (process.env.AWS_EC2_METADATA_DISABLED !== "true" || !process.env.PI_AI_CODEX_CLIENT_VERSION || addresses.some(address => !address.internal)) {
	console.error("This process has a network or may ask for the machine's credentials: see scratch_home.ts");
	process.exit(2);
}
