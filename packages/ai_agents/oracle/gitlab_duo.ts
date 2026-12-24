/**
 * Records turns of upstream's `streamGitLabDuoWorkflow` for `gitlab_duo/workflow_tests.blood`. The answers come
 * from a `fetch` and sockets that play a script; nothing is sent.
 *
 *   <omb>/scripts/offline .. bun packages/ai/oracle/gitlab_duo.ts <file>
 */
import { NOW, resetIds, stable } from "./common";
import { writeFileSync } from "node:fs";
import { streamGitLabDuoWorkflow } from "@oh-my-pi/pi-ai/providers/gitlab-duo-workflow";
import { buildModel } from "@oh-my-pi/pi-catalog/build";

type Json = Record<string, any>;
interface Reply { status: number; body: string }
/** What a socket brings after each thing that is sent on it. */
type Phases = Json[][];
interface Scenario {
	name: string;
	env?: Record<string, string>;
	model?: Json;
	options?: Json;
	/** Messages of each turn. */
	turns?: Json[][];
	context?: Json;
	/** Answers by a part of the address, with the method before it. The first that fits counts. */
	rest?: [string, Reply | Reply[]][];
	sockets?: Phases[];
	/** Without a provider session, no workflow waits. */
	single?: boolean;
}

const ok = (value: unknown): Reply => ({ status: 200, body: JSON.stringify(value) });
const no = (status: number, value: unknown = {}): Reply => ({ status, body: typeof value === "string" ? value : JSON.stringify(value) });
const user = (content: unknown = "Help me update the code.") => ({ role: "user", content, timestamp: NOW });
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const assistant = (content: Json[]) => ({ role: "assistant", content, api: "gitlab-duo-agent", provider: "gitlab-duo-agent", model: "claude_sonnet_4_6_vertex", usage, stopReason: "toolUse", timestamp: NOW });
const call = (id: string, name = "read", args: Json = { path: "README.md" }) => ({ type: "toolCall", id, name, arguments: args });
const result = (toolCallId: string, text = "README file text", isError = false) => ({ role: "toolResult", toolCallId, toolName: "read", content: [{ type: "text", text }], isError, timestamp: NOW });

const data = (value: unknown) => ({ data: typeof value === "string" ? value : JSON.stringify(value) });
const logText = (log: unknown[]) => JSON.stringify({ channel_values: { ui_chat_log: log } });
const point = (status: string, log: unknown[], extra: Json = {}, around: Json = {}) => data({ newCheckpoint: { status, checkpoint: logText(log), ...extra }, ...around });
const agent = (content: string, message_id?: string, more: Json = {}) => ({ message_type: "agent", content, ...(message_id ? { message_id } : {}), ...more });
const TOOL = { message_type: "tool", content: "tool ran" };
const REQUEST = { message_type: "request", content: "Read" };
const read = (requestID?: string, args: unknown = '{"path":"README.md"}') => data({ ...(requestID ? { requestID } : {}), runMCPTool: { name: "mcp__omp__read", args } });
const DONE = data({ status: "INPUT_REQUIRED" });
const failed = (error: string) => data({ status: "FAILED", error });
const STEP_LIMIT = failed("The workflow reached its maximum step limit and could not complete. Please try again.");
const GENERIC = failed("There was an error processing your request in the Duo Agent Platform, please contact support if the issue persists.");
const IDLE = { idleTimeoutMs: 40 };
/** Written `@SOFT@` and `@HARD@` in the recording. */
const SOFT = "s".repeat(1_100_000);
const HARD = "h".repeat(2_100_000);

const TOOLS = [
	{ name: "read", description: "Reads", parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
	{ name: "edit", description: "Edits", parameters: { type: "object", properties: { input: { type: "string" } }, required: ["input"] } },
];
const pinned = (ref: unknown) => ["POST /api/graphql", ok({ data: { aiChatAvailableModels: { pinnedModel: ref === null ? null : { name: "P", ref }, selectableModels: [] } } })] as [string, Reply];
const service = (more: Json) => ["POST /api/v4/ai/duo_workflows/direct_access", ok(more)] as [string, Reply];
const first = [user()];
const second = [user(), assistant([call("r1")]), result("r1")];
const prompts = (text: string) => ({ systemPrompt: [text] });
const HISTORY = [
	user("Read a.ts please."),
	assistant([{ type: "thinking", thinking: "hidden" }, { type: "text", text: "Let me read." }, call("p1", "read", { path: "a.ts", i: "why" }), call("p2")]),
	result("p1", "ALPHA"),
	result("p2", "gone", true),
	assistant([{ type: "thinking", thinking: "x" }]),
	assistant([call("p3")]),
	{ role: "toolResult", toolCallId: "p3", toolName: "read", content: [{ type: "text", text: "a" }, { type: "image", data: "aGk=", mimeType: "image/png" }], isError: false, timestamp: NOW },
	{ role: "developer", content: "note", timestamp: NOW },
	user(""),
	user([{ type: "text", text: "Now" }, { type: "image", data: "aGk=", mimeType: "image/png" }]),
];

const one = (name: string, events: Json[], more: Partial<Scenario> = {}): Scenario => ({ name, sockets: [[events]], ...more });
const spare: Phases = [[DONE]];

const scenarios: Scenario[] = [
	one("text", [point("CREATED", [agent("O")]), point("INPUT_REQUIRED", [agent("OK")])]),
	one("history, tools and prompts", [DONE], { turns: [HISTORY], context: { systemPrompt: ["One", "", "Two"], tools: TOOLS } }),
	one("history without a prompt", [DONE], { turns: [HISTORY], context: { systemPrompt: undefined } }),
	one("no tools for a side request", [DONE], { context: { tools: TOOLS }, options: { toolChoice: "none" } }),
	one("a comment in the prompt", [DONE], { context: prompts("a <!-- hidden\nlines --> b <!-- open \\u003c!-- c") }),
	one("markdown comments in the prompt", [DONE], { context: prompts('x\n[//]: # (secret)\n  [comment]: <> ("no")\ninline [//]: # (kept) and [Comment]: y\\n[//]: # (z)') }),
	one("tags in the prompt", [DONE], { context: prompts("<system> < / GOAL > <sYſtem> </truncated_tool_output><truncatİon_notıce> \\u003csystem\\u003e \\\\u003c/goal\\\\u003e <systems> <goal x>") }),
	one("hidden characters in the prompt", [DONE], { context: prompts("a\u{e0041}\u{e007f}b\u{e0100}c\ufe0f \\udb40\\udd00 <sys\u{e0041}tem>") }),
	one("nested marks in the prompt", [DONE], { context: prompts("<!-<!-- x -->- y --> <go<system>al>") }),
	one("ends after a user's entry", [point("CREATED", [{ message_type: "user", content: "Q" }]), point("INPUT_REQUIRED", [agent("Answer")])]),
	one("a log that starts anew", [point("CREATED", [{ message_type: "user", content: "Q" }, REQUEST, agent("Draft")]), point("CREATED", [{ message_type: "user", content: "Q" }]), point("INPUT_REQUIRED", [{ message_type: "user", content: "Q" }, agent("Answer")])], { single: true }),
	one("many entries", [point("CREATED", [agent("First."), REQUEST, TOOL, agent("D")]), point("INPUT_REQUIRED", [agent("First."), REQUEST, TOOL, agent("Done.")])], { single: true }),
	one("a boundary at the end", [point("INPUT_REQUIRED", [agent("First."), REQUEST, TOOL])], { single: true }),
	one("another id for the same text", [point("CREATED", [{ message_type: "user", content: "Q" }, agent("Working", "a")]), point("INPUT_REQUIRED", [agent("Working", "b")])]),
	one("another text for the same id", [point("CREATED", [agent("Working", "a")]), point("INPUT_REQUIRED", [agent("Done", "a")])]),
	one("the same text in two turns", [point("CREATED", [agent("Done", "a")]), point("INPUT_REQUIRED", [agent("Done", "a"), TOOL, agent("Done", "b")])]),
	one("two entries in one turn", [point("CREATED", [agent("One", "a"), agent("Two", "b")]), point("CREATED", [agent("One!", "a"), agent("Two", "b")]), DONE]),
	one("thinking", [point("INPUT_REQUIRED", [agent("I look.", undefined, { message_sub_type: "reasoning" }), agent("Found it."), agent("", "x"), REQUEST, agent("Final.")])], { single: true }),
	one("numbers for texts", [point("INPUT_REQUIRED", [agent(5 as never, 7 as never)])]),
	one("direct text", [data({ newCheckpoint: { message: "Hel" } }), data({ checkpoint: { text: "Hello" } }), data({ action: { newCheckpoint: { checkpoint: { message: "Hello you" } } } }), DONE]),
	one("an empty direct text", [data({ newCheckpoint: { message: "", checkpoint: logText([agent("x")]) } }), DONE]),
	one("context use", [data({ newCheckpoint: { status: "RUNNING", agent_context_usage: { context_builder: { total_tokens: 2861, max_tokens: 1000000 } } } }), DONE]),
	one("context use of agents", [point("INPUT_REQUIRED", [agent("a")], {}, { agent_context_usage: { other: { total_tokens: 1, max_tokens: 5 }, "Chat Agent": { total_tokens: 7, max_tokens: 9 }, bad: 5 } })]),
	one("context use of an unknown agent", [data({ action: { newCheckpoint: {}, agent_context_usage: { bad: { total_tokens: 1, max_tokens: 0 }, other: { total_tokens: 3, max_tokens: 5 } } } }), DONE]),
	one("noise", [data("nonsense"), data("5"), data("null"), data("[]"), data("{}"), data({ newCheckpoint: 5 }), data({ newCheckpoint: { checkpoint: "no json" } }), data({ newCheckpoint: { checkpoint: "{}" } }), data({ status: "RUNNING" }), DONE]),
	one("status inside", [data({ workflowStatus: { status: "FINISHED" } })]),
	one("a plan to approve", [point("PLAN_APPROVAL_REQUIRED", [agent("Plan", "p")])], { sockets: [[[point("PLAN_APPROVAL_REQUIRED", [agent("Plan", "p")])]], [[data({ status: "TOOL_CALL_APPROVAL_REQUIRED" })]], [[point("INPUT_REQUIRED", [agent("Plan done", "p")])]]] }),
	one("approvals without end", [], { sockets: Array.from({ length: 12 }, () => [[data({ status: "PLAN_APPROVAL_REQUIRED" })]]) }),
	one("a call", [read("r1")]),
	one("a call after text", [point("RUNNING", [agent("Before", "a")]), read("r1")]),
	one("a call with bad arguments", [read("r1", '{"path":"src/ind')]),
	one("a call with an object", [data({ requestId: 12, run_mcp_tool: { toolName: "edit", args: { input: "a", extra: 1 } } })]),
	one("a call with a list", [read("r1", [1])]),
	one("a call in an action", [data({ action: { requestID: "r9", name: "runMCPTool", arguments: { tool_name: "grep", arguments: { a: 1 } } } })]),
	one("a call of the platform's", [data({ workflowAction: { id: "r9", action: "run_command", args: { command: "ls" } } })]),
	one("a call without arguments", [data({ toolCall: { type: "list" }, requestID: "r9" })]),
	one("a call named outside", [data({ action: { requestID: "r9", x: 1 }, actionName: "do_it" })]),
	one("a call without an id", [read(undefined)]),
	one("an action without a name", [data({ action: { requestID: "r9" } }), DONE]),
	one("failed", [point("RUNNING", [agent("a")]), failed("Internal server error processing the request")]),
	one("stopped", [data({ status: "STOPPED" })]),
	one("failed with a message", [data({ status: "FAILED", message: "why" })]),
	one("refused on close", [{ close: 4400, reason: "Flow configuration failed security validation" }]),
	one("refused without a status", [{ close: 4001, reason: "" }]),
	one("closed", [point("RUNNING", [agent("a")]), { close: 1006, reason: "" }]),
	one("a socket error", [{ error: "Expected 101 status code" }]),
	{ name: "silent once", options: IDLE, sockets: [[[]], spare] },
	{ name: "always silent", options: IDLE, sockets: [[[]], [[]]] },
	{ name: "too many steps", sockets: [[[point("RUNNING", [agent("a", "x")]), STEP_LIMIT]], [[point("INPUT_REQUIRED", [agent("a", "y"), agent("b", "z")])]]] },
	{ name: "too many steps for ever", sockets: Array.from({ length: 5 }, () => [[STEP_LIMIT]]) },
	{ name: "a passing error", sockets: [[[GENERIC]], spare] },
	{ name: "a passing error twice", sockets: [[[GENERIC]], [[GENERIC]]] },
	one("a goal that is too long", [], { turns: [[user(HARD)]], sockets: [] }),
	one("a goal that may be too long", [failed("no")], { turns: [[user(SOFT)]] }),
	one("a long goal that passes", [DONE], { turns: [[user(SOFT)]] }),
	{ name: "a result", turns: [first, second], sockets: [[[point("RUNNING", [agent("PRE", "p1")]), read("r1")], [point("INPUT_REQUIRED", [agent("PRE", "p2"), TOOL, agent("POST", "q")])]]] },
	{ name: "a result that is an error", turns: [first, [user(), assistant([call("r1")]), result("r1", "bad", true)]], sockets: [[[read("r1")], [DONE]]] },
	{ name: "two calls", turns: [first, second, [...second, assistant([call("r2")]), result("r2", "b")]], sockets: [[[point("RUNNING", [agent("a", "a")]), read("r1")], [point("RUNNING", [agent("a", "a"), agent("bb", "b")]), read("r2")], [DONE]]] },
	{ name: "a stall", turns: [first, second], sockets: [[[point("RUNNING", [agent("Start", "p1")]), read("r1")], [point("RUNNING", [agent("Start", "p2")]), read("r2")]], [[point("INPUT_REQUIRED", [agent("All done", "f")])]]] },
	{ name: "the user steers", turns: [first, [...second, user("Actually, stop")]], sockets: [[[read("r1")]], spare] },
	{ name: "no result for the call", turns: [first, [user(), assistant([call("r1")]), result("other")]], sockets: [[[read("r1")]], spare] },
	{ name: "closed after a result", turns: [first, second], sockets: [[[read("r1")], [{ close: 1006, reason: "" }]]] },
	{ name: "silent after a result", options: IDLE, turns: [first, second], sockets: [[[read("r1")], []]] },
	{ name: "a socket error after a result", turns: [first, second], sockets: [[[read("r1")], [{ error: "gone" }]]] },
	{ name: "an approval after a result", turns: [first, second], sockets: [[[read("r1")], [data({ status: "PLAN_APPROVAL_REQUIRED" })]]] },
	{ name: "a pause", turns: [first, [user(), assistant([{ type: "text", text: "First." }])]], sockets: [[[point("INPUT_REQUIRED", [agent("First.", "a"), TOOL, agent("Second.", "b")])]]] },
	{ name: "a pause and a call", turns: [first, [user(), assistant([{ type: "text", text: "First." }])], [user(), assistant([{ type: "text", text: "First." }, call("r1")]), result("r1")]], sockets: [[[point("RUNNING", [agent("First.", "a"), TOOL, agent("Second.", "b")]), read("r1")], [DONE]]] },
	{ name: "a pause after a result", turns: [first, second, second], sockets: [[[read("r1")], [point("RUNNING", [agent("Resumed.", "p"), TOOL]), point("INPUT_REQUIRED", [agent("Resumed.", "p"), TOOL, agent("End", "e")])]]] },
	{ name: "no session", single: true, turns: [first, second], sockets: [[[read("r1")]], spare] },
	one("a service's own address", [DONE], { rest: [service({ duo_workflow_service: { base_url: " workflow.test:8080/x/ ", token: "service-token", headers: { "x-gitlab-realm": "realm", n: "1" } } })] }),
	one("a token of the instance", [DONE], { rest: [service({ duo_workflow_service: { base_url: "https://workflow.test", token: "service-token", headers: { "x-gitlab-realm": "realm" } }, gitlab_rails: { token: "rails-token" } })] }),
	one("another token", [DONE], { rest: [service({ access_token: "a", workflow_token: "w" })] }),
	one("no token", [], { rest: [service({})], sockets: [] }),
	one("access without a status in the text", [], { rest: [["POST /api/v4/ai/duo_workflows/direct_access", no(401, { message: "Unauthorized" })]], sockets: [] }),
	one("access refused with an error", [], { rest: [["POST /api/v4/ai/duo_workflows/direct_access", no(403, { message: " ", error: "insufficient_scope" })]], sockets: [] }),
	one("access refused with a page", [], { rest: [["POST /api/v4/ai/duo_workflows/direct_access", no(502, "<html>")]], sockets: [] }),
	one("access that is no JSON", [], { rest: [["POST /api/v4/ai/duo_workflows/direct_access", no(200, "<html>")]], sockets: [] }),
	one("no workflow", [], { rest: [["POST /api/v4/ai/duo_workflows/workflows", no(422, { message: "no" })]], sockets: [] }),
	one("a workflow without an id", [], { rest: [["POST /api/v4/ai/duo_workflows/workflows", ok({ x: 1 })]], sockets: [] }),
	one("a number for the workflow", [DONE], { rest: [["POST /api/v4/ai/duo_workflows/workflows", ok({ id: 1234567 })]] }),
	one("a pinned model", [DONE], { rest: [pinned("pinned_model")] }),
	one("no pinned model", [DONE], { rest: [pinned(null)] }),
	one("settings refused", [DONE], { rest: [["PUT /api/v4/groups/", no(403, { message: "403 Forbidden" })]], turns: [first, first], sockets: [spare, spare] }),
	{ name: "settings that fail are tried again", rest: [["PUT /api/v4/groups/", no(503)]], turns: [first, first], sockets: [spare, spare] },
	one("a project by its path", [DONE], { options: { projectPath: "group/project x" }, rest: [["GET /api/v4/projects/group", ok({ id: 4242 })]] }),
	one("a path for the project's id", [DONE], { options: { projectId: "group/project" }, rest: [["GET /api/v4/projects/group", ok({ id: 4242 })]] }),
	one("a project's id and path", [DONE], { options: { projectId: "123", projectPath: "group/project" } }),
	one("a project that is not found", [DONE], { options: { projectPath: "group/project" } }),
	one("a project from the environment", [DONE], { env: { GITLAB_DUO_PROJECT_ID: "77", GITLAB_DUO_WORKFLOW_DEFINITION: "other flow" } }),
	one("a project of the group", [DONE], { rest: [["GET /api/v4/groups/1/projects", ok([{ id: 9, path_with_namespace: "g/p" }])]] }),
	one("a project of the user", [DONE], { rest: [["GET /api/v4/groups/1/projects", ok([])], ["GET /api/v4/projects?membership", ok([{ id: 9, path_with_namespace: "g/p" }])]] }),
	one("a workflow and a token of the caller", [DONE], { options: { workflowId: "own id", workflowToken: "own-token", workflowDefinition: "mine" } }),
	one("a relative install", [DONE], { model: { baseUrl: "http://host.test:8080/gitlab//" } }),
	{ name: "a namespace that is found and known", options: { rootNamespaceId: undefined }, turns: [first, first], sockets: [spare, spare], rest: [["GET /api/v4/groups?", ok([{ id: 5, full_path: "acct" }])], ["GET /api/v4/groups/5/projects", ok([{ id: 42, path_with_namespace: "acct/proj" }])]] },
	{ name: "a known namespace that fails", options: { rootNamespaceId: undefined }, turns: [first, first], sockets: [spare, spare], rest: [["GET /api/v4/groups?", [ok([{ id: 5, full_path: "acct" }]), ok([{ id: 6, full_path: "new" }])]], ["POST /api/v4/ai/duo_workflows/direct_access", [ok({ token: "t" }), no(404, { message: "gone" }), ok({ token: "t" })]]] },
	{ name: "no namespace", options: { rootNamespaceId: undefined }, sockets: [], rest: [["GET /api/v4/groups?", ok([])]] },
	{ name: "no key", options: { apiKey: undefined }, sockets: [] },
];

const DEFAULTS: [string, (n: number) => Reply][] = [
	["POST /api/graphql", () => ok({ data: null })],
	["POST /api/v4/ai/duo_workflows/direct_access", () => ok({ gitlab_rails: { token: "rails-token" } })],
	["PATCH /api/v4/ai/duo_workflows/workflows/", () => ok({})],
	["POST /api/v4/ai/duo_workflows/workflows", n => ok({ id: `workflow-${n}` })],
	["PUT /api/v4/groups/", () => ok({})],
];

async function record(s: Scenario, index: number): Promise<Json> {
	resetIds();
	const model = JSON.parse(JSON.stringify(buildModel({ id: "claude_sonnet_4_6_vertex", name: "Test", api: "gitlab-duo-agent", provider: "gitlab-duo-agent", baseUrl: `https://gitlab${index}.test`, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, maxTokens: 8192, contextWindow: 128000, reasoning: false, supportsTools: true, ...s.model } as never)));
	const options = JSON.parse(JSON.stringify({ apiKey: "test-key", rootNamespaceId: "gid://gitlab/Group/1", cwd: "/", sessionId: "session", ...s.options }));
	const requests: Json[] = [];
	const replies: Reply[] = [];
	const counts = new Map<string, number>();
	const sockets: Json[] = [];
	const play = async (input: string | URL | Request, init?: Json): Promise<Response> => {
		const url = String(input);
		const at = `${init?.method ?? "GET"} ${url.slice(url.indexOf("/api/"))}`;
		let reply = no(404);
		const own = s.rest?.find(([start]) => at.startsWith(start));
		const usual = DEFAULTS.find(([start]) => at.startsWith(start));
		const start = own?.[0] ?? usual?.[0] ?? "";
		const n = (counts.get(start) ?? 0) + 1;
		counts.set(start, n);
		if (own) reply = Array.isArray(own[1]) ? own[1][Math.min(n, own[1].length) - 1] : own[1];
		else if (usual) reply = usual[1](n);
		const headers = [...new Headers(init?.headers).entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
		requests.push({ method: init?.method ?? "GET", url, headers, body: init?.body ?? "" });
		replies.push(reply);
		return new Response(reply.body, { status: reply.status });
	};
	const open = (url: string, given: Json) => {
		const phases = s.sockets?.[sockets.length] ?? [];
		const seen = { url, headers: Object.entries(given.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]).sort((a, b) => (a[0] < b[0] ? -1 : 1)), sent: [] as string[] };
		sockets.push(seen);
		const socket: Json = {
			onopen: null, onmessage: null, onerror: null, onclose: null,
			close() {},
			send(text: string) {
				const events = phases[seen.sent.length] ?? [];
				seen.sent.push(text);
				void (async () => {
					for (const e of events) {
						await Bun.sleep(1);
						if (e.close !== undefined) socket.onclose?.({ type: "close", code: e.close, reason: e.reason });
						else if (e.error !== undefined) socket.onerror?.({ type: "error", message: e.error, error: new Error(e.error) });
						else socket.onmessage?.({ data: e.data });
					}
				})();
			},
		};
		queueMicrotask(() => socket.onopen?.({ type: "open" }));
		return socket;
	};
	const names = ["GITLAB_DUO_NAMESPACE_ID", "GITLAB_DUO_PROJECT_ID", "GITLAB_DUO_PROJECT_PATH", "GITLAB_DUO_WORKFLOW_DEFINITION"];
	for (const name of names) {
		delete process.env[name];
		if (s.env?.[name] !== undefined) process.env[name] = s.env[name];
	}
	const sessions = new Map();
	const turns: Json[] = [];
	for (const messages of s.turns ?? [first]) {
		const context = JSON.parse(JSON.stringify({ systemPrompt: ["Be brief."], ...s.context, messages }));
		const events: unknown[] = [];
		const stream = streamGitLabDuoWorkflow(model as never, structuredClone(context), { ...options, fetch: play, webSocketFactory: open, ...(s.single ? {} : { providerSessionState: sessions }) } as never);
		for await (const event of stream) {
			const { partial: _p, message: _m, error: _e, ...rest } = event as Json;
			events.push(stable(rest));
		}
		const message = stable(await stream.result());
		// What is stopped after the response has ended belongs to this turn.
		await Bun.sleep(5);
		turns.push({ context, events, message });
	}
	return { name: s.name, env: s.env ?? {}, model, options, single: s.single === true, sockets: s.sockets ?? [], replies, turns, expected: { requests, sockets } };
}

const lines: string[] = [];
for (const [i, s] of scenarios.entries()) lines.push(JSON.stringify(await record(s, i)).replaceAll(SOFT, "@SOFT@").replaceAll(HARD, "@HARD@"));
writeFileSync(process.argv[2], `${lines.join("\n")}\n`);
console.log(`${lines.length} scenarios`);
process.exit(0);
