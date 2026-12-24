/**
 * Calls of its own for the recording `messages`: random conversations for bundled models, and text with the markup of
 * reasoning cut into random pieces.
 */
import "./offline_only";
import { test } from "bun:test";
import { getBundledModels, getBundledProviders } from "@oh-my-pi/pi-catalog/models";
import type { AssistantMessage, Message, Model } from "../src/types";
import { renderDemotedThinking } from "../src/dialect/demotion";
import { FencedThinkingScanner } from "../src/dialect/fenced-thinking";
import { ThinkingInbandScanner } from "../src/dialect/thinking";
import * as headers from "../src/providers/inference-headers";
import * as speed from "../src/providers/stencil-speed";
import * as transform from "../src/providers/transform-messages";
import * as vision from "../src/providers/vision-guard";
import * as blobRef from "../src/utils/blob-ref";
import * as source from "../src/utils/reasoning-source";
import * as args from "../src/utils/tool-call-arguments";
import * as carry from "../src/utils/tool-carry";
import * as choice from "../src/utils/tool-choice";
import { maybe, one, pick, some } from "./random";

/** Up to three models of each API and provider. */
function sampleModels(): Model[] {
	const seen = new Map<string, number>();
	const out: Model[] = [];
	for (const provider of getBundledProviders()) {
		const rows = getBundledModels(provider as never) as Model[];
		for (let n = 0; n < 12 && rows.length > 0; n++) {
			const model = one(rows);
			const key = `${model.api}/${model.provider}`;
			const count = seen.get(key) ?? 0;
			if (count >= 3 || out.includes(model)) continue;
			seen.set(key, count + 1);
			out.push(model);
		}
	}
	return out;
}

const THOUGHTS = ["Let me think. ", "plan: a\nthen b\n", "", "  ", "<think>x</think>", "é𝄞 text"];
/** Shaped like credentials; put together here so that no scanner takes them for real ones. */
const GITHUB_TOKEN = `${"gh"}p_${"aB3".repeat(13)}`;
const ANTHROPIC_KEY = `${"sk"}-ant-${"aB3-".repeat(10)}x`;
const TEXTS = [
	"Hello", "", " \n", "<think>\nsecret plan\n</think>\nanswer", "<thinking>a</thinking><think>b</think>c", "```thinking\nhmm\n```rs\nfn x\n```\n```done", "<think>open only",
	"intro <think>x</think>", "`<think>` quoted", GITHUB_TOKEN, `key ${ANTHROPIC_KEY} end`,
];
const SIGNATURES = [undefined, undefined, "", "  ", "sig1", "reasoning_content", "reasoning", '{"reasoningDetails":[{"type":"reasoning.text","text":"t"}],"field":"reasoning"}', '{"reasoningOpaque":"abc"}'];
const IDS = ["call_A", "call_A", "call_B", "call_A|fc_1", "call_A|fc_2", "call_B|x", "|x", "toolu_1", "id with spaces!", "é𝄞", "x".repeat(70), "", "call_A_dup1"];
const NAMES = ["read", "write", "a.b", "", "bad name", "x".repeat(130), "proc://x", "9lives", "tool:x"];
const APIS = ["anthropic-messages", "openai-responses", "openai-completions", "openai-codex-responses", "google-generative-ai", "cursor-agent", "bedrock-converse-stream", "my-api"];
const RESPONSE_MODELS = ["claude-opus-5-6", "claude-sonnet-4-5", "gpt-5.5", "deepseek-v4-pro", "glm-5.2", "gemini-3-pro", "kimi-k3", "default", "qwen3-max"];
const PROVIDERS = ["anthropic", "openai", "zai", "cursor", "deepseek", "openrouter", "google", "moonshot"];

function assistant(models: Model[], target: Model, at: number): AssistantMessage {
	const from = one([target, target, one(models), undefined]);
	const content = Array.from({ length: pick(5) }, (): AssistantMessage["content"][number] => {
		switch (pick(9)) {
			case 0:
			case 1: {
				const signature = one(SIGNATURES);
				return {
					type: "thinking", thinking: one(THOUGHTS), ...(signature === undefined ? {} : { thinkingSignature: signature }),
					...one([{}, {}, { itemId: "i1" }, { titles: true }, { narration: true }, { summary: false }, { summary: true }]),
				};
			}
			case 2: return { type: "redactedThinking", data: one(["opaque", "rt1.2.abcd="]) };
			case 3:
			case 4: return { type: "text", text: one(TEXTS), ...one([{}, { textSignature: "msg_1" }]) };
			case 5: return one([
				{ type: "fallback", from: { model: "a" }, to: { model: "b" } },
				{ type: "anthropicServerTool", block: { type: "server_tool_use", id: "s" } },
				{ type: "image", data: "aGk=", mimeType: "image/png" },
			]) as never;
			default: return {
				type: "toolCall", id: one(IDS), name: pick(4) === 0 ? one(NAMES) : one(["read", "write"]),
				arguments: one([{}, { path: "a" }, { __parseError: "bad", __rawJson: "{" }, { key: ANTHROPIC_KEY, n: [1, "x"] }]) as never,
				...one([{}, { thoughtSignature: "ts" }]),
			};
		}
	});
	return {
		role: "assistant", content, api: from?.api ?? one(APIS), provider: from?.provider ?? one(PROVIDERS), model: from?.id ?? one(RESPONSE_MODELS),
		...one([{}, {}, { upstreamModel: one(RESPONSE_MODELS) }, { credentialId: one([1, 2]) }]),
		...one([{}, {}, { providerPayload: { type: "openaiResponsesHistory", items: [] } }]),
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
		stopReason: one(["stop", "toolUse", "toolUse", "toolUse", "error", "aborted", "length"]), timestamp: at,
	} as AssistantMessage;
}

function conversation(models: Model[], target: Model): Message[] {
	return Array.from({ length: 1 + pick(8) }, (_, at): Message => {
		switch (pick(7)) {
			case 0: return { role: "user", content: one([one(TEXTS), [{ type: "text", text: one(TEXTS) }, { type: "image", data: "aGk=", mimeType: "image/png" }]]), ...one([{}, {}, { historyRewriteAt: pick(10) }]), timestamp: at } as Message;
			case 1: return { role: "developer", content: one(TEXTS), ...one([{}, { providerPayload: { type: "anthropicMessage", effort: "low" } }, { providerPayload: { type: "anthropicMessage", toolChanges: [] } }]), timestamp: at } as Message;
			case 2:
			case 3: return {
				role: "toolResult", toolCallId: one(IDS), toolName: "read", content: one([[], [{ type: "text", text: one(TEXTS) }], [{ type: "text", text: "a" }, { type: "text", text: "b" }]]),
				isError: pick(2) === 0, ...one([{}, {}, { prunedAt: pick(10) }]), timestamp: at,
			} as Message;
			default: return assistant(models, target, at);
		}
	});
}

const PIECES = [
	"<think>", "</think>", "<thinking>", "</thinking>", "<scratchpad>", "</scratchpad>", "```thinking\n", "```", "``", "`", "\n", "\n\n", " ", "   ", "\t", "    ", "\\", "\\\\", "~~~", "- ", "1. ", "001) ", "# ", "> ",
	"| a | b |\n", "|---|:--|\n", "text", "é𝄞", "rs\n", "```rs\n", "````\n", "<|channel>thought\n", "<channel|>", "<|start|>assistant<|channel|>analysis<|message|>", "<|channel|>analysis<|message|>", "<|end|>", "\r\n", "x", "<", "</", "word word",
];

/** Cuts a text at random places. */
function cut(text: string): string[] {
	const out: string[] = [];
	const chars = [...text];
	for (let at = 0; at < chars.length;) {
		const size = one([1, 1, 2, 3, 5, 20, 200]);
		out.push(chars.slice(at, at + size).join(""));
		at += size;
	}
	return out;
}

test("messages", () => {
	const models = sampleModels();
	console.log(`${models.length} models`);
	const normalize = (id: string) => transform.normalizeToolCallId(id);
	const underscored = (id: string, _model: unknown, from: AssistantMessage) => (from.api === "openai-responses" ? id.replaceAll("|", "_") : id.slice(0, 40));
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 6000); i++) {
		const target = one(models);
		const messages = conversation(models, target);
		transform.transformMessages(messages, target as never, one([undefined, normalize, normalize, underscored]) as never, one([undefined, undefined, { targetCredentialId: 1 }, { declaredToolNames: new Set(["a.b", "bad name"]) }, { duplicateToolCallIdSuffixPrefix: "dup", maxNormalizedToolCallIdLength: 9 }, { targetCompat: one(models).compat }]) as never);
		if (i % 4 === 0) transform.withCredentialRedaction(true, () => transform.redactSensitiveCredentials(one(TEXTS)));
		const turn = messages.find(message => message.role === "assistant");
		if (turn) {
			transform.isSurvivingAssistant(turn, one([undefined, target]), one([undefined, new Set(["a.b"])]));
			transform.shouldDropTruncatedThinkingOnlyAssistant(turn);
			transform.dropsForeignReasoningPayload(turn, target);
			source.encryptedReasoningTraces(turn.content);
			source.dropReasoningDetailsEnvelopes(turn.content);
		}
		transform.hasAnthropicMessageControls(messages[0]!);
		transform.isReplayTurnBoundary(messages[0]!);
	}
	for (const model of models) {
		carry.carriesToolChanges(model);
		choice.allowsForcedToolChoice(model);
		vision.sendsImageInputOnWire(model);
		renderDemotedThinking(model.id, one(THOUGHTS));
		if (model.compat) transform.toolReasoningPlaceholder(model.compat as never);
		if (model.compat) transform.completionsSendsOwnThinking(model, model.compat as never);
		for (let i = 0; i < 4; i++) {
			const sent = one<Record<string, string>>([{}, { "X-Session-ID": "mine" }, { "Session-Id": "old", "session-id": "older" }, { "user-agent": "x" }, { "X-Stencil-Speed": "fast" }]);
			headers.applyInferenceHeaders({ ...sent }, {
				provider: model.provider, providerType: one([undefined, undefined, "opencode-go", "openai", "vercel-ai-gateway"]), protocol: one(["anthropic", "google", "openai"]),
				sessionId: one([undefined, "s1", ""]), affinitySessionId: maybe("parent"), cacheAffinity: maybe("key"), compat: one([undefined, model.compat]),
			});
			headers.applySessionHeader({ ...sent }, model.compat, maybe("s1"));
			const tier = one([undefined, "priority", "ultrafast", "flex"] as const);
			speed.applyStencilSpeedHeader({ ...sent }, model, tier);
			headers.resolveOpenCodeGoCacheAffinity({ ...model, providerType: one([undefined, "opencode-go"]) }, one([undefined, "", "k"]));
		}
	}
	for (const id of [...IDS, "|", "a|b|c", "x".repeat(64), `${"é".repeat(40)}|${"y".repeat(80)}`]) {
		transform.normalizeToolCallId(id);
		transform.normalizeToolCallId(id, 9);
		transform.isValidToolCallId(id);
		transform.appendDuplicateSuffix(id, "_dup1", 64);
		transform.appendDuplicateSuffix(id, "_dup12", 9);
	}
	for (const name of NAMES) transform.isMalformedToolCallName(name);
	for (const json of ["", " ", "{}", '{"a":1}', '{"a":1,}', "{'a':1}", '{"a": "b\nc"}', '{"a":', "nonsense", "[1,2]", `{"a":"${"x".repeat(700)}`]) {
		args.parseToolCallArguments(json);
		args.replayableToolCallArguments(json, { a: 1 });
		args.replayableToolCallArguments(json, { __parseError: "x" });
		args.boundRawToolArguments(json);
		args.boundRawToolArguments(args.boundRawToolArguments(json));
	}
	for (const c of [undefined, "auto", "none", "any", "required", { type: "tool", name: "x" }, { type: "function", name: "x" }, { type: "function", function: { name: "y" } }, { type: "tool", name: "" }, { type: "computer" }] as const) {
		choice.mapToOpenAICompletionsToolChoice(c as never);
		choice.mapToOpenAIResponsesToolChoice(c as never);
		choice.isForcedToolChoice(choice.mapToOpenAICompletionsToolChoice(c as never));
	}
	const hash = "0123456789abcdef".repeat(4);
	for (const ref of [`blob:sha256:${hash}`, `data:image/png;base64,blob:sha256:${hash}`, `data:;base64,blob:sha256:${hash}`, `data:a,b;base64,blob:sha256:${hash}`, `blob:sha256:${hash.toUpperCase()}`, "blob:sha256:12", "", hash]) {
		blobRef.isBlobRef(ref);
		blobRef.parseBlobRef(ref);
		blobRef.isUnresolvedBlobRef(ref);
	}
	for (const signature of SIGNATURES) {
		source.parseReasoningDetailsSignature(signature);
		source.signatureReasoningField(signature);
		source.replaysSignedReasoningText(signature);
	}
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 6000) * 2; i++) {
		const text = some(PIECES, 14).join("");
		const scanner = new ThinkingInbandScanner(one([undefined, { impliedOpen: true }]));
		for (const piece of cut(text)) scanner.feed(piece);
		scanner.flush();
		const fenced = new FencedThinkingScanner();
		const pieces = cut(text);
		for (const [at, piece] of pieces.entries()) if (fenced.feed(piece, at === pieces.length - 1).closed) break;
	}
}, 600_000);
