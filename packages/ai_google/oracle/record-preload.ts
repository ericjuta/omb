/**
 * Records every call of a Google or Ollama provider that upstream's own tests make: the model, context and
 * options, each request with the answer the test gave, and the events and message that came out.
 * `calls_tests.blood` makes the same calls.
 *
 *     bun <omb>/packages/ai_google/oracle/upstream.ts <oh-my-pi checkout> <scratch>
 *     cd <scratch>/upstream/packages/ai
 *     <omb>/scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s XDG_CACHE_HOME=<scratch>/h SCRATCH=<scratch> RECORD=<file> bun test --preload <omb>/packages/ai_google/oracle/record-preload.ts test/google-*.test.ts test/ollama-*.test.ts test/issue-*.test.ts
 *     bun <omb>/packages/ai_google/oracle/calls.ts <file> > <omb>/packages/ai_google/fixtures/calls.txt
 *
 * With PURE=<file> it also writes down calls of single functions, for `functions.ts`.
 *
 * No request leaves the machine: a call whose test gives no `fetch` is not recorded.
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
	"GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_CLOUD_API_KEY", "GOOGLE_CLOUD_ACCESS_TOKEN", "CLOUDSDK_AUTH_ACCESS_TOKEN", "GOOGLE_CLOUD_PROJECT", "GCP_PROJECT", "GCLOUD_PROJECT",
	"GOOGLE_VERTEX_LOCATION", "GOOGLE_CLOUD_LOCATION", "VERTEX_LOCATION", "OLLAMA_API_KEY", "OLLAMA_CLOUD_API_KEY", "PI_CACHE_RETENTION", "PI_STREAM_FIRST_EVENT_TIMEOUT_MS", "PI_STREAM_IDLE_TIMEOUT_MS",
];

const plain = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === "function" ? undefined : v))));
const testFile = () => new Error().stack?.match(/\/test\/(?:[\w-]+\/)*([\w-]+)\.test\.ts/)?.[1] ?? "";

interface Exchange { url: string; method: string; headers: Record<string, string>; body: string; status?: number; answer?: Record<string, string>; text?: string; ended?: boolean; broke?: { name: string; message: string; code?: string }; error?: { name: string; message: string; code?: string } }

const failure = (error: any) => ({ name: String(error?.name ?? "Error"), message: String(error?.message ?? error), code: typeof error?.code === "string" ? error.code : undefined });

function recordingFetch(real: typeof fetch, exchanges: Exchange[]): typeof fetch {
	return (async (input: any, init: any) => {
		const exchange: Exchange = { url: String(input), method: init?.method ?? "GET", headers: init?.headers instanceof Headers ? Object.fromEntries(init.headers) : { ...init?.headers }, body: String(init?.body ?? "") };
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

const nativeFetch = globalThis.fetch;
function stream(run: (...args: any[]) => any, model: any, context: any, options: any): any {
	const given = options?.fetch;
	if (!process.env.RECORD || (!given && globalThis.fetch === nativeFetch)) return run(model, context, options);
	const exchanges: Exchange[] = [];
	const { fetch: _f, signal, onPayload, onResponse, onSseEvent: _e, onProviderRetry, providerRetryWait: _w, ...rest } = options ?? {};
	const line: any = {
		test: testFile(), model: plain(model), context: plain(context), options: plain(rest), env: Object.fromEntries(VARIABLES.filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]])),
		now: Date.now(), signalled: signal?.aborted || undefined, payloads: [], retries: [], exchanges, events: [],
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
		onResponse: async (response: any, m: any, s: any) => {
			try {
				return await onResponse?.(response, m, s);
			} catch (error) {
				line.hooked = true;
				throw error;
			}
		},
		onProviderRetry: (retry: any, m: any) => { line.retries.push(plain({ ...retry, at: undefined, delayMs: undefined })); onProviderRetry?.(retry, m); },
	};
	const stream = run(model, context, watched);
	const push = stream.push.bind(stream);
	stream.push = (event: any) => {
		const { partial: _p, message, error, ...kept } = event;
		line.events.push(plain(kept));
		if (message || error) {
			line.message = plain(message ?? error);
			line.aborted = signal?.aborted || undefined;
			appendFileSync(process.env.RECORD!, `${JSON.stringify(line)}\n`);
		}
		return push(event);
	};
	return stream;
}

const PURE = ["convertMessages", "convertTools", "buildGoogleGenerateContentParams", "mapGoogleUsage"];
const note = (line: unknown) => appendFileSync(process.env.PURE!, `${JSON.stringify(line)}\n`);
const fromTest = () => /\/test\//.test(new Error().stack?.split("\n").slice(3, 5).join("\n") ?? "");

function pure(name: string, run: (...args: any[]) => any, args: any[]): any {
	if (!process.env.PURE || !fromTest()) return run(...args);
	const line: any = { call: name, test: testFile(), args: plain(args) };
	try {
		const result = run(...args);
		line.result = plain(result);
		return result;
	} catch (error) {
		line.error = String((error as any)?.message ?? error);
		throw error;
	} finally {
		note(line);
	}
}

/** `consumeGoogleStream` with the chunks it is given and the events it pushes. */
async function consume(run: (args: any) => Promise<void>, args: any): Promise<void> {
	if (!process.env.PURE || !fromTest()) return run(args);
	const line: any = { call: "consumeGoogleStream", test: testFile(), model: plain(args.model), chunks: [], events: [] };
	const push = args.stream.push.bind(args.stream);
	args.stream.push = (event: any) => {
		const { partial: _p, ...kept } = event;
		line.events.push(plain(kept));
		return push(event);
	};
	const chunks = async function* () {
		for await (const chunk of args.googleStream) {
			line.chunks.push(plain(chunk));
			yield chunk;
		}
	};
	try {
		await run({ ...args, googleStream: chunks() });
	} catch (error) {
		line.error = String((error as any)?.message ?? error);
		throw error;
	} finally {
		line.content = plain(args.output.content);
		line.stopReason = args.output.stopReason;
		note(line);
	}
}

(globalThis as any).__recorded = { stream, pure, consume };

const ENTRIES: Record<string, string> = { "google.ts": "streamGoogle", "google-vertex.ts": "streamGoogleVertex", "google-interactions.ts": "streamGoogleInteractions", "ollama.ts": "streamOllama" };

plugin({
	name: "record-google",
	setup(build) {
		build.onLoad({ filter: /packages\/ai\/src\/providers\/google-shared\.ts$/ }, async ({ path }) => {
			let source = await Bun.file(path).text();
			for (const name of PURE) {
				const start = new RegExp(`export function ${name}(<[^(]*>)?\\(`);
				if (!start.test(source)) throw new Error(`no ${name} in ${path}`);
				source = source.replace(start, `export function ${name}(...args: any[]): any { return (globalThis as any).__recorded.pure("${name}", ${name}Real, args); }\nfunction ${name}Real$1(`);
			}
			source = source.replace("export async function consumeGoogleStream<", "export function consumeGoogleStream(args: any): Promise<void> { return (globalThis as any).__recorded.consume(consumeGoogleStreamReal, args); }\nasync function consumeGoogleStreamReal<");
			return { contents: source, loader: "ts" };
		});
		build.onLoad({ filter: /packages\/ai\/src\/providers\/(google|google-vertex|google-interactions|ollama)\.ts$/ }, async ({ path }) => {
			const name = ENTRIES[path.split("/").at(-1)!]!;
			const source = await Bun.file(path).text();
			const start = new RegExp(`export const ${name}\\b`);
			if (!start.test(source)) throw new Error(`no ${name} in ${path}`);
			const wrapper = `\nexport const ${name} = ((model: any, context: any, options?: any) => (globalThis as any).__recorded.stream(${name}Real, model, context, options)) as typeof ${name}Real;\n`;
			return { contents: source.replace(start, `const ${name}Real`) + wrapper, loader: "ts" };
		});
	},
});
