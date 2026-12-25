/** The process-wide link to omb: JSON-RPC 2.0 over {@link Pipes}, run by upstream's own RpcLink. */
import {
	type RpcFrame,
	RpcLink,
	type RpcMethod,
} from "@oh-my-pi/pi-coding-agent/thread/rpc";
import { pack, packData, TAG, unpack } from "./codec";
import { Pipes } from "./pipe";
import type { ReplyPort } from "./reply-port";

type AnyApi = Record<string, RpcMethod<any[], any>>;
export type Params = Record<string, unknown>;

/** JSON-RPC error code of every error thrown by a handler. */
const HANDLER_ERROR = -32000;

/** rpc.ts's private method names and what they are called on the wire. */
const WIRE_NAMES: Readonly<Record<string, string>> = { "\u0000fn": "$/call", "\u0000obj": "$/invoke" };
const LOCAL_NAMES = Object.fromEntries(Object.entries(WIRE_NAMES).map(([local, wire]) => [wire, local]));

interface WireMessage {
	readonly id?: number;
	readonly method?: string;
	readonly params?: any;
	readonly result?: unknown;
	readonly error?: { readonly code: number; readonly message: string; readonly data?: unknown };
}

function toParams(args: unknown[]): unknown {
	const packed = pack(args) as unknown[];
	const only = packed[0];
	const named =
		packed.length === 1 && typeof only === "object" && only !== null && !Array.isArray(only) && !Object.hasOwn(only, TAG);
	return named ? only : packed;
}

function toArgs(params: unknown): unknown[] {
	if (params === undefined) return [];
	const args = unpack(params);
	return Array.isArray(args) ? args : [args];
}

function errorOf(encoded: unknown): WireMessage["error"] {
	const data = pack(encoded);
	const message = typeof data === "object" && data !== null ? Reflect.get(data, "message") : undefined;
	return { code: HANDLER_ERROR, message: typeof message === "string" ? message : String(encoded), data };
}

function failureOf(error: NonNullable<WireMessage["error"]>): unknown {
	if (error.data !== undefined) return unpack(error.data);
	return { [TAG]: "err", name: "Error", message: error.message, props: { code: error.code } };
}

function toWire(frame: RpcFrame): unknown {
	const jsonrpc = "2.0";
	switch (frame.t) {
		case "call":
			return { jsonrpc, id: frame.id, method: WIRE_NAMES[frame.m] ?? frame.m, params: toParams(frame.a) };
		case "sync":
			return { jsonrpc, id: frame.id, method: WIRE_NAMES[frame.m] ?? frame.m, sync: true, params: toParams(frame.a) };
		case "note":
			return { jsonrpc, method: WIRE_NAMES[frame.m] ?? frame.m, params: toParams(frame.a) };
		case "ok":
			return { jsonrpc, id: frame.id, result: pack(frame.v) };
		case "err":
			return { jsonrpc, id: frame.id, error: errorOf(frame.e) };
		case "abort":
			return { jsonrpc, method: "$/abort", params: { id: frame.sig, reason: pack(frame.reason) } };
		case "settle":
			return { jsonrpc, method: "$/settle", params: { id: frame.p, ok: frame.ok, value: pack(frame.v) } };
		case "release":
			return { jsonrpc, method: "$/release", params: { ids: frame.ids } };
	}
}

function fromWire(message: WireMessage): RpcFrame {
	const { id, method, params } = message;
	if (method === undefined) {
		if (id === undefined) throw new Error("Message has neither method nor id");
		return message.error ? { t: "err", id, e: failureOf(message.error) } : { t: "ok", id, v: unpack(message.result), raw: false };
	}
	switch (method) {
		case "$/abort":
			return { t: "abort", sig: params.id, reason: unpack(params.reason) };
		case "$/settle":
			return { t: "settle", p: params.id, ok: params.ok, v: unpack(params.value), raw: false };
		case "$/release":
			return { t: "release", ids: params.ids };
	}
	const m = LOCAL_NAMES[method] ?? method;
	const a = toArgs(params);
	return id === undefined ? { t: "note", m, a, raw: false } : { t: "call", id, m, a, raw: false };
}

let pipes: Pipes | undefined;
let link: RpcLink<AnyApi, AnyApi> | undefined;

/** Opens the pipes in `dir` and starts serving; `ended` runs once omb closed them. */
export function connect(dir: string, ended: (reason: string) => void): RpcLink<AnyApi, AnyApi> {
	const opened = new Pipes(dir);
	pipes = opened;
	const port: ReplyPort = {
		take() {
			const message = opened.readAnswer() as WireMessage | undefined;
			if (message === undefined) {
				// omb is gone and the caller cannot go on without an answer.
				process.exit(0);
			}
			if (message.error) return { id: message.id, ok: false, e: failureOf(message.error) };
			return { id: message.id, ok: true, v: unpack(message.result), raw: false };
		},
	};
	let deliver: ((frame: RpcFrame) => void) | undefined;
	link = new RpcLink<AnyApi, AnyApi>(
		{
			send: frame => opened.write(toWire(frame)),
			listen: handler => {
				deliver = handler;
				return () => {
					deliver = undefined;
				};
			},
		},
		{ name: "omb", sync: { port: port as never, counter: new Int32Array(1) } },
	);
	opened.read(
		message => {
			let frame: RpcFrame;
			try {
				frame = fromWire(message as WireMessage);
			} catch (error) {
				const id = (message as WireMessage | null)?.id;
				if (id !== undefined && (message as WireMessage).method !== undefined)
					opened.write({ jsonrpc: "2.0", id, error: { code: -32600, message: String(error) } });
				return;
			}
			deliver?.(frame);
		},
		() => ended("omb closed the connection"),
	);
	return link;
}

export function connected(): RpcLink<AnyApi, AnyApi> {
	if (!link) throw new Error("The extension host is not connected to omb");
	return link;
}

/** Calls `method` in omb and blocks until it answered. */
export function callSync(method: string, params: Params = {}): any {
	return connected().callSync(method, params);
}

/** Calls `method` in omb. */
export function call(method: string, params: Params = {}): Promise<any> {
	return connected().call(method, params);
}

/** Tells omb something it does not answer. */
export function notify(method: string, params: Params = {}): void {
	connected().notify(method, params);
}

/** Serves `method` for omb. */
export function serve(method: string, handler: (params: any) => unknown): void {
	connected().handle(method, params => handler(params ?? {}));
}

/** Writes a notification without RpcLink, for a process that is already ending. */
export function lastWords(method: string, params: Params): void {
	try {
		pipes?.write({ jsonrpc: "2.0", method, params: pack(params) });
	} catch {
		// Nothing left to tell.
	}
}

/**
 * Sends one of upstream's worker messages. It is data only: a function or class instance throws here,
 * so that the cell or page call it came from fails and the worker lives on.
 */
export function sendMessage(message: object): void {
	pipes?.write({ jsonrpc: "2.0", method: "message", params: packData(message) });
}

/** Hands omb's worker messages to `handler`. */
export function onMessage(handler: (message: any) => void): () => void {
	connected().onNotify("message", handler);
	return () => connected().onNotify("message", () => {});
}
