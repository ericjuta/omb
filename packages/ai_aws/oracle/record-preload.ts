/**
 * Records what upstream's own tests ask of the AWS providers: every provider call with its requests,
 * answers, events and message, every search for credentials, and every call of the small functions.
 * `calls_tests.blood`, `credentials_tests.blood` and `functions_tests.blood` ask the same of omb.
 *
 *     cd <oh-my-pi checkout>/packages/ai
 *     <omb>/scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s XDG_CACHE_HOME=<scratch>/h SCRATCH=<scratch> RECORD=<file> AWS_EC2_METADATA_DISABLED=true bun test --preload <omb>/packages/ai_aws/oracle/record-preload.ts test/aws-*.test.ts test/bedrock-*.test.ts test/kiro-*.test.ts
 *     bun <omb>/packages/ai_aws/oracle/calls.ts <file> <omb>/packages/ai_aws/fixtures
 *
 * No request leaves the machine: the global `fetch` refuses everything but this machine, so that nothing
 * can ask an EC2 host for its real credentials.
 */
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import * as os from "node:os";
import { join } from "node:path";
import { plugin } from "bun";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

// Bun keeps the home directory from its start, so it has to be right in the environment of the command.
if (!process.env.SCRATCH || os.homedir() !== process.env.SCRATCH) {
	console.error("Refusing to run: HOME and SCRATCH must both be the scratch directory.");
	process.exit(2);
}

const realFetch = globalThis.fetch;
globalThis.fetch = Object.assign(async (input: any, init: any) => {
	const { hostname } = new URL(input instanceof Request ? input.url : String(input));
	if (hostname !== "localhost" && hostname !== "127.0.0.1") throw new Error(`oracle: refused to ask ${hostname}`);
	return realFetch(input, init);
}, { preconnect: () => {} }) as typeof fetch;
const guardedFetch = globalThis.fetch;

const plain = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value, (_key, v) => (v instanceof Set ? [...v] : typeof v === "function" ? undefined : v))));
/** A context whose tools have the schemas that go to a model: a test may give a type of `omptype`. */
const described = (context: any) => (context?.tools ? { ...context, tools: context.tools.map((t: any) => (typeof t.parameters === "function" || t.parameters?.toJsonSchema ? { ...t, parameters: require(`${process.cwd()}/src/utils/schema/wire.ts`).toolWireSchema(t) } : t)) } : context);
const out = (line: unknown) => { if (process.env.RECORD) appendFileSync(process.env.RECORD, `${JSON.stringify(line)}\n`); };
const testFile = () => new Error().stack?.match(/\/(?:test|oracle)\/(?!record-preload)([\w-]+)(?:\.test)?\.ts/)?.[1] ?? "";
const variables = () => Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(AWS_|PI_STREAM|PI_OPENAI_STREAM|PI_CACHE|KIRO_)/.test(name)));
const failure = (error: any) => ({ name: String(error?.name ?? "Error"), message: String(error?.message ?? error), code: typeof error?.code === "string" ? error.code : undefined, kind: error?.kind });

interface Exchange { url: string; method: string; headers: Record<string, string>; body: string; status?: number; answer?: Record<string, string>; bytes?: string; ended?: boolean; error?: ReturnType<typeof failure> }

/** Passes on what `real` answers, and notes both sides. Bodies are base64. */
function recordingFetch(real: typeof fetch, exchanges: Exchange[]): typeof fetch {
	return Object.assign(async (input: any, init: any) => {
		const body = init?.body;
		const exchange: Exchange = {
			url: String(input), method: init?.method ?? "GET", headers: init?.headers instanceof Headers ? Object.fromEntries(init.headers) : { ...init?.headers },
			body: typeof body === "string" ? body : body ? new TextDecoder().decode(body) : "",
		};
		exchanges.push(exchange);
		try {
			const response = await real(input, init);
			exchange.status = response.status;
			exchange.answer = Object.fromEntries(response.headers);
			const pieces: Uint8Array[] = [];
			exchange.bytes = "";
			if (!response.body) return response;
			const watched = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
				transform(chunk, controller) {
					pieces.push(chunk.slice());
					exchange.bytes = Buffer.concat(pieces).toString("base64");
					controller.enqueue(chunk);
				},
				flush() { exchange.ended = true; },
			}));
			return new Response(watched, { status: response.status, statusText: response.statusText, headers: response.headers });
		} catch (error) {
			exchange.error = failure(error);
			throw error;
		}
	}, { preconnect: () => {} }) as typeof fetch;
}

let lines = 0;

function stream(kind: string, run: (...args: any[]) => any, model: any, context: any, options: any): any {
	const given = options?.fetch;
	if (!process.env.RECORD) return run(model, context, options);
	const exchanges: Exchange[] = [];
	const { fetch: _f, signal, onPayload, onResponse, onProviderRetry, providerRetryWait: _w, ...rest } = options ?? {};
	const line: any = {
		kind, n: ++lines, test: testFile(), model: plain(model), context: plain(described(context)), options: plain({ ...rest, ...(rest.reasoningSummary === null ? { reasoningSummary: null } : {}) }), env: variables(), files: files(), now: Date.now(),
		signalled: signal?.aborted || undefined, simple: (globalThis as any).__simple, asked: [], payloads: [], retries: [], responses: [], exchanges, events: [],
	};
	const watched = {
		...options,
		fetch: recordingFetch(given ?? ((i: any, n: any) => globalThis.fetch(i, n)), exchanges),
		onPayload: async (payload: any, m: any) => {
			const before = JSON.stringify(payload);
			line.asked.push(JSON.parse(before));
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
			line.responses.push(plain(response));
			return onResponse?.(response, m, s);
		},
		onProviderRetry: (retry: any, m: any) => { line.retries.push(plain({ ...retry, at: undefined, delayMs: undefined })); onProviderRetry?.(retry, m); },
	};
	const made = run(model, context, watched);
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

/** The files that a search for credentials reads. */
function files(): Record<string, string> {
	const found: Record<string, string> = {};
	const add = (path: string | undefined, name: string) => { if (path && existsSync(path)) try { found[name] = readFileSync(path, "utf8"); } catch {} };
	for (const name of ["AWS_CONFIG_FILE", "AWS_SHARED_CREDENTIALS_FILE", "AWS_WEB_IDENTITY_TOKEN_FILE", "AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE"]) add(process.env[name], name);
	for (const match of (found.AWS_CONFIG_FILE ?? "").matchAll(/web_identity_token_file\s*=\s*(\S+)/g)) add(match[1], match[1]!);
	// A test may have replaced `homedir`.
	const cache = join(os.homedir(), ".aws", "sso", "cache");
	if (existsSync(cache)) for (const file of readdirSync(cache)) add(join(cache, file), `sso/${file}`);
	return found;
}

async function credentials(run: (...args: any[]) => any, options: any): Promise<any> {
	if (!process.env.RECORD || options?.fetch?.recorded) return run(options);
	const exchanges: Exchange[] = [];
	const { fetch: given, signal, ...rest } = options ?? {};
	const line: any = { kind: "credentials", test: testFile(), options: plain(rest), env: variables(), files: files(), pid: process.pid, now: Date.now(), exchanges, signalled: signal ? true : undefined };
	const fetch = Object.assign(recordingFetch(given ?? guardedFetch, exchanges), { recorded: true });
	try {
		const result = await run({ ...options, fetch });
		line.result = plain(result);
		return result;
	} catch (error) {
		line.error = failure(error);
		throw error;
	} finally {
		line.after = files();
		out(line);
	}
}

const bytes = (value: unknown) => (value instanceof Uint8Array ? { base64: Buffer.from(value).toString("base64") } : value instanceof Date ? { date: value.getTime() } : value);
const packed = (value: any): any => (value && typeof value === "object" && !(value instanceof Uint8Array) && !(value instanceof Date) && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, bytes(v)])) : bytes(value));

function pure(name: string, run: (...args: any[]) => any, args: any[]): any {
	const line: any = { kind: "function", call: name, test: testFile(), args: args.map((a, i) => (name === "transformKiroRequest" && i === 1 ? plain(described(a)) : packed(a))), env: variables() };
	const done = (result: any) => { line.result = result === undefined ? null : plain(packed(result)); out(line); return result; };
	const failed = (error: any) => { line.error = failure(error); out(line); throw error; };
	try {
		const result = run(...args);
		return result instanceof Promise ? result.then(done, failed) : done(result);
	} catch (error) {
		return failed(error);
	}
}

(globalThis as any).__recorded = { stream, credentials, pure };

const PURE: Record<string, string[]> = {
	"aws-sigv4.ts": ["canonicalQuery", "formatAmzDate", "getSigningKey", "signRequest"],
	"aws-eventstream.ts": ["decodeMessage"],
	"aws-credentials.ts": ["tokenizeCredentialProcessCommand"],
	"amazon-bedrock.ts": ["bedrockStreamExceptionStatus"],
	"transform.ts": ["transformKiroRequest"],
};

plugin({
	name: "record-aws",
	setup(build) {
		build.onLoad({ filter: /packages\/ai\/src\/providers\/(aws-[\w-]*|amazon-bedrock|kiro\/\w+)\.ts$/ }, async ({ path }) => {
			let source = await Bun.file(path).text();
			const file = path.split("/").at(-1)!;
			const swap = (from: string, to: string) => {
				if (!source.includes(from)) throw new Error(`oracle: ${file} has no "${from}"`);
				source = source.replace(from, to);
			};
			if (file === "amazon-bedrock.ts") swap('export const streamBedrock: StreamFunction<"bedrock-converse-stream"> = (', 'export const streamBedrock: any = (model: any, context: any, options: any): any =>\n\t(globalThis as any).__recorded.stream("bedrock", streamBedrockReal, model, context, options);\nconst streamBedrockReal: any = (');
			if (file === "stream.ts") swap("export function streamKiro(", 'export function streamKiro(model: any, context: any, options?: any): any { return (globalThis as any).__recorded.stream("kiro", streamKiroReal, model, context, options); }\nfunction streamKiroReal(');
			if (file === "aws-credentials.ts") swap("export async function resolveAwsCredentials(", "export function resolveAwsCredentials(options?: any): any { return (globalThis as any).__recorded.credentials(resolveAwsCredentialsReal, options); }\nasync function resolveAwsCredentialsReal(");
			for (const name of PURE[file] ?? []) {
				source = source.replace(new RegExp(`export (async )?function ${name}\\(`), (_all, wait = "") => `export function ${name}(...args: any[]): any { return (globalThis as any).__recorded.pure("${name}", ${name}Real, args); }\n${wait}function ${name}Real(`);
			}
			return { contents: source, loader: "ts" };
		});
	},
});
