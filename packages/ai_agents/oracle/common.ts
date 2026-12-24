/** What the recorders share: a home inside scratch, and random values and times that are the same in every run. */
import { homedir } from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !homedir().startsWith(`${scratch}/`)) {
	console.error("start with ORACLE_SCRATCH, and HOME and the XDG directories inside it");
	process.exit(1);
}

/** 2026-12-24T00:00:00.250Z. */
export const NOW = 1798070400250;

let ids = 0;
export function resetIds(): void {
	ids = 0;
}
crypto.randomUUID = () => `00000000-0000-4000-8000-${(++ids).toString(16).padStart(12, "0")}`;
Date.now = () => NOW;

/** The parts of a message or an event that do not depend on the clock. */
export function stable(value: unknown): unknown {
	return JSON.parse(
		JSON.stringify(value, (key, inner) => (key === "timestamp" || key === "duration" || key === "ttft" ? undefined : inner)),
	);
}
