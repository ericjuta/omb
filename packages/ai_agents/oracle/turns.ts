/**
 * Records turns of upstream's `streamCursor` for `cursor/turns_tests.blood`.
 *
 * Each scenario runs against an HTTP/2 server on this machine that plays a script. One line per scenario: the
 * requests, scripts and tool results it was given, and what came of it: request headers, each message sent, the
 * arguments that tools got, the results that were stored, the events and the final message.
 *
 *   <omb>/scripts/offline .. bun packages/ai/oracle/turns.ts <file>
 */
import { NOW, resetIds, stable } from "./common";
import { writeFileSync } from "node:fs";
import * as http2 from "node:http2";
import type { AddressInfo } from "node:net";
import { streamCursor } from "@oh-my-pi/pi-ai/providers/cursor";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import * as proto from "@oh-my-pi/pi-catalog/discovery/cursor-proto";
import { create, encodeJsonValue, toBinary } from "@oh-my-pi/pi-catalog/discovery/protobuf";

type Json = Record<string, any>;
/** `data`: one write. `await`: until so many messages other than heartbeats have come. */
type Step = { data?: Uint8Array[]; await?: number; end?: true; reset?: number; trailers?: Record<string, string>; sleep?: number };
type Handler = { text?: string; isError?: boolean; details?: unknown; error?: string; output?: [string, string][]; none?: true; delay?: number; content?: Json[] };
interface Turn {
	context: Json | ((messages: Json[]) => Json);
	options?: Json;
	/** The script of each attempt. The last one also serves those that follow. */
	attempts: Step[][];
}
interface Scenario {
	name: string;
	model?: Json;
	handlers?: Record<string, Handler>;
	/** The host changes the results it stores. */
	rewrites?: boolean;
	turns: Turn[];
}

const p: Record<string, any> = proto;
const make = (name: string, value: Json = {}): any => create(p[`${name}Schema`], value);

function frame(data: Uint8Array, flags = 0): Buffer {
	const out = Buffer.alloc(5 + data.length);
	out[0] = flags;
	out.writeUInt32BE(data.length, 1);
	out.set(data, 5);
	return out;
}
const server = (which: string, value: unknown) => frame(toBinary(p.AgentServerMessageSchema, make("AgentServerMessage", { message: { case: which, value } })));
const update = (which: string, value: unknown) => server("interactionUpdate", make("InteractionUpdate", { message: { case: which, value } }));
const text = (t: string) => update("textDelta", make("TextDeltaUpdate", { text: t }));
const thinking = (t: string) => update("thinkingDelta", make("ThinkingDeltaUpdate", { text: t }));
const thought = () => update("thinkingCompleted", make("ThinkingCompletedUpdate", { thinkingDurationMs: 5 }));
const tokens = (n: number) => update("tokenDelta", make("TokenDeltaUpdate", { tokens: n }));
const heartbeat = () => update("heartbeat", make("HeartbeatUpdate"));
const step = () => update("stepCompleted", make("StepCompletedUpdate", { stepId: 0n, stepDurationMs: 1n }));
const ended = (usage: Json = {}) => update("turnEnded", make("TurnEndedUpdate", usage));
const call = (tool: string, value: unknown, toolCallId?: string) => make("ToolCall", { toolCallId, tool: { case: tool, value } });
const started = (callId: string, toolCall: unknown) => update("toolCallStarted", make("ToolCallStartedUpdate", { callId, toolCall }));
const completed = (callId: string, toolCall?: unknown) => update("toolCallCompleted", make("ToolCallCompletedUpdate", { callId, toolCall }));
const partial = (callId: string, argsTextDelta: string, toolCall?: unknown) => update("partialToolCall", make("PartialToolCallUpdate", { callId, argsTextDelta, toolCall }));
const editDelta = (callId: string, streamContentDelta: string) =>
	update("toolCallDelta", make("ToolCallDeltaUpdate", { callId, toolCallDelta: make("ToolCallDelta", { delta: { case: "editToolCallDelta", value: make("EditToolCallDelta", { streamContentDelta }) } }) }));
const exec = (id: number, which: string, value: unknown) => server("execServerMessage", make("ExecServerMessage", { id, execId: `exec-${id}`, message: { case: which, value } }));
const trailer = (body: unknown) => frame(Buffer.from(typeof body === "string" ? body : JSON.stringify(body)), 2);
const checkpoint = (value: Json = {}) => server("conversationCheckpointUpdate", make("ConversationStateStructure", value));
const setBlob = (id: number, data: Uint8Array) =>
	server("kvServerMessage", make("KvServerMessage", { id, message: { case: "setBlobArgs", value: make("SetBlobArgs", { blobId: sha(data), blobData: data }) } }));
const getBlob = (id: number, blobId: Uint8Array) => server("kvServerMessage", make("KvServerMessage", { id, message: { case: "getBlobArgs", value: make("GetBlobArgs", { blobId }) } }));
const query = (which: string, value: unknown) => server("interactionQuery", make("InteractionQuery", { id: 7, query: { case: which, value } }));
const sha = (data: Uint8Array | string) => new Uint8Array(new Bun.CryptoHasher("sha256").update(data).digest());
const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
/** Arguments of an MCP call: each a JSON value. */
const mcpArgs = (args: Json) => Object.fromEntries(Object.entries(args).map(([k, v]) => [k, v instanceof Uint8Array ? v : encodeJsonValue(v)]));
const mcp = (toolCallId: string, name: string, args: Json = {}, more: Json = {}) => make("McpArgs", { name, toolName: name, toolCallId, providerIdentifier: "pi-agent", args: mcpArgs(args), ...more });
const mcpCall = (toolCallId: string, name: string, args?: Json) => call("mcpToolCall", make("McpToolCall", { args: mcp(toolCallId, name, args) }));

const user = (content: unknown = "Hello") => ({ role: "user", content, timestamp: NOW });
const tool = (name: string, properties: Json = { path: { type: "string" } }) => ({ name, description: `The ${name} tool`, parameters: { type: "object", properties, required: Object.keys(properties) } });
const plain = (more: Json = {}): Json => ({ systemPrompt: ["Be brief."], messages: [user()], ...more });
const OPTIONS = { apiKey: "test-key", conversationId: "conversation", maxRetryDelayMs: 1 };
const one = (name: string, attempt: Step[], more: Partial<Scenario> & { context?: Json; options?: Json } = {}): Scenario => {
	const { context, options, ...rest } = more;
	return { name, turns: [{ context: context ?? plain(), options, attempts: [attempt] }], ...rest };
};
const say = (...data: Uint8Array[]): Step => ({ data });
const END: Step = { end: true };
const done = (...data: Uint8Array[]): Step[] => [say(...data, ended()), END];

const TOOLS = [tool("bash", { command: { type: "string" } }), tool("read"), tool("edit"), tool("lookup", { query: { type: "string", description: "What to look for" }, limit: { type: "number" } })];

/** One request for a local tool, the answer to it, and the end of the turn. */
const asks = (name: string, which: string, value: unknown, handlers: Record<string, Handler>, more: Partial<Scenario> & { context?: Json; options?: Json; frames?: number } = {}): Scenario => {
	const { frames = 2, ...rest } = more;
	return one(name, [say(exec(1, which, value)), { await: frames }, ...done(text("ok"))], { handlers, ...rest });
};
/** The same answer from each kind of local tool: a result, a failure, nothing, and no handler. */
const kinds = (which: string, value: () => unknown, op: string, result: Handler, frames = 2): Scenario[] => [
	asks(`${which}: result`, which, value(), { [op]: result }, { frames }),
	asks(`${which}: tool error`, which, value(), { [op]: { text: "It failed", isError: true } }, { frames }),
	asks(`${which}: empty tool error`, which, value(), { [op]: { text: "", isError: true } }, { frames }),
	asks(`${which}: thrown`, which, value(), { [op]: { error: "thrown by the host" } }, { frames }),
	asks(`${which}: no result`, which, value(), { [op]: { none: true } }, { frames }),
	asks(`${which}: no handler`, which, value(), {}, { frames }),
	asks(`${which}: result with an image`, which, value(), { [op]: { content: [{ type: "text", text: "a" }, { type: "image", data: "aGk=", mimeType: "image/png" }], details: { truncation: { truncated: true, truncatedBy: "lines", totalLines: 40, outputLines: 2, outputBytes: 9 } } } }, { frames }),
];

const GREP_TEXT = "# src/\n## a.ts#1f2e\n*12:const a = 1\n 13:const b = 2\n## b.ts\n*1|x\nno line";
const assistant = (content: Json[], more: Json = {}) => ({
	role: "assistant", content, api: "cursor-agent", provider: "cursor", model: "claude-4.5-sonnet", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	stopReason: "stop", timestamp: NOW, ...more,
});
const result = (toolCallId: string, t: string, more: Json = {}) => ({ role: "toolResult", toolCallId, toolName: "lookup", content: [{ type: "text", text: t }], isError: false, timestamp: NOW, ...more });
const toolCall = (id: string, name: string, args: Json) => ({ type: "toolCall", id, name, arguments: args });
const HISTORY = [
	user("First"),
	assistant([{ type: "thinking", thinking: "Hm" }, { type: "text", text: "Looking" }, toolCall("c1", "lookup", { query: "a" }), toolCall("c2", "read", { path: "b" }), { type: "text", text: "Again" }, toolCall("c3|fc_1", "bash", { command: "ls" })]),
	result("c1", "one"),
	result("c2", "two", { toolName: "read", isError: true }),
	result("c3|fc_1", "three", { toolName: "bash" }),
	result("lost", "", { toolName: "read" }),
	{ role: "developer", content: [{ type: "text", text: "note" }, { type: "image", data: "aGk=", mimeType: "image/png" }], timestamp: NOW },
	assistant([{ type: "text", text: "Other" }, toolCall("c4", "lookup", {})], { api: "anthropic-messages", provider: "anthropic", model: "claude-x" }),
	user("Last"),
];

const errorDetails = (error: number, details: Json) => ({ type: "aiserver.v1.ErrorDetails", value: Buffer.from(toBinary(p.ErrorDetailsSchema, make("ErrorDetails", { error, details: make("CustomErrorDetails", details) }))).toString("base64") });
const refused = (code: string, message: string, details?: unknown) => trailer({ error: { code, message, ...(details ? { details } : {}) } });

/** The server's own record of the prompt and of the answer, and the checkpoint that names them. */
function records(requestId: string, ...answers: unknown[]): { blobs: Buffer[]; state: Buffer } {
	const all = [json({ role: "system", content: "Be brief." }), json({ role: "user", content: [{ type: "text", text: "Hello" }], providerOptions: { cursor: { requestId } } }), ...answers.map(json)];
	return { blobs: all.map((data, i) => setBlob(100 + i, data)), state: checkpoint({ rootPromptMessagesJson: all.map(sha), tokenDetails: make("ConversationTokenDetails", { usedTokens: 1234, maxTokens: 200000 }) }) };
}
const ID = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

const read = (more: Json = {}) => make("ReadArgs", { path: "/w/a.ts", toolCallId: "call-1", ...more });
const shell = (more: Json = {}) => make("ShellArgs", { command: "ls", workingDirectory: "/w", toolCallId: "call-1", timeout: 30000, ...more });
const edit = (args?: Json, result?: Json) => call("editToolCall", make("EditToolCall", { args: args && make("EditArgs", args), result: result && make("EditResult", { result }) }), "inner-1");
const todos = (list: Json[], more: Json = {}) => call("updateTodosToolCall", make("UpdateTodosToolCall", { args: make("UpdateTodosArgs", { todos: list.map(t => make("TodoItem", t)), merge: true }), result: make("UpdateTodosResult", { result: { case: "success", value: make("UpdateTodosSuccess", { todos: list.map(t => make("TodoItem", t)), totalCount: list.length, wasMerge: true, ...more }) } }) }));
const LIST = [{ id: "1", content: "one", status: 3 }, { id: "2", content: "two", status: 2, dependencies: ["1"] }, { id: "3", content: "three", status: 4 }, { id: "4", content: "four", status: 1 }];

const scenarios: Scenario[] = [
	one("text", done(text("Hel"), heartbeat(), text("lo"), tokens(3), tokens(4))),
	one("text in pieces of frames", [say(text("Hel").subarray(0, 3)), { sleep: 30 }, say(text("Hel").subarray(3), text("lo").subarray(0, 9)), { sleep: 30 }, say(text("lo").subarray(9), ended()), END]),
	one("thinking", done(thinking("Hm"), thinking(", well"), thought(), text("Yes"), text(""), thinking("More"), text("!"))),
	one("hidden thinking", done(thinking("Hm"), thought(), text("Yes")), { options: { hideThinkingSummary: true } }),
	one("no system prompt", done(text("a")), { context: { messages: [user()] } }),
	one("system prompts and tools", done(text("a")), { context: plain({ systemPrompt: ["One", "", "Two"], tools: TOOLS }) }),
	one("no tools", done(text("a")), { context: plain({ tools: [] }) }),
	one("custom system prompt", done(text("a")), { options: { customSystemPrompt: "Mine" } }),
	one("images", done(text("a")), { context: plain({ messages: [user([{ type: "text", text: " Look " }, { type: "image", data: "aGk=", mimeType: "image/png" }])] }) }),
	one("only an image", done(text("a")), { context: plain({ messages: [user([{ type: "image", data: "aGk=", mimeType: "image/png" }])] }) }),
	one("blank prompt", done(text("a")), { context: plain({ messages: [user("  ")] }) }),
	one("history", done(text("a")), { context: plain({ messages: HISTORY, tools: TOOLS }) }),
	one("history that ends in results", done(text("a")), { context: plain({ messages: HISTORY.slice(0, 5), tools: TOOLS }) }),
	one("developer messages after the prompt", done(text("a")), { context: plain({ messages: [user("Ask"), { role: "developer", content: "context", timestamp: NOW }] }) }),
	one("a result twice", done(text("a")), { context: plain({ messages: [user(), assistant([toolCall("c1", "lookup", { query: "a" })]), result("c1", "old"), result("c1", "new"), user("Next")] }) }),
	one("caller headers", done(text("a")), { options: { headers: { "X-Own": "1", Host: "elsewhere", ":path": "/x", Authorization: "Bearer other", Connection: "close", "X-Request-Id": "mine" } } }),
	one("the context is asked for", [say(exec(3, "requestContextArgs", make("RequestContextArgs"))), { await: 2 }, ...done(text("a"))], { context: plain({ tools: TOOLS }) }),
	one("the context is asked for, projected schemas", [say(exec(3, "requestContextArgs", make("RequestContextArgs"))), { await: 2 }, ...done(text("a"))], {
		context: plain({ tools: [tool("lookup", { v: { anyOf: [{ type: "string" }, { type: "number" }] } })] }), model: { requiresCursorToolSchemaProjection: true },
	}),
	one("an MCP call streams", done(started("e1", mcpCall("m1", "lookup")), partial("e1", '{"query":"a'), partial("e1", '{"query":"a","limit":3}'), partial("e1", ""), completed("e1", mcpCall("m1", "lookup", { query: "a", limit: "3" })))),
	one("an MCP call streams pieces", done(started("e1", mcpCall("m1", "lookup")), partial("e1", '{"query":'), partial("e1", '"a"}'), completed("e1"))),
	one("an MCP call with cut arguments", done(started("e1", mcpCall("m1", "lookup")), partial("e1", '{"query":"a'), completed("e1", mcpCall("m1", "lookup", { query: "all" })))),
	one("an MCP call with broken arguments", done(started("e1", mcpCall("m1", "lookup")), partial("e1", "nonsense]"), completed("e1", mcpCall("m1", "lookup", { query: "all" })))),
	one("two calls at once", done(started("e1", mcpCall("m1", "lookup")), started("e2", mcpCall("m2", "lookup")), partial("e1", '{"query":"a"}'), partial("e2", '{"query":"b"}'), partial("e3", '{"query":"c"}'), completed("e1"), text("x"), completed("e2"))),
	one("an MCP call is left open", done(started("e1", mcpCall("m1", "lookup", { query: "x" })), partial("e1", '{"query":"a"'))),
	one("an MCP call without an id", done(started("", mcpCall("", "lookup", { nested: '{"a":1}', bad: new Uint8Array([0x7b, 0x7d]) })), completed(""))),
	asks("mcp: result", "mcpArgs", mcp("m1", "lookup", { query: "a", deep: { list: [1, null, true] }, text: '["x"]' }), { mcp: { text: "found", details: { a: 1 } } }, { context: plain({ tools: TOOLS }) }),
	asks("mcp: tool error", "mcpArgs", mcp("m1", "lookup"), { mcp: { text: "no", isError: true } }),
	asks("mcp: thrown", "mcpArgs", mcp("m1", "lookup"), { mcp: { error: "boom" } }),
	asks("mcp: no result", "mcpArgs", mcp("m1", "lookup"), { mcp: { none: true } }),
	asks("mcp: no handler", "mcpArgs", mcp("m1", "lookup"), {}),
	asks("mcp: approval", "mcpArgs", mcp("m1", "lookup", {}, { smartModeApprovalOnly: true }), { mcp: { text: "ran" }, approve: { text: "yes" } }),
	asks("mcp: no approval", "mcpArgs", mcp("m1", "lookup", {}, { smartModeApprovalOnly: true }), { mcp: { text: "ran" } }),
	asks("mcp: handed to the client", "mcpArgs", mcp("m1", "lookup", { query: "a" }), {}, { options: { externalToolExecutor: true }, context: plain({ tools: TOOLS }) }),
	one("mcp: shown first by its announcement", [say(started("e1", mcpCall("m1", "lookup")), partial("e1", '{"query":"a"}')), say(exec(1, "mcpArgs", mcp("m1", "lookup", { query: "a" }))), { await: 2 }, ...done(completed("e1"), text("ok"))], { handlers: { mcp: { text: "found" } } }),
	one("mcp: announced after it ran", [say(exec(1, "mcpArgs", mcp("m1", "lookup", { query: "a" }))), { await: 2 }, ...done(started("e1", mcpCall("m1", "lookup")), completed("e1"), text("ok"))], { handlers: { mcp: { text: "found" } } }),
	...kinds("readArgs", () => read(), "read", { text: "one\ntwo", details: { fileSize: 7, totalLines: 2 } }),
	asks("read: range", "readArgs", read({ offset: 3, limit: 5 }), { read: { text: "3\n4" } }),
	asks("read: from the end", "readArgs", read({ offset: -5, limit: 2 }), { read: { text: "3\n4" } }),
	asks("read: zero lines", "readArgs", read({ limit: 0 }), { read: { text: "" } }),
	asks("read: range in the path", "readArgs", read({ path: "/w/a.ts:3-9" }), { read: { text: "3\n4" } }),
	asks("read: not found", "readArgs", read(), { read: { text: "Path '/w/a.ts' not found", isError: true } }),
	asks("read: no id", "readArgs", read({ toolCallId: "" }), { read: { text: "x", details: { fileSize: 1.5, meta: { truncation: { totalLines: 90 } } } } }),
	...kinds("lsArgs", () => make("LsArgs", { path: "/w/", toolCallId: "call-1" }), "ls", { text: "a/\nb.ts (12 B)\n\n[2 more]\nsub/deep/" }),
	...kinds("grepArgs", () => make("GrepArgs", { pattern: "x", path: "src", glob: "*.ts", toolCallId: "call-1", offset: 2, caseInsensitive: true }), "grep", { text: GREP_TEXT, details: { files: ["src/a.ts", "src/b.ts"], truncated: true } }),
	asks("grep: files", "grepArgs", make("GrepArgs", { pattern: "x", toolCallId: "call-1", outputMode: "files_with_matches" }), { grep: { text: "a", details: { files: ["a", "b"], fileCount: 2 } } }),
	asks("grep: count", "grepArgs", make("GrepArgs", { pattern: "x", toolCallId: "call-1", outputMode: "count" }), { grep: { text: "a", details: { fileMatches: [{ path: "a", count: 3 }, { path: "b" }, { path: "c", count: 4 }] } } }),
	asks("grep: one file", "grepArgs", make("GrepArgs", { pattern: "x", path: "a.ts", toolCallId: "call-1" }), { grep: { text: "[a.ts#12ab]\n*3:x\n 4:y", details: { files: ["a.ts"] } } }),
	asks("grep: no pattern", "grepArgs", make("GrepArgs", { pattern: " ", glob: "*.ts", toolCallId: "call-1" }), { grep: { text: "a" } }),
	asks("grep: no pattern and no glob", "grepArgs", make("GrepArgs", { toolCallId: "call-1" }), { grep: { text: "a" } }),
	...kinds("writeArgs", () => make("WriteArgs", { path: "/w/a", fileText: "a\nb", fileBytes: Buffer.from("a\nb"), returnFileContentAfterWrite: true, toolCallId: "call-1" }), "write", { text: "Wrote" }),
	...kinds("deleteArgs", () => make("DeleteArgs", { path: "/w/a", toolCallId: "call-1" }), "delete", { text: "Deleted", details: { fileSize: 12 } }),
	...kinds("shellArgs", () => shell(), "shell", { text: "\u001b[1mout\u001b[0m\r\n" }),
	asks("shell: exit code", "shellArgs", shell({ hardTimeout: 7200000 }), { shell: { text: "bad", isError: true, details: { exitCode: 3 } } }),
	asks("shell: no id, long limit", "shellArgs", shell({ toolCallId: "", timeout: 900000 }), { shell: { text: "x" } }),
	...kinds("miniSweAgentBashArgs", () => shell(), "shell", { text: "out" }),
	...kinds("shellStreamArgs", () => shell(), "shell", { text: "out" }, 6),
	asks("shell stream: live", "shellStreamArgs", shell(), { shellStream: { text: "all", output: [["stdout", "one\ntw"], ["stdout", "o\u001b["], ["stdout", "1mthree\n"], ["stderr", "bad\n"], ["stdout", "rest"]] } }, { frames: 9 }),
	...kinds("diagnosticsArgs", () => make("DiagnosticsArgs", { path: "/w/a.ts", toolCallId: "call-1" }), "diagnostics", { text: "fine" }),
	...kinds("piReadArgs", () => make("PiReadExecArgs", { path: "/w/a.ts", offset: 2, limit: 3 }), "piRead", { text: "x" }),
	...kinds("piBashArgs", () => make("PiBashExecArgs", { command: "ls", timeout: 5 }), "piBash", { text: "x", details: { meta: { truncation: { truncatedBy: "bytes", totalLines: 9, outputLines: 3, outputBytes: 70 } } } }),
	...kinds("piEditArgs", () => make("PiEditExecArgs", { path: "/w/a", edits: [make("PiEditReplacement", { oldText: "a", newText: "b" }), make("PiEditReplacement", { oldText: "c", newText: "d" })] }), "piEdit", { text: "x", details: { diff: "-a\n+b", patch: "p", firstChangedLine: 4 } }),
	...kinds("piWriteArgs", () => make("PiWriteExecArgs", { path: "/w/a", content: "b" }), "piWrite", { text: "x" }),
	...kinds("piGrepArgs", () => make("PiGrepExecArgs", { pattern: "a.b(", path: "src", glob: "**/*.ts", literal: true, ignoreCase: true, context: 2, limit: 0 }), "piGrep", { text: "x\ny", details: { truncated: true } }),
	asks("piGrepArgs: per-file limit", "piGrepArgs", make("PiGrepExecArgs", { pattern: "a" }), { piGrep: { text: "x", details: { perFileLimitReached: 20, linesTruncated: true, truncated: true } } }),
	...kinds("piFindArgs", () => make("PiFindExecArgs", { pattern: "*.ts", path: "./src/../lib", limit: 5 }), "piFind", { text: "x", details: { resultLimitReached: 5 } }),
	...kinds("piLsArgs", () => make("PiLsExecArgs", {}), "piLs", { text: "x", details: { meta: { limits: { resultLimit: { reached: 8 } } } } }),
	asks("resources: list", "listMcpResourcesExecArgs", make("ListMcpResourcesExecArgs", { server: "docs" }), { listMcpResources: { details: [{ uri: "a://1", name: "One", mimeType: "text/plain", server: "docs" }, { uri: "a://2", server: "" }] } }),
	asks("resources: none", "listMcpResourcesExecArgs", make("ListMcpResourcesExecArgs"), { listMcpResources: { details: [] } }),
	asks("resources: thrown", "listMcpResourcesExecArgs", make("ListMcpResourcesExecArgs"), { listMcpResources: { error: "offline" } }),
	asks("resources: no handler", "listMcpResourcesExecArgs", make("ListMcpResourcesExecArgs"), {}),
	asks("resource: text", "readMcpResourceExecArgs", make("ReadMcpResourceExecArgs", { server: "docs", uri: "a://1" }), { readMcpResource: { details: { uri: "a://1", name: "One", text: "body" } } }),
	asks("resource: download", "readMcpResourceExecArgs", make("ReadMcpResourceExecArgs", { server: "docs", uri: "a://1", downloadPath: "x/y" }), { readMcpResource: { details: { uri: "a://1", downloadPath: "x/y", text: "body" } } }),
	asks("resource: missing", "readMcpResourceExecArgs", make("ReadMcpResourceExecArgs", { server: "docs", uri: "a://1" }), { readMcpResource: { none: true } }),
	asks("resource: thrown", "readMcpResourceExecArgs", make("ReadMcpResourceExecArgs", { server: "docs", uri: "a://1" }), { readMcpResource: { error: "offline" } }),
	asks("resource: no handler", "readMcpResourceExecArgs", make("ReadMcpResourceExecArgs", { server: "docs", uri: "a://1" }), {}),
	asks("mcp state", "mcpStateExecArgs", make("McpStateExecArgs"), {}, { context: plain({ tools: TOOLS }) }),
	asks("mcp state of another server", "mcpStateExecArgs", make("McpStateExecArgs", { serverIdentifiers: ["other"] }), {}, { context: plain({ tools: TOOLS }) }),
	asks("hook", "executeHookArgs", make("ExecuteHookArgs", { request: make("ExecuteHookRequest", { request: { case: "preToolUse", value: make("PreToolUseRequestQuery") } }) }), {}),
	asks("hook without a request", "executeHookArgs", make("ExecuteHookArgs"), {}, { frames: 3 }),
	asks("conversation search", "conversationSearchArgs", make("ConversationSearchArgs", { query: "q", limit: 3, toolCallId: "s1" }), {}),
	asks("git diff", "gitDiffRequest", make("GetDiffRequest"), {}, { frames: 3 }),
	one("unknown request", [say(server("execServerMessage", make("ExecServerMessage", { id: 9, execId: "x" }))), { await: 3 }, ...done(text("ok"))]),
	...([["backgroundShellSpawnArgs", "BackgroundShellSpawnArgs", { command: "a", workingDirectory: "/w" }], ["writeShellStdinArgs", "WriteShellStdinArgs", {}], ["fetchArgs", "FetchArgs", { url: "https://a.test" }], ["recordScreenArgs", "RecordScreenArgs", {}],
		["computerUseArgs", "ComputerUseArgs", {}], ["redactedReadArgs", "ReadArgs", { path: "a" }], ["subagentArgs", "SubagentArgs", {}], ["subagentAwaitArgs", "SubagentAwaitArgs", { agentId: "a" }], ["forceBackgroundShellArgs", "ForceBackgroundShellArgs", {}],
		["forceBackgroundSubagentArgs", "ForceBackgroundSubagentArgs", {}], ["smartModeClassifierArgs", "SmartModeClassifierArgs", {}], ["canvasDiagnosticsArgs", "CanvasDiagnosticsArgs", { path: "a" }], ["shellAllowlistPrecheckArgs", "ShellAllowlistPrecheckArgs", {}],
		["mcpAllowlistPrecheckArgs", "McpAllowlistPrecheckArgs", {}], ["webFetchAllowlistPrecheckArgs", "WebFetchAllowlistPrecheckArgs", {}], ["agentStoreConflictArgs", "AgentStoreConflictArgs", {}]] as const)
		.map(([which, schema, value]) => asks(which, which, make(schema, value as Json), {})),
	...([["webSearchRequestQuery", "WebSearchRequestQuery", 2], ["askQuestionInteractionQuery", "AskQuestionInteractionQuery", 2], ["switchModeRequestQuery", "SwitchModeRequestQuery", 2], ["exaSearchRequestQuery", "ExaSearchRequestQuery", 2],
		["exaFetchRequestQuery", "ExaFetchRequestQuery", 2], ["createPlanRequestQuery", "CreatePlanRequestQuery", 2], ["webFetchRequestQuery", "WebFetchRequestQuery", 2], ["setupVmEnvironmentArgs", "SetupVmEnvironmentArgs", 1]] as const)
		.map(([which, schema, frames]) => one(which, [say(query(which, make(schema))), { await: frames }, ...done(text("ok"))])),
	one("a write waits for the read before it", [say(exec(1, "readArgs", read()), exec(2, "writeArgs", make("WriteArgs", { path: "/w/a.ts", fileText: "b", toolCallId: "call-2" })), exec(3, "readArgs", read({ toolCallId: "call-3" }))), { await: 4 }, ...done(text("ok"))], {
		handlers: { read: { text: "a", delay: 30 }, write: { text: "Wrote", delay: 10 } },
	}),
	one("an edit", [say(started("e1", edit({ path: "/w/a.ts", streamContent: "" })), editDelta("e1", "new "), editDelta("e1", "text")), say(exec(1, "readArgs", read({ toolCallId: "inner-1" }))), { await: 2 },
		say(exec(2, "writeArgs", make("WriteArgs", { path: "/w/a.ts", fileText: "b", toolCallId: "inner-1" }))), { await: 3 }, ...done(completed("e1", edit({ path: "/w/a.ts", streamContent: "new text" }, { case: "success", value: make("EditSuccess", { path: "/w/a.ts" }) })), text("ok"))], {
		handlers: { read: { text: "a" }, write: { text: "Wrote" } },
	}),
	...([["success", "EditSuccess", { path: "/w/a", message: "Done" }], ["error", "EditError", { error: "bad", modelVisibleError: "worse" }], ["rejected", "EditRejected", {}], ["fileNotFound", "EditFileNotFound", { path: "/w/a" }], ["readPermissionDenied", "EditReadPermissionDenied", {}],
		["writePermissionDenied", "EditWritePermissionDenied", { path: "/w/a" }]] as const)
		.map(([which, schema, value]) => one(`an edit settles by itself: ${which}`, done(started("e1", edit({ path: "/w/a" })), completed("e1", edit({ path: "/w/a" }, { case: which, value: make(schema, value as Json) }))))),
	one("an edit is announced in parts", done(partial("e1", "", edit()), partial("e1", "", edit({ path: "/w/a", streamContent: "x" })), completed("e1", edit()))),
	one("an edit is cut off", [say(started("e1", edit({ path: "/w/a" })), step()), END]),
	one("to-dos", done(started("t1", todos(LIST)), completed("t1", todos(LIST)))),
	one("to-dos: partial", done(started("t1", todos(LIST)), completed("t1", todos(LIST, { totalCount: 9 })))),
	one("to-dos: the same twice", done(started("t1", todos([LIST[0], LIST[0]])), completed("t1", todos([LIST[0], LIST[0]])))),
	one("to-dos: waits for an open one", done(started("t1", todos([LIST[1]])), completed("t1", todos([LIST[1]])))),
	one("to-dos: cleared", done(started("t1", todos([])), completed("t1", todos([])))),
	one("to-dos: refused", done(started("t1", todos([])), completed("t1", call("updateTodosToolCall", make("UpdateTodosToolCall", { result: make("UpdateTodosResult", { result: { case: "error", value: make("UpdateTodosError") } }) }))))),
	one("to-dos: read", done(started("t1", call("readTodosToolCall", make("ReadTodosToolCall"))), completed("t1", call("readTodosToolCall", make("ReadTodosToolCall", { result: make("ReadTodosResult", { result: { case: "success", value: make("ReadTodosSuccess", { todos: [make("TodoItem", LIST[0])], totalCount: 1 }) } }) }))))),
	one("to-dos: no completion", done(started("", todos(LIST)))),
	one("scm", done(started("s1", call("connectScmToolCall", make("ConnectScmToolCall"))), completed("s1", call("connectScmToolCall", make("ConnectScmToolCall", {
		args: make("ConnectScmArgs", { toolCallId: "x", target: { case: "github", value: make("ConnectScmGithub", { repository: make("ConnectScmGithubRepository", { owner: "o", repo: "r" }) }) } }), result: make("ConnectScmResult", { result: { case: "rejected", value: make("ConnectScmRejected", { reason: "no" }) } }),
	}))))),
	one("scm: no answer", done(started("s1", call("connectScmToolCall", make("ConnectScmToolCall"))), completed("other"), completed("s1"))),
	one("web fetch", done(started("f1", call("webFetchToolCall", make("FetchToolCall", { args: make("FetchArgs", { url: "https://a.test", toolCallId: "w1" }) }))), completed("f1", call("webFetchToolCall", make("FetchToolCall", { args: make("FetchArgs", { url: "https://a.test/b" }), result: make("FetchResult", { result: { case: "success", value: make("FetchSuccess", { url: "https://a.test", content: "page" }) } }) }))))),
	one("web fetch: failed", done(started("f1", call("fetchToolCall", make("FetchToolCall"))), completed("f1", call("fetchToolCall", make("FetchToolCall", { result: make("FetchResult", { result: { case: "error", value: make("FetchError", {}) } }) }))))),
	one("calls that the exec channel shows", done(started("r1", call("piReadToolCall", make("PiReadToolCall"))), completed("r1"), text("a"))),
	one("usage", [say(text("a"), tokens(5), ended({ inputTokens: 100n, outputTokens: 20n, cacheReadTokens: 30n, cacheWriteTokens: 10n, reasoningTokens: 4n })), END], { model: { cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 } } }),
	one("usage: more cached than read", [say(text("a"), ended({ inputTokens: 10n, cacheReadTokens: 30n })), END]),
	one("blocks", [say(setBlob(1, json({ a: 1 })), getBlob(2, sha(json({ a: 1 }))), getBlob(3, new Uint8Array(32))), { await: 4 }, ...done(text("a"))]),
	one("records of the server", (() => {
		const r = records(ID(2), { role: "assistant", content: [{ type: "text", text: "Hi" }] });
		return [say(...r.blobs), { await: 4 }, say(text("Hi"), ended(), r.state, trailer({})), END];
	})()),
	{
		name: "records go back in the next turn",
		turns: [
			{ context: plain(), attempts: [(() => { const r = records(ID(2), { role: "assistant", content: [{ type: "text", text: "Hi" }] }); return [say(...r.blobs), { await: 4 }, say(text("Hi"), ended(), r.state), END]; })()] },
			{ context: before => plain({ messages: [user(), before[0], user("Next")] }), attempts: [done(text("b"))] },
			{ context: before => plain({ messages: [user("Changed"), before[0], user("Next")] }), attempts: [done(text("c"))] },
		],
	},
	{
		name: "records: results that the host changed",
		rewrites: true, handlers: { read: { text: "a" } },
		turns: [{ context: plain(), attempts: [(() => { const r = records(ID(2), { role: "assistant", content: [{ type: "text", text: "Hi" }] }); return [say(...r.blobs, exec(1, "readArgs", read())), { await: 5 }, say(text("Hi"), ended(), r.state), END]; })()] }],
	},
	one("Connect end without an error", [say(text("a"), ended(), trailer({})), END]),
	one("ends without turnEnded", [say(text("a")), END], { options: { maxRetryDelayMs: 1 } }),
	one("ends after the last step", [say(text("a"), step()), END]),
	one("ends in the middle of a checkpoint", [say(text("a"), step(), checkpoint({ turns: [new Uint8Array(900)] }).subarray(0, 300)), END]),
	one("trailer that is no JSON", [say(text("a"), trailer("nonsense")), END]),
	one("a frame that is no message", [say(frame(new Uint8Array([0xff, 0xff, 0xff])), text("a"), ended()), END]),
	one("refused: unauthenticated", [say(refused("unauthenticated", "Error", [errorDetails(2, { title: "Not signed in", detail: "Sign in again" })])), END]),
	one("refused: rate limit", [say(refused("resource_exhausted", "Error", [errorDetails(50, { title: "Slow down", isRetryable: false })])), END]),
	one("refused: stopped by the user", [say(refused("aborted", "Error", [errorDetails(21, {})])), END]),
	one("refused: details to read", [say(refused("internal", "Error", [{ type: "aiserver.v1.Other", debug: { error: "WHY" } }])), END]),
	one("refused: extra members", [say(trailer({ error: { code: "internal", message: "", where: "there" } })), END]),
	one("refused after output", [say(text("a"), refused("invalid_argument", "bad request")), END]),
	one("grpc error", [say(text("a")), { trailers: { "grpc-status": "13", "grpc-message": "it%20broke" } }]),
	{
		name: "goes on from a checkpoint",
		turns: [{ context: plain(), attempts: [[say(text("a"), checkpoint({ turns: [sha("t")], rootPromptMessagesJson: [sha("x")] })), END], [say(text("b"), checkpoint({ turns: [sha("u")] })), END], done(text("c"))] }],
	},
	{ name: "tries again before any output", turns: [{ context: plain(), attempts: [[END], [say(heartbeat()), END], done(text("c"))] }] },
	{ name: "gives up on the same checkpoint", turns: [{ context: plain(), attempts: [0, 1, 2, 3].map(() => [say(checkpoint({ turns: [sha("t")] })), END]) }] },
	{
		name: "an answer after the checkpoint is not repeated", handlers: { read: { text: "a" } },
		turns: [{ context: plain(), attempts: [[say(checkpoint({ turns: [sha("t")] }), exec(1, "readArgs", read())), { await: 2 }, END]] }],
	},
	{
		name: "a refused conversation gets another id",
		turns: [
			{ context: plain(), attempts: [done(text("a"), tokens(1))] },
			{ context: before => plain({ messages: [user(), before[0], user("b")] }), attempts: [[say(refused("resource_exhausted", "Error")), END]] },
			{ context: before => plain({ messages: [user(), before[0], user("b")] }), attempts: [done(text("c"), tokens(1))] },
			{ context: before => plain({ messages: [user(), before[0], user("b"), before[2], user("d")] }), attempts: [[say(refused("resource_exhausted", "Error")), END]] },
		],
	},
	{ name: "a new conversation is refused", turns: [{ context: plain(), attempts: [[say(refused("resource_exhausted", "Error")), END]] }] },
	{
		name: "the listed id is tried", model: { id: "gpt-5.5", requestModelId: "gpt-5.5-high" },
		turns: [{ context: plain(), attempts: [[say(refused("not_found", "Error")), END], done(text("a"))] }],
	},
	{
		name: "the listed id is refused too", model: { id: "gpt-5.5", requestModelId: "gpt-5.5-high" },
		turns: [{ context: plain(), attempts: [[say(refused("not_found", "Error")), END], [say(refused("not_found", "Error")), END]] }],
	},
	...["gpt-5.5-none", "gpt-5.5-high-fast", "gpt-5.5-xhigh", "claude-4.6-opus-max", "claude-4.6-opus-high-thinking", "composer-2-fast", "auto"].map(id => one(`model ${id}`, done(text("a")), { model: { id } })),
	one("model with routes", done(text("a")), { model: { id: "opus", cursorModelRoutes: { "opus-high": { modelId: "opus-x", parameters: [{ id: "effort", value: "high" }], maxMode: true } } }, options: { wireModelId: "opus-high" } }),
	one("model with parameters", done(text("a")), { model: { id: "opus", cursorMaxMode: true, cursorModelParameters: [{ id: "context", value: "1m" }] } }),
	one("Kimi K3 without thinking", done(text("a")), { model: { id: "kimi-k3", replaysCursorThinkingFromContent: true }, options: { hideThinkingSummary: true }, context: plain({ messages: [user(), assistant([{ type: "thinking", thinking: "Hm", thinkingSignature: "sig" }, { type: "text", text: "A" }], { model: "kimi-k3" }), user("b"), assistant([{ type: "text", text: "B" }], { model: "kimi-k3" }), user("c")] }) }),
	one("Kimi K3 after another model", [END], { model: { id: "kimi-k3", replaysCursorThinkingFromContent: true }, context: plain({ messages: HISTORY }) }),
	one("external executor", done(started("e1", mcpCall("m1", "lookup", { query: "a" })), completed("e1", mcpCall("m1", "lookup", { query: "a" }))), { options: { externalToolExecutor: true }, context: plain({ tools: TOOLS, messages: HISTORY }) }),
	one("no key", [END], { options: { apiKey: undefined } }),
	one("no conversation id", done(text("a")), { options: { conversationId: undefined } }),
	one("session id", done(text("a")), { options: { conversationId: undefined, sessionId: "session" } }),
];

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function record(s: Scenario): Promise<Json> {
	resetIds();
	let baseUrl = "";
	const spec = { id: "claude-4.5-sonnet", name: "Test", api: "cursor-agent", provider: "cursor", input: ["text", "image"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, maxTokens: 8192, contextWindow: 200000, reasoning: true, ...s.model };
	let scripts: Step[][] = [];
	let requests: { headers: [string, string][]; frames: string[] }[] = [];
	const h2 = http2.createServer();
	h2.on("sessionError", () => {});
	h2.on("stream", (stream, headers) => {
		const script = (scripts.length > 1 ? scripts.shift() : scripts[0]) ?? [];
		const request = { headers: [] as [string, string][], frames: [] as string[] };
		for (const [name, value] of Object.entries(headers)) if (!name.startsWith(":") || name === ":path") request.headers.push([name, String(value)]);
		request.headers.sort((a, b) => (a[0] < b[0] ? -1 : 1));
		requests.push(request);
		let held = Buffer.alloc(0);
		stream.on("error", () => {});
		stream.on("data", (chunk: Buffer) => {
			held = Buffer.concat([held, chunk]);
			while (held.length >= 5 && held.length >= 5 + held.readUInt32BE(1)) {
				const payload = held.subarray(5, 5 + held.readUInt32BE(1));
				held = held.subarray(5 + payload.length);
				const hex = payload.toString("hex");
				if (hex !== "3a00") request.frames.push(hex);
			}
		});
		void (async () => {
			const last = script.find(part => part.trailers);
			stream.respond({ ":status": 200, "content-type": "application/connect+proto" }, { waitForTrailers: last !== undefined });
			if (last) stream.on("wantTrailers", () => stream.sendTrailers(last.trailers!));
			for (const part of script) {
				if (part.data) stream.write(Buffer.concat(part.data));
				if (part.sleep) await wait(part.sleep);
				for (let i = 0; part.await !== undefined && request.frames.length < part.await; i++) {
					if (i > 400) throw new Error(`${s.name}: ${request.frames.length} messages, not ${part.await}`);
					await wait(5);
				}
				if (part.end || part.trailers) stream.end();
			}
		})();
	});
	await new Promise<void>(resolve => h2.listen(0, "127.0.0.1", resolve));
	baseUrl = `http://127.0.0.1:${(h2.address() as AddressInfo).port}`;
	const calls: unknown[] = [];
	const stored: unknown[] = [];
	const h = s.handlers ?? {};
	const toolResult = (op: string, id: string): Json => ({
		role: "toolResult", toolCallId: id, toolName: op, content: h[op].content ?? [{ type: "text", text: h[op].text ?? "" }], isError: h[op].isError === true, ...(h[op].details === undefined ? {} : { details: h[op].details }), timestamp: NOW,
	});
	const execHandlers: Record<string, unknown> = {};
	const handle = (op: string, schema: string | undefined, idOf: (args: Json) => string) => async (args: Json) => {
		calls.push([op, schema ? Buffer.from(toBinary(p[`${schema}Schema`], (args.args && op.startsWith("pi") ? args.args : args) as never)).toString("hex") : { name: args.name, toolName: args.toolName, id: args.toolCallId, args: args.args }]);
		if (h[op].delay) await wait(h[op].delay);
		if (h[op].error !== undefined) throw new Error(h[op].error);
		return h[op].none ? { toolResult: undefined } : { toolResult: toolResult(op, idOf(args)) };
	};
	const own = (args: Json) => args.toolCallId;
	for (const [op, schema] of [["read", "ReadArgs"], ["ls", "LsArgs"], ["grep", "GrepArgs"], ["write", "WriteArgs"], ["delete", "DeleteArgs"], ["shell", "ShellArgs"], ["diagnostics", "DiagnosticsArgs"], ["mcp", undefined], ["piRead", "PiReadExecArgs"],
		["piBash", "PiBashExecArgs"], ["piEdit", "PiEditExecArgs"], ["piWrite", "PiWriteExecArgs"], ["piGrep", "PiGrepExecArgs"], ["piFind", "PiFindExecArgs"], ["piLs", "PiLsExecArgs"]] as const) {
		if (h[op]) execHandlers[op] = handle(op, schema, own);
	}
	if (h.shellStream) {
		execHandlers.shellStream = async (args: Json, out: Json) => {
			calls.push(["shellStream", Buffer.from(toBinary(p.ShellArgsSchema, args as never)).toString("hex")]);
			for (const [channel, part] of h.shellStream.output ?? []) out[channel === "stdout" ? "onStdout" : "onStderr"](part);
			return { toolResult: toolResult("shellStream", args.toolCallId) };
		};
	}
	if (h.approve) execHandlers.mcpApprovalPreflight = async () => h.approve.text === "yes";
	if (h.listMcpResources) execHandlers.listMcpResources = async () => { if (h.listMcpResources.error) throw new Error(h.listMcpResources.error); return h.listMcpResources.details; };
	if (h.readMcpResource) execHandlers.readMcpResource = async () => { if (h.readMcpResource.error) throw new Error(h.readMcpResource.error); return h.readMcpResource.none ? null : h.readMcpResource.details; };
	const messages: Json[] = [];
	const turns: Json[] = [];
	const model = buildModel({ ...spec, baseUrl } as never) as Json;
	for (const t of s.turns) {
		const context = typeof t.context === "function" ? t.context(messages) : t.context;
		// A conversation that was refused goes by another id from then on, so no two scenarios share one.
		const options = { ...OPTIONS, ...("conversationId" in (t.options ?? {}) ? {} : { conversationId: `conversation of ${s.name}` }), ...t.options } as Json;
		scripts = t.attempts.slice();
		requests = [];
		calls.length = 0;
		stored.length = 0;
		const events: unknown[] = [];
		const stream = streamCursor(model as never, structuredClone(context) as never, {
			...options, execHandlers,
			onToolResult: async (r: Json) => {
				const kept = s.rewrites ? { ...r, content: [{ type: "text", text: "changed" }] } : r;
				stored.push(stable(kept));
				return kept;
			},
		} as never);
		for await (const event of stream) {
			const { partial: _p, message: _m, error: _e, ...rest } = event as Json;
			events.push(stable(rest));
		}
		const message = (await stream.result()) as Json;
		messages.push(JSON.parse(JSON.stringify(message)));
		if (requests.length > 0 && requests.length < t.attempts.length) throw new Error(`${s.name}: ${requests.length} attempts, not ${t.attempts.length}`);
		turns.push({
			context, options, attempts: requests.map((_, i) => t.attempts[Math.min(i, t.attempts.length - 1)]).map(a => a.map(part => (part.data ? { data: Buffer.concat(part.data).toString("hex") } : part))),
			expected: JSON.parse(JSON.stringify({ requests, calls, stored, events, message: stable(message) }).replaceAll(baseUrl, "http://server.test")),
		});
	}
	h2.close();
	return { name: s.name, model: JSON.parse(JSON.stringify({ ...model, baseUrl: "http://server.test" })), handlers: h, rewrites: s.rewrites === true, turns };
}

const only = process.argv[3];
const lines: string[] = [];
for (const s of scenarios) {
	if (only && !s.name.includes(only)) continue;
	const { promise: late, reject } = Promise.withResolvers<never>();
	const timer = setTimeout(() => reject(new Error(`${s.name}: no end`)), 20_000);
	lines.push(JSON.stringify(await Promise.race([record(s), late])));
	clearTimeout(timer);
}
writeFileSync(process.argv[2], `${lines.join("\n")}\n`);
console.log(`${lines.length} scenarios`);
process.exit(0);
