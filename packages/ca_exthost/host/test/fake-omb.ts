/**
 * omb's side of the protocol for tests, written from PROTOCOL.md and without upstream's RpcLink:
 * it sees and sends plain JSON, as the Blood side does.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { scratchEnv } from "../build/scratch";

export const hostDir = path.resolve(import.meta.dir, "..");
export const hostFile = path.join(hostDir, "dist", "host.js");
const catalogDir = path.resolve(hostDir, "../../catalog");

export type Json = any;
type Handler = (params: Json, omb: FakeOmb) => Json | Promise<Json>;

export interface WireError {
	readonly code: number;
	readonly message: string;
	readonly data?: Json;
}

/** An error the host answered with. */
export class HostError extends Error {
	constructor(readonly wire: WireError) {
		super(wire.message);
	}
}

/** Thrown by a handler to answer a call with this error. */
export class AnswerError extends Error {
	constructor(readonly wire: WireError) {
		super(wire.message);
	}
}

export interface StartOptions {
	readonly mode?: "ext" | "eval" | "page";
	readonly handlers?: Record<string, Handler>;
	readonly env?: Record<string, string>;
	/** Directory of HOME and the pipes; a new one is made and removed when absent. */
	readonly dir?: string;
	/** Do not wait for `ready`. */
	readonly early?: boolean;
	readonly file?: string;
	/** Serve a host that someone else starts on `dir`'s pipes. */
	readonly attach?: boolean;
}

/** Text functions of the native addon, close enough for tests that do not compare drawings with upstream. */
const NATIVES: Record<string, (...args: Json[]) => Json> = {
	editErrorKinds: () => ["parse", "apply"],
	setHangulCompatJamoWidthOverride: () => undefined,
	visibleWidth: text => Bun.stringWidth(text),
	truncateToWidth: (text, width) => (Bun.stringWidth(text) <= width ? text : Bun.sliceAnsi(text, 0, width)),
	sliceWithWidth: (text, start, width) => {
		const slice = Bun.sliceAnsi(text, start, start + width);
		return { text: slice, width: Bun.stringWidth(slice) };
	},
	wrapTextWithAnsi: (text, width) => Bun.wrapAnsi(text, width, { hard: true }).split("\n"),
	highlightCode: text => text,
	supportsLanguage: () => false,
	countTokens: text => [text].flat().reduce((sum, part) => sum + Math.ceil(part.length / 4), 0),
};

const UNDEFINED = { __rpc: "undef" };

export class FakeOmb {
	readonly notes: Array<{ method: string; params: Json }> = [];
	/** Every message the host sent, in order. */
	readonly log: Json[] = [];
	/** Every request sent to the host. */
	readonly sent: Array<{ method: string; params: Json }> = [];
	readonly handlers: Record<string, Handler>;
	readonly dir: string;
	readonly #proc: Bun.Subprocess<"pipe", "pipe", "pipe"> | undefined;
	readonly #ownDir: boolean;
	#in!: fs.promises.FileHandle;
	#ans!: fs.promises.FileHandle;
	#nextId = 1;
	readonly #pending = new Map<number, PromiseWithResolvers<Json>>();
	readonly #functions = new Map<number, (...args: Json[]) => Json>();
	readonly #objects = new Map<number, Record<string, (...args: Json[]) => Json>>();
	readonly #kinds = new Map<string, number>();
	readonly #waiters = new Set<() => void>();
	#writes: Promise<unknown> = Promise.resolve();
	/** Set once the host closed its pipes. */
	ended = false;
	#hungUp = false;
	readonly released: Array<[number, number]> = [];

	private constructor(options: StartOptions) {
		this.#ownDir = options.dir === undefined;
		this.dir = options.dir ?? fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "omb-exthost-test-"));
		this.handlers = {
			asset: ({ name }) => ({ text: fs.readFileSync(path.join(catalogDir, name), "utf8") }),
			native: ({ name, args }) => {
				const native = NATIVES[name];
				if (!native) throw new AnswerError({ code: -32601, message: `No native ${name}` });
				return native(...args);
			},
			...options.handlers,
		};
		const pipes = path.join(this.dir, "pipes");
		fs.rmSync(pipes, { recursive: true, force: true });
		fs.mkdirSync(pipes, { mode: 0o700, recursive: true });
		for (const name of ["in", "out", "ans"]) Bun.spawnSync(["mkfifo", "-m", "600", path.join(pipes, name)]);
		const home = path.join(this.dir, "home");
		fs.mkdirSync(home, { recursive: true });
		if (options.attach) return;
		this.#proc = Bun.spawn([process.execPath, options.file ?? hostFile, options.mode ?? "ext", pipes], {
			cwd: this.dir,
			env: { ...scratchEnv(home), TMPDIR: this.dir, ...options.env },
			stdin: "pipe",
			stdout: "pipe",
			stderr: "pipe",
			detached: true,
		});
	}

	static async start(options: StartOptions = {}): Promise<FakeOmb> {
		const omb = new FakeOmb(options);
		await omb.#open();
		if (!options.early) await omb.note("ready");
		return omb;
	}

	get proc(): Bun.Subprocess<"pipe", "pipe", "pipe"> {
		if (!this.#proc) throw new Error("This test did not start the host");
		return this.#proc;
	}

	async #open(): Promise<void> {
		const at = (name: string) => path.join(this.dir, "pipes", name);
		this.#in = await fs.promises.open(at("in"), "w");
		const out = await fs.promises.open(at("out"), "r");
		this.#ans = await fs.promises.open(at("ans"), "w");
		void this.#readAll(out);
	}

	async #readAll(out: fs.promises.FileHandle): Promise<void> {
		const decoder = new TextDecoder();
		let parts: string[] = [];
		const buffer = Buffer.alloc(1 << 20);
		for (;;) {
			const { bytesRead } = await out.read(buffer, 0, buffer.length, null);
			if (bytesRead === 0) break;
			const lines = decoder.decode(buffer.subarray(0, bytesRead), { stream: true }).split("\n");
			for (const [index, part] of lines.entries()) {
				if (index > 0) {
					this.#receive(JSON.parse(parts.join("")));
					parts = [];
				}
				parts.push(part);
			}
		}
		await out.close();
		this.ended = true;
		for (const pending of this.#pending.values()) pending.reject(new Error("The host is gone"));
		this.#pending.clear();
		this.#wake();
	}

	#wake(): void {
		for (const waiter of Array.from(this.#waiters)) waiter();
	}

	#write(handle: fs.promises.FileHandle, message: Json): Promise<unknown> {
		const line = `${JSON.stringify(message)}\n`;
		// One writer at a time per process of this test; `ans` is never behind `in` (PROTOCOL.md section 5).
		if (handle === this.#ans) return handle.writeFile(line).catch(() => {});
		return (this.#writes = this.#writes.then(() => handle.writeFile(line)).catch(() => {}));
	}

	send(message: Json): Promise<unknown> {
		return this.#write(this.#in, { jsonrpc: "2.0", ...message });
	}

	#receive(message: Json): void {
		this.log.push(message);
		const { id, method, params } = message;
		if (method === undefined) {
			const pending = this.#pending.get(id);
			this.#pending.delete(id);
			if (message.error) pending?.reject(new HostError(message.error));
			else pending?.resolve(message.result);
			return;
		}
		if (id === undefined) {
			this.notes.push({ method, params });
			if (method === "$/release") this.released.push(...params.ids);
			if (method === "$/invoke") this.#serve(method, params);
			this.#wake();
			return;
		}
		const answer = (reply: Json): void => {
			const full = { jsonrpc: "2.0", id, ...reply };
			void this.#write(message.sync ? this.#ans : this.#in, full);
		};
		const fail = (error: unknown): void =>
			answer({
				error:
					error instanceof AnswerError
						? error.wire
						: { code: -32000, message: String((error as Error).message ?? error) },
			});
		try {
			const result = this.#serve(method, params);
			if (result instanceof Promise) result.then(value => answer({ result: value === undefined ? UNDEFINED : value }), fail);
			else answer({ result: result === undefined ? UNDEFINED : result });
		} catch (error) {
			fail(error);
		}
	}

	#serve(method: string, params: Json): Json {
		if (method === "$/call") {
			const [id, ...args] = params;
			const fn = this.#functions.get(id);
			if (!fn) throw new Error(`No function ${id}`);
			return fn(...args);
		}
		if (method === "$/invoke") {
			const [id, name, ...args] = params;
			const member = this.#objects.get(id)?.[name];
			if (!member) throw new AnswerError({ code: -32601, message: `No member ${name}` });
			return member(...args);
		}
		const handler = this.handlers[method];
		if (!handler) throw new AnswerError({ code: -32601, message: `Method not found: ${method}` });
		return handler(params, this);
	}

	/** Calls a host method. */
	request(method: string, params: Json = {}): Promise<Json> {
		const id = this.#nextId++;
		const pending = Promise.withResolvers<Json>();
		if (this.ended) pending.reject(new Error("The host is gone"));
		else {
			this.#pending.set(id, pending);
			this.sent.push({ method, params });
			void this.send({ id, method, params });
		}
		return pending.promise;
	}

	notify(method: string, params: Json = {}): void {
		void this.send({ method, params });
	}

	/** A function the host can call. */
	fn(handler: (...args: Json[]) => Json, sync = false): Json {
		const id = this.#nextId++;
		this.#functions.set(id, handler);
		return { __rpc: "fn", id, sync };
	}

	/** A live object the host can call. */
	object(kind: string, members: Record<string, (...args: Json[]) => Json>): Json {
		const id = this.#nextId++;
		this.#objects.set(id, members);
		if (!this.#kinds.has(kind)) this.#kinds.set(kind, id);
		return { __rpc: "obj", kind, id };
	}

	/** Replaces a member of the first object of `kind`. */
	redefine(kind: string, name: string, member: (...args: Json[]) => Json): void {
		this.#objects.get(this.#kinds.get(kind)!)![name] = member;
	}

	/** An abort signal the host sees. */
	signal(): { tag: Json; abort(reason?: Json): void } {
		const id = this.#nextId++;
		return {
			tag: { __rpc: "sig", id, aborted: false },
			abort: (reason = { __rpc: "err", name: "AbortError", message: "This operation was aborted" }) =>
				this.notify("$/abort", { id, reason }),
		};
	}

	/** Calls a function the host sent. */
	callFn(fn: Json, ...args: Json[]): Promise<Json> {
		if (fn?.__rpc !== "fn") throw new Error(`Not a function: ${JSON.stringify(fn)}`);
		return this.request("$/call", [fn.id, ...args]);
	}

	/** Waits until `check` returns something. */
	async until<T>(check: () => T | undefined | false | null, what = "condition"): Promise<T> {
		for (;;) {
			const value = check();
			if (value) return value;
			if (this.ended) throw new Error(`The host ended before: ${what}\n${await this.stderr()}`);
			const next = Promise.withResolvers<void>();
			this.#waiters.add(next.resolve);
			// Also look again when nothing arrives: some conditions change on this side.
			const timer = setTimeout(next.resolve, 50);
			await next.promise;
			clearTimeout(timer);
			this.#waiters.delete(next.resolve);
		}
	}

	/** The first notification of `method` that `match` accepts. */
	async note(method: string, match: (params: Json) => boolean = () => true): Promise<Json> {
		const found = await this.until(() => this.notes.find(n => n.method === method && match(n.params ?? {})), `notification ${method}`);
		return found.params;
	}

	async exited(): Promise<number> {
		return await this.proc.exited;
	}

	async stderr(): Promise<string> {
		return new Response(this.proc.stderr).text();
	}

	/** Closes the pipes as a dying omb does. */
	async hangUp(): Promise<void> {
		if (this.#hungUp) return;
		this.#hungUp = true;
		await this.#writes;
		await this.#in.close().catch(() => {});
		await this.#ans.close().catch(() => {});
	}

	/** Closes the host's stdin, as the system does when omb is killed. */
	async dropLife(): Promise<void> {
		await this.proc.stdin.end();
	}

	async stop(): Promise<void> {
		try {
			if (!this.ended) process.kill(-this.proc.pid, "SIGKILL");
		} catch {
			// Already gone.
		}
		await this.proc.exited;
		await this.hangUp();
		await this.until(() => this.ended || undefined).catch(() => {});
		if (this.#ownDir) fs.rmSync(this.dir, { recursive: true, force: true });
	}
}
