/**
 * Writes down each question that is put to a usage module of upstream: who asks, every request with its answer, what is
 * logged, and the report or error. `usage/plans_tests.blood` asks omb's modules the same.
 *
 * As a preload it records upstream's own tests; `usage-generate.ts` uses it for calls of its own.
 *
 *     cd <oh-my-pi checkout>/packages/ai
 *     <omb>/scripts/offline TZ=UTC HOME=<scratch>/home XDG_CONFIG_HOME=<scratch>/home/c XDG_DATA_HOME=<scratch>/home/d XDG_STATE_HOME=<scratch>/home/s XDG_CACHE_HOME=<scratch>/home/h ORACLE_SCRATCH=<scratch> RECORD_OUT=<omb>/packages/ai_auth/fixtures/usage-plans.txt bun test --preload <omb>/packages/ai_auth/oracle/usage-record.ts <the tests that PARITY.md names>
 */
import { mock, setSystemTime } from "bun:test";
import { appendFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !homedir().startsWith(`${scratch}/`)) {
	console.error("usage-record: start with ORACLE_SCRATCH, and HOME and the XDG directories inside it");
	process.exit(1);
}

/** 2026-12-24T00:00:00.250Z. */
export const NOW = 1798070400250;
setSystemTime(new Date(NOW));
// What a random source of nothing but 0xa5 makes.
crypto.randomUUID = () => "a5a5a5a5-a5a5-45a5-a5a5-a5a5a5a5a5a5";

const out = process.env.RECORD_OUT;
if (out) writeFileSync(out, "");
const seen = new Set<string>();

/** Escapes a letter of what looks like a credential: the tests hold made-up ones. */
const tidy = (text: string): string => text.replace(/\bs(k-|k_)/g, "\\u0073$1");

function write(entry: object): void {
	const line = tidy(JSON.stringify(entry));
	if (!out || seen.has(line)) return;
	seen.add(line);
	appendFileSync(out, `${line}\n`);
}

const base64 = (bytes: ArrayBuffer | Uint8Array): string => Buffer.from(bytes as Uint8Array).toString("base64");

function bodyText(body: unknown): string {
	if (body === undefined || body === null) return "";
	if (typeof body === "string") return base64(Buffer.from(body));
	if (body instanceof URLSearchParams) return base64(Buffer.from(body.toString()));
	return base64(body as Uint8Array);
}

type Loose = Record<string, any>;

/** What of the environment the modules look at. */
const environment = (): Record<string, string> =>
	Object.fromEntries(["LITELLM_BASE_URL", "KIRO_API_REGION"].flatMap(name => (process.env[name] ? [[name, process.env[name]!]] : [])));

export function watch(name: string, provider: Loose): void {
	const { fetchUsage, supports } = provider;
	if (supports) {
		provider.supports = (params: Loose) => {
			const answer = supports.call(provider, params);
			const { signal: _signal, ...plain } = params;
			write({ name, kind: "supports", env: environment(), params: plain, answer });
			return answer;
		};
	}
	provider.fetchUsage = async (params: Loose, ctx: Loose) => {
		const exchanges: Loose[] = [];
		const logs: unknown[] = [];
		const history: unknown[] = [];
		const entry: Loose = { name, kind: "fetch", now: Date.now(), env: environment() };
		const { signal: _signal, ...plain } = params;
		entry.params = plain;
		const log = (level: string) => (message: string, fields?: Loose) => {
			const { error: _error, ...rest } = fields ?? {};
			logs.push([level, message, rest]);
			ctx.logger?.[level]?.(message, fields);
		};
		const watched: Loose = {
			...ctx,
			logger: { debug: log("debug"), warn: log("warn") },
			onRateLimit: (after: string | null) => {
				entry.rateLimited = after;
				ctx.onRateLimit?.(after);
			},
			fetch: async (input: unknown, init: Loose = {}) => {
				const exchange: Loose = { url: String(input), method: init.method ?? "GET", redirect: init.redirect ?? "follow", headers: Object.fromEntries(new Headers(init.headers).entries()), body: bodyText(init.body) };
				exchanges.push(exchange);
				try {
					const response: Response = await ctx.fetch(input, init);
					const bytes = await response.arrayBuffer();
					exchange.status = response.status;
					exchange.statusText = response.statusText;
					exchange.answer = Object.fromEntries(response.headers.entries());
					exchange.bytes = base64(bytes);
					const copy = new Response(bytes.byteLength ? bytes : null, { status: response.status, statusText: response.statusText, headers: response.headers });
					// An empty body that came over a connection reads as `null` in Bun, unlike one made here.
					if (!bytes.byteLength && ![204, 205, 304].includes(response.status)) copy.json = async () => null;
					return copy;
				} catch (error) {
					exchange.error = { name: (error as Error).name, message: (error as Error).message };
					throw error;
				}
			},
		};
		if (ctx.history) {
			watched.history = (since?: number) => {
				const entries = ctx.history(since);
				history.push(...entries);
				return entries;
			};
		}
		try {
			const report = await fetchUsage.call(provider, params, watched);
			write({ ...entry, history, exchanges, logs, report });
			return report;
		} catch (error) {
			const { name: kind, message, status } = error as Loose;
			write({ ...entry, history, exchanges, logs, throws: { name: kind, message, status } });
			throw error;
		}
	};
}

const usage = `${process.cwd()}/src/usage`;
export const PROVIDERS: Record<string, Loose> = {
	"alibaba-token-plan": (await import(`${usage}/alibaba-token-plan.ts`)).alibabaTokenPlanUsageProvider,
	"charm-hyper": (await import(`${usage}/charm-hyper.ts`)).charmHyperUsageProvider,
	"cline-pass": (await import(`${usage}/cline-pass.ts`)).clinePassUsageProvider,
	commandcode: (await import(`${usage}/commandcode.ts`)).commandCodeUsageProvider,
	devin: (await import(`${usage}/devin.ts`)).devinUsageProvider,
	"fireworks-nexus": (await import(`${usage}/fireworks-nexus.ts`)).fireworksNexusUsageProvider,
	"google-ai-ultra": (await import(`${usage}/google-ai-ultra.ts`)).googleAiUltraUsageProvider,
	kiro: (await import(`${usage}/kiro.ts`)).kiroUsageProvider,
	litellm: (await import(`${usage}/litellm.ts`)).litellmUsageProvider,
	neuralwatt: (await import(`${usage}/neuralwatt.ts`)).neuralwattUsageProvider,
	ollama: (await import(`${usage}/ollama.ts`)).ollamaUsageProvider,
	"ollama-cloud": (await import(`${usage}/ollama.ts`)).ollamaCloudUsageProvider,
	"opencode-go": (await import(`${usage}/opencode-go.ts`)).opencodeGoUsageProvider,
	synthetic: (await import(`${usage}/synthetic.ts`)).syntheticUsageProvider,
	umans: (await import(`${usage}/umans.ts`)).umansUsageProvider,
	venice: (await import(`${usage}/venice.ts`)).veniceUsageProvider,
	"xai-oauth": (await import(`${usage}/xai-oauth.ts`)).xaiOauthUsageProvider,
};
for (const [name, provider] of Object.entries(PROVIDERS)) {
	const { fetchUsage: _fetch, supports: _supports, ...info } = provider;
	write({ name, kind: "info", info });
	watch(name, provider);
}

const kiro = { ...(await import(`${usage}/kiro.ts`)) };
const parse = kiro.parseKiroUsage;
mock.module(`${usage}/kiro.ts`, () => ({
	...kiro,
	parseKiroUsage: (payload: unknown, fetchedAt = Date.now()) => {
		const report = parse(payload, fetchedAt);
		write({ name: "kiro", kind: "parse", payload, now: fetchedAt, report });
		return report;
	},
}));
