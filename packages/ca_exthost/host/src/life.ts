/**
 * Ends this process and the programs it has started when omb is gone, whatever its own thread is doing.
 *
 * The end of `in` is seen by the event loop, which an extension can keep from turning for ever. So a second thread
 * waits on stdin: omb holds the other end from before this process exists and never writes to it. End of file means
 * that omb has ended, also by a kill, and this thread then kills its process and the group that
 * the process leads: omb starts it in one of its own. A process that leads none ends alone, and no other group is signalled.
 */
import { Worker } from "node:worker_threads";

/** Runs in the other thread, so it may use nothing of this module. */
const WATCH = `
const { readSync } = require("node:fs");
const { parentPort } = require("node:worker_threads");
const byte = Buffer.alloc(1);
const pause = new Int32Array(new SharedArrayBuffer(4));
parentPort.postMessage("watching");
for (;;) {
	try {
		if (readSync(0, byte, 0, 1, null) === 0) break;
	} catch (error) {
		if (error.code === "EINTR") continue;
		if (error.code !== "EAGAIN") break;
		// An extension that reads process.stdin makes the pipe non-blocking.
		Atomics.wait(pause, 0, 0, 200);
	}
}
try {
	process.kill(-process.pid, "SIGKILL");
} catch {}
process.kill(process.pid, "SIGKILL");
`;

/** Resolves once the other thread watches. */
export async function endWithOmb(): Promise<void> {
	const watcher = new Worker(WATCH, { eval: true, env: {} });
	await new Promise<void>((resolve, reject) => {
		watcher.once("message", () => resolve());
		watcher.once("error", reject);
	});
	// It must not keep a process alive that is done.
	watcher.unref();
}
