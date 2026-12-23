/** Background jobs of extensions: omb's job manager runs them by calling back. */
import { ASYNC_JOB_MANAGER_SHUTDOWN_REASON, type AsyncJobRun } from "@oh-my-pi/pi-coding-agent/async/job-manager";
import { callSync } from "../host";

/** `error.name` of the abort reason when a signal fires because the session ends. */
export const SHUTDOWN_ERROR = "SessionShutdownError";

/** `signal` with upstream's own reason for a session end, a symbol that cannot cross. */
export function jobSignal(signal: AbortSignal): AbortSignal {
	const controller = new AbortController();
	const abort = (): void => {
		const { reason } = signal;
		controller.abort(reason instanceof Error && reason.name === SHUTDOWN_ERROR ? ASYNC_JOB_MANAGER_SHUTDOWN_REASON : reason);
	};
	if (signal.aborted) abort();
	else signal.addEventListener("abort", abort, { once: true });
	return controller.signal;
}

/** The part of upstream's job manager that extension contexts use. */
export function jobManager(session: string): object {
	return {
		register(type: string, label: string, run: AsyncJobRun, options: object): string {
			return callSync("jobs.register", {
				session,
				type,
				label,
				...options,
				run: (job: Parameters<AsyncJobRun>[0]) => run({ ...job, signal: jobSignal(job.signal) }),
			});
		},
	};
}
