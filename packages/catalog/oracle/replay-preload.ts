/**
 * Records what upstream's own tests ask of model discovery: each call of a provider's
 * `fetchDynamicModels` and of the functions in `CALLS`, with the requests it made, the answers the
 * test gave and the models that came out. `replay_tests.blood` makes the same calls.
 *
 *     cd <oh-my-pi checkout>/packages/catalog
 *     <omb>/scripts/offline HOME=<scratch> REPLAY_OUT=<file> bun test --preload <omb>/packages/catalog/oracle/replay-preload.ts test
 *     bun <omb>/packages/catalog/oracle/replay.ts <file>
 *
 * With `CALLS_OUT=<file>` it also records what the tests ask of the functions in `PURE`, and how
 * `resolveProviderModels` puts lists together; `oracle/calls.ts` turns that into a fixture.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";
import * as path from "node:path";
import { plugin } from "bun";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

/**
 * Prices change on known dates, so the tests run on the day of `FIXED_NOW` in `common.ts`, whatever day it is.
 * The clock goes on from there, as tests measure with it.
 */
const realNow = Date.now.bind(Date);
const shift = 1_797_984_000_000 - realNow();
const RealDate = Date;
globalThis.Date = new Proxy(RealDate, {
	construct: (target, args, as) => Reflect.construct(target, args.length ? args : [RealDate.now()], as),
	apply: () => new RealDate(RealDate.now()).toString(),
});
RealDate.now = () => realNow() + shift;

/** The functions that tests also call by themselves. */
const CALLS = /export (async )?function (fetchCodexModels|fetchCursorUsableModels|fetchDevinModels|fetchGeminiModels|discoverGitLabDuoWorkflowNamespace|discoverGitLabDuoWorkflowRuntimeNamespace|fetchGitLabDuoWorkflowModels|listKiroProfiles|resolveKiroApiKeyRegion|fetchKiroModels|fetchOpenAICompatibleModels|fetchPiNativeModels|fetchSubqModels|fetchTypeSafeModels|fetchOpenRouterChatModels|fetchLmStudioNativeModelMetadata|fetchLiteLLMRichModels|discoverGitHubCopilotAccount)(<[^(]*>)?\(/g;

interface Exchange { http2?: boolean; url: string; method: string; headers: Record<string, string>; body: string; status?: number; answer?: Record<string, string>; text?: string; base64?: string; error?: string }
interface Recording { call: string; provider?: string; config: Record<string, unknown>; env: Record<string, string>; now: number; exchanges: Exchange[]; catalogue?: unknown; accounts?: unknown; references?: Record<string, unknown>; mocked?: boolean; files?: Record<string, string>; result?: unknown; error?: string }

const active = new AsyncLocalStorage<Recording>();
const CATALOGUE = /^https:\/\/catalog\.|models\.dev/;
const VARIABLES = ["LITELLM_BASE_URL", "MODAL_BASE_URL", "OTARI_BASE_URL", "BIFROST_BASE_URL", "AIAND_BASE_URL", "MOONSHOT_BASE_URL", "SAKANA_BASE_URL", "FUGU_BASE_URL", "LM_STUDIO_BASE_URL", "TYPESAFE_BASE_URL",
	"COREWEAVE_PROJECT", "WANDB_INFERENCE_PROJECT", "WANDB_PROJECT", "WANDB_ENTITY", "KIRO_API_REGION", "GITLAB_DUO_NAMESPACE_ID", "GITLAB_DUO_PROJECT_ID", "GITLAB_DUO_PROJECT_PATH", "STENCIL_BASE_URL", "STENCIL_CLOUD_URL", "STENCIL_SEARCH_URL", "STENCIL_SPOTLIGHT_URL", "ANTHROPIC_CUSTOM_HEADERS", "CLAUDE_CODE_USE_FOUNDRY", "FOUNDRY_BASE_URL"];

/** Set while a wrapped fetch runs, so that a test's fetch that calls the global one counts once. */
const answering = new AsyncLocalStorage<boolean>();

// --- Functions without requests ---

const PURE: Record<string, string[]> = {
	"build.ts": ["buildModel", "buildDiscoveredModel"],
	"compat/resolve.ts": ["resolveModelPolicy", "hasModelScopedEffortLadder"],
	"compat/providers.ts": ["providerEntry", "seedModels"],
	"model-thinking.ts": ["getSupportedEfforts", "getSupportedStandardEfforts", "clampThinkingLevelForModel", "defaultSupportedEffort", "minimumSupportedEffort", "requireSupportedEffort", "mapEffortToAnthropicAdaptiveEffort", "mapEffortToGoogleThinkingLevel", "withoutUnverifiedThinking", "resolveWireModelId", "resolveServedEffortForModel", "resolveEffortCeilingForModel"],
	"models.ts": ["getBundledModel", "calculateCost", "calculateUncachedInputCost", "calculateUsageCost", "getEffectiveTokenCost", "getTimeBasedPricingPeriod", "getNextTimeBasedPricingTransition", "getModelPricingStatus"],
	"pricing.ts": ["isTimeBasedCost", "materializeTimeBasedCost", "dueEffectiveRate"],
	"compat/reasoning-carry.ts": ["carriesReasoning", "portableReasoningIdentity"],
	"identity/reference.ts": ["resolveModelReference", "inheritReferenceThinking", "inheritReferenceInput"],
	"identity/id.ts": ["getBracketStrippedModelIdCandidates", "getLongestModelLikeIdSegment", "getModelLikeIdSegments", "stripBracketedModelIdAffixes"],
	"compat/collapse.ts": ["resolveVariantSelector", "resolveBareVariantSelector", "isCollapsedVariantSpec", "collapseVariants", "collapseBuiltVariants", "getVariantAliasSources"],
	"compat/taxonomy.ts": ["billingVariantPlain", "classifyModel", "collapseVariantId", "frontierMarkerPlain", "routingVariantPlain", "stripThinkingVariantSuffix"],
	"provider-models/cache-provider-id.ts": ["resolveModelCacheProviderId", "isCredentialScopedModelCacheProvider"],
	"compat/context-window.ts": ["resolveMaxContextWindow"],
	"compat/anthropic.ts": ["isOfficialAnthropicApiUrl"],
	"compat/prompt-cache-persistent.ts": ["isPromptCachePersistent"],
	"compat/native-tool-calls.ts": ["hasKnownNativeToolCalls"],
	"compat/prompt-cache-refresh.ts": ["promptCacheRefresh"],
	"compat/request-size.ts": ["resolveImageCountBudget", "resolveInlineImageByteBudget", "resolveInlineMediaByteBudget", "resolveRequestBodyByteLimit", "resolveDecodedAudioBudget"],
	"compat/image-tokenization.ts": ["deliveredImageSize", "imageTokens"],
	"compat/delegation.ts": ["resolveDelegationBias"],
	"compat/output-limits.ts": ["supportsOutputTokenLimit"],
	"compat/side-turn-cache.ts": ["canCacheMidTurnSideTurn", "canCacheTurnEndSideTurn", "resolveSideTurnCache"],
	"compat/responses-websocket.ts": ["resolveResponsesWebSocketPreference"],
	"compat/behavior.ts": ["isBareIdReferenceProvider"],
	"compat/endpoint-detection.ts": ["concludeEndpointProbe", "detectEndpointType", "endpointProbePlan", "endpointRootUrl"],
	"wire/github-copilot.ts": ["getGitHubCopilotBaseUrl", "normalizeGitHubCopilotApiEndpoint", "normalizeGitHubCopilotEnterpriseDomain", "parseGitHubCopilotApiKey"],
	"wire/codex.ts": ["getCodexAccountId", "getCodexResidency"],
	"wire/singularityapi.ts": ["normalizeSingularityApiBaseUrl"],
	"wire/charm-hyper.ts": ["normalizeCharmHyperBaseUrl"],
	"wire/stencil-cloud.ts": ["stencilCloudTunnelUrl", "stencilCloudUrl"],
	"wire/alibaba-token-plan.ts": ["serializeAlibabaTokenPlanCredential"],
	"thinking-capability.ts": ["applyThinkingCapability"],
	"model-tokenizer.ts": ["resolveModelTokenizer"],
	"fireworks-model-id.ts": ["isFireworksFastModelId", "toFireworksBaseModelId"],
	"cline-pass-model-id.ts": ["toClinePassPublicModelId", "toClinePassWireModelId"],
	"provider-models/openai-compat.ts": ["resolveLiteLLMApi", "buildXaiOAuthStaticSeed", "buildFireworksFastSeed", "mapModelsDevToModels"],
	"provider-models/models-dev-policies.ts": ["filterModelsDevCatalogRows"],
	"discovery/gitlab-duo-workflow.ts": ["buildGitLabDuoWorkflowFallbackModel", "buildGitLabDuoWorkflowModelSpec"],
	"discovery/pi-native.ts": ["toPiNativeModelSpec"],
};

/** Bundled rows are written as their provider and id. */
const bundled = new WeakMap<object, [string, string]>();
const rules = new Map<string, unknown>();
const testFile = () => new Error().stack?.match(/\/test\/([\w-]+)\.test\.ts/)?.[1];
/** Whether the third frame, the caller of the wrapper, is a test. */
const fromTest = () => /\/test\//.test(new Error().stack?.split("\n").slice(1, 6).join("\n") ?? "");
const folded = (value: any) => JSON.parse(JSON.stringify(value ?? null, function (this: any, _key, v) {
	const known = v && typeof v === "object" ? bundled.get(v) : undefined;
	if (known) return { $bundled: known };
	return v instanceof Map ? Object.fromEntries(v) : v instanceof Set ? [...v] : typeof v === "function" ? "function" : typeof v === "number" && !Number.isFinite(v) ? `number:${v}` : v;
}));
let depth = 0;

function pure(name: string, args: any[], run: (...args: any[]) => any): any {
	if (depth || !process.env.CALLS_OUT || active.getStore() || managing.getStore() || !fromTest()) return run(...args);
	const line: any = { call: name, test: testFile(), args: folded(args), now: Date.now(), rules: Object.fromEntries(rules), env: environment() };
	depth++;
	try {
		const result = run(...args);
		if (name === "getBundledModel" && result) bundled.set(result, [args[0], args[1]]);
		line.result = result === undefined ? null : JSON.parse(JSON.stringify(result, (_key, v) => (v instanceof Map ? Object.fromEntries(v) : v)));
		return result;
	} catch (error) {
		line.error = (error as Error).message;
		throw error;
	} finally {
		depth--;
		appendFileSync(process.env.CALLS_OUT, `${JSON.stringify(line)}\n`);
	}
}

interface Managing { cache?: any; seen?: boolean; fingerprint?: string; live?: any; published?: any; kept?: any }
const managing = new AsyncLocalStorage<Managing>();

async function resolution(args: any[], run: (...args: any[]) => Promise<any>): Promise<any> {
	const [options, strategy = "online-if-uncached"] = args;
	if (managing.getStore() || !process.env.CALLS_OUT) return run(...args);
	const state: Managing = {};
	const told = (error: unknown) => ({ error: (error as Error)?.message ?? String(error) });
	const { fetchDynamicModels: live, modelsDev } = options;
	const given = {
		...options,
		...(live && { fetchDynamicModels: async (...rest: any[]) => {
			try {
				const models = await live(...rest);
				state.live = { models: folded(models) };
				return models;
			} catch (error) {
				state.live = told(error);
				throw error;
			}
		} }),
		...(modelsDev && { modelsDev: { ...modelsDev, fetch: async (...rest: any[]) => {
			try {
				return await modelsDev.fetch(...rest);
			} catch (error) {
				state.published = told(error);
				throw error;
			}
		}, map: (...rest: any[]) => {
			const models = modelsDev.map(...rest);
			state.published = { models: folded(models) };
			return models;
		} } }),
	};
	const line: any = { call: "resolveProviderModels", test: testFile(), args: [folded({ ...options, cacheDbPath: undefined }), strategy], now: (options.now ?? Date.now)(), rules: Object.fromEntries(rules), env: environment(), mocked: await isMocked() };
	try {
		const result = await managing.run(state, () => run(given, ...args.slice(1)));
		line.result = JSON.parse(JSON.stringify(result));
		return result;
	} catch (error) {
		line.error = (error as Error).message;
		throw error;
	} finally {
		const drop = options.dropCachedModelIdsOnStaticMismatch;
		if (state.cache) line.cache = { ...folded(state.cache), staticFingerprint: state.cache.staticFingerprint === `${state.fingerprint}${drop?.length ? `:drop:${Bun.hash(drop.join("\0")).toString(36)}` : ""}` };
		Object.assign(line, { live: state.live, published: state.published, kept: state.kept });
		appendFileSync(process.env.CALLS_OUT!, `${JSON.stringify(line)}\n`);
	}
}

const isMocked = async () => {
	const module = (name: string) => import(`${process.cwd()}/src/${name}.ts`);
	const [models, references, resolve] = await Promise.all([module("models"), module("provider-models/bundled-references"), module("compat/resolve")]);
	// Some tests put another function in the place of the bundle or the rules.
	return Boolean(models.getBundledModels.mock || models.getBundledModel.mock || references.createBundledReferenceMap.mock || resolve.resolveCatalogAxes.mock);
};

const text = (bytes: Uint8Array) => {
	try {
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch {
		return undefined;
	}
};

function recordingFetch(real: typeof fetch): typeof fetch {
	const run = async (input: any, init?: any) => {
		const recording = active.getStore();
		const request = input instanceof Request ? input : undefined;
		const url = String(request?.url ?? input);
		if (!recording || answering.getStore() || CATALOGUE.test(url)) return real(input, init);
		const body = init?.body ?? "";
		const exchange: Exchange = {
			url, method: init?.method ?? request?.method ?? "GET", headers: Object.fromEntries(new Headers(init?.headers ?? request?.headers)),
			body: typeof body === "string" ? body : `base64:${Buffer.from(await new Response(body).arrayBuffer()).toString("base64")}`,
		};
		recording.exchanges.push(exchange);
		try {
			const response = await answering.run(true, () => real(input, init));
			const bytes = new Uint8Array(await response.clone().arrayBuffer());
			exchange.status = response.status;
			exchange.answer = Object.fromEntries(response.headers);
			const plain = text(bytes);
			if (plain === undefined) exchange.base64 = Buffer.from(bytes).toString("base64");
			else exchange.text = plain;
			return response;
		} catch (error) {
			exchange.error = (error as Error).name;
			throw error;
		}
	};
	return Object.assign(run, { preconnect: () => {} }) as typeof fetch;
}

const plain = (value: any): any => {
	if (value instanceof Map) return Object.fromEntries([...value].map(([k, v]) => [k, plain(v)]));
	return value === undefined ? undefined : JSON.parse(JSON.stringify(value, (_key, v) => (v instanceof Set ? [...v] : typeof v === "function" ? "function" : v)));
};

const environment = () => Object.fromEntries(VARIABLES.filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]!]));

async function record(call: string, provider: string | undefined, config: any, run: () => Promise<unknown>, env = environment()): Promise<unknown> {
	if (active.getStore() || !process.env.REPLAY_OUT) return run();
	const recording: Recording & { test?: string } = { test: testFile(), call, provider, config: plain(config ?? {}), env: { ...env, ...environment() }, now: Date.now(), exchanges: [] };
	if (await isMocked()) recording.mocked = true;
	const cwd = (Array.isArray(config) ? config[0] : config)?.cwd;
	if (typeof cwd === "string") recording.files = gitFiles(cwd);
	const save = () => appendFileSync(process.env.REPLAY_OUT!, `${JSON.stringify(recording)}\n`);
	const outer = globalThis.fetch;
	const wrapped = recordingFetch(outer);
	globalThis.fetch = wrapped;
	try {
		const result = await active.run(recording, run);
		recording.result = plain(result) ?? null;
		save();
		return result;
	} catch (error) {
		recording.error = (error as Error)?.message ?? String(error);
		save();
		throw error;
	} finally {
		if (globalThis.fetch === wrapped) globalThis.fetch = outer;
	}
}

/** What names the remote of a checkout, which the tests make in a temporary directory. */
function gitFiles(cwd: string): Record<string, string> {
	const files: Record<string, string> = {};
	const add = (file: string) => { if (existsSync(file) && statSync(file).isFile()) files[file] = readFileSync(file, "utf8"); };
	const git = path.join(cwd, ".git");
	add(git);
	add(path.join(git, "config"));
	const pointer = files[git]?.match(/^gitdir:\s*(.+)$/m)?.[1];
	if (pointer) {
		const dir = path.resolve(cwd, pointer.trim());
		add(path.join(dir, "commondir"));
		add(path.join(dir, "config"));
		add(path.join(path.resolve(dir, files[path.join(dir, "commondir")]?.trim() ?? "."), "config"));
	}
	return files;
}

const fetches = new WeakMap<object, typeof fetch>();
/** One wrapper per fetch, because upstream keeps a catalogue session per fetch. */
const wrapFetch = (real: any) => {
	if (typeof real !== "function") return real;
	let known = fetches.get(real);
	if (!known) fetches.set(real, (known = recordingFetch(real)));
	return known;
};

const wrapFetches = (options: any): any => {
	const out = { ...options };
	if (out.referenceResolver) {
		out.referenceResolver = (id: string) => {
			const found = options.referenceResolver(id);
			const recording = active.getStore();
			if (recording && found) (recording.references ??= {})[id] = plain(found);
			return found;
		};
	}
	for (const name of ["fetch", "fetchFn", "catalogFetch"]) if (name in out) out[name] = wrapFetch(out[name]);
	return out;
};

(globalThis as any).__replay = {
	pure,
	resolution,
	rule: (provider: string, directives: unknown) => {
		if (directives === undefined) rules.delete(provider);
		else rules.set(provider, directives);
	},
	cache: (entry: any) => {
		const state = managing.getStore();
		if (state && !state.seen) Object.assign(state, { seen: true, cache: entry });
		return entry;
	},
	fingerprint: (value: string) => {
		const state = managing.getStore();
		if (state) state.fingerprint = value;
		return value;
	},
	kept: (args: any[]) => {
		const state = managing.getStore();
		if (state) state.kept = { updatedAt: args[1], ids: args[2].map((m: any) => m.id), authoritative: args[3] };
	},
	call: (name: string, args: any[], run: (...args: any[]) => Promise<unknown>) => {
		const given = args.map(arg => (arg && typeof arg === "object" && !(arg instanceof AbortSignal) ? wrapFetches(arg) : typeof arg === "function" ? wrapFetch(arg) : arg));
		return record(name, undefined, args, () => run(...given));
	},
	options: (args: any[], make: (...args: any[]) => any) => {
		// Some take the name of the provider first.
		const at = typeof args[0] === "string" ? 1 : 0;
		const config = args[at];
		const given = config && typeof config === "object" ? wrapFetches(config) : config;
		if (given?.resolveAccounts) {
			given.resolveAccounts = async () => {
				const accounts = await config.resolveAccounts();
				const recording = active.getStore();
				if (recording) recording.accounts = plain(accounts);
				return accounts;
			};
		}
		const options = make(...args.slice(0, at), given, ...args.slice(at + 1));
		const { fetchDynamicModels: live, modelsDev } = options;
		const env = environment();
		return {
			...options,
			...(live && { fetchDynamicModels: (signal?: AbortSignal) => record("discover", options.providerId, config, () => live(signal), env) }),
			...(modelsDev && { modelsDev: { ...modelsDev, map: (payload: unknown, id: string) => {
				const models = modelsDev.map(payload, id);
				if (!active.getStore() && process.env.REPLAY_OUT) appendFileSync(process.env.REPLAY_OUT, `${JSON.stringify({ call: "published", provider: id, config: plain(config ?? {}), env: {}, now: Date.now(), exchanges: [], catalogue: payload, result: plain(models) })}\n`);
				return models;
			} } }),
		};
	},
	http2: (url: string, body: Uint8Array, headers: Record<string, string>, status: number | undefined, answer: Uint8Array) => {
		const text64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
		active.getStore()?.exchanges.push({ http2: true, url, method: "POST", headers, body: `base64:${text64(body)}`, ...(status === undefined ? { error: "Error" } : { status, answer: {}, base64: text64(answer) }) });
	},
	catalogue: async (run: () => Promise<unknown>) => {
		const payload = await run();
		const recording = active.getStore();
		if (recording) recording.catalogue = payload;
		return payload;
	},
};

plugin({
	name: "replay",
	setup(build) {
		build.onLoad({ filter: /packages\/catalog\/src\/([\w-]+\/)?[\w-]+\.ts$/ }, async ({ path }) => {
			let source = await Bun.file(path).text();
			const extra: string[] = [];
			source = source.replace(/export function (\w+ModelManagerOptions)\(/g, (_, name) => {
				extra.push(`export function ${name}(...args: any[]): any { return (globalThis as any).__replay.options(args, __${name} as any); }`);
				return `function __${name}(`;
			});
			source = source.replace(CALLS, (_, asynchronous, name, generic) => {
				extra.push(`export function ${name}(...args: any[]): any { return (globalThis as any).__replay.call("${name}", args, __${name} as any); }`);
				return `${asynchronous ?? ""}function __${name}${generic ?? ""}(`;
			});
			const file = path.replace(/^.*\/catalog\/src\//, "");
			const wrap = (name: string, call: (inner: string) => string, exported = true) => {
				const from = new RegExp(`(${exported ? "export " : ""})((?:async )?)function ${name}\\b(?=[<(])`, "g");
				if (!from.test(source)) throw new Error(`no ${name} in ${file}`);
				source = source.replace(from, (_, _exported, asynchronous) => `${asynchronous}function __${name}`);
				extra.push(`${exported ? "export " : ""}function ${name}(...args: any[]): any { return ${call(`(__${name} as any)`)}; }`);
			};
			for (const name of PURE[file] ?? []) wrap(name, inner => `(globalThis as any).__replay.pure("${name}", args, ${inner})`);
			if (file === "model-manager.ts") {
				wrap("resolveProviderModels", inner => `(globalThis as any).__replay.resolution(args, ${inner})`);
				wrap("fingerprintStaticModels", inner => `(globalThis as any).__replay.fingerprint(${inner}(...args))`);
				wrap("staticFingerprintForHash", inner => `(globalThis as any).__replay.fingerprint(${inner}(...args))`, false);
			}
			if (file === "model-cache.ts") {
				wrap("readCacheForHeaderRestore", inner => `(globalThis as any).__replay.cache(${inner}(...args))`);
				wrap("writeModelCacheAsync", inner => `((globalThis as any).__replay.kept(args), ${inner}(...args))`);
			}
			if (file === "compat/cascade.ts") wrap("setRuntimeProviderRule", inner => `((globalThis as any).__replay.rule(args[0], args[1]), ${inner}(...args))`);
			source = source.replace("function fetchRevalidatedWellKnownModels(", () => {
				extra.push("function fetchRevalidatedWellKnownModels(...args: any[]): any { return (globalThis as any).__replay.catalogue(() => (__catalogue as any)(...args)); }");
				return "function __catalogue(";
			});
			source = source.replace("export function fetchWellKnownModels(", () => {
				extra.push("export function fetchWellKnownModels(...args: any[]): any { return (globalThis as any).__replay.catalogue(() => (__wellKnown as any)(...args)); }");
				return "function __wellKnown(";
			});
			// Cursor's second transport, which no replaced `fetch` sees.
			if (path.endsWith("/discovery/cursor.ts")) {
				source = source.replace("async function fetchViaHttp2(", () => {
					extra.push(`async function fetchViaHttp2(baseUrl: string, path: string, body: Uint8Array, options: any, timeoutMs: number): Promise<any> {
						const result = await __viaHttp2(baseUrl, path, body, options, timeoutMs);
						(globalThis as any).__replay.http2(String(new URL(path, baseUrl)), body, { ...cursorClientHeaders(options.apiKey, { clientVersion: options.clientVersion }), "connect-protocol-version": "1", "x-request-id": "00000000-0000-0000-0000-000000000000" }, result === null ? undefined : result === CURSOR_RPC_UNIMPLEMENTED ? 404 : 200, result instanceof Uint8Array ? result : new Uint8Array());
						return result;
					}`);
					return "async function __viaHttp2(";
				});
			}
			return { contents: `${source}\n${extra.join("\n")}\n`, loader: "ts" };
		});
	},
});
