/**
 * Sends requests to the dashboard over a plain socket, so that the target and the `Host` header are exactly the given
 * ones and the answer's headers are seen as they were sent.
 */
import * as net from "node:net";

export interface Ask {
	method?: string;
	/** The request target as sent. */
	target: string;
	headers?: Record<string, string>;
	body?: string;
	/** End after this many server-sent events. */
	events?: number;
}

export interface Answer {
	status: number;
	reason: string;
	/** In the order sent, names in lower case. */
	headers: [string, string][];
	body: Buffer;
}

function parse(raw: Buffer): Answer & { chunked: boolean } {
	const end = raw.indexOf("\r\n\r\n");
	const [first = "", ...rest] = raw.subarray(0, end).toString("latin1").split("\r\n");
	const [, status, reason] = /^HTTP\/1\.1 (\d+) ?(.*)$/.exec(first) ?? [];
	const headers = rest.map(line => {
		const colon = line.indexOf(":");
		return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()] as [string, string];
	});
	const chunked = headers.some(([name, value]) => name === "transfer-encoding" && value === "chunked");
	return { status: Number(status), reason: reason ?? "", headers, body: raw.subarray(end + 4), chunked };
}

function dechunk(body: Buffer): Buffer {
	const parts: Buffer[] = [];
	for (let at = 0; ; ) {
		const line = body.indexOf("\r\n", at);
		const size = line < 0 ? 0 : Number.parseInt(body.toString("latin1", at, line), 16);
		if (!size) return Buffer.concat(parts);
		parts.push(body.subarray(line + 2, line + 2 + size));
		at = line + 2 + size + 2;
	}
}

export function ask(port: number, { method = "GET", target, headers = {}, body, events }: Ask): Promise<Answer> {
	const { promise, resolve, reject } = Promise.withResolvers<Answer>();
	const all: Record<string, string> = { host: `127.0.0.1:${port}`, connection: "close", ...headers };
	if (body !== undefined) all["content-length"] = String(Buffer.byteLength(body));
	const chunks: Buffer[] = [];
	const socket = net.connect(port, "127.0.0.1", () => {
		socket.write(`${method} ${target} HTTP/1.1\r\n${Object.entries(all).map(([name, value]) => `${name}: ${value}\r\n`).join("")}\r\n${body ?? ""}`);
	});
	const finish = () => {
		const { chunked, ...answer } = parse(Buffer.concat(chunks));
		resolve({ ...answer, body: chunked ? dechunk(answer.body) : answer.body });
	};
	socket.on("data", chunk => {
		chunks.push(chunk);
		if (events !== undefined && (Buffer.concat(chunks).toString().match(/^data: /gm)?.length ?? 0) >= events) {
			finish();
			socket.destroy();
		}
	});
	socket.on("end", () => {
		finish();
		socket.destroy();
	});
	socket.on("error", reject);
	return promise;
}
