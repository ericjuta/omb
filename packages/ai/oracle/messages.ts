/**
 * Records messages, events and contexts as upstream writes them, whole and damaged.
 *
 *   <omb>/scripts/offline bun packages/ai/oracle/messages.ts packages/ai/fixtures/messages.txt
 *
 * Run it where `@oh-my-pi/*` resolves to upstream's packages.
 * Besides samples of every type it records what upstream's own Anthropic and OpenAI Responses
 * providers make of a scripted reply. Nothing is sent anywhere: `fetch` is a function in this file.
 */
import "./offline_only";
import { streamAnthropic } from "@oh-my-pi/pi-ai/providers/anthropic";
import { streamOpenAIResponses } from "@oh-my-pi/pi-ai/providers/openai-responses";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { assistant, calls, context, damage, developer, events, Lines, MESSAGE_NEEDS, payloads, resultMetadata, small, strange, toolResult, usage, user } from "./common";

const out = new Lines();
damage(out, "Message", user, MESSAGE_NEEDS.user, true);
damage(out, "Message", developer, MESSAGE_NEEDS.developer, true);
out.add("Message", "known", assistant);
damage(out, "Message", { ...assistant, content: small.content, fallbackCreditHandle: undefined }, MESSAGE_NEEDS.assistant, true);
damage(out, "Message", toolResult, MESSAGE_NEEDS.toolResult, true);
for (const message of [user, developer, assistant, toolResult, small]) out.add("Message", "known", strange(message));
for (const providerPayload of payloads) out.add("Message", "known", { ...user, content: "", providerPayload });
for (const providerMetadata of resultMetadata) out.add("Message", "known", { ...toolResult, content: [], providerMetadata });
for (const call of calls) out.add("Message", "known", { ...small, content: [call] });
out.add("Message", "known", { ...small, stopDetails: null });
out.add("Message", "known", { ...small, stopReason: "a-later-reason" });
out.add("Message", "known", { ...small, content: [{ type: "a-later-block", x: 1 }, { type: "text" }, { type: "toolCall" }] });
out.add("Message", "raw", { ...small, content: ["not a block"] });
out.add("Message", "raw", { ...small, content: "a string" });
out.add("Message", "raw", { ...small, usage: { ...usage, cost: null } });
out.add("Message", "raw", { role: "assistant" });
out.add("Message", "raw", { role: "a-later-role", content: "x", timestamp: 1 });
out.add("Message", "raw", { role: 5 });
out.add("Message", "raw", {});

// Text that JSON.stringify never writes, as an editor or another program might leave it.
out.text("Message", "known", ' { "role" : "user" , "content" : "a\\u0041\\/" , "timestamp" : 1.0e3 } ');
out.text("Message", "known", '{"role":"user","content":"x","timestamp":1,"timestamp":2,"b":1,"5":0,"b":-0,"3":1E400}');
out.text("Message", "known", '{"timestamp":12345678901234567890,"role":"user","content":[],"n":0.1000000000000000055,"m":1e21,"k":123456789012345680000}');

for (const event of events) damage(out, "AssistantMessageEvent", event, ["type", "contentIndex", "delta", "content", "toolCall", "reason"], false);
for (const event of events) out.add("AssistantMessageEvent", "known", strange(event));
out.add("AssistantMessageEvent", "raw", { type: "a-later-event", contentIndex: 1 });
out.add("Context", "known", context);
out.add("Context", "known", strange(context));
out.add("Context", "known", { messages: [] });

// What upstream's providers make of a reply.
Date.now = () => 1797984000000;
performance.now = () => 0;
// Bun's `fetch` has members that a stand-in needs no part of.
const reply = (frames: [string, unknown][]) =>
	(async () =>
	new Response(frames.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join(""), {
		headers: { "content-type": "text/event-stream", "request-id": "req_1" },
	})) as unknown as typeof fetch;
const request = { messages: [{ role: "user" as const, content: "hi", timestamp: 1 }] };

async function record(stream: AsyncIterable<unknown> & { result(): Promise<unknown> }): Promise<void> {
	for await (const event of stream) out.add("AssistantMessageEvent", "known", event);
	out.add("Message", "known", await stream.result());
}

await record(
	streamAnthropic(getBundledModel("anthropic", "claude-opus-4-6"), request, {
		apiKey: "sk-ant-api-none",
		maxHttpAttempts: 1,
		thinkingEnabled: true,
		fetch: reply([
			["message_start", { type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-4-6", content: [], stop_reason: null, usage: { input_tokens: 9, cache_read_input_tokens: 4, cache_creation_input_tokens: 2, output_tokens: 1 } } }],
			["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }],
			["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Let me see" } }],
			["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "c2ln" } }],
			["content_block_stop", { type: "content_block_stop", index: 0 }],
			["content_block_start", { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } }],
			["content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hel" } }],
			["content_block_delta", { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "lo" } }],
			["content_block_stop", { type: "content_block_stop", index: 1 }],
			["content_block_start", { type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "toolu_1", name: "read", input: {} } }],
			["content_block_delta", { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '{"path":' } }],
			["content_block_delta", { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '"a"}' } }],
			["content_block_stop", { type: "content_block_stop", index: 2 }],
			["message_delta", { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 30 } }],
			["message_stop", { type: "message_stop" }],
		]),
	}),
);
const item = { type: "message", id: "msg_2", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Hello", annotations: [] }] };
await record(
	streamOpenAIResponses(getBundledModel("openai", "gpt-5"), request, {
		apiKey: "sk-none",
		maxHttpAttempts: 1,
		fetch: reply([
			["response.created", { type: "response.created", response: { id: "resp_1", status: "in_progress", output: [] } }],
			["response.output_item.added", { type: "response.output_item.added", output_index: 0, item: { ...item, status: "in_progress", content: [] } }],
			["response.content_part.added", { type: "response.content_part.added", item_id: "msg_2", output_index: 0, content_index: 0, part: { type: "output_text", text: "", annotations: [] } }],
			["response.output_text.delta", { type: "response.output_text.delta", item_id: "msg_2", output_index: 0, content_index: 0, delta: "Hello" }],
			["response.output_item.done", { type: "response.output_item.done", output_index: 0, item }],
			["response.completed", { type: "response.completed", response: { id: "resp_1", status: "completed", service_tier: "default", output: [item], usage: { input_tokens: 5, input_tokens_details: { cached_tokens: 0 }, output_tokens: 2, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 7 } } }],
		]),
	}),
);
await record(
	streamAnthropic(getBundledModel("anthropic", "claude-opus-4-6"), request, {
		apiKey: "sk-ant-api-none",
		maxHttpAttempts: 1,
		fetch: (async () =>
			new Response('{"type":"error","error":{"type":"invalid_request_error","message":"bad request"}}', {
				status: 400,
				headers: { "content-type": "application/json", "request-id": "req_2" },
			})) as unknown as typeof fetch,
	}),
);

await out.write(process.argv[2]!);
process.exit(0);
