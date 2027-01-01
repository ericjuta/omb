/** Shared by the oracles of `ai` and `agent`: samples of upstream's types, and ways to damage them. */
import type {
	AssistantMessage,
	AssistantMessageEvent,
	Context,
	DeveloperMessage,
	ImageContent,
	ProviderPayload,
	ToolCall,
	ToolResultMessage,
	Usage,
	UserMessage,
} from "@oh-my-pi/pi-ai/types";

export const TEXT = 'é "q"\n\u2028 \u{1f600}\\/\x7f\x01';

/** One fixture line. `kind` is `known` when a reader must understand the value, `raw` when it may only keep it. */
export class Lines {
	readonly lines: string[] = [];
	add(type: string, kind: "known" | "raw", value: unknown): void {
		this.lines.push(`${type}\t${kind}\t${JSON.stringify(value)}`);
	}
	/** Text that `JSON.stringify` would not write, and what upstream makes of it. */
	text(type: string, kind: "known" | "raw", text: string): void {
		this.lines.push(`${type}\t${kind}\t${text}\t${JSON.stringify(JSON.parse(text))}`);
	}
	async write(path: string): Promise<void> {
		// Upstream names a file of this machine in some errors.
		const text = this.lines.join("\n").replaceAll(process.env.HOME!, "/home/user");
		await Bun.write(path, `${text}\n`);
		console.log(`${this.lines.length} lines`);
	}
}

const OPAQUE = new Set(["details", "meta"]);
/** Members whose keys are names of something, so that one more would need a fitting value. */
const TABLES = new Set(["byName", "byStopReason", "byType"]);

/** The same object with its keys the other way round and one more that no type has, at every level. */
export function strange(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(strange);
	if (value === null || typeof value !== "object") return value;
	const members = value as Record<string, unknown>;
	const keys = Object.keys(members).reverse();
	const out: Record<string, unknown> = {};
	for (const [at, key] of keys.entries()) {
		out[key] = TABLES.has(key) ? members[key] : strange(members[key]);
		if (at === 0) out["x-unknown"] = { 7: 1, k: [null, TEXT] };
	}
	return out;
}

/**
 * Adds `value` as it is, and with each member removed, `null` and of a wrong type. A message does without a member
 * of the wrong type that it doesn't need (`mends`); an event does not. No value has a wrong type for `OPAQUE` members.
 */
export function damage(out: Lines, type: string, value: object, needs: readonly string[], mends: boolean): void {
	out.add(type, "known", value);
	const members = value as Record<string, unknown>;
	for (const key of Object.keys(members)) {
		const required = needs.includes(key);
		const wrong = typeof members[key] === "number" ? "seven" : 7;
		const { [key]: _gone, ...without } = members;
		out.add(type, required ? "raw" : "known", without);
		out.add(type, required ? "raw" : "known", { ...members, [key]: null });
		out.add(type, (required || !mends) && !OPAQUE.has(key) ? "raw" : "known", { ...members, [key]: wrong });
	}
}

export const usage: Usage = {
	input: 12,
	output: 3.5,
	cacheRead: 1e21,
	cacheWrite: 1e-7,
	totalTokens: 15.5,
	cost: { input: 0.000036, output: 0.1, cacheRead: 0, cacheWrite: 5e-324, total: 0.30000000000000004 },
	cacheReadMissing: true,
	contextTokens: 900,
	contextTokensSource: "estimate",
	orchestration: { input: 1, cacheRead: 2, output: 3 },
	premiumRequests: 1,
	reasoningTokens: 2,
	cttl: { ephemeral5m: 4, ephemeral1h: 5 },
	server: { webSearch: 1, webFetch: 0 },
	credits: { cost: 0.5, committedCost: 0.25, acuCost: 1 },
	aiu: { nano: 1e9, nanoByType: { input: 1, cacheRead: 2, cacheWrite: 3, output: 4 } },
	aiuMissing: true,
	tokensMissing: false,
};

export const image: ImageContent = {
	type: "image",
	data: "aGk=",
	mimeType: "image/png",
	detail: "original",
	providerFile: { provider: "openai", id: "file-1", uri: "https://x.test/f", expiresAt: 1797984000000 },
	url: "https://x.test/i.png",
};

export const userBlocks: Extract<UserMessage["content"], unknown[]> = [
	{ type: "text", text: TEXT, textSignature: '{"v":1,"id":"msg_1","phase":"final_answer"}', restoredMarkup: { length: 12, offsets: [0, 3, 3] } },
	image,
	{ type: "audio", data: "AAAA", mimeType: "audio/pcm", format: { type: "pcm16", sampleRate: 24000 }, durationSeconds: 1.25, sourcePath: "local://a.pcm" },
	{
		type: "video",
		videoId: "v1",
		sourcePath: "/tmp/v.mp4",
		mimeType: "video/mp4",
		preview: { type: "image", data: "", mimeType: "image/jpeg" },
		data: "AAAA",
		metadata: { durationSeconds: 10, width: 640, height: 360, sourceFps: 29.97, hasAudio: true, fileSize: 12345 },
	},
];

const crop = { x: 0, y: 0.5, width: 1, height: 1 };
export const calls: ToolCall[] = [
	{ type: "toolCall", id: "call_1|fc_1", name: "read", arguments: { path: "a.ts", 10: true, 2: null } },
	{
		type: "toolCall",
		id: "c2",
		name: "computer",
		arguments: {},
		thoughtSignature: "sig",
		intent: "look",
		rawBlock: "<call>",
		customWireName: "apply_patch",
		namespace: "ns",
		providerMetadata: {
			type: "computer",
			providerItemId: "cu_1",
			actions: [
				{ type: "click", button: "left", x: 1, y: 2, keys: null },
				{ type: "click", button: "forward", x: 1, y: 2 },
				{ type: "double_click", x: 1, y: 2, keys: null },
				{ type: "double_click", x: 1, y: 2, keys: ["SHIFT"] },
				{ type: "drag", path: [{ x: 1, y: 2 }, { x: 3, y: 4 }], keys: ["CTRL"] },
				{ type: "keypress", keys: ["A"] },
				{ type: "move", x: 1, y: 2 },
				{ type: "screenshot" },
				{ type: "scroll", x: 1, y: 2, scroll_x: 0, scroll_y: -3, keys: [] },
				{ type: "type", text: TEXT },
				{ type: "wait" },
			],
			pendingSafetyChecks: [{ id: "s1", code: null, message: "careful" }, { id: "s2" }],
		},
	},
	{
		type: "toolCall",
		id: "c3",
		name: "video_metadata",
		arguments: {},
		providerMetadata: { type: "video_metadata", providerItemId: "vm_1", execution: "client", videoId: "v1", fileId: "f1" },
	},
	{
		type: "toolCall",
		id: "c4",
		name: "video_read",
		arguments: {},
		providerMetadata: {
			type: "video_read",
			providerItemId: "vr_1",
			execution: "server",
			videoId: "v1",
			startSeconds: 0,
			endSeconds: 2.5,
			modalities: ["frames", "audio"],
			frames: { fps: 1, crop, size: { width: 10, height: 20 } },
			compression: null,
		},
	},
	{
		type: "toolCall",
		id: "c5",
		name: "video_read",
		arguments: {},
		providerMetadata: {
			type: "video_read",
			providerItemId: "vr_2",
			execution: "client",
			startSeconds: 0,
			endSeconds: 1,
			modalities: [],
			frames: { fps: 1, crop: null, size: null },
		},
	},
];

export const payloads: ProviderPayload[] = [
	{ type: "openaiResponsesHistory", provider: "openai", dt: true, items: [{ type: "reasoning", id: "rs_1", summary: [] }], encryptedReasoningFloor: true },
	{
		type: "anthropicMessage", clearAt: "next_user_message", effort: "xhigh",
		toolChanges: [{ type: "tool_addition", name: "a" }, { type: "tool_addition", name: "c", definition: { name: "c", description: "d", parameters: { type: "object" } } }, { type: "tool_removal", name: "b" }],
	},
	{
		type: "anthropicCompaction",
		provider: "anthropic",
		content: TEXT,
		signature: "s",
		toolChanges: [{ type: "tool_addition", tool: { name: "a" } }],
		encryptedContent: "e",
		filesText: "<files>",
		retainedFiles: [{ text: "<files>", after: 5 }],
		exactTail: true,
	},
	{ type: "cursorHistory", wireRoute: "r", digest: "d", records: ["{}"] },
	{ type: "antigravityCli", conversationId: "c", digest: "d", checkpoint: { steps: 1, generations: 2, executions: 3 } },
	{ type: "antigravityCli", conversationId: "c", digest: "d" },
];

export const user: UserMessage = {
	role: "user",
	content: userBlocks,
	richText: ["hello ", { type: "md", source: "**b**" }] as UserMessage["richText"],
	parentIrc: { from: "main", body: "hi" },
	synthetic: true,
	steering: false,
	duringLiveCall: true,
	liveSteered: true,
	historyRewriteAt: 3,
	attribution: "agent",
	providerPayload: payloads[2],
	timestamp: 1797984000000,
	shakeRewriteAt: 1797984000005,
} as UserMessage;

export const developer: DeveloperMessage = {
	role: "developer",
	content: TEXT,
	attribution: "user",
	synthetic: true,
	userInitiated: true,
	providerPayload: payloads[1],
	timestamp: 1797984000001,
};

export const assistant: AssistantMessage = {
	role: "assistant",
	content: [
		{ type: "text", text: TEXT },
		{ type: "thinking", thinking: "hm", thinkingSignature: "sig", itemId: "rs_1", summary: false, narration: true, titles: false, duration: 2500 },
		{ type: "redactedThinking", data: "xx" },
		{ type: "fallback", from: { model: "a" }, to: { model: "b" } },
		{ type: "anthropicServerTool", block: { type: "server_tool_use", id: "s", name: "web_search", input: null, more: [1] } },
		image,
		...calls,
	],
	api: "anthropic-messages",
	provider: "anthropic",
	model: "claude-opus-5-6",
	usage,
	stopReason: "toolUse",
	timestamp: 1797984000002,
	credentialId: 4,
	contextSnapshot: { promptTokens: 10, nonMessageTokens: 5, toolSchemaTokens: 0, historyRewriteTokensRemoved: 1, compactionEpoch: 2, lastMessageTimestamp: 3, archiveFrames: 7 },
	errorRequiresCompaction: true,
	retryRecovery: {
		kind: "auto-retry",
		status: "recovered",
		attempt: 1,
		recoveredAt: "2026-12-23T00:00:00.000Z",
		recovery: "wait",
		note: "n",
		supersededBy: { timestamp: 1, responseId: "r", provider: "p", model: "m" },
	},
	responseId: "msg_1",
	requestId: "req_1",
	refusalTimeline: {
		source: "sse",
		clock: "fetch",
		startedAt: 1.5,
		events: [
			{
				elapsedMs: 0.25,
				event: "content_block_delta",
				index: 0,
				blockType: "text",
				deltaType: "text_delta",
				chars: 0,
				toolName: "t",
				toolId: "i",
				messageId: "m",
				stopReason: "refusal",
				category: "c",
				inputTokens: 1,
				cacheReadTokens: 2,
				cacheWriteTokens: 3,
				outputTokens: 4,
				reasoningTokens: 5,
				replayed: true,
				incomplete: false,
			},
		],
	},
	upstreamProvider: "OpenAI",
	upstreamModel: "gpt",
	serviceTier: "ultrafast",
	elidedOutputTokens: 6,
	stopDetails: {
		type: "refusal",
		category: null,
		explanation: "no",
		fallback_credit_token: "t",
		fallback_has_prefill_claim: null,
	},
	errorMessage: "bad",
	errorClassificationMessage: "worse",
	requestBodyReadTimeoutFullReplay: true,
	toolCallAbortMessages: { c2: "x", 1: "y" },
	errorStatus: 529,
	errorId: 1073741824,
	errorModelScoped: true,
	errorFromAgentLoop: false,
	errorInternal: true,
	disabledFeatures: ["priority"],
	inputTransformations: [{ type: "drop", path: "messages.0", reason: "r", extra: { a: 1 } }],
	requestControls: {
		messageIndex: 3,
		tools: { declared: ["a", "b"], deferred: ["b"], active: ["a"] },
		effort: { topLevel: null, tail: "max" },
	},
	responsesToolControls: { messageIndex: 3, declared: ["a"], added: [] },
	providerPayload: payloads[0],
	fallbackCreditHandle: {
		token: "t",
		prefillClaim: null,
		params: { model: "m", max_tokens: 1, messages: [], stream: true },
		betas: ["b"],
		betaHeader: "b",
		expiresAt: 9,
		refusedContent: [{ type: "text", text: "" }],
		demotedReasoningBlocks: 1,
	},
	demotedReasoningBlocks: 2,
	duration: 1234.5,
	ttft: 12,
	completedAt: 1797984000003,
	providerRetries: [{ at: 1, attempt: 1, maxAttempts: 3, status: 529, reason: "overloaded", delayMs: 500 }, { at: 2, attempt: 2, delayMs: 0 }],
	longestSilenceMs: 60000,
};

export const small: AssistantMessage = {
	role: "assistant",
	content: [{ type: "text", text: "hi" }],
	api: "openai-responses",
	provider: "openai",
	model: "gpt-6",
	usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	stopReason: "stop",
	timestamp: 1,
};

export const toolResult: ToolResultMessage = {
	role: "toolResult",
	toolCallId: "c2",
	toolName: "computer",
	content: userBlocks,
	details: { 3: "c", diff: null, 1: "a" },
	isError: false,
	attribution: "agent",
	prunedAt: 1,
	compactedAt: 2,
	collapsedAt: 3,
	collapsedStub: true,
	providerMetadata: {
		type: "computer",
		screenshot: { type: "computer_screenshot", image_url: "data:" },
		acknowledgedSafetyChecks: [{ id: "s1", code: "c", message: null }],
	},
	useless: true,
	noop: false,
	timestamp: 5,
};

export const resultMetadata: ToolResultMessage["providerMetadata"][] = [
	{ type: "computer", screenshot: { type: "computer_screenshot", file_id: "f" }, acknowledgedSafetyChecks: [] },
	{ type: "video_metadata", execution: "client", output: { duration_seconds: 1.5, width: 2, height: 3, source_fps: null, has_audio: false } },
	{ type: "video_metadata", execution: "server", output: "failed" },
	{
		type: "video_read",
		execution: "client",
		output: { frames: [{ timestamp_seconds: 0, image_url: "data:" }], audio: { start_seconds: 0, audio_url: "data:" } },
		note: "n",
	},
	{ type: "video_read", execution: "client", output: { frames: null, audio: null } },
	{ type: "video_read", execution: "client", output: "failed" },
];

export const MESSAGE_NEEDS = {
	user: ["role", "content", "timestamp"],
	developer: ["role", "content", "timestamp"],
	assistant: ["role", "content", "api", "provider", "model", "usage", "stopReason", "timestamp"],
	toolResult: ["role", "toolCallId", "toolName", "content", "isError", "timestamp"],
} as const;

export const events: AssistantMessageEvent[] = [
	{ type: "start", partial: small },
	{ type: "text_start", contentIndex: 0, partial: small },
	{ type: "text_delta", contentIndex: 0, delta: TEXT, partial: small },
	{ type: "text_end", contentIndex: 0, content: "hi", partial: small },
	{ type: "thinking_start", contentIndex: 1, partial: small },
	{ type: "thinking_delta", contentIndex: 1, delta: "", partial: small },
	{ type: "thinking_end", contentIndex: 1, content: TEXT, partial: small },
	{ type: "image_end", contentIndex: 2, content: image, partial: small },
	{ type: "toolcall_start", contentIndex: 3, partial: small },
	{ type: "toolcall_delta", contentIndex: 3, delta: '{"a":', partial: small },
	{ type: "toolcall_end", contentIndex: 3, toolCall: calls[1]!, partial: small },
	{ type: "done", reason: "stop", message: small },
	{ type: "error", reason: "aborted", error: { ...small, stopReason: "aborted", errorMessage: "Request was aborted" } },
];

export const context: Context = {
	systemPrompt: ["a", TEXT],
	messages: [user, developer, assistant, toolResult],
	tools: [
		{
			name: "edit",
			description: "Edits.",
			parameters: { type: "object", properties: { input: { type: "string" } }, required: ["input"] },
			strict: true,
			deferLoading: false,
			customFormat: { syntax: "lark", definition: "start: /.+/" },
			customWireName: "apply_patch",
			native: { type: "computer" },
			editPayload: true,
			examples: [{ caption: "c", call: { input: "x" } }, { bad: { input: 1 }, good: { input: "1" } }, { caption: "only", note: "n" }],
		},
		{ name: "video_read", description: "", parameters: {}, native: { type: "video_read", execution: "client" } },
	],
	inactiveTools: [],
	markupDefused: true,
};
