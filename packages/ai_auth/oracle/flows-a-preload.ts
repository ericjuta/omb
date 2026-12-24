/**
 * Records the sign-in and refresh functions of upstream's `registry/oauth/*.ts`: what they were given,
 * each request with its answer, what the user was shown and asked, and the result or the error.
 * `oauth/flows_a_tests.blood` makes the same calls.
 *
 *     cd <oh-my-pi checkout>/packages/ai
 *     S=<scratch>; R="<omb>/scripts/offline HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h ORACLE_SCRATCH=$S"
 *     $R RECORD=<file> bun test --preload <omb>/packages/ai_auth/oracle/flows-a-preload.ts test/{github-copilot-login,cursor-login,devin-login,devin-windsurf-login,kiro-auth,zai-oauth,gitlab-duo-workflow-oauth}.test.ts test/muse-code-provider.test.ts
 *     $R NOW=1800000000000 RECORD=<file> bun --preload <omb>/packages/ai_auth/oracle/flows-a-preload.ts <omb>/packages/ai_auth/oracle/flows-a-cases.ts
 *
 * Time stands still during a recorded call, except that waits move it, so a login takes no time and its
 * dates can be compared. Nothing leaves the machine: the tests and the cases answer every request.
 */
import { appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { plugin } from "bun";
import { hideClients } from "./clients.ts";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !homedir().startsWith(`${scratch}/`)) {
	console.error("Refusing to run: HOME must be inside ORACLE_SCRATCH.");
	process.exit(2);
}

const VARIABLES = ["COPILOT_INTEGRATION_ID", "KIRO_API_REGION"];
const realNow = Date.now.bind(Date);
const realTimeout = AbortSignal.timeout.bind(AbortSignal);

interface Timer { at: number; fire: () => void }
let now = 0;
/** The file that makes the calls. */
let testFile = "";
/** Sets of request headers seen so far. Each is written once, on a line of its own. */
const headerSets = new Map<string, number>();
let depth = 0;
let timers: Timer[] = [];
let line: any;
/** `prompt:2`, `auth:1`, `request:3` or `wait:1`: when to cancel the call that is recorded next. */
let abortAt: string | undefined;
let controller: AbortController | undefined;
const counts: Record<string, number> = {};

Date.now = () => (depth > 0 ? Math.floor(now) : realNow());
AbortSignal.timeout = (ms: number) => {
	if (depth === 0) return realTimeout(ms);
	const c = new AbortController();
	timers.push({ at: now + ms, fire: () => c.abort(new DOMException("The operation timed out.", "TimeoutError")) });
	return c.signal;
};

function advance(ms: number): void {
	now += Math.max(0, ms);
	for (const timer of timers.filter(t => t.at <= now)) timer.fire();
	timers = timers.filter(t => t.at > now);
}

function reached(kind: string): void {
	counts[kind] = (counts[kind] ?? 0) + 1;
	if (abortAt === `${kind}:${counts[kind]}`) controller?.abort();
}

async function wait(ms: number, options?: { signal?: AbortSignal }): Promise<void> {
	if (depth === 0) return void (await Bun.sleep(ms));
	options?.signal?.throwIfAborted();
	reached("wait");
	line.waits.push(ms);
	if (options?.signal?.aborted) throw options.signal.reason;
	advance(ms);
	options?.signal?.throwIfAborted();
}

const plain = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const named = (headers: any) => Object.fromEntries(headers instanceof Headers ? headers : Object.entries(headers ?? {}));

function headerSet(headers: Record<string, string>): number {
	const text = JSON.stringify(headers).replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g, "<uuid>");
	let n = headerSets.get(text);
	if (n === undefined) {
		n = headerSets.size;
		headerSets.set(text, n);
		appendFileSync(process.env.RECORD!, `{"headers":${text}}\n`);
	}
	return n;
}

function recording(real: typeof fetch): typeof fetch {
	return (async (input: any, init: any) => {
		const url = String(input instanceof Request ? input.url : input);
		const body = init?.body;
		const headers = named(init?.headers);
		const x: any = { url, method: init?.method ?? "GET", headers: headerSet(headers) };
		if (body instanceof Uint8Array) x.bodyBytes = Buffer.from(body).toString("base64");
		else if (body !== undefined && body !== null) x.body = String(body);
		const policy = url.includes("/models/") && url.endsWith("/policy");
		if (!policy) line.exchanges.push(x);
		reached("request");
		try {
			let response: any = await real(input, init);
			if (response?.hang) {
				while (!init?.signal?.aborted) {
					if (timers.length === 0) throw new Error("the case hangs without a time limit");
					advance(Math.min(...timers.map(t => t.at)) - now);
				}
				x.hang = true;
				throw init.signal.reason;
			}
			x.status = response.status;
			if (response.statusText) x.statusText = response.statusText;
			if ([...response.headers].length > 0) x.answer = named(response.headers);
			const bytes = new Uint8Array(await response.arrayBuffer());
			const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
			if (Buffer.from(text).equals(Buffer.from(bytes))) x.text = text;
			else x.bytes = Buffer.from(bytes).toString("base64");
			if (policy) {
				if (!line.policyHeaders.includes(x.headers)) line.policyHeaders.push(x.headers);
				line.policies.push([`${x.status} ${headers["Copilot-Integration-Id"] ?? headers["copilot-integration-id"]} ${url.slice(0, url.indexOf("/models/"))}`, url.slice(url.indexOf("/models/") + 8, -7)]);
				if (x.status !== 200) line.policyAnswer ??= { status: x.status, text: x.text };
			}
			const given = new Response(response.status === 204 ? null : bytes, { status: response.status, statusText: response.statusText, headers: response.headers });
			// A real answer without a body reads as `null` in Bun; one that a test has made throws.
			if (bytes.length === 0 && ![204, 205, 304].includes(response.status)) given.json = async () => null;
			return given;
		} catch (error: any) {
			if (policy) line.policies.push([`0 ${headers["Copilot-Integration-Id"]} ${url.slice(0, url.indexOf("/models/"))}`, url.slice(url.indexOf("/models/") + 8, -7)]);
			if (policy && !line.policyHeaders.includes(x.headers)) line.policyHeaders.push(x.headers);
			if (!x.hang) x.error = { name: String(error?.name ?? "Error"), message: String(error?.message ?? error), code: typeof error?.code === "string" ? error.code : "" };
			throw error;
		}
	}) as typeof fetch;
}

function failure(e: any) {
	return plain({
		name: e instanceof DOMException ? e.name : (e?.constructor?.name ?? typeof e), message: String(e?.message ?? e), kind: e?.kind, provider: e?.provider, status: e?.status, code: typeof e?.code === "string" ? e.code : undefined,
		definitive: e?.definitive,
	});
}

/** The requests that turn models on, of which there are dozens: how many of each kind, and the first model. */
function grouped(all: [string, string][]): string[] {
	const groups = Map.groupBy(all, x => x[0]);
	return [...groups].map(([kind, list]) => `${kind} ${list.length} ${list.map(x => x[1]).sort()[0]}`).sort();
}

/** Tokens that never end are ten years away, counted from when upstream's module was loaded. */
function settled(result: any) {
	const out = plain(result);
	if (out && typeof out === "object" && typeof result?.expires === "number" && result.expires - now > 9 * 365 * 86_400_000 && result.expires < 8e15) out.expires = "far";
	return out === undefined ? null : out;
}

/** The host as the call sees it. Copilot's inner function gets the address and the code apart. */
function watched(ctrl: any, apart: boolean): any {
	const out: any = { ...ctrl, signal: ctrl.signal ?? controller?.signal };
	if (ctrl.fetch) out.fetch = recording(ctrl.fetch);
	if (ctrl.onAuth) out.onAuth = (info: any, instructions: any) => {
		line.events.push({ auth: plain(apart ? { url: info, instructions } : info) });
		reached("auth");
		return ctrl.onAuth(info, instructions);
	};
	if (ctrl.onProgress) out.onProgress = (message: string) => { line.events.push({ progress: message }); ctrl.onProgress(message); };
	if (ctrl.onPrompt) out.onPrompt = async (prompt: any) => {
		line.events.push({ prompt: plain(prompt) });
		const answer = await ctrl.onPrompt(prompt);
		line.answers.push(answer);
		reached("prompt");
		return answer;
	};
	return out;
}

const LOGINS = new Set(["loginGitHubCopilot", "loginGitHubCopilotHook", "loginCursorHook", "loginKiroHook", "loginOpenAICodexDevice"]);

function record(name: string, real: (...args: any[]) => any, args: any[]): any {
	if (depth > 0 || !process.env.RECORD) return real(...args);
	depth++;
	now = Number(process.env.NOW) || realNow();
	testFile = new Error().stack?.match(/\/(?:test|oracle)\/((?!flows-a-preload)[\w-]+)(?:\.test)?\.ts/)?.[1] ?? testFile;
	timers = [];
	for (const key in counts) delete counts[key];
	line = {
		hook: name, test: testFile, now, answers: [], events: [], waits: [], exchanges: [], policies: [], policyHeaders: [], abortAt,
		env: Object.fromEntries(VARIABLES.filter(v => process.env[v] !== undefined).map(v => [v, process.env[v]])),
	};
	const mine = line;
	const given = [...args];
	if (LOGINS.has(name)) {
		const ctrl = args[0];
		line.can = { prompts: !!ctrl.onPrompt, address: !!ctrl.onAuth, progress: !!ctrl.onProgress };
		if (name === "loginGitHubCopilot") line.options = plain({ copilotIntegrationId: ctrl.copilotIntegrationId, pollIntervalFloorMs: ctrl.pollIntervalFloorMs, pollIntervalScaleMs: ctrl.pollIntervalScaleMs });
		line.signalled = ctrl.signal?.aborted || undefined;
		given[0] = watched(ctrl, name === "loginGitHubCopilot");
	} else {
		line.args = args.map(a => (a instanceof AbortSignal || typeof a === "function" ? null : plain(a?.fetch ? { ...a, fetch: undefined, signal: undefined } : a) ?? null));
		for (let i = 0; i < given.length; i++) if (given[i]?.fetch) given[i] = { ...given[i], fetch: recording(given[i].fetch) };
		for (let i = 0; i < given.length; i++) if (typeof given[i] === "function") given[i] = recording(given[i]);
		if (controller && name !== "attachMuseCodeApiKey" && name !== "zaiProjectTokenHook" && name !== "devinIdentityHook" && name !== "exchangeWindsurfCode") given.push(controller.signal);
		else if (controller) given[given.length - 1] = { ...given.at(-1), signal: controller.signal };
	}
	const before = globalThis.fetch;
	globalThis.fetch = recording(before);
	const finish = () => {
		globalThis.fetch = before;
		depth--;
		mine.policies = grouped(mine.policies);
		mine.end = Math.floor(now);
		abortAt = undefined;
		controller = undefined;
		appendFileSync(process.env.RECORD!, hideClients(`${JSON.stringify(mine)}\n`));
	};
	try {
		const result = real(...given);
		if (typeof result?.then !== "function") {
			mine.result = settled(result);
			finish();
			return result;
		}
		return result.then(
			(value: any) => { mine.result = settled(value); finish(); return value; },
			(error: any) => { mine.error = failure(error); finish(); throw error; },
		);
	} catch (error) {
		mine.error = failure(error);
		finish();
		throw error;
	}
}

(globalThis as any).__flows = {
	record, wait,
	sleep: (ms: number) => (depth > 0 ? wait(ms) : Bun.sleep(ms)),
	/** The next recorded call is cancelled at this point. */
	cancelNext: (at: string) => { abortAt = at; controller = new AbortController(); },
	active: () => depth > 0,
};

const RECORDED: Record<string, string[]> = {
	"github-copilot.ts": ["loginGitHubCopilot", "loginGitHubCopilotHook", "refreshGitHubCopilotHook"],
	"cursor.ts": ["loginCursorHook", "refreshCursorHook", "cursorSessionHeaders", "extractCursorAccessTokenUserId"],
	"devin.ts": ["devinIdentityHook"],
	"devin-windsurf.ts": ["exchangeWindsurfCode"],
	"kiro.ts": ["loginKiroHook", "refreshKiroHook"],
	"zai.ts": ["zaiProjectTokenHook", "refreshZaiProjectTokenHook"],
	"openai-codex.ts": ["openAICodexProfileHook", "formatOpenAICodexTokenEndpointError", "createOpenAICodexAuthorizationUrl", "loginOpenAICodexDevice"],
	"muse-code.ts": ["parseMuseCodeCredential", "requestMuseCodeKey", "attachMuseCodeApiKey"],
	"xai-oauth.ts": ["validateXAIEndpoint", "validateXAIBillingEndpoint", "getXAITokenEndpoint", "extractXAIAccessTokenSubject", "fetchXAIOAuthIdentity", "buildXAICliBillingUrl", "getXAICliBillingHeaders"],
};

plugin({
	name: "record-flows",
	setup(build) {
		build.onLoad({ filter: /packages\/(ai\/src\/registry\/oauth\/[\w-]+|utils\/src\/fetch-retry)\.ts$/ }, async ({ path }) => {
			let source = await Bun.file(path).text();
			const file = path.split("/").at(-1)!;
			const flows = "(globalThis as any).__flows";
			source = source.replaceAll("Bun.sleep(", `${flows}.sleep(`).replaceAll("scheduler.wait(", `${flows}.wait(`);
			if (file === "device-code.ts") source = source.replace("\tif (!signal) {", `\tif (${flows}.active()) {\n\t\ttry { await ${flows}.wait(ms, { signal }); } catch { throw new AIError.LoginCancelledError(DEVICE_FLOW_CANCEL_MESSAGE); }\n\t\treturn;\n\t}\n\tif (!signal) {`);
			for (const name of RECORDED[file] ?? []) {
				source = source
					.replace(new RegExp(`export (async )?function ${name}\\(`), `export function ${name}(...args: any[]): any { return ${flows}.record("${name}", ${name}Real, args); }\n$1function ${name}Real(`)
					.replace(new RegExp(`export const ${name}: (\\w+) =`), `export const ${name}: any = (...args: any[]) => ${flows}.record("${name}", ${name}Real, args);\nconst ${name}Real: $1 =`);
			}
			return { contents: source, loader: "ts" };
		});
	},
});
