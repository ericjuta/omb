/**
 * Records agent messages and events as upstream writes them, whole and damaged.
 *
 *   <omb>/scripts/offline .. bun --no-install packages/agent/oracle/events.ts packages/agent/fixtures/events.txt
 *
 * Run it like `packages/ai/oracle/messages.ts`, whose `common.ts` it uses. Besides samples of every
 * type it records two runs of upstream's own agent loop with its mock provider.
 */
import "./scratch_home.ts";
import type { AgentEvent, AgentMessage, AgentTool } from "@oh-my-pi/pi-agent-core";
import { agentLoop } from "@oh-my-pi/pi-agent-core/agent-loop";
import { createMockModel, type MockResponse } from "@oh-my-pi/pi-ai/providers/mock";
import type { Message } from "@oh-my-pi/pi-ai";
import { assistant, damage, events, image, Lines, MESSAGE_NEEDS, payloads, small, strange, TEXT, toolResult, user, userBlocks } from "../../ai/oracle/common";

const out = new Lines();
const base = { display: true, attribution: "user", timestamp: 5 };
// `coding-agent` adds the last three roles by declaration merging.
const samples: [Record<string, unknown>, string[]][] = [
	[{ role: "custom", customType: "note", content: userBlocks.slice(0, 2), details: null, excludeFromContext: true, ...base }, ["role", "customType", "content", "display", "timestamp"]],
	[{ role: "hookMessage", customType: "note", content: TEXT, details: { a: 1 }, ...base }, ["role", "customType", "content", "display", "timestamp"]],
	[{ role: "branchSummary", summary: TEXT, fromId: "e1", timestamp: 5 }, ["role", "summary", "fromId", "timestamp"]],
	[
		{
			role: "compactionSummary",
			liveVoiceOpen: true,
			summary: TEXT,
			shortSummary: "s",
			tokensBefore: 100000,
			tokensAfter: 5000,
			method: "snapcompact",
			idle: { trigger: "cold-resume", fallbackFrom: "x" },
			providerPayload: payloads[2],
			blocks: userBlocks.slice(0, 2),
			retainedPrompts: [{ type: "text", text: "p" }],
			images: [image],
			warning: "w",
			historyRewriteAt: 4,
			timestamp: 5,
		},
		["role", "summary", "tokensBefore", "timestamp"],
	],
	[
		{ role: "bashExecution", command: "ls", output: TEXT, exitCode: 0, cancelled: false, truncated: true, images: [image], meta: { a: 1 }, timestamp: 5, excludeFromContext: true },
		["role", "command", "output", "cancelled", "truncated", "timestamp"],
	],
	[
		{ role: "pythonExecution", code: "1", output: "1", exitCode: 3, cancelled: true, truncated: false, meta: {}, timestamp: 5, excludeFromContext: false },
		["role", "code", "output", "cancelled", "truncated", "timestamp"],
	],
	[
		{ role: "fileMention", files: [{ path: "a", content: "x", lineCount: 1, byteSize: 1, skippedReason: "tooLarge", image, audio: userBlocks[2], video: userBlocks[3] }, { path: "b", content: "" }], timestamp: 5 },
		["role", "files", "timestamp"],
	],
];
for (const [message, needs] of samples) {
	damage(out, "AgentMessage", message, needs, false);
	out.add("AgentMessage", "known", strange(message));
}
for (const message of [user, assistant, small, toolResult]) out.add("AgentMessage", "known", message);
damage(out, "AgentMessage", small, MESSAGE_NEEDS.assistant, true);
out.add("AgentMessage", "raw", { role: "a-later-role", timestamp: 1, x: [] });
out.add("AgentMessage", "raw", { timestamp: 1 });

const counters = { total: 1, ok: 1, error: 0, skipped: 0, blocked: 0, timeout: 0, aborted: 0, totalLatencyMs: 2.5 };
const result = { content: userBlocks.slice(0, 1), details: { a: null }, isError: true, useless: true, noop: false };
const eventSamples: [Record<string, unknown>, string[]][] = [
	[{ type: "agent_start", resumedToolCallIds: ["c1"] }, ["type"]],
	[
		{
			type: "agent_end",
			messages: [small, samples[0]![0]],
			telemetry: {
				chats: { total: 1, byStopReason: { stop: 1 }, totalLatencyMs: 3 },
				tools: { ...counters, byName: { read: counters } },
				usage: { inputTokens: 1, outputTokens: 2, cachedInputTokens: 3, cacheWriteTokens: 4, reasoningOutputTokens: 5, totalTokens: 6 },
				cost: { estimatedUsd: 0.5, unavailableReasons: ["r"] },
				errors: { total: 0, byType: {} },
				stepCount: 1,
			},
			coverage: { toolsAvailable: ["a"], toolsInvoked: [], toolsUnused: ["a"], modelsUsed: ["m"], providersUsed: ["p"] },
		},
		["type", "messages"],
	],
	[{ type: "turn_start" }, ["type"]],
	[{ type: "turn_end", message: small, toolResults: [toolResult] }, ["type", "message", "toolResults"]],
	[{ type: "message_start", message: user }, ["type", "message"]],
	[{ type: "message_update", message: small, assistantMessageEvent: events[2] }, ["type", "assistantMessageEvent"]],
	[{ type: "message_end", message: small }, ["type", "message"]],
	[{ type: "tool_execution_start", toolCallId: "c1", toolName: "read", args: { b: 1, 0: 2 }, intent: "look" }, ["type", "toolCallId", "toolName"]],
	[{ type: "tool_execution_update", toolCallId: "c1", toolName: "read", args: {}, partialResult: result }, ["type", "toolCallId", "toolName", "partialResult"]],
	[{ type: "tool_stream_update", toolCallId: "c1", toolName: "read", update: [1, "a"] }, ["type", "toolCallId", "toolName"]],
	[{ type: "tool_execution_end", toolCallId: "c1", toolName: "read", result, isError: false }, ["type", "toolCallId", "toolName", "result"]],
];
for (const [event, needs] of eventSamples) {
	// Members of any type and members that hold a message fit whatever they are; only their absence is told apart.
	const { args, update, message, assistantMessageEvent, ...plain } = event;
	if (args === undefined && update === undefined && message === undefined && assistantMessageEvent === undefined) damage(out, "AgentEvent", plain, needs, false);
	else {
		out.add("AgentEvent", "known", event);
		for (const key of Object.keys(plain)) out.add("AgentEvent", needs.includes(key) ? "raw" : "known", { ...event, [key]: undefined });
	}
	out.add("AgentEvent", "known", strange(event));
}
out.add("AgentEvent", "raw", { type: "a-later-event", x: 1 });

// Upstream's loop: a tool that reports progress, one that fails, an unknown one, and an aborted run.
let now = 1797984000000;
Date.now = () => now++;
performance.now = () => 0;
const tool = (name: string, execute: AgentTool["execute"]): AgentTool => ({
	name,
	label: name,
	description: name,
	parameters: { type: "object", properties: { path: { type: "string" } } },
	execute,
});
const tools = [
	tool("read", async (_id, _args, _signal, onUpdate) => {
		onUpdate?.({ content: [{ type: "text", text: "half" }], details: { lines: 1 } });
		return { content: [{ type: "text", text: "whole" }], details: { lines: 2 } };
	}),
	tool("fail", async () => {
		throw new Error("no such file");
	}),
];
const call = (id: string, name: string) => ({ type: "toolCall" as const, id, name, arguments: { path: "a" } });
async function record(responses: MockResponse[], signal?: AbortSignal): Promise<void> {
	const mock = createMockModel({ responses });
	const stream = agentLoop(
		[{ role: "user", content: "hi", attribution: "user", timestamp: 1 }],
		{ systemPrompt: ["s"], messages: [], tools },
		{ model: mock, convertToLlm: messages => messages as Message[], telemetry: {} },
		signal,
		mock.stream,
	);
	const seen: AgentEvent[] = [];
	for await (const event of stream) seen.push(event);
	for (const event of seen) out.add("AgentEvent", "known", event);
	for (const message of await stream.result()) out.add("AgentMessage", "known", message);
}
await record([
	{ content: [{ type: "thinking", thinking: "hm" }, { type: "text", text: "Reading." }, call("c1", "read"), call("c2", "fail"), call("c3", "missing")] },
	{ content: [{ type: "text", text: "Done." }] },
]);
const stopped = new AbortController();
stopped.abort();
await record([{ content: [{ type: "text", text: "never" }] }], stopped.signal);

await out.write(process.argv[2]!);
process.exit(0);
