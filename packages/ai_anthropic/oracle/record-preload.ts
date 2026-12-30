/**
 * Records every provider call that upstream's own tests make: the model, context and options, each
 * request with the answer the test gave, and the events and message that came out.
 * `calls_tests.blood` makes the same calls.
 *
 *     cd <oh-my-pi checkout>/packages/ai
 *     <omb>/scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s XDG_CACHE_HOME=<scratch>/h SCRATCH=<scratch> PI_REQUEST_COMPRESSION=0 RECORD=<file> bun test --preload <omb>/packages/ai_anthropic/oracle/record-preload.ts test/anthropic-*.test.ts test/github-copilot-*.test.ts
 *     bun <omb>/packages/ai_anthropic/oracle/calls.ts <file> > <omb>/packages/ai_anthropic/fixtures/calls.txt
 *
 * `test/bedrock-server-compaction.test.ts` gives `fixtures/over.txt` in the same way.
 *
 * No request leaves the machine: a call whose test gives no `fetch` or `client` is not recorded.
 */
import { appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { plugin } from "bun";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

// Bun keeps the home directory from its start, so it has to be right in the environment of the command.
if (!process.env.SCRATCH || homedir() !== process.env.SCRATCH) {
	console.error("Refusing to run: HOME and SCRATCH must both be the scratch directory.");
	process.exit(2);
}

const VARIABLES = [
	"ANTHROPIC_API_KEY", "ANTHROPIC_OAUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_CUSTOM_HEADERS", "ANTHROPIC_FOUNDRY_API_KEY", "CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS",
	"CLAUDE_CODE_USE_FOUNDRY", "COPILOT_INTEGRATION_ID", "FOUNDRY_BASE_URL", "PI_ANTHROPIC_API_VERSION", "PI_ANTHROPIC_MESSAGE_THREADS", "PI_CACHE_RETENTION", "PI_NO_STRICT", "PI_STREAM_FIRST_EVENT_TIMEOUT_MS",
	"PI_STREAM_IDLE_TIMEOUT_MS", "UMANS_WEBSEARCH_PROVIDER",
];

const plain = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value, (_key, v) => (v instanceof Set ? [...v] : typeof v === "function" ? undefined : v))));
const out = (line: unknown) => { if (process.env.RECORD) appendFileSync(process.env.RECORD, `${JSON.stringify(line)}\n`); };
const testFile = () => new Error().stack?.match(/\/test\/([\w-]+)\.test\.ts/)?.[1] ?? "";
const sessions = new WeakMap<object, number>();
let sessionCount = 0;
let lines = 0;

/** Whether a session has learned anything; a test may have closed it since its last call. */
const knows = (map: Map<string, any>) => [...map.values()].some(state => Object.values(state).some((v: any) => v === true || (v instanceof Set || v instanceof Map ? v.size > 0 : false)));

interface Exchange { url?: string; headers?: Record<string, string>; body: unknown; status?: number; answer?: Record<string, string>; text?: string; ended?: boolean; broke?: { name: string; message: string; code?: string }; error?: { name: string; message: string; code?: string } }

const failure = (error: any) => ({ name: String(error?.name ?? "Error"), message: String(error?.message ?? error), code: typeof error?.code === "string" ? error.code : undefined });

/** The headers as given. A `Headers` object has lost their case, which the request before still had. */
function named(headers: any, before: Exchange[]): Record<string, string> {
	if (!(headers instanceof Headers)) return { ...headers };
	const names = new Map(before.flatMap(x => Object.keys(x.headers ?? {})).map(name => [name.toLowerCase(), name]));
	return Object.fromEntries([...headers].map(([name, value]) => [names.get(name) ?? name, value]));
}

function recordingFetch(real: typeof fetch, exchanges: Exchange[]): typeof fetch {
	return (async (input: any, init: any) => {
		const exchange: Exchange = { url: String(input), headers: named(init?.headers, exchanges), body: typeof init?.body === "string" ? JSON.parse(init.body) : null };
		exchanges.push(exchange);
		try {
			const response = await real(input, init);
			exchange.status = response.status;
			exchange.answer = Object.fromEntries(response.headers);
			exchange.text = "";
			if (!response.body) return response;
			const decoder = new TextDecoder();
			const reader = response.body.getReader();
			const watched = new ReadableStream<Uint8Array>({
				async pull(controller) {
					try {
						const { done, value } = await reader.read();
						if (done) {
							exchange.ended = true;
							controller.close();
							return;
						}
						exchange.text += typeof value === "string" ? value : decoder.decode(value, { stream: true });
						controller.enqueue(value);
					} catch (error) {
						exchange.broke = failure(error);
						controller.error(error);
					}
				},
				cancel: reason => reader.cancel(reason),
			});
			return new Response(watched, { status: response.status, headers: response.headers });
		} catch (error) {
			exchange.error = failure(error);
			throw error;
		}
	}) as typeof fetch;
}

/** An SDK-style client, whose requests are recorded without the headers it would add. */
function recordingClient(client: any, exchanges: Exchange[]): any {
	const wrap = (messages: any) => messages && new Proxy(messages, {
		get: (target, key) => key !== "create" ? target[key] : (body: any, options: any) => {
			const exchange: Exchange = { body: plain(body), headers: plain(options?.headers) };
			exchanges.push(exchange);
			const request = target.create(body, options);
			const watch = async (run: () => Promise<any>) => {
				try {
					return await run();
				} catch (error) {
					exchange.status = (error as any)?.status;
					exchange.error = failure(error);
					throw error;
				}
			};
			if (typeof request?.asResponse === "function") {
				return { asResponse: () => watch(async () => {
					const response: Response = await request.asResponse();
					exchange.status = response.status;
					exchange.answer = Object.fromEntries(response.headers);
					exchange.text = "";
					if (!response.body) return response;
					const decoder = new TextDecoder();
					const reader = response.body.getReader();
					const watched = new ReadableStream<Uint8Array>({
						async pull(controller) {
							try {
								const { done, value } = await reader.read();
								if (done) {
									exchange.ended = true;
									controller.close();
									return;
								}
								exchange.text += decoder.decode(value, { stream: true });
								controller.enqueue(value);
							} catch (error) {
								exchange.broke = failure(error);
								controller.error(error);
							}
						},
						cancel: reason => reader.cancel(reason),
					});
					return new Response(watched, { status: response.status, headers: response.headers });
				}) };
			}
			return { withResponse: () => watch(async () => {
				const got = await request.withResponse();
				exchange.status = got.response?.status ?? 200;
				exchange.answer = { ...Object.fromEntries(got.response?.headers ?? []), ...(got.request_id ? { "request-id": got.request_id } : {}) };
				exchange.text = "";
				const events = async function* () {
					try {
						for await (const event of got.data) {
							exchange.text += `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
							yield event;
						}
						exchange.ended = true;
					} catch (error) {
						exchange.broke = failure(error);
						throw error;
					}
				};
				return { ...got, data: events() };
			}) };
		},
	});
	return new Proxy(client, { get: (target, key) => key === "messages" ? wrap(target.messages) : key === "beta" ? (target.beta && { messages: wrap(target.beta.messages) }) : target[key] });
}

/** A call by way of another service: what it was asked to prepare, the events it gave, and the outcome. */
function streamOver(run: (...args: any[]) => any, model: any, context: any, options: any, transport: any): any {
	const { fetch: _f, client: _c, signal, providerSessionState: _s, onPayload: _p, onResponse: _r, onSseEvent: _e, ...rest } = options ?? {};
	const line: any = { over: true, test: testFile(), model: plain(transport.sourceModel), context: plain(context), off: plain(transport.forceThinkingOffFields), options: plain(rest), now: Date.now(), fed: [], events: [] };
	const stream = run(model, context, options, {
		...transport,
		prepareOptions: (given: any) => {
			const prepared = transport.prepareOptions(given);
			const { fetch: _f, client: _c, signal: _g, providerSessionState: _s, onPayload: _p, onResponse: _r, onSseEvent: _e, ...kept } = prepared;
			line.options = plain(kept);
			return prepared;
		},
		prepareRequest: async (params: any, betas: any) => {
			line.params = plain(params);
			line.betas = plain(betas);
			const ready = await transport.prepareRequest(params, betas);
			line.payload = plain(ready.payload);
			return ready;
		},
		createClient: (payload: any) => {
			const client = transport.createClient(payload);
			return { messages: { create: (params: any, given: any) => ({ withResponse: async () => {
				const fail = (error: any) => { line.failure = { ...failure(error), status: error?.status }; throw error; };
				const got = await client.messages.create(params, given).withResponse().catch(fail);
				line.sent = true;
				line.requestId = got.request_id ?? undefined;
				const events = async function* () {
					try {
						for await (const event of got.data) { line.fed.push(plain(event)); yield event; }
					} catch (error) { fail(error); }
				};
				return { ...got, data: events() };
			} }) } };
		},
	});
	const push = stream.push.bind(stream);
	stream.push = (event: any) => {
		const { partial: _p, message, error, ...kept } = event;
		line.events.push(plain(kept));
		if (message || error) {
			line.message = plain(message ?? error);
			line.aborted = signal?.aborted || undefined;
			out(line);
		}
		return push(event);
	};
	return stream;
}

function stream(run: (...args: any[]) => any, model: any, context: any, options: any, transport: any, perCall: (message: any) => boolean): any {
	if (transport && process.env.RECORD) return streamOver(run, model, context, options, transport);
	const given = options?.fetch;
	const globalMock = (globalThis.fetch as any).mock !== undefined || globalThis.fetch !== nativeFetch;
	if (transport || !process.env.RECORD || (!given && !options?.client && !globalMock)) return run(model, context, options, transport);
	const exchanges: Exchange[] = [];
	const map = options?.providerSessionState;
	if (map && !sessions.has(map)) sessions.set(map, ++sessionCount);
	const { fetch: _f, client, signal, providerSessionState: _s, onPayload, onResponse, onSseEvent: _e, onProviderLatch, onProviderRetry, providerRetryWait: _w, anthropicSlowMode, ...rest } = options ?? {};
	const line: any = {
		n: ++lines, test: testFile(), model: plain(model), context: plain(context), options: plain(rest), perCall: context.messages.flatMap((m: any, i: number) => (perCall(m) ? [i] : [])),
		session: map ? sessions.get(map) : undefined, env: Object.fromEntries(VARIABLES.filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]])),
		now: Date.now(), injected: client !== undefined || undefined, signalled: signal?.aborted || undefined, slow: anthropicSlowMode ? true : undefined, fresh: map && !knows(map) ? true : undefined,
		payloads: [], latches: [], retries: [], exchanges, events: [],
	};
	const events = new Map<unknown, any>();
	const watched = {
		...options,
		...(client ? { client: recordingClient(client, exchanges) } : { fetch: recordingFetch(given ?? ((i: any, n: any) => globalThis.fetch(i, n)), exchanges) }),
		onPayload: async (payload: any, m: any) => {
			const before = JSON.stringify(payload);
			let replaced: any;
			try {
				replaced = await onPayload?.(payload, m);
			} catch (error) {
				line.hooked = true;
				throw error;
			}
			const now = JSON.stringify(replaced ?? payload);
			line.payloads.push(now === before ? null : JSON.parse(now));
			return replaced;
		},
		onResponse: async (response: any, m: any, s: any) => {
			try {
				return await onResponse?.(response, m, s);
			} catch (error) {
				line.hooked = true;
				throw error;
			}
		},
		onProviderLatch: (latch: any) => { line.latches.push(latch.name); onProviderLatch?.(latch); },
		onProviderRetry: (retry: any, m: any) => { line.retries.push(plain({ ...retry, at: undefined, delayMs: undefined })); onProviderRetry?.(retry, m); },
	};
	const stream = run(model, context, watched, transport);
	const push = stream.push.bind(stream);
	stream.push = (event: any) => {
		const { partial: _p, message, error, ...kept } = event;
		line.events.push(plain(kept));
		if (message || error) {
			line.message = plain(message ?? error);
			line.aborted = signal?.aborted || undefined;
			out(line);
		}
		return push(event);
	};
	return stream;
}

const nativeFetch = globalThis.fetch;
let depth = 0;
function pure(name: string, run: (...args: any[]) => any, args: any[]): any {
	if (depth || !process.env.PURE || !/\/test\//.test(new Error().stack?.split("\n").slice(1, 5).join("\n") ?? "")) return run(...args);
	depth++;
	const line: any = { call: name, test: testFile(), args: plain(args), env: Object.fromEntries(VARIABLES.filter(v => process.env[v] !== undefined).map(v => [v, process.env[v]])) };
	try {
		const result = run(...args);
		line.result = result === undefined ? null : plain(result);
		return result;
	} catch (error) {
		line.error = String((error as any)?.message ?? error);
		throw error;
	} finally {
		depth--;
		appendFileSync(process.env.PURE!, `${JSON.stringify(line)}\n`);
	}
}

(globalThis as any).__recorded = { stream, pure };

const PURE: Record<string, string[]> = {
	"anthropic.ts": ["convertAnthropicMessages", "normalizeAnthropicToolSchema", "buildAnthropicClientOptions", "anthropicHostRunsTool", "applyAnthropicUsageExtras", "usesBudgetThinking", "anthropicOutputLimit", "budgetThinkingOutput", "resolveAnthropicCompactionEffort", "isThinkingPrefixBindingError", "isInvalidThinkingSignatureError", "maybeAddReplayUnsignedThinkingHint"],
	"anthropic-headers.ts": ["buildAnthropicHeaders", "mergeHeaders", "normalizeExtraBetas", "buildBetaHeader", "resolveAnthropicCustomHeadersForBaseUrl"],
	"anthropic-signature.ts": ["servedModelFromAnthropicSignature", "isAnthropicNarrationSignature"],
	"anthropic-state.ts": ["normalizeAnthropicBaseUrl", "resolveDirectAnthropicBaseUrl", "reachesOfficialEndpoint", "reachesBudgetedHost"],
	"anthropic-compaction.ts": ["supportsAnthropicCompaction"],
	"anthropic-http-options.ts": ["resolveAnthropicBaseUrl"],
};

plugin({
	name: "record-anthropic",
	setup(build) {
		build.onLoad({ filter: /packages\/ai\/src\/providers\/anthropic[\w-]*\.ts$/ }, async ({ path }) => {
			let source = await Bun.file(path).text();
			const file = path.split("/").at(-1)!;
			if (file === "anthropic.ts") {
				source = source.replace("const streamAnthropicOnce = (", "const streamAnthropicOnce = (model: any, context: any, options?: any, transport?: any): any =>\n\t(globalThis as any).__recorded.stream(streamAnthropicOnceReal, model, context, options, transport, isPerCallContextMessage);\nconst streamAnthropicOnceReal = (");
			}
			for (const name of PURE[file] ?? []) {
				source = source.replace(new RegExp(`export function ${name}(<[^(]*>)?\\(`), `export function ${name}(...args: any[]): any { return (globalThis as any).__recorded.pure("${name}", ${name}Real, args); }\nfunction ${name}Real$1(`);
			}
			return { contents: source, loader: "ts" };
		});
	},
});
