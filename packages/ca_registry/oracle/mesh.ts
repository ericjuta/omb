/**
 * omp's own daemon in a scratch directory, and an omp in its room for agents, for `daemon_tests.blood`.
 *
 * Prepare a scratch directory S as packages/ca_secrets/oracle/record_tests.ts says, with these files in it. Then, with
 * the variables described there and OMP_DAEMON_DIR=$S/dm (mode 0700), which both reach although each has a network of its own:
 *
 * <omb>/scripts/offline .. bun --no-install mesh.ts serve    # the daemon
 * <omb>/scripts/offline .. bun --no-install mesh.ts peer     # an omp whose agent `Helper` answers each message with `echo: <message>`
 * OMB_TEST_DAEMON_DIR=$S/dm scripts/pkg test ca_registry -k "omp itself"
 */
import "./scratch_only";
import { startDaemonFromEnvironment } from "@oh-my-pi/pi-coding-agent/daemon/server";
import { probeDaemon } from "@oh-my-pi/pi-coding-agent/daemon/client";
import { IrcBus } from "@oh-my-pi/pi-coding-agent/irc/bus";
import { AgentMesh } from "@oh-my-pi/pi-coding-agent/irc/mesh-link";
import { AgentRegistry } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";

if (!process.env.OMP_DAEMON_DIR?.startsWith(`${process.env.ORACLE_SCRATCH}/`)) throw new Error("OMP_DAEMON_DIR must lie in the scratch directory");
if (process.argv[2] === "serve") {
	await startDaemonFromEnvironment();
	console.log("serving");
} else {
	// `AgentMesh` would start a daemon.
	if (!(await probeDaemon({ strict: true }))) throw new Error("no daemon runs");
	const nothing = () => () => {};
	const session = {
		sessionManager: {
			onSessionNameChanged: nothing, onLocationChanged: nothing, getSessionFile: () => undefined, getSessionId: () => "peer", getCwd: () => "/", getSessionName: () => "omp peer",
		},
		registerSessionChangeCallback: nothing,
	};
	AgentRegistry.global().register({ id: "Helper", displayName: "Helper", kind: "sub", session: null, status: "running" });
	const mesh = new AgentMesh("/", session as never);
	IrcBus.global().attachReceiver("Helper", message => {
		const [pid, id] = message.from.split("/");
		setTimeout(async () => console.log(JSON.stringify(await mesh.send({ pid: Number(pid), ...(id ? { id } : {}) }, "Helper", `echo: ${message.body}`))), 1);
	});
	console.log("in the room");
	setInterval(() => {}, 1_000_000);
}
