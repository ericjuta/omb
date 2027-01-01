/**
 * Calls of its own for the error functions: every text in upstream's error tests with every status, and errors with random
 * causes. See PARITY.md.
 */
import "./offline_only";
import { test } from "bun:test";
import { readFileSync } from "node:fs";
import * as AIError from "../src/error";
import * as inspector from "../src/utils/http-inspector";
import * as retryAfter from "../src/utils/retry-after";
import { one, pick } from "./random";

/** The string literals of the test files named in `RECORD_TEXTS`. */
function harvest(): string[] {
	const texts = new Set<string>();
	for (const file of (process.env.RECORD_TEXTS ?? "").split(" ").filter(Boolean)) {
		const source = readFileSync(file, "utf8");
		for (const [literal] of source.matchAll(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\$]|\\.)*`/g)) {
			let text: unknown;
			try {
				text = new Function(`return ${literal}`)();
			} catch {
				continue;
			}
			if (typeof text !== "string" || text.length < 6 || text.length > 1500 || !text.isWellFormed()) continue;
			// Test names, paths and identifiers say nothing about errors.
			if (/^[@.\w/-]+$/.test(text) && !/[_\d]/.test(text)) continue;
			if (/sk-|gh[pos]_|eyJ/.test(text)) continue;
			texts.add(text);
		}
	}
	return [...texts];
}

const STATUSES = [undefined, 200, 400, 401, 402, 403, 404, 408, 413, 429, 500, 503] as const;
const APIS = [undefined, "anthropic-messages", "openai-responses", "openai-codex-responses", "openai-completions"] as const;
const PROVIDERS = [undefined, "anthropic", "openai-codex", "cursor", "github-copilot", "cline-pass", "ollama", "antigravity-cli"] as const;
const CODES = [
	undefined, undefined, undefined, "ECONNRESET", "ETIMEDOUT", "context_length_exceeded", "usage_limit_reached", "insufficient_quota",
	"overloaded_error", "rate_limit_error", "cyber_policy", "permission_error", "oauth_not_allowed_for_organization", "billing_error",
	"invalid_request_error", "FailedToOpenSocket", "CERT_HAS_EXPIRED",
] as const;
const HEADERS = [
	undefined, undefined, undefined, { "x-should-retry": "false" }, { "x-should-retry": "true" }, { "retry-after": "12" },
	{ "retry-after-ms": "1500", "x-ratelimit-reset": "1798070500" }, { "retry-after": "Thu, 24 Dec 2026 00:01:00 GMT" },
	{ "x-ratelimit-limit-requests": "0", "x-ratelimit-reset-ms": "250" }, { "x-ratelimit-reset": "30", "retry-after": "nonsense" },
];

function build(texts: string[], depth: number): unknown {
	const message = one(texts);
	const status = one(STATUSES);
	const code = one(CODES);
	const headers = one(HEADERS);
	const cause = depth < 3 && pick(3) === 0 ? build(texts, depth + 1) : undefined;
	const options = { code, cause, headers: headers && new Headers(headers) };
	switch (pick(12)) {
		case 0: return new AIError.ProviderResponseError(message, { provider: "p", kind: one(["incomplete-stream", "output", "schema-mismatch", "empty-body", "empty-output", "envelope", "content-blocked", "runtime"]), cause });
		case 1: return new AIError.OAuthError(message, { kind: one(["http", "token-refresh", "polling", "timeout", "validation"]), status, cause, definitive: one([undefined, true, false]) });
		case 2: return new AIError.AnthropicConnectionError(cause ?? new Error(message));
		case 3: return new AIError.StreamTimeoutError(message, { cause });
		case 4: return new AIError.AnthropicApiError(status ?? 500, message, new Headers(headers), { code, cause });
		case 5: return new AIError.CodexProviderStreamError(message, { retryable: pick(2) === 0, cause });
		case 6: return depth > 0 ? message : new AIError.AbortError(message, { cause });
		case 7: return Object.assign(new Error(message, { cause }), code ? { code } : {});
		case 8: return Object.assign(new TypeError("fetch failed", { cause: new AggregateError([Object.assign(new Error(message), code ? { code } : {})], "") }));
		default: return status === undefined ? new Error(message, { cause }) : new AIError.ProviderHttpError(message, status, options);
	}
}

test("errors", async () => {
	const texts = harvest();
	console.log(`${texts.length} texts`);
	for (const text of texts) {
		AIError.classify(new Error(text));
		AIError.classify(text);
		AIError.classifyGatewayError(new Error(text));
		AIError.networkFailureMessage(new Error(text), one([undefined, "https://api.example.com:8443/v1", "http://localhost/x"]));
		AIError.isProviderRetryableError(new Error(text));
		AIError.isDefinitiveOAuthFailure(text);
		AIError.createInBandProviderErrorFromText(text);
		AIError.isThinkingPrefixBindingError(text);
		const wantsLess = { errorMessage: text, errorRequiresCompaction: true, errorId: one([undefined, 0x1000, AIError.create(AIError.Flag.PayloadRejected)]), stopReason: one(["error", "stop"]) } as const;
		AIError.isContextOverflow(wantsLess, one([undefined, 1000]));
		AIError.isTextAmbiguousContextOverflow(wantsLess.errorId, wantsLess);
		AIError.classifyMessage({ ...wantsLess, api: one(APIS), provider: one(PROVIDERS) });
		for (const status of STATUSES) {
			AIError.classifyMessage({ errorMessage: text, errorStatus: status, api: one(APIS), provider: one(PROVIDERS), model: one([undefined, "gpt-5.5", "claude-opus-5-6"]) });
			AIError.isUsageLimitOutcome(status, text);
			if (status !== undefined) AIError.isAuthRetryableError(new AIError.ProviderHttpError(text, status));
		}
		AIError.isBillingCapUsageLimit(402, text);
		AIError.isBillingCapUsageLimit(429, text);
		AIError.createInBandProviderError({ error: { message: text, code: one(CODES), status: one(STATUSES) } });
		AIError.createInBandProviderError(one([{ message: text }, { error: text }, { status: one(STATUSES), message: text }, { type: one(CODES), message: text }, { response: { error: { message: text, type: one(CODES) } } }, { error: { error: { error: { message: text, code: 503 } } } }]));
		AIError.summarizeHtmlErrorBody(`<html><head><title>${text}</title><style>a</style></head><body>${text}&nbsp;&amp; <b>x</b></body>`, 502);
		AIError.summarizeHtmlErrorBody(`<!doctype html><script>${text}</script><p>${text}</p><svg>`, one(STATUSES), "text/html");
	}
	for (let i = 0; i < 6000; i++) {
		const error = build(texts, 0) as Error;
		AIError.classify(error, one(APIS));
		AIError.isProviderRetryableError(error);
		AIError.isAuthRetryableError(error);
		AIError.isDefinitiveOAuthFailure(error);
		AIError.classifyNetworkCause(error);
		const provider = one(PROVIDERS);
		const body = one([undefined, "", one(texts), JSON.stringify({ error: { message: one(texts), type: one(CODES), param: one(CODES) } }), JSON.stringify({ message: one(texts) }), JSON.stringify({ error: one(texts) })]);
		const status = one(STATUSES);
		const capturedErrorResponse = pick(3) === 0 && status !== undefined ? { status, bodyText: body } : undefined;
		await AIError.finalize(pick(8) === 0 ? new AIError.ProviderHttpError(one(["", " ", "429"]), status ?? 429) : error, {
			provider,
			api: one(APIS),
			model: "gpt-5.5",
			capturedErrorResponse,
			rawRequestDump: pick(2) === 0 ? { provider: "p", api: "a", model: "m" } : undefined,
		} as never);
		if (provider) AIError.isModelEntitlementDenial(error, provider, one(["gpt-5.5", "gpt-daybreak-blue-latest", "claude-opus-5-6"]));
	}
	for (const headers of HEADERS) {
		retryAfter.getRetryAfterMsFromHeaders(headers);
		retryAfter.getShouldRetryFromHeaders(headers);
		retryAfter.getZeroRateLimitHeader(headers);
	}
	inspector.stripRawHttpRequestDiagnostics("a\nraw-http-request=/x\nb\nraw-http-request-save-failed=no\nc");
}, 600_000);
