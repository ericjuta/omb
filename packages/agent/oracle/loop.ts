/**
 * Records what upstream's agent loop does in scripted runs.
 *
 *   <omb>/scripts/offline .. bun --no-install packages/agent/oracle/loop.ts packages/agent/fixtures/loop.txt
 *
 * Run it like `events.ts`. Each line of the fixture is a scenario and what came of it: the events, the
 * run's messages, the messages of each request, and the order in which the loop asked its host. Before
 * the hand-written scenarios come through `--one <name>`, which prints one of them.
 *
 * `loop_scenarios_tests.blood` plays the same scenarios with the port. So that both must do the same,
 * nothing in a scenario depends on time: a tool waits for the start or end of other calls (`wait`), and
 * a run is stopped inside a call of the host, of a tool or of the provider.
 */
import "./scratch_home.ts";
import type { AgentEvent, AgentMessage, AgentTool } from "@oh-my-pi/pi-agent-core";
import { agentLoop, agentLoopContinue, createToolScopedAbortReason, TERMINAL_TOOL_RESULT_ABORT_REASON } from "@oh-my-pi/pi-agent-core/agent-loop";
import type { AgentLoopConfig } from "@oh-my-pi/pi-agent-core/types";
import type { AssistantMessage, Message } from "@oh-my-pi/pi-ai";
import { createMockModel } from "@oh-my-pi/pi-ai/providers/mock";
import { AssistantMessageEventStream } from "@oh-my-pi/pi-ai/utils/event-stream";
import { generated, type Scenario, type TelemetryScript, scripted, type ToolScript } from "./scenarios";
import type { AgentTelemetryConfig, ChatUsageSnapshot } from "@oh-my-pi/pi-agent-core/telemetry";
import type { Model, SimpleStreamOptions } from "@oh-my-pi/pi-ai";
import { context, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { type ReadableSpan, TracerProvider } from "@opentelemetry/sdk-trace";

const ZERO = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const turn = () => new Promise<void>(resolve => setImmediate(resolve));

/** Leaves out what depends on time or on how fast the events are read. */
/** The fields that the two write in different orders go last. */
const LAST = ["timestamp", "stopDetails", "errorMessage", "errorId", "responseId", "upstreamModel", "upstreamProvider", "serviceTier"];

function normal(value: unknown, key = ""): unknown {
	if (Array.isArray(value)) return value.map(item => normal(item));
	if (value === null || typeof value !== "object") return key === "timestamp" || key === "totalLatencyMs" ? 0 : value;
	const entries = Object.entries(value).map(([name, item]) => [name, normal(item, name)] as const);
	const last = LAST.flatMap(name => entries.filter(entry => entry[0] === name));
	return Object.fromEntries([...entries.filter(entry => !LAST.includes(entry[0])), ...last]);
}
function normalEvent(event: AgentEvent): unknown {
	if (event.type === "message_update") {
		const { partial: _, ...inner } = event.assistantMessageEvent as unknown as Record<string, unknown>;
		return { type: event.type, assistantMessageEvent: normal(inner) };
	}
	if (event.type === "message_start" && event.message.role === "assistant") return { type: event.type, message: { role: "assistant" } };
	if (event.type === "message_start") return { type: event.type, message: { role: event.message.role } };
	return normal(event);
}

/** Every message is written once, where it ends. Elsewhere `#n` stands for the nth one that ended. */
function compact(outcome: { events: any[]; messages: any; contexts: any[] }): void {
	const ended = new Map<string, string>();
	for (const event of outcome.events) if (event.type === "message_end") {
		const text = JSON.stringify(event.message);
		if (!ended.has(text)) ended.set(text, `#${ended.size}`);
	}
	const short = (message: unknown) => ended.get(JSON.stringify(message)) ?? message;
	for (const event of outcome.events) {
		if (event.type === "turn_end") {
			event.message = short(event.message);
			event.toolResults = event.toolResults.map(short);
		} else if (event.type === "agent_end") event.messages = event.messages.map(short);
	}
	outcome.messages = outcome.messages?.map(short);
	outcome.contexts = outcome.contexts.map(messages => messages.map(short));
}

/** Ids that were made up for calls in text, by their order. */
function numbered(outcome: Record<string, unknown>): Record<string, unknown> {
	const ids: string[] = [];
	return JSON.parse(JSON.stringify(outcome).replace(/ptc_[0-9a-z_]+/g, id => {
		if (!ids.includes(id)) ids.push(id);
		return `ptc#${ids.indexOf(id)}`;
	}));
}

/** The spans in the order they began. */
const spans: ReadableSpan[] = [];
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [{
	onStart: span => void spans.push(span as unknown as ReadableSpan),
	onEnd() {},
	shutdown: async () => {},
	forceFlush: async () => {},
}] }));

/**
 * A span without its times: name, kind, place of its parent, attributes in order of their names, status and exceptions.
 * What a tool returned as its failure is in the status only when `full` content is recorded: omb follows 8f4de34577 there, which is later than 19.8.11.
 */
function spanRecord(span: ReadableSpan, full: boolean): unknown {
	const parent = spans.findIndex(other => other.spanContext().spanId === span.parentSpanContext?.spanId);
	const attributes = Object.entries(span.attributes).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, value]) => [key, /latency_ms|time_to_first/.test(key) ? 0 : value]);
	const returned = span.name.startsWith("execute_tool ") && span.events.length === 0;
	return {
		name: span.name,
		kind: span.kind,
		...(parent >= 0 ? { parent } : {}),
		attributes: Object.fromEntries(attributes),
		...(span.status.code === 0 ? {} : { error: returned && !full ? span.attributes["error.type"] : span.status.message }),
		exceptions: span.events.map(event => `${event.attributes?.["exception.type"]}: ${event.attributes?.["exception.message"]}`),
		ended: span.ended,
	};
}

/** The configuration for `script`. What the hooks were asked goes to `told`. */
function telemetryConfig(script: TelemetryScript, told: unknown[]): AgentTelemetryConfig {
	const answer = <T>(hook: string, value: T): T => {
		if (script.fails?.includes(hook)) throw new Error(`${hook} fails`);
		return value;
	};
	const usage = (u: ChatUsageSnapshot) => ({
		input: u.inputTokens, output: u.outputTokens, total: u.totalTokens, cached: u.cachedInputTokens, written: u.cacheWriteTokens, reasoning: u.reasoningOutputTokens,
	});
	return {
		agent: script.agent,
		userId: script.userId,
		sessionId: script.sessionId,
		conversationId: script.conversationId,
		attributes: script.attributes as never,
		captureMessageContent: script.capture,
		resolveAttributes: context => answer("resolve", script.resolve ? { ...script.resolve, kind: context.kind } : undefined) as never,
		onSpanStart: ({ span, kind, stepNumber, toolName, toolCallId }) => {
			told.push(["start", { kind, stepNumber, toolName, toolCallId }]);
			answer("start", span.setAttributes((script.start ?? {}) as never));
		},
		onSpanEnd: ({ span, kind, stepNumber, toolName, toolCallId }) => {
			told.push(["end", { kind, stepNumber, toolName, toolCallId }]);
			answer("end", span.setAttributes((script.end ?? {}) as never));
		},
		costEstimator: input => {
			told.push(["price", { provider: input.provider, providerId: input.providerId, model: input.model, modelId: input.modelId, serviceTier: input.serviceTier, usage: usage(input.usage), cost: input.usageCost.total }]);
			return answer("cost", script.cost);
		},
		onCostDelta: d => {
			told.push(["delta", { conversationId: d.conversationId, stepNumber: d.stepNumber, provider: d.provider, model: d.model, serviceTier: d.serviceTier, usage: usage(d.usage), usd: d.costUsd, input: d.inputUsd, output: d.outputUsd, unavailable: d.costUnavailableReason }]);
			answer("delta", undefined);
		},
		onChatUsage: e => {
			const attributes = e.attributes && Object.keys(e.attributes).length > 0 ? e.attributes : undefined;
			told.push(["usage", { operation: e.operation, agent: e.agent?.name, conversationId: e.conversationId, stepNumber: e.stepNumber, model: e.model, provider: e.provider, serviceTier: e.serviceTier, usage: usage(e.usage), attributes, headers: e.headers }]);
			answer("usage", undefined);
		},
		onRunEnd: summary => {
			told.push(["run_end", { chats: summary.chats.total, tools: summary.tools.total }]);
			answer("run_end", undefined);
		},
		// Once each: how often a hook is asked is no promise.
		onTelemetryWarning: warning => {
			const about = { code: warning.code, message: warning.message };
			if (!told.some(entry => JSON.stringify(entry) === JSON.stringify(["warning", about]))) told.push(["warning", about]);
		},
		normalizeAgentName: name => answer("agent_name", script.prefix && name?.startsWith(script.prefix) ? name.slice(script.prefix.length) : name),
		...(script.provider || script.fails?.includes("provider") ? { normalizeProvider: () => answer("provider", script.provider) } : {}),
	};
}

async function play(s: Scenario): Promise<Record<string, unknown>> {
	const controller = new AbortController();
	const seen = new Set<string>();
	let updates = 0;
	const reached = async (tokens: readonly string[] = []) => {
		await turn();
		while (!tokens.every(token => seen.has(token))) await turn();
	};
	const log: string[] = [];
	const counts = new Map<string, number>();
	const queue = [...(s.queue ?? [])];
	const inFlight = new Set<string>();
	const stop = () => {
		const { reason } = s.abort!;
		if (reason === "terminal") controller.abort(TERMINAL_TOOL_RESULT_ABORT_REASON);
		else if (reason === "scoped") controller.abort(createToolScopedAbortReason("stopped by a rule", { c1: "this call broke the rule" }, "another call broke a rule"));
		else if (reason) controller.abort(reason);
		else controller.abort();
	};
	/** The host is asked for the nth time: note it, and do what the scenario wants done then. */
	const at = (hook: string, note = "") => {
		const n = (counts.get(hook) ?? 0) + 1;
		counts.set(hook, n);
		const point = `${hook}:${n}`;
		if (hook !== "exec") log.push(note ? `${hook} ${note}` : hook);
		queue.push(...(s.steerAt?.[point] ?? []));
		if (s.abort?.at === point) stop();
		if (s.failAt?.[point]) throw new Error(s.failAt[point]);
		return n;
	};
	const user = (text: string): AgentMessage => ({ role: "user", content: text, timestamp: 1 });

	const run = async (id: string, script: ToolScript, signal: AbortSignal | undefined, onUpdate: Parameters<AgentTool["execute"]>[3]) => {
		seen.add(`x:${id}`);
		if (script.untilAborted) while (!signal?.aborted) await turn();
		await reached(script.wait);
		for (let i = 0; i < (script.updates ?? 0); i++) onUpdate?.({ content: [{ type: "text", text: `${id} ${i}` }], details: { i } });
		queue.push(...(script.steer ?? []));
		if (s.abort?.at === `exec:${id}`) stop();
		if (script.fail !== undefined) throw new Error(script.fail);
		return { content: [{ type: "text" as const, text: script.text ?? `${id} done` }], details: { id }, ...script.flags };
	};
	const tools = s.tools.map((tool): AgentTool => ({
		name: tool.name,
		label: tool.name,
		description: tool.name,
		parameters: (tool.schema ?? { type: "object", properties: {} }) as never,
		interruptible: tool.interruptible,
		handlesToolInterrupt: tool.handles,
		lenientArgValidation: !tool.schema,
		// A tool with checked arguments answers with what it got.
		execute: (id, args, signal, onUpdate) => run(id, tool.schema ? { ...(args as ToolScript), text: JSON.stringify(args) } : (args as ToolScript), signal, onUpdate),
	}));

	const mock = createMockModel({ responses: [] }).model;
	const model = s.leaks ? { ...mock, compat: { ...mock.compat, harmonyLeakMitigation: true } } : mock;
	const contexts: unknown[] = [];
	const responses = [...s.responses];
	const streamFn = async (asked: Model, context: { messages: Message[]; systemPrompt?: string[]; tools?: unknown[] }, options: SimpleStreamOptions) => {
		const sent = normal(context.messages) as unknown[];
		if (s.dialect || s.leaks) sent.unshift({ system: Buffer.byteLength((context.systemPrompt ?? []).join("|")), tools: context.tools?.length ?? null, temperature: Math.round((options.temperature ?? 0) * 100), chosen: options.toolChoice !== undefined });
		contexts.push(sent);
		const stream = new AssistantMessageEventStream();
		const response = responses.shift() ?? { content: ["over"] };
		const first = updates;
		const message: AssistantMessage = { role: "assistant", content: [], api: "mock", provider: asked.provider, model: response.served ?? asked.id, usage: { ...ZERO, ...(response.usage as object) }, stopReason: "stop", timestamp: 0 };
		if (response.upstreamModel) message.upstreamModel = response.upstreamModel;
		if (response.upstreamProvider) message.upstreamProvider = response.upstreamProvider;
		if (response.responseId) message.responseId = response.responseId;
		if (response.serviceTier) message.serviceTier = response.serviceTier as never;
		if (response.headers) await options?.onResponse?.({ status: 200, headers: response.headers }, asked);
		void (async () => {
			await null;
			let pushed = 0;
			const cut = response.cut;
			const full = () => cut !== undefined && pushed >= cut.after;
			const push = (event: Parameters<typeof stream.push>[0]) => {
				if (full()) return;
				stream.push(event);
				pushed++;
			};
			if (response.fail !== undefined) return stream.fail(new Error(response.fail));
			push({ type: "start", partial: message });
			for (const item of response.content ?? []) {
				if (full()) break;
				const contentIndex = message.content.length;
				if (typeof item === "string") {
					message.content.push({ type: "text", text: "" });
					push({ type: "text_start", contentIndex, partial: message });
					if (full()) break;
					message.content[contentIndex] = { type: "text", text: item };
					push({ type: "text_delta", contentIndex, delta: item, partial: message });
					push({ type: "text_end", contentIndex, content: item, partial: message });
				} else {
					const call = { type: "toolCall" as const, id: item.id, name: item.name, arguments: {} as Record<string, unknown> };
					message.content.push(call);
					push({ type: "toolcall_start", contentIndex, partial: message });
					if (full()) break;
					call.arguments = structuredClone(item.args) as Record<string, unknown>;
					push({ type: "toolcall_delta", contentIndex, delta: JSON.stringify(item.args), partial: message });
					if (full()) break;
					push({ type: "toolcall_end", contentIndex, toolCall: call, partial: message });
				}
			}
			if (cut) {
				while (updates < first + pushed) await turn();
				if (cut.abort) {
					stop();
					await turn();
					message.stopReason = "aborted";
					return stream.push({ type: "error", reason: "aborted", error: message });
				}
				message.stopReason = "error";
				message.errorMessage = cut.error;
				return stream.push({ type: "error", reason: "error", error: message });
			}
			const calls = message.content.some(block => block.type === "toolCall");
			message.stopReason = response.stop ?? (calls ? "toolUse" : "stop");
			if (response.stopDetails) message.stopDetails = response.stopDetails;
			if (response.error !== undefined) message.errorMessage = response.error;
			if (response.ends) return stream.end(message);
			if (message.stopReason === "error" || message.stopReason === "aborted") stream.push({ type: "error", reason: message.stopReason, error: message });
			else stream.push({ type: "done", reason: message.stopReason as "stop", message });
		})();
		return stream;
	};

	const take = (from: string[]) => {
		const texts = from.splice(0);
		for (const text of texts) inFlight.add(text);
		return texts.map(user);
	};
	const followUps = [...(s.followUps ?? [])];
	const asides = { work: [...(s.asides?.work ?? [])], stop: [...(s.asides?.stop ?? [])] };
	let gates = 0;
	const told: unknown[] = [];
	spans.length = 0;
	const config: AgentLoopConfig = {
		...(s.options as object),
		model: (s.model ? { ...model, ...s.model } : model) as never,
		dialect: s.dialect,
		abortOnFabricatedToolResult: !s.readsOn,
		...(s.leaks && { temperature: 0.5 }),
		onHarmonyLeak: (event: unknown) => void at("leak", JSON.stringify(event)),
		interruptMode: s.interruptMode,
		telemetry: typeof s.telemetry === "object" ? telemetryConfig(s.telemetry, told) : s.telemetry ? {} : undefined,
		convertToLlm: messages => {
			at("convert");
			return messages.filter(message => ["user", "developer", "assistant", "toolResult"].includes(message.role)) as Message[];
		},
		syncContextBeforeModelCall: async () => void at("sync"),
		beforeModelCall: async () => {
			at("before_model");
			gates++;
			const stopReason = s.gate?.[String(gates)];
			return stopReason === undefined ? undefined : { stop: true, reason: stopReason || undefined };
		},
		onModelCallDispatch: () => {
			at("dispatch");
			inFlight.clear();
		},
		getToolChoice: () => {
			const n = at("choice");
			const choice = s.choice?.[n - 1];
			if (!choice) return undefined;
			if (choice.hard) return { type: "tool", name: choice.hard };
			const { id, tool } = choice.soft!;
			return { soft: true, id, toolName: tool, reminder: [{ role: "developer", content: `call ${tool}`, timestamp: 1 }] } as never;
		},
		onToolChoiceRejected: () => void at("choice_rejected"),
		getSteeringMessages: async () => {
			at("steering");
			return take(queue);
		},
		hasSteeringMessages: () => ({ queued: queue.length > 0, source: "user" as const }),
		getFollowUpMessages: async () => {
			at("follow_up");
			return take(followUps.splice(0, 1));
		},
		getAsideMessages: async (boundary = "work") => {
			at("aside", boundary);
			return asides[boundary].splice(0, 1).map(user);
		},
		onBeforeYield: async () => void at("yield"),
		onTurnEndEmitted: () => void at("turn_end_emitted"),
		onTurnEnd: async (_messages, _signal, context) => {
			at("turn_end", `${context!.willContinue} ${context!.continuesTurn} ${context!.toolResults.length} ${context!.additionalMessages!.length} [${(context!.unresolvedToolCallIds ?? []).join()}]`);
		},
		beforeToolCall: async ({ toolCall }) => {
			at("before_tool", toolCall.id);
			const answer = s.before?.[toolCall.id];
			if (answer?.fail) throw new Error(answer.fail);
			return answer;
		},
		afterToolCall: async ({ toolCall }) => {
			at("after_tool", toolCall.id);
			const answer = s.after?.[toolCall.id];
			if (answer?.fail) throw new Error(answer.fail);
			return answer as never;
		},
		...(s.undelivered ? { isUndeliveredQueuedMessage: (message: AgentMessage) => message.role === "user" && inFlight.has(message.content as string) } : {}),
	};
	const conversation = { systemPrompt: ["s"], messages: structuredClone((s.history ?? []) as AgentMessage[]), tools };
	const events: unknown[] = [];
	const stream = s.prompts ? agentLoop(s.prompts.map(user), conversation, config, controller.signal, streamFn as never) : agentLoopContinue(conversation, config, controller.signal, streamFn as never);
	let failed: string | undefined;
	let messages: unknown;
	try {
		for await (const event of stream) {
			events.push(normalEvent(event));
			if (event.type === "tool_execution_start") seen.add(`s:${event.toolCallId}`);
			if (event.type === "tool_execution_end") seen.add(`e:${event.toolCallId}`);
			if (event.type === "message_update" || (event.type === "message_start" && event.message.role === "assistant")) updates++;
		}
		messages = normal(await stream.result());
	} catch (error) {
		failed = (error as Error).message;
	}
	const outcome = { events: events as any[], messages: messages as any, failed, contexts: contexts as any[], log: log.join("; "), ...(s.telemetry ? { spans: spans.map(span => spanRecord(span, typeof s.telemetry === "object" && s.telemetry.capture === true)), told } : {}) };
	compact(outcome);
	return numbered(outcome);
}

/** Text that repeats in every line, and what the fixture has for it. `loop_scenarios_tests.blood` has the same table. */
const SHORT: [string, string][] = [
	['"api":"mock","provider":"mock","model":"mock-model","usage":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"totalTokens":0,"cost":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0,"total":0}}', "~U"],
	['{"type":"message_update","assistantMessageEvent":{"type":"', "~M"],
	['{"type":"message_start","message":{"role":"', "~S"],
	['{"type":"message_end","message":{"role":"', "~E"],
	['{"type":"tool_execution_', "~X"],
	['"timestamp":0', "~T"],
	['"toolCallId":"', "~I"],
	['"toolName":"', "~N"],
	['"contentIndex":', "~C"],
];
const shorten = (text: string) => SHORT.reduce((rest, [long, short]) => rest.replaceAll(long, short), text);

const name = process.argv[2] === "--one" ? process.argv[3] : undefined;
const lines: string[] = [];
for (const s of [...scripted, ...generated()]) {
	if (name !== undefined && s.name !== name) continue;
	const outcome = await Promise.race([play(s), Bun.sleep(5000).then(() => undefined)]);
	if (!outcome) throw new Error(`${s.name} hangs`);
	if (String(outcome.failed).startsWith("Cannot find module")) throw new Error(`${s.name}: ${outcome.failed}`);
	if (name !== undefined) console.log(JSON.stringify(outcome, null, 1));
	lines.push(`${JSON.stringify(s)}\t${shorten(JSON.stringify(outcome))}`);
}
if (name === undefined) await Bun.write(process.argv[2]!, `${lines.join("\n")}\n`);
console.log(`${lines.length} scenarios`);
process.exit(0);
