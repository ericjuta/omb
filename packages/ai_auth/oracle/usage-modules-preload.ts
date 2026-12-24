/**
 * Writes down what upstream's own tests ask of its usage modules: the parameters and answers of each
 * `fetchUsage`, the headers that are parsed, the calls for saved resets, and the reports that ranking
 * strategies see. `usage-modules-generate.ts` makes the fixtures from it and says how to run both.
 */
import { appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { plugin } from "bun";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

// Bun keeps the home directory from its start, so it has to be right in the environment of the command.
if (!process.env.ORACLE_SCRATCH || !homedir().startsWith(process.env.ORACLE_SCRATCH)) {
	console.error("Refusing to run: HOME must be inside ORACLE_SCRATCH.");
	process.exit(2);
}

const VARIABLES = ["KIMI_CODE_BASE_URL", "STENCIL_BASE_URL"];
const env = () => Object.fromEntries(VARIABLES.filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]]));
const out = (line: unknown) => appendFileSync(process.env.RECORD!, `${JSON.stringify(line)}\n`);

/** Wraps `fetch` so that each answer goes into `answers` as the test gave it. */
function recording(fetch: any, answers: any[]): any {
	return async (input: any, init: any) => {
		const answer: any = { url: String(input), method: init?.method ?? "GET" };
		answers.push(answer);
		try {
			const response: Response = await fetch(input, init);
			const text = await response.clone().text();
			Object.assign(answer, { status: response.status, statusText: response.statusText, headers: Object.fromEntries(response.headers), text });
			return response;
		} catch (error: any) {
			answer.error = { name: String(error?.name ?? "Error"), message: String(error?.message ?? error) };
			throw error;
		}
	};
}

function provider(p: any): void {
	const fetchUsage = p.fetchUsage;
	if (p.id !== "anthropic") {
		p.fetchUsage = async (params: any, ctx: any) => {
			const answers: any[] = [];
			const { signal: _signal, ...given } = params;
			const line = { k: "fetch", now: Date.now(), env: env(), params: given, previous: ctx.previousReport, answers };
			try {
				return await fetchUsage(params, { ...ctx, fetch: recording(ctx.fetch, answers) });
			} finally {
				out(line);
			}
		};
	}
	const parse = p.parseRateLimitHeaders;
	if (parse) {
		p.parseRateLimitHeaders = (headers: any, now = Date.now(), context?: any) => {
			out({ k: "headers", provider: p.id, headers, now, status: context?.responseStatus });
			return parse(headers, now, context);
		};
	}
}

function strategy(id: string, s: any): void {
	const seen = (report: any, context: any) => report && out({ k: "report", provider: id, now: Date.now(), context, report: { ...report, raw: undefined } });
	for (const name of ["findWindowLimits", "scopeLimits", "scopeLimitsForReserve", "healableBlockScopes"]) {
		const run = s[name];
		if (run) s[name] = (report: any, context: any, ...rest: any[]) => { seen(report, context); return run(report, context, ...rest); };
	}
	for (const name of ["planGate", "tierGate"]) {
		const run = s[name];
		if (run) s[name] = (context: any) => {
			const gate = run(context);
			return gate && ((report: any) => { seen(report, context); return gate(report); });
		};
	}
}

function reset(name: string, run: any): any {
	return async (auth: any) => {
		const answers: any[] = [];
		const { fetch, signal: _signal, onRateLimited: _limited, ...given } = auth;
		const line = { k: "reset", fn: name, now: Date.now(), env: env(), auth: given, answers };
		try {
			return await run({ ...auth, fetch: recording(fetch, answers) });
		} finally {
			out(line);
		}
	};
}

/** A function that reads an answer or headers without asking for them. Only the outermost call counts. */
let depth = 0;
function parse(name: string, run: any): any {
	return (...args: any[]) => {
		if (!depth) out(name.endsWith("Headers") ? { k: "headers", provider: HEADERS[name], headers: args[0], now: args[1] ?? Date.now(), status: args[2]?.responseStatus } : { k: "parse", fn: name, now: args[1] ?? Date.now(), payload: args[0] ?? null, weekly: args[2] });
		depth++;
		try { return run(...args); } finally { depth--; }
	};
}
const HEADERS: Record<string, string> = { parseClaudeRateLimitHeaders: "anthropic", parseCodexRateLimitHeaders: "openai-codex", parseStencilRateLimitHeaders: "stencil" };

(globalThis as any).__usage = { provider, strategy, reset, parse };

const STRATEGIES: Record<string, [string, string]> = {
	"alibaba-token-plan": ["alibaba-token-plan", "alibabaTokenPlanRankingStrategy"], "openai-codex": ["openai-codex", "codexRankingStrategy"],
	claude: ["anthropic", "claudeRankingStrategy"], cursor: ["cursor", "cursorRankingStrategy"], "google-ai-ultra": ["google-ai-ultra", "googleAiUltraRankingStrategy"],
	kimi: ["kimi-code", "kimiRankingStrategy"], zai: ["zai", "zaiRankingStrategy"], "opencode-go": ["opencode-go", "opencodeGoRankingStrategy"],
	"xai-oauth": ["xai-oauth", "xaiOauthRankingStrategy"], commandcode: ["commandcode", "commandCodeRankingStrategy"], kiro: ["kiro", "kiroRankingStrategy"],
	devin: ["devin", "devinRankingStrategy"], "fireworks-nexus": ["fireworks-nexus", "fireworksNexusRankingStrategy"],
};
const PROVIDERS: Record<string, string[]> = {
	"openai-codex": ["openaiCodexUsageProvider"], claude: ["claudeUsageProvider"], stencil: ["stencilUsageProvider"], cursor: ["cursorUsageProvider"],
	"github-copilot": ["githubCopilotUsageProvider"], kimi: ["kimiUsageProvider", "kimiGlobalUsageProvider"], zai: ["zaiUsageProvider"],
	"minimax-code": ["minimaxCodeUsageProvider"], "muse-code": ["museCodeUsageProvider"],
};
const RESETS: Record<string, string[]> = {
	"openai-codex-reset": ["listCodexResetCredits", "consumeCodexResetCredit"], "stencil-reset": ["listStencilResetCredits", "consumeStencilResetCredit"],
};

const PARSERS: Record<string, string[]> = {
	cursor: ["parseCursorIndividualUsage", "parseCursorUsage"], claude: ["parseClaudeRateLimitHeaders"], "openai-codex": ["parseCodexRateLimitHeaders"], stencil: ["parseStencilRateLimitHeaders"],
};

plugin({
	name: "record-usage",
	setup(build) {
		build.onLoad({ filter: /packages\/ai\/src\/usage\/[\w-]+\.ts$/ }, async ({ path }) => {
			let contents = await Bun.file(path).text();
			const file = path.split("/").at(-1)!.slice(0, -3);
			for (const name of PROVIDERS[file] ?? []) contents += `\n(globalThis as any).__usage.provider(${name});`;
			const [id, name] = STRATEGIES[file] ?? [];
			if (id) contents += `\n(globalThis as any).__usage.strategy(${JSON.stringify(id)}, ${name});`;
			for (const fn of RESETS[file] ?? []) {
				contents = contents.replace(`export async function ${fn}(`, `export const ${fn} = (globalThis as any).__usage.reset("${fn}", (auth: any) => ${fn}Real(auth));\nasync function ${fn}Real(`);
			}
			for (const fn of PARSERS[file] ?? []) contents = contents.replace(`export function ${fn}(`, `export function ${fn}(...args: any[]): any { return (globalThis as any).__usage.parse("${fn}", ${fn}Real)(...args); }\nfunction ${fn}Real(`);
			return { contents, loader: "ts" };
		});
	},
});
