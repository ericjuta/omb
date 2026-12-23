/** One JavaScript eval kernel: upstream's evaluator, in a process of its own. */
import { interceptUnhandledRejections } from "@oh-my-pi/pi-utils/postmortem";
import { startJsEvalProcess } from "@oh-my-pi/pi-coding-agent/eval/js/process-entry";
import { onMessage, sendMessage } from "./host";

export function start(): void {
	startJsEvalProcess({ send: sendMessage, onMessage }, interceptUnhandledRejections);
}
