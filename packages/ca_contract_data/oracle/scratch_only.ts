/** Stops an oracle that could reach the user's own files. Import it before anything of upstream's. */
import * as os from "node:os";

// Upstream's code reads and writes below the home directory, and Bun keeps the one it was started with.
const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(`${scratch}/`) || process.env.PI_SESSION_FILE || process.env.PI_TOUCH_SOCK) {
	console.error("start this with a clean environment and HOME below ORACLE_SCRATCH; see PARITY.md");
	process.exit(2);
}
export {};
