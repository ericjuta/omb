/**
 * Runs omp's own daemon in a scratch directory, and an omp that holds a session, for `daemon_tests.blood`.
 *
 * <omb>/scripts/offline .. bun --no-install daemon.ts serve    # OMP_DAEMON_DIR names the directory; runs until it is stopped
 * <omb>/scripts/offline .. bun --no-install daemon.ts hold     # claims the session `theirs` until it is stopped, through omp's client for the daemon
 */
import "../../ca_contract_data/oracle/scratch_only";
import { startDaemonFromEnvironment } from "@oh-my-pi/pi-coding-agent/daemon/server";
import { probeDaemon } from "@oh-my-pi/pi-coding-agent/daemon/client";

if (!process.env.OMP_DAEMON_DIR?.startsWith(`${process.env.ORACLE_SCRATCH}/`)) throw new Error("OMP_DAEMON_DIR must lie in the scratch directory");
if (process.argv[2] === "serve") {
	await startDaemonFromEnvironment();
	console.log("serving");
} else {
	const daemon = await probeDaemon({ strict: true });
	if (!daemon) throw new Error("no daemon runs");
	const session = { id: "theirs", file: `${process.env.ORACLE_SCRATCH}/theirs.jsonl` };
	console.log((await daemon.call("session-leases", "claim", { profile: "test", key: "session:theirs", session })) ? "held" : "refused");
	setInterval(() => {}, 1_000_000);
}
