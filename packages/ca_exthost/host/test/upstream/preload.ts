/**
 * Runs upstream's test files on the host's version of its modules: the same rules the bundle is
 * built with (build/plugins.ts), applied while Bun loads the sources, and the same link to a peer
 * in another process. Upstream's own objects stand in for the ones omb owns.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { bundlePlugins } from "../../build/plugins";
import { requireScratchHome, scratchEnv } from "../../build/scratch";

requireScratchHome();

const tree = process.env.OMB_UPSTREAM_TREE!;
const hostDir = path.resolve(import.meta.dir, "../..");
const pin = JSON.parse(fs.readFileSync(path.join(hostDir, "upstream.json"), "utf8"));
const work = path.join(tree, "packages/omb-exthost");
const [plugin] = await bundlePlugins(tree, work, pin, {
	engine: {},
	provider: {},
	disguise: {},
	forwarded: {},
	tools: {},
	missing: [],
	offered: [],
}, { ownObjects: true });
Bun.plugin(plugin!);

const dir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "omb-exthost-peer-"));
Bun.spawn([process.execPath, path.join(import.meta.dir, "peer.ts"), tree, dir], {
	stdin: "ignore",
	stdout: "inherit",
	stderr: "inherit",
	env: scratchEnv(path.join(dir, "home")),
}).unref();
while (!fs.existsSync(path.join(dir, "pipes/ans"))) await Bun.sleep(5);
const { connect } = await import(path.join(work, "src/host.ts"));
connect(path.join(dir, "pipes"), () => {});
