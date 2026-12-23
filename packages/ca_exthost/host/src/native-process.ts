/** The addon's Linux `Process`: a process named by pid and start time, so a reused pid is never signalled. */
import * as fs from "node:fs";
import * as os from "node:os";

interface TerminateOptions {
	readonly group?: boolean;
	readonly gracefulMs?: number;
	readonly timeoutMs?: number;
	readonly signal?: AbortSignal;
}

interface WaitOptions {
	readonly timeoutMs?: number;
	readonly signal?: AbortSignal;
}

interface Stat {
	readonly state: string;
	readonly ppid: number;
	readonly pgid: number;
	readonly start: string;
}

const POLL_MS = 10;
const CLOCK_TICKS = 100;

function readStat(pid: number): Stat | undefined {
	try {
		const text = fs.readFileSync(`/proc/${pid}/stat`, "latin1");
		// The command name may hold spaces and parentheses; the fields start after the last one.
		const fields = text.slice(text.lastIndexOf(")") + 2).split(" ");
		return { state: fields[0]!, ppid: Number(fields[1]), pgid: Number(fields[2]), start: fields[19]! };
	} catch {
		return undefined;
	}
}

function running(stat: Stat | undefined): stat is Stat {
	return stat !== undefined && stat.state !== "Z" && stat.state !== "X";
}

function send(pid: number, signal: number): boolean {
	try {
		process.kill(pid, signal);
		return true;
	} catch {
		return false;
	}
}

export class NativeProcess {
	readonly #pid: number;
	readonly #start: string;

	private constructor(pid: number, start: string) {
		this.#pid = pid;
		this.#start = start;
	}

	static fromPid(pid: number): NativeProcess | null {
		const stat = readStat(pid);
		return running(stat) ? new NativeProcess(pid, stat.start) : null;
	}

	static fromPath(path: string): NativeProcess[] {
		const found: NativeProcess[] = [];
		for (const pid of allPids()) {
			try {
				if (fs.readlinkSync(`/proc/${pid}/exe`) !== path) continue;
			} catch {
				continue;
			}
			const known = NativeProcess.fromPid(pid);
			if (known) found.push(known);
		}
		return found;
	}

	static killGroup(pgid: number, signal?: number | null): boolean {
		return pgid > 1 && send(-pgid, signal ?? os.constants.signals.SIGKILL);
	}

	#stat(): Stat | undefined {
		const stat = readStat(this.#pid);
		return running(stat) && stat.start === this.#start ? stat : undefined;
	}

	get pid(): number {
		return this.#pid;
	}

	get ppid(): number | null {
		return this.#stat()?.ppid ?? null;
	}

	args(): string[] {
		try {
			return fs.readFileSync(`/proc/${this.#pid}/cmdline`, "utf8").split("\0").slice(0, -1);
		} catch {
			return [];
		}
	}

	executableName(): string | null {
		try {
			return fs.readlinkSync(`/proc/${this.#pid}/exe`).split("/").at(-1) ?? null;
		} catch {
			return null;
		}
	}

	signal(signal: number): boolean {
		return this.#stat() !== undefined && send(this.#pid, signal);
	}

	groupId(): number | null {
		return this.#stat()?.pgid ?? null;
	}

	children(): NativeProcess[] {
		return allPids().flatMap(pid => {
			const stat = readStat(pid);
			return running(stat) && stat.ppid === this.#pid ? [new NativeProcess(pid, stat.start)] : [];
		});
	}

	status(): string {
		return this.#stat() ? "running" : "exited";
	}

	startTime(): number | null {
		const boot = /^btime (\d+)/m.exec(fs.readFileSync("/proc/stat", "latin1"));
		return boot && this.#stat() ? Number(boot[1]) * 1000 + (Number(this.#start) * 1000) / CLOCK_TICKS : null;
	}

	/** This process and everything below it, children first. */
	#tree(): NativeProcess[] {
		const byParent = new Map<number, NativeProcess[]>();
		for (const pid of allPids()) {
			const stat = readStat(pid);
			if (!running(stat)) continue;
			const siblings = byParent.get(stat.ppid) ?? [];
			siblings.push(new NativeProcess(pid, stat.start));
			byParent.set(stat.ppid, siblings);
		}
		const tree: NativeProcess[] = [];
		const visit = (node: NativeProcess): void => {
			for (const child of byParent.get(node.pid) ?? []) visit(child);
			tree.push(node);
		};
		visit(this);
		return tree;
	}

	killTree(signal?: number | null): number {
		return this.#tree().filter(node => node.signal(signal ?? os.constants.signals.SIGKILL)).length;
	}

	async terminate(options?: TerminateOptions | null): Promise<boolean> {
		const { group, gracefulMs = 1000, timeoutMs = 5000, signal } = options ?? {};
		const pgid = group ? this.groupId() : null;
		// Never omb's or this host's own group.
		const own = readStat(process.pid)?.pgid;
		const tree = this.#tree();
		const sweep = (number: number): void => {
			for (const node of tree) node.signal(number);
			if (pgid !== null && pgid !== own) NativeProcess.killGroup(pgid, number);
		};
		if (gracefulMs >= 0) {
			sweep(os.constants.signals.SIGTERM);
			if (await waitAll(tree, gracefulMs, signal)) return true;
		}
		for (const node of this.#tree()) if (!tree.some(known => known.pid === node.pid)) tree.push(node);
		sweep(os.constants.signals.SIGKILL);
		return waitAll(tree, timeoutMs, signal);
	}

	waitForExit(options?: WaitOptions | null): Promise<boolean> {
		return waitAll([this], options?.timeoutMs ?? Number.POSITIVE_INFINITY, options?.signal);
	}
}

function allPids(): number[] {
	return fs.readdirSync("/proc").flatMap(name => (/^\d+$/.test(name) ? [Number(name)] : []));
}

async function waitAll(nodes: readonly NativeProcess[], timeoutMs: number, signal?: AbortSignal): Promise<boolean> {
	const deadline = performance.now() + timeoutMs;
	for (;;) {
		signal?.throwIfAborted();
		if (nodes.every(node => node.status() === "exited")) return true;
		if (performance.now() >= deadline) return false;
		await Bun.sleep(POLL_MS);
	}
}
