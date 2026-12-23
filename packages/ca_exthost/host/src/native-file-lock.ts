/** The addon's Linux `FileLock`: an open-file-description lock on the lock file, released with its descriptor. */
import * as fs from "node:fs";

const F_OFD_GETLK = 36;
const F_OFD_SETLK = 37;
const F_WRLCK = 1;
const F_UNLCK = 2;

type Fcntl = (fd: number, command: number, lock: Uint8Array) => number;
let fcntl: Fcntl | undefined;

function lockCall(fd: number, command: number, type: number): { ok: boolean; type: number } {
	if (!fcntl) {
		const { dlopen, FFIType } = require("bun:ffi") as typeof import("bun:ffi");
		const libc = dlopen("libc.so.6", { fcntl: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } });
		fcntl = libc.symbols.fcntl as unknown as Fcntl;
	}
	// struct flock on x86-64: l_type, l_whence, l_start, l_len, l_pid. All zero covers the whole file.
	const lock = new Uint8Array(32);
	new DataView(lock.buffer).setInt16(0, type, true);
	const ok = fcntl(fd, command, lock) === 0;
	return { ok, type: new DataView(lock.buffer).getInt16(0, true) };
}

export class FileLock {
	#fd: number | undefined;

	private constructor(fd: number | undefined) {
		this.#fd = fd;
	}

	static tryAcquire(path: string): FileLock {
		const fd = fs.openSync(path, fs.constants.O_RDWR | fs.constants.O_CREAT, 0o600);
		if (lockCall(fd, F_OFD_SETLK, F_WRLCK).ok) return new FileLock(fd);
		fs.closeSync(fd);
		return new FileLock(undefined);
	}

	static isHeld(path: string): boolean {
		let fd: number;
		try {
			fd = fs.openSync(path, fs.constants.O_RDWR);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
			throw error;
		}
		try {
			const probe = lockCall(fd, F_OFD_GETLK, F_WRLCK);
			if (!probe.ok) throw new Error(`Cannot probe the lock ${path}`);
			return probe.type !== F_UNLCK;
		} finally {
			fs.closeSync(fd);
		}
	}

	get acquired(): boolean {
		return this.#fd !== undefined;
	}

	release(): void {
		if (this.#fd === undefined) return;
		fs.closeSync(this.#fd);
		this.#fd = undefined;
	}
}
