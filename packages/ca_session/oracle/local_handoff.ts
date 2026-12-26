// Records `fixtures/local_handoff.json`: what omp 19.8.11 writes for `/handoff --local`.
//
//     scripts/offline bun --no-install packages/ca_session/oracle/local_handoff.ts <directory of the installed omp> > packages/ca_session/fixtures/local_handoff.json
const { localHandoff } = await import(`${process.argv[2]}/node_modules/@oh-my-pi/pi-coding-agent/src/session/compaction/local-handoff.ts`);
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
let n = 0;
const entry = (o: object) => ({ id: `e${++n}`, parentId: n === 1 ? null : `e${n - 1}`, timestamp: "2026-01-01T00:00:00.000Z", ...o });
const said = (message: object) => entry({ type: "message", message: { timestamp: n + 1, ...message } });
const text = (t: string) => ({ type: "text", text: t });
const image = { type: "image", data: "aGk=", mimeType: "image/png" };
const calls = (...c: [string, object][]) =>
	said({ role: "assistant", content: c.map(([name, args]) => ({ type: "toolCall", id: `c${name}${n}`, name, arguments: args })), api: "mock", provider: "mock", model: "m", usage, stopReason: "toolUse" });
const result = (toolName: string, more: object = {}) => said({ role: "toolResult", toolCallId: "c", toolName, content: [text("r")], isError: false, ...more });
const user = (content: unknown, attribution?: string) => said({ role: "user", content, ...(attribution ? { attribution } : {}) });
const START = user("Before the reset");
const cases: Record<string, object[]> = {
	"nothing": [],
	"no task": [calls(["read", { path: "a.txt" }]), result("read")],
	"work": [
		user("Fix the “parser”"), user([text("one"), image, text("two")], "user"), user("not mine", "agent"), user([image], "agent"),
		calls(["read", { path: "src/a.ts" }], ["read", { path: "src/b.ts:1-5" }], ["write", { path: "src/new.ts", content: "x" }]), result("read"), result("read", { isError: true }), result("write"),
		calls(["edit", { path: "src/a.ts", input: "" }], ["bash", { command: "ls" }], ["read", { path: "https://example.com/x" }]),
		result("bash", { isError: true, details: { __synthetic: true, executed: false } }), result("edit"), result("never called"),
	],
	"after a reset": [START, entry({ type: "reset_boundary" }), user("After it")],
	"only before a reset": [START, entry({ type: "reset_boundary" }), calls(["read", { path: "a" }])],
	"a delegated task": [entry({ type: "session_init", systemPrompt: "", task: "Count the lines", tools: [] }), user("Count the lines", "agent"), user("and the words", "user")],
	"only a picture": [user([image])],
};
console.log(JSON.stringify({ cases: Object.entries(cases).map(([name, entries]) => ({ name, entries, brief: localHandoff(entries as never, "/w") ?? null })) }, null, 1));
