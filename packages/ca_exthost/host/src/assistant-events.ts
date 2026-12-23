/**
 * Assistant stream events on the wire. Upstream repeats the whole message so far in every event;
 * here an event carries what is new, and the reader keeps the message.
 */
import type { AssistantMessage, AssistantMessageEvent } from "@oh-my-pi/pi-ai";
import { appendStreamingArguments } from "@oh-my-pi/pi-ai/utils/block-symbols";

type Block = AssistantMessage["content"][number];

/** PROTOCOL.md section 8, "Model requests". */
export type WireEvent =
	| { readonly type: "start"; readonly message: AssistantMessage }
	| { readonly type: "text_start" | "thinking_start" | "toolcall_start"; readonly contentIndex: number; readonly block: Block }
	| { readonly type: "text_delta" | "thinking_delta" | "toolcall_delta"; readonly contentIndex: number; readonly delta: string }
	| { readonly type: "text_end" | "thinking_end" | "toolcall_end" | "image_end"; readonly contentIndex: number; readonly block: Block }
	| { readonly type: "done" | "error"; readonly reason: string; readonly message: AssistantMessage };

export function toWireEvent(event: AssistantMessageEvent): WireEvent {
	switch (event.type) {
		case "start":
			return { type: "start", message: event.partial };
		case "done":
			return { type: "done", reason: event.reason, message: event.message };
		case "error":
			return { type: "error", reason: event.reason, message: event.error };
		case "text_delta":
		case "thinking_delta":
		case "toolcall_delta":
			return { type: event.type, contentIndex: event.contentIndex, delta: event.delta };
	}
	return { type: event.type, contentIndex: event.contentIndex, block: event.partial.content[event.contentIndex]! };
}

/** Rebuilds one stream's events. Like upstream's providers, it grows one message object. */
export function eventReader(): (event: WireEvent) => AssistantMessageEvent {
	let partial: AssistantMessage | undefined;
	return event => {
		if (event.type === "start") {
			partial = event.message;
			return { type: "start", partial };
		}
		if (event.type === "done") return { type: "done", reason: event.reason, message: event.message } as AssistantMessageEvent;
		if (event.type === "error") return { type: "error", reason: event.reason, error: event.message } as AssistantMessageEvent;
		const { type, contentIndex } = event;
		if (!partial) throw new Error(`Stream event ${type} before start`);
		if ("block" in event) {
			const block = event.block as any;
			partial.content[contentIndex] = block;
			const whole =
				type === "text_end"
					? { content: block.text }
					: type === "thinking_end"
						? { content: block.thinking }
						: type === "toolcall_end"
							? { toolCall: block }
							: type === "image_end"
								? { content: block }
								: {};
			return { type, contentIndex, ...whole, partial } as AssistantMessageEvent;
		}
		const block = partial.content[contentIndex] as any;
		if (!block) throw new Error(`Stream event ${type} for content ${contentIndex}, which has not started`);
		if (type === "text_delta") block.text += event.delta;
		else if (type === "thinking_delta") block.thinking += event.delta;
		else appendStreamingArguments(block, event.delta);
		return { type, contentIndex, delta: event.delta, partial } as AssistantMessageEvent;
	};
}
