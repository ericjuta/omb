/**
 * Provider implementations. None is in the bundle: omb sends every request to a provider, signs in
 * and reads usage. What only converts, parses or describes stays, for providers extensions bring.
 */
import type { PruneRule } from "./prune";

const reason = "omb sends all requests to providers";
type Rules = Record<string, PruneRule>;

function rules(dir: string, table: Readonly<Record<string, Omit<PruneRule, "reason" | "kind">>>): Rules {
	return Object.fromEntries(Object.entries(table).map(([name, rule]) => [`${dir}/${name}.ts`, { kind: "provider", reason, ...rule }]));
}

const NOTHING = { keep: [] };

/** The search engines settings may name; omb runs them. */
const SEARCH_ENGINES = (
	"perplexity zai exa tinyfish keenable sofya jina kagi tavily firecrawl brave deepseek kimi parallel synthetic ollama " +
	"searxng duckduckgo google ecosia startpage mojeek public hackernews"
).split(" ");

/** Strings of other products' clients. The build fails when one is in its output. */
export const DISGUISE_STRINGS: readonly string[] = [
	// Claude Code
	"cc_version",
	"cc_entrypoint",
	"cch=",
	"claude-cli/",
	"claude-code/",
	"You are Claude Code",
	"x-anthropic-billing-header",
	"omp-claude-device-id",
	"X-Stainless-",
	// Codex
	"codex_cli_rs",
	"Codex Desktop",
	// GitHub Copilot
	"copilot-developer-action",
	'"copilot-developer-cli"',
	"copilot-sdk",
	'"Copilot-Integration-Id":',
	"Editor-Version",
	// Cursor
	"cli-2026.",
	"x-cursor-client-version",
	"x-ghost-mode",
	// Kiro
	"Kiro-CLI",
	"aws-sdk-rust/",
	"AmazonQ-For-CLI",
	// Devin and Windsurf
	"connect-go/",
	'"chisel"',
	"deviceFingerprint",
	// GitLab, Kimi, Cline, Alibaba, Perplexity
	"gitlab-language-server/",
	"KimiCLI/",
	"X-Msh-Device-Id",
	"Cline/",
	"cline-sdk",
	"X-App-ApiVersion",
];

export const PROVIDER_RULES: Rules = {
	...rules("ai/src", {
		stream: {
			keep: ["OUTPUT_FALLBACK_BUFFER", "ANTHROPIC_THINKING", "mapAnthropicToolChoice", "mapGoogleToolChoice", "standardEffort"],
			values: { stream: "ai.stream", complete: "ai.complete", streamSimple: "ai.streamSimple", completeSimple: "ai.completeSimple" },
		},
		"embeddings/index": { values: { embed: 'ai.unary("embed")' } },
		"embeddings/openai-embeddings": { values: { embedOpenAI: 'ai.unary("embed")' } },
		"images/index": { values: { generateImage: 'ai.unary("generateImage")' } },
		"images/antigravity-cli": { values: { generateAntigravityCliImage: 'ai.unary("generateImage")' } },
		"images/google-generative-ai": { values: { generateGoogleImage: 'ai.unary("generateImage")' } },
		"images/openai-hosted": { values: { generateHostedImage: 'ai.unary("generateImage")' } },
		"images/openai-images": { values: { generateOpenAIImage: 'ai.unary("generateImage")' } },
		"images/openrouter-images": { values: { generateOpenRouterImage: 'ai.unary("generateImage")' } },
		"rerank/index": { values: { rerank: 'ai.unary("rerank")' } },
		"rerank/openrouter-rerank": { values: { rerankOpenRouter: 'ai.unary("rerank")' } },
		"speech/index": { values: { synthesizeSpeech: 'ai.unary("synthesizeSpeech")' } },
		"speech/openai-speech": { values: { synthesizeOpenAiSpeech: 'ai.unary("synthesizeSpeech")' } },
		"speech/xai-tts": { values: { synthesizeXaiSpeech: 'ai.unary("synthesizeSpeech")' } },
		"speech/xiaomi-tts": { values: { synthesizeXiaomiSpeech: 'ai.unary("synthesizeSpeech")' } },
		"speech/transport": { drop: ["postSpeechRequest"] },
		"transcription/index": { values: { transcribeAudio: 'ai.unary("transcribeAudio")' } },
		"transcription/openai-transcriptions": { values: { transcribeOpenAI: 'ai.unary("transcribeAudio")' } },
		"transcription/xai-stt": { values: { transcribeXai: 'ai.unary("transcribeAudio")' } },
		"video/index": {
			values: { submitVideo: 'ai.unary("submitVideo")', pollVideo: 'ai.unary("pollVideo")', downloadVideo: "ai.downloadVideo" },
		},
		"video/openrouter-video": {
			values: {
				submitOpenRouterVideo: 'ai.unary("submitVideo")',
				pollOpenRouterVideo: 'ai.unary("pollVideo")',
				downloadOpenRouterVideo: "ai.downloadVideo",
			},
		},
		"judgment/native": {
			drop: ["bifrostGatewayRoute"],
			members: {
				NativeJudge: {
					judge: `judge(request: any, options?: any): Promise<any> {
		return ai.judge(
			{
				api: this.api, provider: this.provider, model: this.model, baseUrl: this.baseUrl, basePath: this.#basePath,
				apiKey: this.#apiKey, headers: this.#headers, fetch: this.#fetch === fetch ? undefined : this.#fetch,
				timeoutMs: this.#timeoutMs, maxQuestions: this.#maxQuestions, supportsImages: this.supportsImages === true,
				imageInput: this.#imageInput, extraBody: this.#extraBody,
			},
			request,
			options,
		);
	}`,
					"#judgeChunked": "",
					"#judgeOnce": "",
					"#endpoint": "",
					"#attempt": "",
				},
			},
		},
		"utils/tunnel-fetch": NOTHING,
		"utils/anthropic-auth": { drop: ["buildAnthropicSearchHeaders"] },
	}),
	...rules("ai/src/providers", {
		"amazon-bedrock": { keep: ["bedrockStreamExceptionStatus"], values: { streamBedrock: 'ai.providerStream("bedrock-converse-stream")' } },
		"anthropic-cache-keepalive": NOTHING,
		"anthropic-client": { drop: ["AnthropicApiRequest", "AnthropicMessages", "AnthropicMessagesClient", "AnthropicHttpClient"] },
		"anthropic-headers": {
			disguise: ["buildClaudeCodeBetas", "buildAnthropicHeaders", "claudeCodeHeaders", "mapStainlessOs", "mapStainlessArch"],
			drop: ["resolveAnthropicCustomHeadersForBaseUrl"],
		},
		"anthropic-http-options": { keep: ["resolveAnthropicBaseUrl"], disguise: ["buildClaudeCodeTlsFetchOptions"] },
		"anthropic-identity": {
			disguise: [
				"isClaudeCloakingUserId",
				"generateClaudeCloakingUserId",
				"deriveClaudeDeviceId",
				"resolveAnthropicMetadataUserId",
				"rebindAnthropicMetadataUserId",
				"applyClaudeToolPrefix",
				"stripClaudeToolPrefix",
			],
		},
		"anthropic-threads": NOTHING,
		"anthropic-user-profiles": NOTHING,
		anthropic: {
			keep: [
				"clearAnthropicFastModeFallback",
				"isAnthropicFastModeFallbackDisabled",
				"normalizeAnthropicBaseUrl",
				"resolvesToOfficialAnthropicEndpoint",
				"supportsAnthropicCompaction",
				"supportsAnthropicCompactionOnClient",
				"isThinkingPrefixBindingError",
				"isInvalidThinkingSignatureError",
				"usesBudgetThinking",
				"anthropicOutputLimit",
				"budgetThinkingOutput",
				"normalizeAnthropicToolSchema",
			],
			disguise: [
				"applyClaudeToolPrefix",
				"stripClaudeToolPrefix",
				"deriveClaudeDeviceId",
				"generateClaudeCloakingUserId",
				"isClaudeCloakingUserId",
				"resolveAnthropicMetadataUserId",
				"wrapFetchForCch",
				"buildAnthropicSystemBlocks",
			],
			values: { streamAnthropic: 'ai.providerStream("anthropic-messages")' },
		},
		"antigravity-cli": { keep: [], values: { streamAntigravityCli: 'ai.providerStream("antigravity-acp")' } },
		"antigravity-cli/acp": NOTHING,
		"antigravity-cli/binary": NOTHING,
		"antigravity-cli/conversation-store": NOTHING,
		"antigravity-cli/credentials": NOTHING,
		"antigravity-cli/host": NOTHING,
		"antigravity-cli/mcp-bridge": NOTHING,
		"antigravity-cli/reconcile": NOTHING,
		"antigravity-cli/step-writer": NOTHING,
		"apple-foundation-models": { keep: [], values: { streamAppleFoundationModels: 'ai.providerStream("apple-foundation-models")' } },
		"aws-credentials": NOTHING,
		"aws-fetch": NOTHING,
		"azure-openai-responses": {
			keep: ["parseAzureDeploymentNameMap"],
			values: { streamAzureOpenAIResponses: 'ai.providerStream("azure-openai-responses")' },
		},
		"bedrock-mantle": NOTHING,
		"claude-code-fingerprint": { keep: [], disguise: ["*"] },
		"claude-code-turn": { keep: [], disguise: ["*"] },
		"connection-prewarm": NOTHING,
		"cowork-fetch": { keep: [], disguise: ["*"] },
		cursor: {
			keep: [],
			disguise: ["CURSOR_CLIENT_VERSION"],
			values: { streamCursor: 'ai.providerStream("cursor-agent")' },
		},
		"cursor/exec-modern": NOTHING,
		"cursor/exec-order": NOTHING,
		"cursor/interaction-query": NOTHING,
		"delta-tunnel-session": NOTHING,
		devin: { keep: [], values: { streamDevin: 'ai.providerStream("devin-agent")' } },
		"github-copilot-headers": {
			keep: ["resolveGitHubCopilotBaseUrl", "inferCopilotInitiator", "hasCopilotVisionInput", "getCopilotInitiatorOverride", "getCopilotPremiumMultiplier", "getCopilotPremiumRequests"],
			disguise: ["*Copilot*Integration*", "resolveCopilotRequestIdentity", "wrapFetchForCopilotFallback", "buildCopilotDynamicHeaders"],
		},
		"gitlab-duo-workflow": { keep: [], values: { streamGitLabDuoWorkflow: 'ai.providerStream("gitlab-duo-agent")' } },
		"gitlab-duo": { keep: [], values: { streamGitLabDuo: "ai.providerStream()" } },
		"google-auth": { keep: ["userAdcPath"] },
		"google-interactions": {
			drop: [],
			values: { streamGoogleInteractions: 'ai.providerStream("google-interactions")' },
		},
		"google-shared": { drop: ["streamGoogleGenAI"] },
		"google-vertex": { keep: [], values: { streamGoogleVertex: 'ai.providerStream("google-vertex")' } },
		google: { keep: [], values: { streamGoogle: 'ai.providerStream("google-generative-ai")' } },
		kimi: { keep: [], values: { streamKimi: "ai.providerStream()" } },
		"kiro/stream": { keep: [], values: { streamKiro: 'ai.providerStream("kiro-api")' } },
		"kiro/transform": NOTHING,
		ollama: { keep: ["ollamaChatDropsOwnThinking"], values: { streamOllama: 'ai.providerStream("ollama-chat")' } },
		"openai-anthropic-shim": NOTHING,
		"openai-codex-attestation": { keep: [], disguise: ["*"] },
		"openai-codex-responses": {
			keep: ["convertCodexResponsesMessages", "convertOpenAICodexResponsesTools", "normalizeCodexToolChoice", "resolveCodexResponsesUrl"],
			disguise: ["setCodexAttestationProvider"],
			values: { streamOpenAICodexResponses: 'ai.providerStream("openai-codex-responses")' },
		},
		"openai-codex/live-steering": NOTHING,
		"openai-completions": { values: { streamOpenAICompletions: 'ai.providerStream("openai-completions")' } },
		"openai-responses-session": NOTHING,
		"openai-responses": {
			drop: ["pollOpenAIResponsesResultForCompletion", "openOpenAIResponsesCompactionEventStream"],
			values: { streamOpenAIResponses: 'ai.providerStream("openai-responses")' },
		},
		"openai-shared": { drop: ["resolveOpenAIRequestSetup"], disguise: ["withStainlessTimeout"] },
		"pi-native-client": { keep: ["piNativeTunnelUrl"] },
		"register-builtins": {
			drop: ["setBedrockProviderModule", "setCursorProviderModule"],
			values: {
				streamAnthropic: 'ai.providerStream("anthropic-messages")',
				streamAzureOpenAIResponses: 'ai.providerStream("azure-openai-responses")',
				streamGoogle: 'ai.providerStream("google-generative-ai")',
				streamGoogleInteractions: 'ai.providerStream("google-interactions")',
				streamGoogleVertex: 'ai.providerStream("google-vertex")',
				streamKiro: 'ai.providerStream("kiro-api")',
				streamOpenAICodexResponses: 'ai.providerStream("openai-codex-responses")',
				streamOpenAICompletions: 'ai.providerStream("openai-completions")',
				streamOpenAIResponses: 'ai.providerStream("openai-responses")',
				streamCursor: 'ai.providerStream("cursor-agent")',
				streamDevin: 'ai.providerStream("devin-agent")',
				streamAntigravityCli: 'ai.providerStream("antigravity-acp")',
				streamAppleFoundationModels: 'ai.providerStream("apple-foundation-models")',
				streamOllama: 'ai.providerStream("ollama-chat")',
				streamBedrock: 'ai.providerStream("bedrock-converse-stream")',
			},
		},
		"responses-websocket-connection": { drop: ["ResponsesWebSocketConnection"] },
		synthetic: { keep: [], values: { streamSynthetic: "ai.providerStream()" } },
	}),
	// Logins: src/replace/login.ts takes the engines' place, so nothing reaches the hooks.
	...rules("ai/src/registry", {
		"engine/common": {
			replace: { loadLoginHook: "replace/login.ts", loadSignOutHook: "replace/login.ts" },
			drop: ["loadRefreshHook", "loadAfterExchangeHook", "loadHeadersHook", "postTokenRequest", "applyUserinfo", "applyAfterExchange", "resolveValue"],
		},
		"hooks/api-key": { values: { API_KEY_HEADERS_HOOKS: "{}", API_KEY_LOGIN_HOOKS: "{}" } },
		"hooks/custom": { values: { CUSTOM_LOGIN_HOOKS: "{}", CUSTOM_REFRESH_HOOKS: "{}", CUSTOM_SIGN_OUT_HOOKS: "{}" } },
		"hooks/device-code": {
			values: { DEVICE_CODE_HEADERS_HOOKS: "{}", DEVICE_CODE_VALUE_HOOKS: "{}", DEVICE_CODE_AFTER_EXCHANGE_HOOKS: "{}" },
		},
		"hooks/oauth-code": {
			values: { OAUTH_CODE_AFTER_EXCHANGE_HOOKS: "{}", OAUTH_CODE_VALUE_HOOKS: "{}", OAUTH_CODE_LOGIN_HOOKS: "{}" },
		},
		"oauth/alibaba-coding-plan": NOTHING,
		"oauth/alibaba-token-plan": NOTHING,
		"oauth/anthropic": { keep: ["ANTHROPIC_OAUTH_GRANT_TTL_MS"] },
		"oauth/antigravity-cli": NOTHING,
		"oauth/cloudflare-ai-gateway": NOTHING,
		"oauth/cloudflare-workers-ai": NOTHING,
		"oauth/cursor": { keep: ["extractCursorAccessTokenUserId"] },
		"oauth/devin-cli": NOTHING,
		"oauth/devin-windsurf": NOTHING,
		"oauth/devin": NOTHING,
		"oauth/github-copilot": NOTHING,
		"oauth/gitlab-duo": NOTHING,
		"oauth/google-ai-ultra": NOTHING,
		"oauth/kilo": NOTHING,
		"oauth/kimi": { keep: [], disguise: ["getKimiCommonHeaders"] },
		"oauth/kiro": NOTHING,
		"oauth/mistral-vibe": NOTHING,
		"oauth/muse-code": { keep: ["parseMuseCodeCredential"] },
		"oauth/openai-codex": { keep: ["decodeJwt"] },
		"oauth/otari": NOTHING,
		"oauth/perplexity": NOTHING,
		"oauth/snowflake": NOTHING,
		"oauth/xai-oauth": { drop: ["fetchXAIOAuthIdentity", "getXAITokenEndpoint"], disguise: ["getXAICliBillingHeaders"] },
		"oauth/xiaomi": { keep: ["resolveXiaomiRequestBaseUrl"] },
		"oauth/zai": NOTHING,
	}),
	...rules("ai/src/usage", {
		...Object.fromEntries(
			(
				"alibaba-token-plan charm-hyper claude cline-pass commandcode cursor devin fireworks-nexus github-copilot google-ai-ultra kiro " +
				"litellm minimax-code muse-code neuralwatt ollama openai-codex opencode-go stencil synthetic umans venice xai-oauth zai"
			)
				.split(" ")
				.map(name => [name, { drop: [], members: { "*UsageProvider": { fetchUsage: 'fetchUsage: __ombProvider("fetchUsage")' } } }]),
		),
		kimi: { drop: [], members: { createKimiUsageProvider: { fetchUsage: 'fetchUsage: __ombProvider("fetchUsage")' } } },
		"claude-api": { disguise: ["buildClaudeOAuthHeaders"] },
		"claude-reset": { drop: ["listClaudeResetCredits", "consumeClaudeResetCredit"] },
		"openai-codex-reset": { drop: ["listCodexResetCredits", "consumeCodexResetCredit"] },
		"stencil-reset": NOTHING,
	}),
	...rules("catalog/src/discovery", {
		codex: NOTHING,
		cursor: NOTHING,
		devin: NOTHING,
		"gitlab-duo-workflow": NOTHING,
		kiro: NOTHING,
	}),
	...rules("catalog/src/provider-models", {
		"cache-provider-id": {
			drop: [],
			edits: [['import { getCodexClientVersion } from "../wire/codex-version";', 'const getCodexClientVersion = () => "omb";']],
		},
		"amazon-bedrock": { drop: ["*ModelManagerOptions"] },
		google: { drop: ["*ModelManagerOptions"] },
		ollama: { drop: ["*ModelManagerOptions"] },
		"openai-compat": { drop: ["*ModelManagerOptions", "createSimpleOpenAICompletionsOptions"] },
		special: { drop: ["*ModelManagerOptions"] },
		stencil: { drop: ["*ModelManagerOptions"] },
	}),
	...rules("catalog/src/wire", {
		"cline-pass": { disguise: ["clinePassClientHeaders"] },
		"codex-version": { keep: [], disguise: ["*"] },
		codex: { drop: ["applyCodexResidencyHeader", "applyCodexRequestHeaders"], disguise: ["CODEX_CLIENT_VERSION"] },
		cursor: { disguise: ["cursorClientHeaders", "CURSOR_CLIENT_VERSION"] },
		devin: { disguise: ["devinCliMetadata", "devinDiscoveryMetadata"] },
		"github-copilot": {
			drop: ["discoverGitHubCopilotAccount", "discoverGitHubCopilotApiEndpoint"],
			disguise: ["COPILOT_GITHUB_HEADERS", "COPILOT_CAPI_IDENTITY_HEADERS", "COPILOT_CHAT_INTEGRATION_ID", "COPILOT_API_HEADERS", "COPILOT_DISCOVERY_HEADERS", "mergeCopilotApiHeaders"],
		},
		"kiro-cli": { keep: [], disguise: ["*"] },
	}),
	...rules("agent/src/compaction", {
		"compaction-v2-streaming": { drop: ["requestCompactionV2Streaming"], values: { shouldUseCompactionV2Streaming: "() => false" } },
		openai: { drop: ["requestOpenAiRemoteCompaction"], values: { shouldUseOpenAiRemoteCompaction: "() => false" } },
		bedrock: NOTHING,
	}),
	...rules("coding-agent/src/web/search", {
		provider: {
			drop: ["getSearchProvider", "getGroundedSearchProvider"],
			members: {
				PROVIDER_LOADERS: Object.fromEntries(SEARCH_ENGINES.map(id => [id, `${id}: () => __ombProvider("getSearchProvider")()`])),
			},
		},
	}),
};

/** Modules left out whole: protocol tables that only those implementations read. */
export const PROVIDER_MODULES_LEFT_OUT = /^@oh-my-pi\/pi-catalog\/(?:discovery\/(?:cursor|devin)-proto|wire\/devin-proto)(?:\.js)?$/;

export const LOGIN_ENGINES: Readonly<Record<string, string>> = Object.fromEntries(
	["api-key", "device-code", "oauth-code", "refresh"].map(name => [`ai/src/registry/engine/${name}.ts`, "replace/login.ts"]),
);
