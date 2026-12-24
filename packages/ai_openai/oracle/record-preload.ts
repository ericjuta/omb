/**
 * Records every call of the OpenAI family that upstream's own tests make: the model, context and
 * options, each request with the answer the test gave, and the events and message that came out.
 * `calls_tests.blood` makes the same calls.
 *
 *     cd <oh-my-pi checkout>/packages/ai
 *     <omb>/scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s XDG_CACHE_HOME=<scratch>/h SCRATCH=<scratch> PI_REQUEST_COMPRESSION=0 RECORD=<file> TEST=<its name> bun test --preload <omb>/packages/ai_openai/oracle/record-preload.ts <test>
 *     bun <omb>/packages/ai_openai/oracle/calls.ts <file> <api> > <omb>/packages/ai_openai/fixtures/<name>.txt
 *
 * No request leaves the machine: a call whose test gives no `fetch` is not recorded, and native `fetch`
 * is refused for every host but this one.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { plugin } from "bun";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

// Bun keeps the home directory from its start, so it has to be right in the environment of the command.
if (!process.env.SCRATCH || homedir() !== process.env.SCRATCH) {
	console.error("Refusing to run: HOME and SCRATCH must both be the scratch directory.");
	process.exit(2);
}

// The id of this installation, which Codex requests carry. This home is the scratch directory, as checked above.
mkdirSync(`${process.env.SCRATCH}/.omp`, { recursive: true });
writeFileSync(`${process.env.SCRATCH}/.omp/install-id`, "00000000-0000-4000-8000-000000000001\n");

const nativeFetch = globalThis.fetch;
const guarded = Object.assign(async (input: any, init: any) => {
	const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
	if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) throw new Error(`oracle: no request to ${url.hostname}`);
	return nativeFetch(input, init);
}, { preconnect: () => {} }) as typeof fetch;
globalThis.fetch = guarded;

const VARIABLE = /^(PI_|OPENAI|AZURE|MOONSHOT|SAKANA|FUGU|XAI|COPILOT|COREWEAVE|WANDB|CODEX|OMP_)/;
const env = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => VARIABLE.test(name) && name !== "PI_REQUEST_COMPRESSION" && name !== "PI_CODING_AGENT_DIR"));
/** Tests replace the function that reads this variable. */
const stateful = () => (utils.$flag("PI_OPENAI_STATEFUL", false) ? { PI_OPENAI_STATEFUL: "1" } : utils.$flag("PI_OPENAI_STATEFUL", true) ? {} : { PI_OPENAI_STATEFUL: "0" });
/** Whether a test has changed a default of the process. */
const defaults = { changed: false };
(globalThis as any).__defaults = defaults;
const nativeSocket = globalThis.WebSocket;
const plain = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value, (_key, v) => (v instanceof Set ? [...v] : typeof v === "function" ? (v.toJsonSchema ? schemaOf(v) : undefined) : v))));
const out = (line: unknown) => { if (process.env.RECORD) appendFileSync(process.env.RECORD, `${JSON.stringify(line)}\n`); };
const testFile = () => new Error().stack?.match(/\/test\/([\w./-]+)\.test\.ts/)?.[1] ?? process.env.TEST ?? "";
const sessions = new WeakMap<object, number>();
let sessionCount = 0;
let lines = 0;

interface Exchange { url?: string; headers?: Record<string, string>; body: unknown; status?: number; statusText?: string; broke?: unknown; answer?: Record<string, string>; text?: string; ended?: boolean; error?: { name: string; message: string; code?: string } }

const failure = (error: any) => ({ name: String(error?.name ?? "Error"), message: String(error?.message ?? error), code: typeof error?.code === "string" ? error.code : undefined });

function recordingFetch(real: typeof fetch, exchanges: Exchange[]): typeof fetch {
	return (async (input: any, init: any) => {
		const exchange: Exchange = { url: String(input), headers: init?.headers instanceof Headers ? Object.fromEntries(init.headers) : { ...init?.headers }, body: typeof init?.body === "string" ? JSON.parse(init.body) : null };
		exchanges.push(exchange);
		try {
			const response = await real(input, init);
			exchange.status = response.status;
			exchange.statusText = response.statusText || undefined;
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
							return controller.close();
						}
						exchange.text += typeof value === "string" ? value : decoder.decode(value, { stream: true });
						controller.enqueue(value);
					} catch (error) {
						exchange.broke = failure(error);
						controller.error(error);
					}
				},
				cancel(reason) { return reader.cancel(reason); },
			}, { highWaterMark: 0 });
			return new Response(watched, { status: response.status, statusText: response.statusText, headers: response.headers });
		} catch (error) {
			exchange.error = failure(error);
			throw error;
		}
	}) as typeof fetch;
}

/** `run` gets its own arguments back; `at` says which of them are the model, the context and the options. */
function stream(run: (...args: any[]) => any, args: any[], at: { context: number; options: number }, envKey: string | undefined): any {
	const [model] = args;
	const context = args[at.context];
	const options = args[at.options];
	const given = options?.fetch;
	const globalMock = globalThis.fetch !== guarded;
	if (!process.env.RECORD || (!given && !globalMock)) return run(...args);
	const exchanges: Exchange[] = [];
	const map = options?.providerSessionState;
	const fresh = map !== undefined && !sessions.has(map);
	if (fresh) sessions.set(map, ++sessionCount);
	const { fetch: _f, signal, providerSessionState: _s, onPayload, onResponse, onSseEvent: _e, onProviderLatch, onProviderRetry, providerRetryWait: _w, ...rest } = options ?? {};
	const line: any = {
		n: ++lines, test: testFile(), model: plain(model), context: plain(context), options: { ...plain(rest), apiKey: rest.apiKey || envKey }, session: map ? sessions.get(map) : undefined, fresh: fresh || undefined,
		env: { ...env(), ...stateful() }, defaults: defaults.changed || undefined, sockets: globalThis.WebSocket !== nativeSocket || undefined, now: Date.now(), signalled: signal?.aborted || undefined, payloads: [], latches: [], retries: [], exchanges, events: [],
	};
	const watched = {
		...options,
		fetch: recordingFetch(given ?? ((i: any, n: any) => globalThis.fetch(i, n)), exchanges),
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
		onResponse: onResponse && (async (response: any, m: any, s: any) => {
			try {
				return await onResponse(response, m, s);
			} catch (error) {
				line.hooked = true;
				throw error;
			}
		}),
		onProviderLatch: (latch: any) => { line.latches.push(latch.name); onProviderLatch?.(latch); },
		onProviderRetry: (retry: any, m: any) => { line.retries.push(plain({ ...retry, at: undefined, delayMs: undefined })); onProviderRetry?.(retry, m); },
	};
	const passed = [...args];
	passed[at.options] = watched;
	const made = run(...passed);
	const push = made.push.bind(made);
	made.push = (event: any) => {
		const { partial: _p, message, error, ...kept } = event;
		line.events.push(plain(kept));
		if (message || error) {
			line.message = plain(message ?? error);
			line.aborted = signal?.aborted || undefined;
			out(line);
		}
		return push(event);
	};
	return made;
}

(globalThis as any).__openai = { stream };

/** The functions that make one attempt, by file, and where their arguments are. */
const ONCE: Record<string, [name: string, at: { context: number; options: number }, type?: string]> = {
	"openai-completions.ts": ["streamOpenAICompletionsOnce", { context: 1, options: 2 }],
	"openai-responses.ts": ["streamOpenAIResponsesOnce", { context: 1, options: 2 }],
	"azure-openai-responses.ts": ["streamAzureOpenAIResponsesOnce", { context: 1, options: 2 }],
	"openai-codex-responses.ts": ["streamOpenAICodexResponses", { context: 1, options: 2 }, ': StreamFunction<"openai-codex-responses">'],
};

plugin({
	name: "record-openai",
	setup(build) {
		build.onLoad({ filter: /packages\/ai\/src\/providers\/(azure-)?openai-(completions|responses|codex-responses)\.ts$/ }, async ({ path }) => {
			let source = await Bun.file(path).text();
			const [name, at, type = ""] = ONCE[path.split("/").at(-1)!]!;
			source = source.replace(`const ${name}${type} = (`, `const ${name} = (...args: any[]): any =>\n\t(globalThis as any).__openai.stream(${name}Real, args, ${JSON.stringify(at)}, getEnvApiKey(args[0].provider));\nconst ${name}Real${type} = (`);
			return { contents: source, loader: "ts" };
		});
		build.onLoad({ filter: /packages\/ai\/src\/providers\/(openai-responses-state|openai-codex\/access-programs)\.ts$/ }, async ({ path }) => {
			const source = await Bun.file(path).text();
			const [standard] = path.endsWith("access-programs.ts") ? ["true"] : ["undefined"];
			return { contents: source.replace(/(export function configure(?:ProviderStoreResponses|CodexAccessPrograms)\((\w+)[\s\S]*?\): void \{)/, `$1 (globalThis as any).__defaults.changed = $2 !== ${standard};`), loader: "ts" };
		});
	},
});
// Loaded after the plugin, which has to see every import of a provider.
const utils = await import(Bun.resolveSync("@oh-my-pi/pi-utils", process.cwd()));
const { toolWireSchema } = await import(`${process.cwd()}/src/utils/schema/wire.ts`);
/** A schema of omptype as requests carry it: JSON has no form of its own for one. */
const schemaOf = (parameters: unknown) => toolWireSchema({ parameters });
