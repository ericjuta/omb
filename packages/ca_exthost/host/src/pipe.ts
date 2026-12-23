/** The three named pipes between omb and this process: one JSON message per line. See PROTOCOL.md section 1. */
import * as fs from "node:fs";
import * as path from "node:path";

const NEWLINE = 0x0a;
const CHUNK = 256 * 1024;

/** Splits a byte stream into lines without rescanning what it already saw. */
class LineSplitter {
	#parts: Buffer[] = [];

	/** Lines completed by `chunk`, which must not be reused afterwards. */
	push(chunk: Buffer, line: (text: string) => void): void {
		let start = 0;
		for (;;) {
			const end = chunk.indexOf(NEWLINE, start);
			if (end < 0) break;
			const tail = chunk.subarray(start, end);
			if (this.#parts.length === 0) line(tail.toString("utf8"));
			else {
				this.#parts.push(tail);
				const whole = Buffer.concat(this.#parts);
				this.#parts = [];
				line(whole.toString("utf8"));
			}
			start = end + 1;
		}
		if (start < chunk.length) this.#parts.push(start === 0 ? chunk : chunk.subarray(start));
	}
}

export class Pipes {
	readonly #in: number;
	readonly #out: number;
	readonly #ans: number;
	readonly #answers = new LineSplitter();
	readonly #ready: string[] = [];
	#broken = false;

	/** Opens the pipes in the fixed order omb opens them in; each open waits for the other side. */
	constructor(dir: string) {
		// Node opens files close-on-exec, so a program an extension starts never holds a pipe open.
		this.#in = fs.openSync(path.join(dir, "in"), fs.constants.O_RDONLY);
		this.#out = fs.openSync(path.join(dir, "out"), fs.constants.O_WRONLY);
		this.#ans = fs.openSync(path.join(dir, "ans"), fs.constants.O_RDONLY);
	}

	/** Writes one message before returning, so messages keep their order and survive a crash right after. */
	write(message: unknown): void {
		if (this.#broken) return;
		const bytes = Buffer.from(`${JSON.stringify(message)}\n`, "utf8");
		let sent = 0;
		while (sent < bytes.length) {
			try {
				sent += fs.writeSync(this.#out, bytes, sent);
			} catch (error) {
				const code = (error as NodeJS.ErrnoException).code;
				if (code === "EAGAIN" || code === "EINTR") continue;
				// omb is gone; `read` sees the end of `in` and ends the process.
				this.#broken = true;
				return;
			}
		}
	}

	/** Hands every message on `in` to `receive`; `ended` runs once omb closed the pipe. */
	read(receive: (message: unknown) => void, ended: () => void): void {
		const splitter = new LineSplitter();
		const next = (): void => {
			const buffer = Buffer.allocUnsafe(CHUNK);
			fs.read(this.#in, buffer, 0, CHUNK, null, (error, count) => {
				if (error && (error as NodeJS.ErrnoException).code === "EINTR") return next();
				if (error || count === 0) return ended();
				splitter.push(buffer.subarray(0, count), text => receive(JSON.parse(text)));
				next();
			});
		};
		next();
	}

	/** Waits for the next message on `ans`, blocking this thread. `undefined` once omb closed the pipe. */
	readAnswer(): unknown {
		while (this.#ready.length === 0) {
			const buffer = Buffer.allocUnsafe(CHUNK);
			let count: number;
			try {
				count = fs.readSync(this.#ans, buffer, 0, CHUNK, null);
			} catch (error) {
				const code = (error as NodeJS.ErrnoException).code;
				if (code === "EAGAIN" || code === "EINTR") continue;
				return undefined;
			}
			if (count === 0) return undefined;
			this.#answers.push(buffer.subarray(0, count), text => this.#ready.push(text));
		}
		return JSON.parse(this.#ready.shift()!);
	}
}
