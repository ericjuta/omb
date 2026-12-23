/** The page driver of one browser tab: upstream's tab worker, in a process of its own. */
import { WorkerCore } from "@oh-my-pi/pi-coding-agent/tools/browser/tab-worker";
import { onMessage, sendMessage } from "./host";

export function start(): void {
	new WorkerCore(
		{
			// Transferred buffers are copied: this is another process.
			send: message => sendMessage(message),
			onMessage,
			close: () => process.exit(0),
		},
		true,
	);
}
