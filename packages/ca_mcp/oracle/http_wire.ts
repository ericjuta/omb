/**
 * Plays `http_cases.ts` to upstream's transports of remote servers, against a server on this machine, and records
 * the requests as they were sent and what came of them, for `http_wire_replay_tests.blood`.
 *
 * bun --no-install ../../ai_google/oracle/upstream.ts <oh-my-pi checkout> $S
 * cp -r <oh-my-pi checkout>/packages/coding-agent/{package.json,src} $S/upstream/packages/coding-agent/
 * env -i PATH="$PATH" ORACLE_SCRATCH=$S HOME=$S/h XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/x \
 *   bun --no-install http_wire.ts > ../fixtures/http_wire.json
 */
import "../../ca_discovery/oracle/scratch_only";
import * as net from "node:net";
import cases, { type Act, type Case } from "./http_cases";

const SRC = `${process.env.ORACLE_SCRATCH}/upstream/packages/coding-agent/src/mcp`;
const { HttpUpstream } = await import(`${SRC}/host/http-upstream.ts`);
const { SseUpstream } = await import(`${SRC}/host/sse-upstream.ts`);
const { MCPTransportError } = await import(`${SRC}/errors.ts`);

/** Longer than any wait that a case is about. */
const PATIENCE_MS = 10_000;

function describe(error: any): unknown {
	if (!(error instanceof MCPTransportError)) return { aborted: String(error?.message ?? error) };
	const e = error as any;
	return { transport: e.transport, stage: e.stage, failure: e.failure, message: e.message, retryable: e.retryable, code: e.code, data: e.data, traceId: e.traceId, rpc: e.rpc, httpStatus: e.rpc ? e.cause?.code : undefined };
}

class Conn {
	bytes = Buffer.alloc(0);
	closed = false;
	constructor(readonly socket: net.Socket) {
		socket.on("data", chunk => { this.bytes = Buffer.concat([this.bytes, chunk]); });
		socket.on("error", () => { this.closed = true; });
		socket.on("end", () => { this.closed = true; });
		socket.on("close", () => { this.closed = true; });
	}
	request(): string | undefined {
		const end = this.bytes.indexOf("\r\n\r\n");
		if (end < 0) return undefined;
		const length = Number(/content-length: (\d+)/i.exec(this.bytes.subarray(0, end).toString("latin1"))?.[1] ?? 0);
		if (this.bytes.length < end + 4 + length) return undefined;
		const whole = this.bytes.subarray(0, end + 4 + length).toString("utf8");
		this.bytes = this.bytes.subarray(end + 4 + length);
		return whole;
	}
}

async function play(c: Case): Promise<unknown> {
	const events: unknown[][] = [];
	const requests: string[] = [];
	let released = 0;
	let over = false;
	const until = async (what: string, met: () => boolean): Promise<void> => {
		const limit = performance.now() + PATIENCE_MS;
		while (!met()) {
			if (performance.now() > limit) throw new Error(`${c.name}: ${what} never came: ${JSON.stringify(events)} ${JSON.stringify(requests)}`);
			await Bun.sleep(1);
		}
	};
	const waiting: net.Socket[] = [];
	const server = net.createServer(socket => { waiting.push(socket); });
	server.listen({ host: "127.0.0.1", port: 0 });
	await new Promise(resolve => server.once("listening", resolve));
	const port = (server.address() as net.AddressInfo).port;
	if (c.dead) await new Promise(resolve => server.close(resolve));
	const here = (t: string) => t.replaceAll("@PORT@", String(port));
	const conns: Conn[] = [];
	const serve = async (script: Act[]): Promise<void> => {
		let holds = 0;
		for (const act of script) {
			if (act[0] === "accept") {
				await until("a connection", () => waiting.length > 0);
				conns.push(new Conn(waiting.shift()!));
			} else if (act[0] === "take") {
				let whole: string | undefined;
				await until("a request", () => (whole = conns[act[1]].request()) !== undefined);
				requests.push(whole!);
			} else if (act[0] === "say") conns[act[1]].socket.write(here(act[2]));
			else if (act[0] === "close") conns[act[1]].socket.end();
			else if (act[0] === "gone") {
				await until("the end of a connection", () => conns[act[1]].closed);
				requests.push("gone");
			} else if (act[0] === "hold") {
				holds++;
				await until("a release", () => released >= holds);
			} else await Bun.sleep(act[1]);
		}
	};
	const running = serve(c.script);
	running.catch(() => {});

	const url = c.path?.startsWith("http") ? c.path : `http://127.0.0.1:${port}${c.path ?? "/mcp"}`;
	const spec = { transport: c.sse ? "sse" : "http", url, headers: c.headers ?? {}, headerPolicy: c.locked ? "origin-locked" : undefined, timeoutMs: c.timeout ?? 10_000 };
	const upstream = c.sse ? new SseUpstream(spec) : new HttpUpstream(spec, c.era);
	const answers = new Map<unknown, (result: unknown) => void>();
	let asked: unknown[] = [];
	let extra: Record<string, string> | undefined;
	const end = () => { if (!over) { over = true; events.push(["gone"]); } };
	upstream.onNotification = (method: string, params: unknown) => events.push(["notified", method, params ?? null]);
	upstream.onClose = end;
	if (c.era === "legacy") {
		// The handler is not told the id, so requests of the server are answered in the order they came in.
		upstream.onRequest = (method: string, params: unknown) => {
			const { promise, resolve } = Promise.withResolvers<unknown>();
			const at = asked.length;
			asked.push(resolve);
			events.push(["asked", method, params ?? null]);
			answers.set(at, resolve);
			return promise;
		};
	}
	upstream.requestHeaders = () => extra;
	const opening = upstream.connect().then(
		() => { events.push(["opened"]); },
		(error: unknown) => { events.push(["open-failed", describe(error)]); end(); },
	);
	if (!c.sse) await opening;
	const cancels = new Map<number, AbortController>();
	let answered = 0;
	for (const step of c.steps) {
		if (step[0] === "request") {
			const abort = new AbortController();
			cancels.set(step[1], abort);
			extra = step[4];
			upstream.request(step[2], step[3], { signal: abort.signal, onRequestId: (id: unknown) => { if (id !== step[1]) throw new Error(`${c.name}: the id is ${id}`); } }).then(
				(result: unknown) => events.push(["settled", step[1], result ?? null]),
				(error: unknown) => events.push(["failed", step[1], describe(error)]),
			);
			extra = undefined;
		} else if (step[0] === "cancel") cancels.get(step[1])!.abort(new Error(step[2]));
		else if (step[0] === "notify") {
			upstream.notify(step[1], step[2]).then(() => events.push(["delivered"]), (error: unknown) => events.push(["undelivered", describe(error)]));
		} else if (step[0] === "answer") answers.get(answered++)!(step[2]);
		else if (step[0] === "version") upstream.setProtocolVersion?.(step[1]);
		else if (step[0] === "listen") upstream.startSSEListener().then(() => events.push(["listening"]));
		else if (step[0] === "close") void upstream.close();
		else if (step[0] === "events") await until(`event ${step[1]}`, () => events.length >= step[1]);
		else if (step[0] === "taken") await until(`request ${step[1]}`, () => requests.length >= step[1]);
		else if (step[0] === "release") released++;
		else await Bun.sleep(step[1]);
	}
	await until("the end", () => over);
	await running;
	for (const conn of conns) conn.socket.destroy();
	if (!c.dead) server.close();
	const plain = (t: string) => t.replaceAll(`:${port}`, ":@PORT@");
	return { ...c, events: JSON.parse(plain(JSON.stringify(events))), requests: requests.map(plain) };
}

const out: string[] = [];
const only = process.argv[2];
for (const c of cases) {
	if (only && !c.name.includes(only)) continue;
	try {
		out.push(JSON.stringify(await play(c)));
	} catch (error) {
		console.error(String(error));
		process.exitCode = 1;
	}
}
console.log(`[\n${out.join(",\n")}\n]`);
process.exit();
