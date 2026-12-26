/**
 * What `http_wire.ts` plays to upstream and `http_wire_replay_tests.blood` to omb: a server's script and a
 * client's steps. `@PORT@` stands for the server's port.
 */
export type Act =
	| ["accept"]
	/** Receives a whole request and logs it. */
	| ["take", number]
	| ["say", number, string]
	| ["close", number]
	/** Waits until the client closes, and logs `gone`. */
	| ["gone", number]
	/** Waits for a `release` of the client. */
	| ["hold"]
	| ["nap", number];

export type Step =
	| ["request", number, string, unknown, Record<string, string>?]
	| ["cancel", number, string]
	| ["notify", string, unknown]
	| ["answer", number, unknown]
	| ["version", string]
	| ["listen"]
	| ["close"]
	/** Waits until so many events have come. */
	| ["events", number]
	/** Waits until the server has logged so many requests. */
	| ["taken", number]
	| ["release"]
	| ["nap", number];

export interface Case {
	name: string;
	era: "modern" | "legacy";
	sse?: boolean;
	path?: string;
	headers?: Record<string, string>;
	locked?: boolean;
	timeout?: number;
	/** The port has no server. */
	dead?: boolean;
	script: Act[];
	steps: Step[];
}

const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": { roots: {} }, "io.modelcontextprotocol/clientInfo": { name: "omp-coding-agent", version: "1.0.0" } };
const text = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));
const ok = (id: unknown, result: unknown = {}) => ({ jsonrpc: "2.0", id, result });
const bad = (id: unknown, code: number, message: string, data?: unknown) => ({ jsonrpc: "2.0", id, error: { code, message, data } });
const note = (method: string, params?: unknown) => ({ jsonrpc: "2.0", method, params });
const progress = (progressToken: unknown, amount: unknown, rest = {}) => note("notifications/progress", { progressToken, progress: amount, ...rest });

/** A whole response, after which the server closes. */
function reply(conn: number, status: string, headers: string[], body: unknown): Act[] {
	const t = text(body);
	return [["accept"], ["take", conn], ["say", conn, `HTTP/1.1 ${status}\r\n${headers.map(h => `${h}\r\n`).join("")}Content-Length: ${Buffer.byteLength(t)}\r\nConnection: close\r\n\r\n${t}`], ["close", conn]];
}
const json = (conn: number, body: unknown, ...headers: string[]) => reply(conn, "200 OK", ["Content-Type: application/json", ...headers], body);
const STREAM = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n";
const data = (...messages: unknown[]) => messages.map(m => `data: ${text(m)}\n\n`).join("");
/** An event stream that stays open. */
const open = (conn: number, events: string, ...headers: string[]): Act[] => [["accept"], ["take", conn], ["say", conn, STREAM.replace("\r\n\r\n", `\r\n${headers.map(h => `${h}\r\n`).join("")}\r\n`) + events]];
const sse = (conn: number, events: string): Act[] => [...open(conn, events), ["close", conn]];
const accepted = (conn: number) => reply(conn, "202 Accepted", [], "");
const refused = (conn: number) => reply(conn, "405 Method Not Allowed", [], "");
const NEVER: Act[] = [["accept"], ["take", 0], ["gone", 0]];
const init = (conn: number) => json(conn, ok(1, { protocolVersion: "2025-11-25", capabilities: {}, serverInfo: { name: "old", version: "1" } }), "Mcp-Session-Id: session-1");
/** Opens a session: three connections, five events with `opened`. */
const SESSION_SCRIPT = [...init(0), ...accepted(1)];
const SESSION_STEPS: Step[] = [["request", 1, "initialize", { protocolVersion: "2025-11-25" }], ["events", 2], ["version", "2025-11-25"], ["notify", "notifications/initialized", {}], ["events", 3]];

const list: Step = ["request", 1, "tools/list", {}];
/** One request and its end. */
const one = (name: string, era: "modern" | "legacy", script: Act[], more: Partial<Case> = {}): Case => ({ name, era, script, steps: [["request", 1, "tools/list", { _meta: META }], ["events", 2], ["close"]], ...more });

const cases: Case[] = [
	{
		name: "modern: metadata headers and no session", era: "modern", headers: { "MCP-Protocol-Version": "1999-01-01", "X-Api-Key": "test-key" },
		script: [...json(0, ok(1, { content: [] }), "Mcp-Session-Id: s"), ...json(1, ok(2)), ...json(2, ok(3)), ...json(3, ok(4)), ...accepted(4)],
		steps: [
			["request", 1, "tools/call", { name: "météo", arguments: { a: 1.5, b: [null, true, "ü\n"] }, _meta: META }, { "Mcp-Param-Region": "eu-west-1", "Mcp-Method": "wrong", "Mcp-Param-Two": "=?base64?w6k=?=" }], ["events", 2],
			["request", 2, "resources/read", { uri: "file:///a.txt", _meta: { "io.modelcontextprotocol/protocolVersion": "2027-01-01" } }], ["events", 3],
			["request", 3, "tools/list", { _meta: META }], ["events", 4],
			["request", 4, "prompts/get", { name: 5 }], ["events", 5],
			["notify", "notifications/x", { uri: "u" }], ["events", 6], ["close"],
		],
	},
	{
		name: "modern: progress before the result", era: "modern", script: [...sse(0, data(progress(1, 1, { total: 2 }), note("notifications/message", { a: 1 }), ok(1, { content: [{ type: "text", text: "done" }] }), progress(1, 2)))],
		steps: [["request", 1, "tools/call", { name: "slow", arguments: {}, _meta: { ...META, progressToken: 1 } }], ["events", 4], ["close"]],
	},
	{
		name: "modern: a subscription is cancelled by closing its stream", era: "modern",
		script: [...open(0, data(note("notifications/subscriptions/acknowledged", { notifications: { toolsListChanged: true } }))), ["hold"], ["say", 0, data(note("notifications/tools/list_changed", {}))], ["gone", 0]],
		steps: [["request", 1, "subscriptions/listen", { notifications: { toolsListChanged: true }, _meta: META }], ["events", 2], ["release"], ["events", 3], ["cancel", 1, "no longer wanted"], ["events", 4], ["taken", 2], ["close"]],
	},
	one("modern: a JSON-RPC error under an error status", "modern", reply(0, "400 Bad Request", ["Content-Type: application/json", "X-Request-Id: r-1"], bad(1, -32602, "Unknown tool: nope", { token: "abc", why: "x" }))),
	one("modern: a retryable status with a JSON-RPC error", "modern", reply(0, "503 Service Unavailable", [], bad(null, -32000, "busy"))),
	one("modern: 401 keeps its challenge", "modern", reply(0, "401 Unauthorized", ['WWW-Authenticate: Bearer resource_metadata="https://auth.example.test/prm/probe"', "Mcp-Auth-Server: https://auth.example.test"], "rejected Authorization: Bearer server-secret")),
	one("modern: 403 with a JSON-RPC error stays a status", "modern", reply(0, "403 Forbidden", [], bad(1, -32000, "no"))),
	...["404 Not Found", "500 Internal Server Error", "502 Bad Gateway", "503 Service Unavailable", "429 Too Many Requests"].map(s => one(`modern: status ${s}`, "modern", reply(0, s, ["traceparent: 00-ab-cd-01"], "plain text"))),
	one("modern: an error body that is JSON but no error", "modern", reply(0, "400 Bad Request", [], { error: { code: "x", message: 1 } })),
	one("modern: an error body that is empty", "modern", reply(0, "400 Bad Request", [], "")),
	one("modern: requests of the server and foreign answers are ignored", "modern", sse(0, data({ jsonrpc: "2.0", id: 7, method: "ping" }, ok(2), ok("1"), [5, "x", null, note("notifications/a"), [note("notifications/b")]], ok(1, { fine: true }))), {
		// The notification comes before the answer.
		steps: [["request", 1, "tools/list", { _meta: META }], ["events", 3], ["close"]],
	}),
	one("modern: a stream without an answer", "modern", sse(0, ": hello\n\ndata:\n\nid: 3\n\n")),
	one("modern: a stream with broken JSON", "modern", sse(0, "data: {nope\n\n")),
	one("modern: a stream with a malformed error", "modern", sse(0, data({ jsonrpc: "2.0", id: 1, error: { code: 1 } }))),
	one("modern: a stream with an error", "modern", sse(0, data(bad(1, -32603, "fetch failed inside the tool")))),
	one("modern: a stream with neither result nor error", "modern", sse(0, data({ jsonrpc: "2.0", id: 1 }))),
	one("modern: an answer cut off by the end of the stream", "modern", sse(0, `data: ${text(ok(1, { tail: 1 }))}`)),
	one("modern: a stream that breaks", "modern", [["accept"], ["take", 0], ["say", 0, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: 900\r\n\r\n: x\n\n"], ["close", 0]]),
	one("modern: an event stream without content", "modern", reply(0, "200 OK", ["Content-Type: text/event-stream"], "")),
	one("modern: status 204", "modern", [["accept"], ["take", 0], ["say", 0, "HTTP/1.1 204 No Content\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n"], ["close", 0]]),
	one("modern: 202 without content", "modern", accepted(0)),
	one("modern: answers with an empty body", "modern", json(0, "")),
	...["{not-json", "[]", "null", { id: 1, result: {} }, { jsonrpc: "2.0", id: 1 }, { jsonrpc: "2.0", id: 1, error: null }, { jsonrpc: "2.0", id: 1, error: { code: 1 } }, { jsonrpc: "2.0", id: 99, result: 5 }, '{"jsonrpc":"2.0","result":1,', "<html>"].map(b => one(`modern: body ${text(b)}`, "modern", json(0, b))),
	one("modern: a name that cannot stand in a header", "modern", [], { steps: [["request", 1, "bad\nmethod", {}], ["events", 2], ["close"]] }),

	{ name: "legacy: a session from its start to DELETE", era: "legacy", headers: { "mcp-protocol-version": "1999-01-01", "X-Tenant": "t" }, script: [...SESSION_SCRIPT, ...refused(2), ...json(3, ok(2, { tools: [] })), ...accepted(4)], steps: [...SESSION_STEPS, ["listen"], ["events", 4], ["request", 2, "tools/list", {}], ["events", 5], ["close"], ["events", 6]] },
	{ name: "legacy: 404 ends the session", era: "legacy", script: [...SESSION_SCRIPT, ...reply(2, "404 Not Found", [], "Session not found")], steps: [...SESSION_STEPS, ["request", 2, "tools/list", {}], ["events", 5]] },
	{ name: "legacy: 404 for a notification does not end the session", era: "legacy", script: [...SESSION_SCRIPT, ...reply(2, "404 Not Found", [], "Session not found"), ...accepted(3)], steps: [...SESSION_STEPS, ["notify", "notifications/x", {}], ["events", 4], ["close"], ["events", 5]] },
	{ name: "legacy: 404 without a session", era: "legacy", script: [...reply(0, "404 Not Found", [], "Not here"), ...json(1, ok(2))], steps: [list, ["events", 2], ["request", 2, "tools/list", {}], ["events", 3], ["close"]] },
	{ name: "legacy: the server changes the session id", era: "legacy", script: [...SESSION_SCRIPT, ...json(2, ok(2), "Mcp-Session-Id: session-2"), ...json(3, ok(3)), ...accepted(4)], steps: [...SESSION_STEPS, ["request", 2, "a", {}], ["events", 4], ["request", 3, "b", {}], ["events", 5], ["close"], ["events", 6]] },
	{ name: "legacy: 404 ends the other requests too", era: "legacy", script: [...SESSION_SCRIPT, ["accept"], ["take", 2], ...reply(3, "404 Not Found", [], "gone"), ["gone", 2]], steps: [...SESSION_STEPS, ["request", 2, "slow", {}], ["taken", 3], ["request", 3, "b", {}], ["events", 6]] },
	one("legacy: a JSON body cut short", "legacy", [["accept"], ["take", 0], ["say", 0, 'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 1000\r\nConnection: close\r\n\r\n{"jsonrpc":"2.0",'], ["close", 0]]),
	one("legacy: the connection closes after the request", "legacy", [["accept"], ["take", 0], ["close", 0]]),
	one("legacy: no server", "legacy", [], { dead: true }),
	one("legacy: a server error with data and a trace id", "legacy", json(0, bad(1, -32042, "upstream rejected the call", { detail: "x".repeat(3000), token: "server-secret", traceId: "data-trace" }), "X-Request-Id: request-abc123")),
	one("legacy: an error status with a JSON-RPC error stays a status", "legacy", reply(0, "400 Bad Request", [], bad(1, -32602, "no"))),
	one("legacy: an error body cut short", "legacy", [["accept"], ["take", 0], ["say", 0, "HTTP/1.1 500 Oops\r\nContent-Length: 1000\r\nConnection: close\r\n\r\nabc"], ["close", 0]]),
	...(["for the headers", "for a JSON body", "for an event"] as const).flatMap((wait, i): Case[] => {
		const said = ["", 'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{"jsonrpc":"2.0","id":"', `${STREAM}: accepted\n\n`][i];
		const script: Act[] = [["accept"], ["take", 0], ["say", 0, said], ["gone", 0]];
		return [
			{ name: `legacy: a wait ${wait} ends with the caller`, era: "legacy", timeout: 0, script, steps: [["request", 1, "tools/call", {}], ["taken", 1], ["nap", 30], ["cancel", 1, "caller gave up"], ["events", 2], ["taken", 2], ["close"]] },
			{ name: `legacy: a wait ${wait} ends with the connection`, era: "legacy", timeout: 0, script, steps: [["request", 1, "tools/call", {}], ["taken", 1], ["nap", 30], ["close"], ["events", 3], ["taken", 2]] },
		];
	}),
	{ name: "legacy: the bound of a notification covers the error body", era: "legacy", timeout: 80, script: [["accept"], ["take", 0], ["say", 0, "HTTP/1.1 500 Oops\r\n\r\npartial failure body"], ["gone", 0]], steps: [["notify", "notifications/initialized", {}], ["events", 2], ["close"]] },
	{ name: "legacy: the bound of a notification covers the wait for the headers", era: "legacy", timeout: 80, script: NEVER, steps: [["notify", "notifications/initialized", {}], ["events", 2], ["close"]] },
	{ name: "legacy: a notification ends with the connection", era: "legacy", script: NEVER, steps: [["notify", "notifications/initialized", {}], ["taken", 1], ["close"], ["events", 3]] },
	{ name: "legacy: a refused notification", era: "legacy", script: reply(0, "500 Oops", ["X-Request-Id: r"], "broken"), steps: [["notify", "notifications/initialized", {}], ["events", 2], ["close"]] },
	{ name: "legacy: a notification without a server", era: "legacy", dead: true, script: [], steps: [["notify", "notifications/initialized", {}], ["events", 2], ["close"]] },
	{ name: "legacy: messages after the answer still arrive when the caller has gone", era: "legacy", script: [...open(0, data(ok(1))), ["hold"], ["say", 0, data(note("notifications/message"))], ["close", 0]], steps: [["request", 1, "tools/list", {}], ["events", 2], ["cancel", 1, "late"], ["release"], ["events", 3], ["close"]] },
	{ name: "legacy: the stream of a notification outlives the bound", era: "legacy", timeout: 80, script: [...open(0, ": accepted\n\n"), ["hold"], ["say", 0, data(note("notifications/message"), [note("notifications/n1"), [note("notifications/n2")]])], ["close", 0]], steps: [["notify", "notifications/initialized", {}], ["events", 2], ["nap", 200], ["release"], ["events", 5], ["close"]] },
	{ name: "legacy: the stream of a notification ends at broken JSON", era: "legacy", script: [...open(0, data(note("notifications/one"), "{bad", note("notifications/two"))), ["gone", 0]], steps: [["notify", "notifications/initialized", {}], ["taken", 2], ["close"]] },
	{ name: "legacy: only what precedes the result is progress", era: "legacy", script: sse(0, `data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progressToken":1,"progress":1e309}}\n\n${data([progress("1", 99), progress(1, "invalid"), progress(1, 1, { total: 3, message: "fetching" }), ok(1, { done: true }), progress(1, 2)])}`), steps: [["request", 1, "tools/call", { _meta: { progressToken: 1 } }], ["events", 7], ["close"]] },
	{ name: "legacy: the server asks on the stream of a request", era: "legacy", script: [...open(0, data({ jsonrpc: "2.0", id: "s-1", method: "ping" }, { jsonrpc: "2.0", id: 4, method: "roots/list", params: { a: 1 } })), ...accepted(1), ["say", 0, data(ok(1))], ["close", 0]], steps: [["request", 1, "tools/list", {}], ["events", 3], ["answer", "s-1" as never, { fine: 1 }], ["events", 4], ["close"]] },
	...([["closed", ""], ["cut", "Content-Length: 900\r\n"]] as const).map(([how, header]): Case => ({
		name: `legacy: a ${how} stream is resumed`, era: "legacy", script: [["accept"], ["take", 0], ["say", 0, STREAM.replace("\r\n\r\n", `\r\n${header}\r\n`) + "id: stream-1\nretry: 20\ndata:\n\n"], ["nap", 50], ["close", 0], ...sse(1, "id: stream-2\nretry: 1\n\n"), ...sse(2, data(ok(1, { tools: ["resumed"] })))],
		steps: [["version", "2025-11-25"], ["request", 1, "tools/list", {}], ["events", 2], ["close"]],
	})),
	...([["401", reply(1, "401 Unauthorized", [], "expired")], ["another kind", json(1, "{}")], ["no kind", reply(1, "200 OK", [], "x")]] as const).map(([how, answer]): Case => ({
		name: `legacy: a resume refused with ${how}`, era: "legacy", headers: { Authorization: "Bearer test-key" }, script: [...sse(0, "id: stream-1\nretry: 0\ndata:\n\n"), ...answer], steps: [["request", 1, "tools/call", {}], ["events", 2], ["close"]],
	})),
	{ name: "legacy: a resume whose error body stalls ends with the caller", era: "legacy", timeout: 0, script: [...sse(0, "id: stream-1\nretry: 0\ndata:\n\n"), ["accept"], ["take", 1], ["say", 1, "HTTP/1.1 503 Oops\r\n\r\nunavailable"], ["gone", 1]], steps: [["request", 1, "tools/call", {}], ["taken", 2], ["nap", 30], ["cancel", 1, "caller gave up"], ["events", 2], ["taken", 3], ["close"]] },
	one("legacy: a stream without an answer or an event id", "legacy", sse(0, "")),
	one("legacy: an empty event id clears the cursor", "legacy", sse(0, "id: a\ndata:\n\nid:\ndata:\n\n")),
	one("legacy: a stream with broken JSON", "legacy", sse(0, "data: {nope\n\n")),
	one("legacy: a stream with a malformed error", "legacy", sse(0, data({ jsonrpc: "2.0", id: 1, error: 5 }))),
	one("legacy: a stream with an error", "legacy", sse(0, data(bad(1, -5, "no")))),

	{ name: "listener: resumes with the last event id", era: "legacy", timeout: 0, script: [...sse(0, 'id: poll-1\nretry: 30\ndata: {"jsonrpc":"2.0","method":"notifications/first"}\n\n'), ...open(1, `id: poll-2\n${data(note("notifications/second"))}`), ["gone", 1]], steps: [["listen"], ["events", 4], ["close"], ["events", 5]] },
	{ name: "listener: opens anew without a cursor", era: "legacy", timeout: 0, script: [...sse(0, "retry: 30\n\n"), ...open(1, data(note("notifications/second"))), ["gone", 1]], steps: [["listen"], ["events", 3], ["close"], ["events", 4]] },
	{ name: "listener: gives up after three idle streams", era: "legacy", timeout: 0, script: [0, 1, 2, 3].flatMap(c => sse(c, "retry: 30\n\n")), steps: [["listen"], ["taken", 4], ["nap", 150], ["close"]] },
	{ name: "listener: goes on while there are event ids", era: "legacy", timeout: 0, script: [...[0, 1, 2, 3, 4, 5].flatMap(c => sse(c, `id: ${c}\nretry: 30\ndata:\n\n`)), ...open(6, ""), ["gone", 6]], steps: [["listen"], ["taken", 7], ["close"]] },
	{ name: "listener: tries again after a server error, not after a refusal", era: "legacy", timeout: 0, script: [...sse(0, "id: a\nretry: 30\ndata:\n\n"), ...reply(1, "500 Oops", [], ""), ...refused(2)], steps: [["listen"], ["taken", 3], ["nap", 100], ["close"]] },
	{ name: "listener: broken JSON does not end it", era: "legacy", timeout: 0, script: [...sse(0, `id: a\nretry: 30\ndata: {bad\n\n${data(note("notifications/lost"))}`), ...open(1, data(note("notifications/found"))), ["gone", 1]], steps: [["listen"], ["events", 3], ["close"]] },
	{ name: "listener: a JSON answer is no stream", era: "legacy", script: [...json(0, { name: "asp" }), ...json(1, ok(1))], steps: [["listen"], ["events", 2], ["request", 1, "tools/list", {}], ["events", 3], ["close"]] },
	{ name: "listener: the start is bounded", era: "legacy", timeout: 400, script: NEVER, steps: [["listen"], ["events", 2], ["taken", 2], ["close"]] },
	{ name: "listener: there is only one", era: "legacy", script: [...open(0, ": x\n\n"), ["hold"], ["say", 0, data({ jsonrpc: "2.0", id: 1, method: "ping" })], ["gone", 0]], steps: [["listen"], ["events", 2], ["listen"], ["events", 3], ["release"], ["events", 4], ["close"]] },
	{ name: "listener: without a server", era: "legacy", dead: true, script: [], steps: [["listen"], ["events", 2], ["close"]] },

	one("policy: the protocol's headers win whatever their case", "legacy", json(0, ok(1)), { headers: { "content-type": "text/plain", "x-tenant": "t", ACCEPT: "x", "Mcp-Session-Id": "mine" } }),
	one("policy: locked, the same origin keeps the configured headers", "legacy", [...reply(0, "307 Temporary Redirect", ["Location: /mcp2?a=1"], ""), ...reply(1, "308 Permanent Redirect", ["Location: http://127.0.0.1:@PORT@/mcp3"], ""), ...json(2, ok(1))], { locked: true, headers: { "X-Tenant": "t", Authorization: "Bearer test-key" } }),
	one("policy: locked, another origin gets the protocol's headers only", "legacy", [...reply(0, "307 Temporary Redirect", ["Location: http://localhost:@PORT@/mcp"], ""), ...json(1, ok(1))], { locked: true, headers: { "X-Tenant": "secret" } }),
	one("policy: locked, a POST does not become a GET", "legacy", reply(0, "302 Found", ["Location: /elsewhere"], ""), { locked: true }),
	one("policy: locked, a redirect to nowhere", "legacy", reply(0, "302 Found", [], ""), { locked: true }),
	one("policy: locked, a location that is no address", "legacy", reply(0, "307 Temporary Redirect", ["Location: http://[bad/"], ""), { locked: true }),
	one("policy: locked, too many redirects", "legacy", [0, 1, 2, 3, 4, 5].flatMap(c => reply(c, "307 Temporary Redirect", ["Location: /mcp"], "")), { locked: true }),
	{ name: "policy: locked, a GET follows any redirect", era: "legacy", locked: true, script: [...reply(0, "302 Found", ["Location: /other"], ""), ...refused(1)], steps: [["listen"], ["events", 2], ["close"]] },
	one("policy: unlocked, redirects as fetch does them", "legacy", [...reply(0, "307 Temporary Redirect", ["Location: http://localhost:@PORT@/mcp"], ""), ...json(1, ok(1))], { headers: { "X-Tenant": "t", Authorization: "Bearer test-key" } }),
	one("policy: unlocked, 302 makes a GET", "legacy", [...reply(0, "302 Found", ["Location: /x"], ""), ...json(1, ok(1))]),
	one("policy: an address that is none", "legacy", [], { path: "http://[bad/" }),
	one("policy: locked, an address that is none", "legacy", [], { path: "http://[bad/", locked: true }),
];

// The transport of 2024-11-05.
const ENDPOINT = "event: endpoint\ndata: /messages/?session_id=s1\n\n";
const message = (m: unknown) => `event: message\ndata: ${text(m)}\n\n`;
const old = (name: string, script: Act[], steps: Step[], more: Partial<Case> = {}): Case => ({ name: `sse: ${name}`, era: "legacy", sse: true, path: "/mcp/sse", script, steps, ...more });
cases.push(
	old("answers come on the stream", [...open(0, ENDPOINT), ...accepted(1), ...accepted(2), ["say", 0, message(ok(1, { tools: [] }))], ["gone", 0]], [["events", 1], ["version", "2024-11-05"], ["notify", "notifications/initialized", {}], ["events", 2], ["request", 1, "tools/list", {}], ["events", 3], ["close"], ["events", 4], ["taken", 4]], { headers: { "MCP-Protocol-Version": "x", "X-Tenant": "t" } }),
	old("progress and answers to nobody", [...open(0, ENDPOINT), ...accepted(1), ["say", 0, message([progress(1, 1), ok(9), ok("1"), ok(1, { done: true }), ok(1, { twice: true }), 5, progress(1, 2)]) + "event: endpoint\ndata: /other\n\ndata: [DONE]\n\n" + message(note("notifications/x"))], ["gone", 0]], [["events", 1], ["request", 1, "tools/call", {}], ["events", 5], ["close"]]),
	old("no endpoint in time", [...open(0, ": hello\n\n"), ["gone", 0]], [["events", 2]], { timeout: 80 }),
	old("no answer in time", NEVER, [["events", 2]], { timeout: 80 }),
	old("an endpoint on another origin", [...open(0, "event: endpoint\ndata: https://attacker.example/m?s=1\n\n"), ["gone", 0]], [["events", 2]], { headers: { Authorization: "Bearer test-key" } }),
	old("an endpoint that is no address", [...open(0, "event: endpoint\ndata: http://[bad/\n\n"), ["gone", 0]], [["events", 2]]),
	old("the stream ends without an endpoint", sse(0, message(note("notifications/x"))), [["events", 3]]),
	old("the stream breaks without an endpoint", [["accept"], ["take", 0], ["say", 0, STREAM.replace("\r\n\r\n", "\r\nContent-Length: 900\r\n\r\n: x\n\n")], ["close", 0]], [["events", 2]]),
	old("no server", [], [["events", 2]], { dead: true }),
	...["404 Not Found", "500 Oops", "401 Unauthorized"].map(s => old(`the stream is refused with ${s}`, reply(0, s, ["WWW-Authenticate: Bearer"], "why"), [["events", 2]])),
	old("the stream ends while a request waits", [...open(0, ENDPOINT), ...accepted(1), ["hold"], ["close", 0]], [["events", 1], ["request", 1, "tools/list", {}], ["taken", 2], ["nap", 60], ["release"], ["events", 3]]),
	old("the stream breaks while a request waits", [["accept"], ["take", 0], ["say", 0, STREAM.replace("\r\n\r\n", "\r\nContent-Length: 900\r\n\r\n") + ENDPOINT], ...accepted(1), ["hold"], ["close", 0]], [["events", 1], ["request", 1, "tools/list", {}], ["taken", 2], ["nap", 60], ["release"], ["events", 3]]),
	old("broken JSON ends the connection", [...open(0, ENDPOINT), ...accepted(1), ["hold"], ["say", 0, message("{bad")], ["gone", 0]], [["events", 1], ["request", 1, "tools/list", {}], ["taken", 2], ["nap", 60], ["release"], ["events", 3]]),
	old("the connection of a request closes", [...open(0, ENDPOINT), ["accept"], ["take", 1], ["close", 1], ["gone", 0]], [["events", 1], ["request", 1, "tools/call", { name: "write" }], ["events", 2], ["close"]]),
	...["404 Not Found", "500 Oops"].map(s => old(`a request is refused with ${s}`, [...open(0, ENDPOINT), ...reply(1, s, ["X-Request-Id: r"], "why"), ["gone", 0]], [["events", 1], ["request", 1, "tools/call", {}], ["events", 2], ["close"]])),
	old("a notification is refused", [...open(0, ENDPOINT), ...reply(1, "503 Oops", [], "why"), ["gone", 0]], [["events", 1], ["notify", "notifications/x", {}], ["events", 2], ["close"]]),
	old("a notification takes too long", [...open(0, ENDPOINT), ["accept"], ["take", 1], ["gone", 1], ["gone", 0]], [["events", 1], ["notify", "notifications/x", {}], ["events", 2], ["taken", 3], ["close"]], { timeout: 150 }),
	old("errors of the server", [...open(0, ENDPOINT), ...accepted(1), ["say", 0, message(bad(1, -32603, "fetch failed inside the tool"))], ...accepted(2), ["say", 0, message({ id: 2, error: "x" })], ["gone", 0]], [["events", 1], ["request", 1, "a", {}], ["events", 2], ["request", 2, "b", {}], ["events", 3], ["close"]]),
	old("the server asks", [...open(0, ENDPOINT + message({ jsonrpc: "2.0", id: 5, method: "ping" })), ...accepted(1), ["gone", 0]], [["events", 2], ["answer", 5, {}], ["taken", 2], ["close"]]),
	old("the answer waits for the status of the request", [...open(0, ENDPOINT), ["accept"], ["take", 1], ["say", 0, message(ok(1)) + message(note("notifications/after"))], ["hold"], ["say", 1, "HTTP/1.1 500 Oops\r\nContent-Length: 1\r\nConnection: close\r\n\r\nx"], ["close", 1], ["gone", 0]], [["events", 1], ["request", 1, "a", {}], ["events", 2], ["release"], ["events", 3], ["close"]]),
	old("the caller gives up", [...open(0, ENDPOINT), ["accept"], ["take", 1], ["gone", 1], ...accepted(2), ["gone", 0]], [["events", 1], ["request", 1, "a", {}], ["taken", 2], ["cancel", 1, "one"], ["events", 2], ["taken", 3], ["request", 2, "b", {}], ["taken", 4], ["nap", 60], ["cancel", 2, "two"], ["events", 3], ["close"]], { timeout: 0 }),
	old("everything ends with the connection", [...open(0, ENDPOINT), ["accept"], ["take", 1], ["accept"], ["take", 2], ["gone", 1], ["gone", 2], ["gone", 0]], [["events", 1], ["notify", "notifications/initialized", {}], ["taken", 2], ["request", 1, "tools/call", {}], ["taken", 3], ["close"], ["events", 4], ["taken", 6]], { timeout: 0 }),
	old("locked, another origin does not get the configured headers", [...reply(0, "302 Found", ["Location: http://localhost:@PORT@/sse2"], ""), ...open(1, "event: endpoint\ndata: m\n\n"), ...accepted(2), ["gone", 1]], [["events", 1], ["notify", "notifications/x", {}], ["events", 2], ["close"]], { locked: true, headers: { "X-Tenant": "secret" } }),
);
export default cases;
