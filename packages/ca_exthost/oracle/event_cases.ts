/** Extensions that listen to the events of a session and its turns, and what they are told. They say what they see with `ctx.ui.notify`. */
export interface EventCase {
	readonly files: Record<string, string>;
	/** Events in the form of omp, without the abort signals that some have. */
	readonly events: readonly { readonly type: string; readonly [field: string]: unknown }[];
}
const extension = (...lines: string[]) => `export default function (pi) {\n\t${lines.join("\n\t")}\n}\n`;
/** Tells the event as it came, and answers `answer`. */
const on = (type: string, who: string, answer = "undefined") => `pi.on("${type}", async (event, ctx) => { const { signal, ...seen } = event; ctx.ui.notify("${who} " + JSON.stringify(seen) + (signal ? " " + signal.aborted : ""), "info"); return ${answer}; });`;
const assistant = { role: "assistant", content: [{ type: "text", text: "done é" }], api: "openai-completions", provider: "p", model: "m", usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 3, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 5 };
const user = { role: "user", content: "hi", timestamp: 4 };
const stop = { type: "session_stop", messages: [user, assistant], turn_id: 2, last_assistant_message: assistant, session_id: "s1", stop_hook_active: false };

const PLAIN = [
	{ type: "session_start" }, { type: "session_switch", reason: "resume", previousSessionFile: "/x/old.jsonl" }, { type: "session_clear" }, { type: "session_branch", reason: "fork" },
	{ type: "session_tree", newLeafId: "a", oldLeafId: null }, { type: "agent_start" }, { type: "turn_start", turnIndex: 0, timestamp: 7 },
	{ type: "message_start", message: user }, { type: "message_end", message: assistant },
	{ type: "tool_execution_start", toolCallId: "c", toolName: "read", args: { path: "a" }, intent: "look" }, { type: "tool_execution_end", toolCallId: "c", toolName: "read", result: { content: [] }, isError: false },
	{ type: "turn_end", turnIndex: 0, message: assistant, toolResults: [] }, { type: "agent_end", messages: [user, assistant] }, { type: "session_shutdown" },
];

export const EVENT_CASES: Readonly<Record<string, EventCase>> = {
	plain: { files: { "a.ts": extension(...PLAIN.map(({ type }) => on(type, "a"))), "b.ts": extension(on("turn_start", "b"), on("turn_start", "b again")) }, events: PLAIN },
	unheard: { files: { "a.ts": extension(on("turn_end", "a")) }, events: [{ type: "turn_start", turnIndex: 1, timestamp: 1 }] },
	before: {
		files: {
			"a.ts": extension(on("session_before_switch", "a", '{ cancel: event.reason === "new", extra: 1 }'), on("session_before_branch", "a", "{ skipConversationRestore: true }"), on("session_before_shutdown", "a", "{ cancel: 1 }")),
			"b.ts": extension(on("session_before_switch", "b", '{ cancel: event.reason === "fork" }'), on("session_before_branch", "b")),
		},
		events: [
			{ type: "session_before_switch", reason: "new" }, { type: "session_before_switch", reason: "fork" }, { type: "session_before_switch", reason: "resume", targetSessionFile: "/x/s.jsonl" },
			{ type: "session_before_branch", reason: "branch", entryId: "e1" }, { type: "session_before_shutdown" },
		],
	},
	stop: {
		files: {
			"a.ts": extension(on("session_stop", "a", '{ continue: true, additionalContext: "first" }')),
			"b.ts": extension(on("session_stop", "b", 'event.turn_id === 3 ? { decision: "block", reason: "go on" } : { continue: true, reason: "second" }')),
			"c.ts": extension(on("session_stop", "c", '{ continue: true }')),
		},
		events: [stop, { ...stop, turn_id: 3 }],
	},
	failing: {
		files: {
			"a.ts": extension('pi.on("turn_start", () => { throw new Error("no luck"); });', 'pi.on("turn_end", async () => { throw "a string"; });', 'pi.on("session_before_switch", () => { throw new Error("guard broke"); });'),
			"b.ts": extension(on("turn_start", "b"), on("session_before_switch", "b", "{ cancel: false }")),
		},
		events: [{ type: "turn_start", turnIndex: 0, timestamp: 1 }, { type: "turn_end", turnIndex: 0, message: assistant, toolResults: [] }, { type: "session_before_switch", reason: "new" }],
	},
	interface: {
		files: {
			"a.ts": extension(
				'pi.on("agent_start", (_e, ctx) => { ctx.ui.notify("plain"); ctx.ui.notify("careful", "warning"); ctx.ui.notify("bad\\nluck", "error"); ctx.ui.setStatus("k", "on"); ctx.ui.setStatus("k", undefined); ctx.ui.notify(String([ctx.hasUI, ctx.cwd === process.cwd() || ctx.cwd]), "info"); });',
			),
		},
		events: [{ type: "agent_start" }],
	},
	last: {
		files: {
			"a.ts": extension(on("tool_call_final", "a", 'event.input.command === "rm" ? { block: 1, reason: "not that" } : { block: 0, input: { command: "other" } }'), on("session_shutdown", "a")),
			"b.ts": extension('pi.on("tool_call_final", event => { if (event.input.command === "odd") throw new Error("guard broke"); event.input.command = "changed"; });', on("tool_call_final", "b", "{ block: false, reason: 4 }")),
		},
		events: [
			...["rm", "ls", "odd"].map(command => ({ type: "tool_call_final", toolName: "bash", toolCallId: "c", input: { command }, masked: command === "ls" })),
			{ type: "session_shutdown", reason: "reload" },
		],
	},
};
