/**
 * Entry of the host bundle: `bun host.js <ext|eval|page> <pipe directory>`.
 * Every mode has the same link to omb and loads only its own part.
 */
import build from "omb-build";
import { connect, lastWords, notify, serve } from "./host";
import { endWithOmb } from "./life";
import { PROTOCOL } from "./protocol";

const MODES: Readonly<Record<string, () => Promise<{ start(): void }>>> = {
	ext: () => import("./ext/serve"),
	eval: () => import("./kernel"),
	page: () => import("./page"),
};

const [mode, dir] = process.argv.slice(2);
const load = MODES[mode ?? ""];
if (!load || !dir) {
	console.error("usage: bun host.js <ext|eval|page> <pipe directory>");
	process.exit(2);
}

// Before the pipes: opening one waits for omb.
await endWithOmb();
const link = connect(dir, reason => {
	link.close(reason);
	process.exit(0);
});
process.on("exit", code => lastWords("exiting", { code }));
// A key press in omb's terminal reaches the whole process group; omb decides when this process ends.
process.on("SIGINT", () => {});

notify("hello", { protocol: PROTOCOL, mode, upstream: build.upstream, bun: Bun.version, pid: process.pid, assets: build.assets });
serve("ping", () => ({}));
serve("shutdown", () => {
	// After the reply is written.
	setTimeout(() => process.exit(0), 0);
	return {};
});
try {
	// Reads natives and the assets named above, so omb answers blocking calls before it sees `ready`.
	(await load()).start();
} catch (error) {
	const { message, stack } = error instanceof Error ? error : new Error(String(error));
	lastWords("failed", { error: message, stack });
	process.exit(1);
}
notify("ready");
