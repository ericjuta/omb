/**
 * Records what a session does with the list of `todo` by itself and for the user: `/todo` with its notice for the model
 * (`modes/controllers/todo-command-controller.ts`), when an agent that stops is reminded, and the word during long work
 * (`session/todo-tracker.ts`).
 *
 * <omb>/scripts/offline .. bun todo_session.ts <upstream>/packages/coding-agent/test <omb>/packages/ca_contract_data/fixtures/todo_session.json
 */
import "./scratch_only";
import { TodoCommandController } from "@oh-my-pi/pi-coding-agent/modes/controllers/todo-command-controller";
import { TodoTracker } from "@oh-my-pi/pi-coding-agent/session/todo-tracker";
import { cfgTodoMidRunNudges } from "@oh-my-pi/pi-coding-agent/tools/settings";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";

const [tests, out] = process.argv.slice(2) as [string, string];
type Phases = { name: string; tasks: { content: string; status: string }[] }[];
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const start: Phases = [
	{ name: "Look around", tasks: [{ content: "Read the config", status: "completed" }, { content: "Read the parser", status: "in_progress" }] },
	{ name: "Fix", tasks: [{ content: "Patch the parser", status: "pending" }, { content: "Test\nit", status: "pending" }] },
	{ name: "Final", tasks: [] },
];

const commands: unknown[] = [];
for (const [args, from] of [
	["append", start], ["append write docs", start], ["append fix write docs", start], ["append \"look around\" \"write  the\" docs", start], ["append new\\ phase x", start], ["append single", start], ["append single", []], ["append my-phase élan vital", []],
	["start", start], ["start patch", start], ["start read", start], ["start parser", start], ["start nothing", start], ["start Read the config", start],
	["done", start], ["done", []], ["done patch", start], ["done read", start], ["done look", start], ["done fi", start], ["done fix", start], ["done zzz", start], ["DROP test", start], ["drop", start], ["drop fix", start],
	["rm", start], ["rm patch", start], ["rm fix", start], ["rm final", start], ["rm q", start], ["rm", []], ["what now", start],
] as [string, Phases][]) {
	let phases = clone(from);
	let committed: Phases | undefined;
	const said: [string, string][] = [];
	const sent: unknown[] = [];
	const say = (level: string) => (text: string) => void said.push([level, text]);
	const session = { sessionManager: { getBranch: () => [] }, getTodoPhases: () => clone(phases), commitTodoPhases: (next: Phases) => void (phases = committed = clone(next)) };
	const ctx = {
		session, viewSession: session, setTodos: () => {}, showStatus: say("info"), showWarning: say("warning"), showError: say("error"),
		agent: { appendMessage: (m: { role: string; attribution: string; content: { text: string }[] }) => void sent.push([m.role, m.attribution, m.content[0]!.text]) }, sessionManager: { appendMessage: () => {}, getCwd: () => "/w" },
	};
	await new TodoCommandController(ctx as never).handleTodoCommand(args);
	commands.push({ args, from, said, phases: committed ?? null, sent });
}

const settings = Settings.isolated({});
const tracker = (phases: Phases) => {
	const reminders: unknown[] = [];
	const messages: { content: { text: string }[] }[] = [];
	const t = new TodoTracker({
		agent: { state: { messages: [] }, appendMessage: (m: never) => void messages.push(m) }, sessionManager: { appendMessage: () => {}, getBranch: () => [] }, settings, model: () => undefined, agentKind: () => "main",
		emitSessionEvent: async (e: unknown) => void reminders.push(e), scheduleAgentContinue: () => {}, promptGeneration: () => 0, hasWakeSources: () => false, getActiveToolNames: () => ["todo"], getEnabledToolNames: () => ["todo"],
		toolRegistry: () => new Map(), planModeEnabled: () => false, goalBudgetLimited: () => false, prewalkWillHandoff: () => false, consumeLastServedToolChoiceLabel: () => undefined,
	} as never);
	t.setPhases(phases as never);
	return { t, reminders, messages };
};

const texts = new Set<string>(["", "Done.", "Done?", "Done?\n", "Is this it?", "Q: ok?", "ask 2) proceed?", "> - 1. Which one?", "~~Which one?~~", "_Which one?_", "foo?", "Continue with B?", "Please confirm.", "So, tell me more", "And you?", "¿Listo?", "- a\n- b", "Which?\n- a", "Which?\n- a\n- b", "Which?\n- a\n- b\nNo.", "My recommendation is b", "Which one?\n\nRecommended: b\n\nmore"]);
for (const name of ["agent-session-todo-reminder-loop.test.ts"]) {
	const source = await Bun.file(`${tests}/${name}`).text();
	for (const m of source.matchAll(/^\t\t("(?:[^"\\\n]|\\.)*"),$/gm)) texts.add(JSON.parse(m[1]!));
	for (const m of source.matchAll(/\[\n((?:\t\t\t"(?:[^"\\\n]|\\.)*",\n)+)\t\t\]\.join/g)) texts.add(m[1]!.trim().split("\n").map(l => JSON.parse(l.trim().replace(/,$/, ""))).join("\n"));
}
const stops: unknown[] = [];
for (const text of texts) {
	const { t } = tracker(start);
	stops.push([text, await t.checkCompletion({ role: "assistant", content: [{ type: "text", text }] } as never)]);
}
// A second stop without a call of a tool in between is left alone, and the third reminder is the last.
const { t, reminders, messages } = tracker(start);
const chain: boolean[] = [];
for (const step of ["stop", "stop", "tool", "stop", "tool", "stop", "tool", "stop", "reset", "stop"]) {
	if (step === "stop") chain.push(await t.checkCompletion({ role: "assistant", content: [{ type: "text", text: "ok" }] } as never));
	else if (step === "tool") t.onToolResult("read", false);
	else t.resetCycle();
}

const nudges: unknown[] = [];
for (const mode of ["capped", "backoff", "off"] as const) {
	cfgTodoMidRunNudges.override(settings, mode);
	const { t } = tracker(start);
	const at: number[] = [];
	let text = "";
	for (let i = 1; i <= 700; i++) {
		if (i === 300) t.setPhases(start as never);
		t.onToolResult(i % 2 ? "bash" : "edit", false);
		if (i % 5 === 0) { t.onToolResult("read", false); t.onToolResult("bash", true); }
		const m = t.takeMidRunNudge() as { content: string } | null;
		if (m) { at.push(i); text = m.content; }
	}
	nudges.push({ mode, at, text });
}
await Bun.write(out, `${JSON.stringify({ commands, stops, chain, reminders, reminder_texts: messages.map(m => m.content[0]!.text), nudges }, null, 1)}\n`);
console.log(commands.length, "commands,", stops.length, "stops");
process.exit(0);
