/** One JavaScript eval kernel: upstream's evaluator, in a process of its own. */
import { interceptUnhandledRejections } from "@oh-my-pi/pi-utils/postmortem";
import { startJsEvalProcess } from "@oh-my-pi/pi-coding-agent/eval/js/process-entry";
import type { WorkerOutbound } from "@oh-my-pi/pi-coding-agent/eval/js/worker-protocol";
import { recordChanges, takeChanges } from "./file-changes";
import { onMessage, sendMessage } from "./host";

/** omb hears of the changes before anything that can ask for them. */
function send(message: WorkerOutbound): void {
	if (message.type === "tool-call" || message.type === "result") {
		const files = takeChanges();
		if (files.length > 0) sendMessage({ type: "changes", runId: message.runId, files });
	}
	sendMessage(message);
}

export function start(): void {
	recordChanges();
	startJsEvalProcess({ send, onMessage }, interceptUnhandledRejections);
}
