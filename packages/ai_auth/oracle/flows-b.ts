/**
 * Runs upstream's logins of single providers against scripted answers and writes down what they ask, show and give.
 * `oauth/flows_b_tests.blood` makes the same logins.
 *
 *     S=<scratch>; bun <omb>/packages/ai_google/oracle/upstream.ts <oh-my-pi checkout> $S; cd $S/upstream/packages/ai
 *     <omb>/scripts/offline HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s \
 *       XDG_CACHE_HOME=$S/home/h ORACLE_SCRATCH=$S bun <omb>/packages/ai_auth/oracle/flows-b.ts > <omb>/packages/ai_auth/fixtures/flows_b.jsonl
 *
 * `shorten.ts` keeps a part of it for the repository.
 *
 * Nothing goes to a network: `fetch` is replaced. The callback server listens on this machine but nobody calls it.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { hideClients } from "./clients.ts";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("run this with a home directory inside ORACLE_SCRATCH");

const START = 1_790_000_000_000;
let now = START;
let requests: any[] = [];
let answers: any[] = [];
let events: any[] = [];
let abort = new AbortController();
let abortAt = "";

Date.now = () => now;
crypto.getRandomValues = ((a: Uint8Array) => { for (let i = 0; i < a.length; i++) a[i] = (i * 7 + 3) & 255; return a; }) as any;
Bun.sleep = (async (ms: number) => { events.push(["sleep", ms]); now += ms; }) as any;
const reached = (point: string) => { if (abortAt === point) abort.abort(); };

/** The proof without what is random in it: its signature, and its key while one is being made. */
const proofOf = (proof: string, keyed: boolean) => {
	const [header, claims] = proof.split(".").slice(0, 2).map(s => JSON.parse(Buffer.from(s, "base64url").toString()));
	if (!keyed) { header.jwk.x = "X"; header.jwk.y = "Y"; }
	return `${JSON.stringify(header)}.${JSON.stringify(claims)}`;
};
const portless = (s: any) => String(s).replace(/(127\.0\.0\.1(?::|%3A))\d+/g, "$1PORT");
let keyed = false;
const scripted = async (input: any, init: any = {}) => {
	const headers = [...new Headers(init.headers)].map(([k, v]) => [k, k === "dpop" ? proofOf(v, keyed) : v]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
	requests.push({ url: String(input), method: init.method ?? "GET", headers, body: init.body === undefined ? "" : portless(String(init.body)), redirect: init.redirect ?? "follow" });
	reached(`fetch ${requests.length}`);
	if (init.signal?.aborted) throw init.signal.reason;
	const a = answers.shift();
	if (!a) throw new Error("one request too many");
	if (a.error) throw a.name === "AbortError" ? new DOMException(a.error, "AbortError") : Object.assign(new TypeError(a.error), a.code ? { code: a.code } : {});
	const body = a.breaks
		? new ReadableStream({ pull(c) { c.error(Object.assign(new TypeError(a.breaks), { code: "ECONNRESET" })); } })
		: a.base64 !== undefined ? Buffer.from(a.base64, "base64") : [204, 304].includes(a.status) ? null : (a.body ?? "");
	const response = new Response(body, { status: a.status ?? 200, headers: a.headers ?? [] });
	// Bun's `fetch` reads an empty body as `null`; a `Response` made here would refuse it.
	if (body === "") response.json = async () => { await response.text(); return null; };
	return response;
};
globalThis.fetch = scripted as any;

const from = (file: string) => import(`${process.cwd()}/src/${file}`);
const { classify } = await from("error/flags.ts");
const { getAgentDir } = await import("@oh-my-pi/pi-utils");
const flows: Record<string, (ctrl: any) => Promise<any>> = {
	kilo: (await from("registry/oauth/kilo.ts")).loginKilo,
	xiaomi: (await from("registry/oauth/xiaomi.ts")).loginXiaomi,
	otari: (await from("registry/oauth/otari.ts")).loginOtari,
	"alibaba-token-plan": (await from("registry/oauth/alibaba-token-plan.ts")).loginAlibabaTokenPlan,
	"alibaba-coding-plan": (await from("registry/oauth/alibaba-coding-plan.ts")).loginAlibabaCodingPlan,
	"cloudflare-ai-gateway": (await from("registry/oauth/cloudflare-ai-gateway.ts")).loginCloudflareAiGateway,
	"cloudflare-workers-ai": (await from("registry/oauth/cloudflare-workers-ai.ts")).loginCloudflareWorkersAi,
	perplexity: (await from("registry/oauth/perplexity.ts")).loginPerplexity,
	mistral: (await from("registry/oauth/mistral-vibe.ts")).loginMistralVibeSignIn,
	snowflake: (await from("registry/oauth/snowflake.ts")).loginSnowflake,
	"google-ai-ultra": (await from("registry/oauth/google-ai-ultra.ts")).loginGoogleAiUltra,
	"antigravity-cli": (await from("registry/oauth/antigravity-cli.ts")).loginAntigravityCli,
};
const { GoogleTokenEndpoint, refreshGoogleAiUltra, signOutGoogleAiUltra } = await from("registry/oauth/google-ai-ultra.ts");
const { importDpopKey, parseDpopPrivateJwk } = await from("registry/oauth/dpop.ts");
const { refreshSnowflakeToken } = await from("registry/oauth/snowflake.ts");
const { refreshAgyCredentials, parseAgyStoredCredentials, AGY_OAUTH_CLIENT_ID } = await from("providers/antigravity-cli/credentials.ts");
const { updateAgyBinary, ensureAgyInstalled } = await from("providers/antigravity-cli/binary.ts");
const agy = await from("registry/oauth/antigravity-cli.ts");
const { normalizeSnowflakeAccountUrl, snowflakeTransport } = await from("registry/snowflake.ts");
const { requireCoreWeaveProjectHeaders } = await from("registry/oauth/coreweave.ts");
const { resolveXiaomiRequestBaseUrl } = await from("registry/oauth/xiaomi.ts");

const errorOf = (e: any): any => ({
	name: e.name, message: portless(String(e.message)), status: e.status, code: e.code, kind: e.kind, provider: e.provider, definitive: e.definitive, flags: classify(e),
});
const RECONSENT = path.join(getAgentDir(), "google-ai-ultra-reconsent.json");
fs.mkdirSync(getAgentDir(), { recursive: true });

let count = 0;
const seen = new Set<string>();
async function record(flow: string, name: string, c: any, run?: (ctrl: any) => Promise<any>) {
	const id = `${flow}: ${name}`;
	if (seen.has(id)) throw new Error(`two cases are called ${id}`);
	seen.add(id);
	now = START; requests = []; events = []; answers = structuredClone(c.answers ?? []); abort = new AbortController(); abortAt = c.abort ?? "";
	const saved: any = {};
	for (const k in c.env ?? {}) { saved[k] = process.env[k]; process.env[k] = c.env[k]; }
	if (c.note !== undefined) fs.writeFileSync(RECONSENT, c.note); else fs.rmSync(RECONSENT, { force: true });
	const typed = [...(c.typed ?? [])];
	let prompts = 0;
	let address = "";
	const ctrl: any = {
		fetch: scripted,
		onProgress: (m: string) => events.push(["progress", m]),
		onAuth: (i: any) => { address = i.url; events.push(["auth", portless(i.url), i.instructions ?? null]); reached("auth"); },
	};
	if (c.typed) ctrl.onPrompt = async (p: any) => {
		events.push(["prompt", p.message, p.placeholder ?? null, p.allowEmpty === true, p.secret === true]);
		reached(`prompt ${++prompts}`);
		return typed.shift() ?? "";
	};
	if (c.paste !== undefined) ctrl.onManualCodeInput = async () => {
		const at = new URL(address).searchParams;
		return c.paste.replace("{redirect}", at.get("redirect_uri") ?? "").replace("{state}", at.get("state") ?? "");
	};
	if (c.browser !== undefined) ctrl.onBrowserSession = async (r: any) => { events.push(["browser", r.url, r.cookieNames]); reached("browser"); return c.browser; };
	if (c.abort) ctrl.signal = abort.signal;
	reached("start");
	let result: any, error: any;
	try { result = await (run ?? flows[flow])(ctrl); } catch (e) { error = errorOf(e); }
	if (result?.dpopKey && !keyed) result = { ...result, dpopKey: "made" };
	for (const k in saved) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
	const note = fs.existsSync(RECONSENT) ? fs.readFileSync(RECONSENT, "utf8") : undefined;
	console.log(hideClients(JSON.stringify({ name: id, flow, case: c, events, requests, result, error, note })));
	count++;
}
/** A function without a login around it. */
function call(fn: string, input: any, f: () => any, env: any = {}) {
	const saved: any = {};
	for (const k in env) { saved[k] = process.env[k]; process.env[k] = env[k]; }
	let result: any, error: any;
	try { result = f(); } catch (e: any) { error = { name: e.name, message: e.message }; }
	for (const k in saved) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
	console.log(hideClients(JSON.stringify({ name: `${fn} ${JSON.stringify(input)}`, fn, input, env, result, error })));
	count++;
}

const json = (body: any, status = 200, headers: [string, string][] = []) => ({ status, body: JSON.stringify(body), headers: [["content-type", "application/json"], ...headers] });
const text = (body: string, status = 200) => ({ status, body });
const network = { error: "fetch failed", code: "ECONNRESET" };
const jwt = (payload: any) => `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;

/** Ways in which one answer of a login can go wrong. */
function spoiled(good: any): [string, any][] {
	const body = good.body ? JSON.parse(good.body) : {};
	const out: [string, any][] = [
		["no answer", network], ["a body that breaks off", { status: 200, breaks: "The socket connection was closed unexpectedly." }],
		["a refusal that breaks off", { status: 400, breaks: "The socket connection was closed unexpectedly." }],
		["cut", { ...good, body: (good.body ?? "{").slice(0, Math.max(1, (good.body ?? "").length >> 1)) }], ["empty", text("")], ["html", text("<html>busy</html>")], ["list", text("[]")], ["object", text("{}")],
	];
	for (const status of [400, 401, 403, 404, 410, 429, 500, 503]) {
		out.push([`${status} in JSON`, json({ error: "invalid_grant", error_description: "it is gone", text: "no luck", status: "bad", error_code: "x1", access_token: "test-leak" }, status)]);
	}
	for (const status of [400, 503]) out.push([`${status} without a body`, text("", status)], [`${status} in html`, text("<html>é</html>", status)]);
	for (const key in body) for (const value of [undefined, null, "", 0, -5, 12.5, "other", []]) {
		out.push([`${key} ${value === undefined ? "missing" : JSON.stringify(value)}`, { ...good, body: JSON.stringify({ ...body, [key]: value }) }]);
	}
	return out;
}
/** A login, with each of its answers spoiled in turn. */
async function sweep(flow: string, name: string, c: any, run?: any, from = 0) {
	await record(flow, name, c, run);
	for (let i = from; i < c.answers.length; i++) for (const [how, answer] of spoiled(c.answers[i])) {
		await record(flow, `${name}, answer ${i + 1} ${how}`, { ...c, answers: [...c.answers.slice(0, i), answer, ...c.answers.slice(i + 1)] }, run);
	}
}
async function aborts(flow: string, c: any, points: string[], run?: any) { for (const p of points) await record(flow, `cancelled at ${p}`, { ...c, abort: p }, run); }

// --- keys that are pasted ---
for (const [flow, typed] of [["cloudflare-ai-gateway", [" cfut-test ", " account ", " gateway "]], ["cloudflare-workers-ai", ["cfut-test", "account"]]] as [string, string[]][]) {
	await record(flow, "a login", { typed });
	await record(flow, "no prompts", {});
	for (let i = 0; i < typed.length; i++) await record(flow, `blank answer ${i + 1}`, { typed: typed.map((t, at) => (at === i ? "  " : t)) });
	await aborts(flow, { typed }, ["start", "auth", ...typed.map((_, i) => `prompt ${i + 1}`)]);
}
const models = json({ data: [] });
await record("otari", "no prompts", {});
for (const typed of [["", " tk_test "], ["2", "tk_test"], ["3", "https://otari.example.com/api/v1/", "tk_test"], ["3", " // "], ["9", "tk_test"], ["1", " "]]) await record("otari", JSON.stringify(typed), { typed, answers: [models] });
for (const base of ["https://own.example/api/v1//", "  ", "https://api.otari.ai/api/v1"]) await record("otari", `OTARI_BASE_URL ${JSON.stringify(base)}`, { typed: ["tk_test"], env: { OTARI_BASE_URL: base }, answers: [models] });
await aborts("otari", { typed: ["3", "https://o.example", "tk_test"], answers: [models] }, ["start", "prompt 1", "prompt 2", "auth", "prompt 3"]);
await record("otari", "a refused key", { typed: ["1", "tk_test"], answers: [text("no such user", 401)] });

await record("alibaba-token-plan", "no prompts", {});
for (const typed of [
	["1", " sk-sp-test "], ["2", "sk-sp-test"], ["3", "https://token-plan.example.com/v1/", "sk-sp-test"], ["3", "/"], ["", ""], ["1", "sk-sp-test", "Cookie: a=1; b=2"], ["1", "sk-sp-test", "cookie:   a=1"],
	["1", "sk-sp-test", "5123456789012345"], ["2", "sk-sp-test", "=x; y=; z"], ["2", "sk-sp-test", "=x; y=1"], ["1", "sk-sp-test", " Cookie: "], ["1", "sk-sp-test", "a = b"],
]) await record("alibaba-token-plan", JSON.stringify(typed), { typed, answers: [models] });
await aborts("alibaba-token-plan", { typed: ["3", "https://t.example", "sk-sp-test", ""], answers: [models] }, ["start", "prompt 1", "prompt 2", "auth", "prompt 3", "prompt 4"]);
await record("alibaba-token-plan", "a refused key", { typed: ["1", "sk-sp-test"], answers: [text("no", 403)] });

await record("alibaba-coding-plan", "no prompts", {});
for (const typed of [["1", "sk-test"], ["2", " sk-test "], ["", "sk-test"], ["3", "https://my-proxy.com/v1///", "sk-test"], ["3", ""], ["1", ""]]) await record("alibaba-coding-plan", JSON.stringify(typed), { typed, answers: [json({})] });
await aborts("alibaba-coding-plan", { typed: ["3", "https://t.example", "sk-test"], answers: [models] }, ["start", "prompt 1", "prompt 2", "auth", "prompt 3"]);
await record("alibaba-coding-plan", "a refused key", { typed: ["1", "sk-test"], answers: [text("no", 401)] });

await record("xiaomi", "no prompts", {});
await record("xiaomi", "a blank key", { typed: [" "] });
await sweep("xiaomi", "an ordinary key", { typed: [" sk-test-key "], answers: [json({})] });
for (const typed of [["tp-test"], ["ttp-test"]]) await record("xiaomi", JSON.stringify(typed), { typed, answers: [json({})] });
const refused = text("Invalid API Key", 401);
const late = { error: "Regional timeout", name: "AbortError" };
for (const [name, list] of [["401 twice", [refused, refused, json({})]], ["late twice", [late, late, json({})]], ["401 everywhere", [refused, refused, refused]], ["late everywhere", [late, late, late]],
	["400 at first", [json({ error: { type: "bad", message: "Unsupported model" } }, 400)]], ["a leak", [json({ api_key: "sk-test-1", nested: { password: "p\"q" }, n: { token: 5 } }, 400)]]] as [string, any[]][]) await record("xiaomi", name, { typed: ["tp-test"], answers: list });
await aborts("xiaomi", { typed: ["tp-test"], answers: [refused, json({})] }, ["start", "auth", "prompt 1", "fetch 1", "fetch 2"]);

// --- codes ---
const kiloStart = json({ code: "ABC 1/2", verificationUrl: "https://kilo.ai/verify", expiresIn: 12 });
const approved = json({ status: "approved", token: "test-kilo" });
await sweep("kilo", "a login", { answers: [kiloStart, approved] });
const pending = text("", 202);
for (const [name, list] of [["waits", [pending, json({ status: "pending" }), approved]], ["expires", [pending, pending, pending, pending]], ["denied", [json({ status: "denied" })]], ["expired", [json({ status: "expired" })]], ["approved without a token", [json({ status: "approved" }), approved]]] as [string, any[]][]) await record("kilo", name, { answers: [kiloStart, ...list] });

const soon = new Date(START + 60_000).toISOString();
const vibeStart = json({ process_id: "proc/1", sign_in_url: "https://console.mistral.ai/codestral/cli/authenticate?process_id=proc-1", poll_url: "https://console.mistral.ai/api/vibe/sign-in/proc-1", expires_at: soon });
const completed = json({ status: "completed", exchange_token: "xt-1", message: "well done" });
const minted = json({ api_key: "test-vibe" });
await sweep("mistral", "a login", { answers: [vibeStart, completed, minted] });
await sweep("mistral", "a login after a failure", { answers: [vibeStart, text("", 503), completed, minted, minted] }, undefined, 1);
for (const [name, list] of [
	["pending", [json({ status: "pending" }), completed, minted]], ["two failures", [network, json([]), completed, minted]], ["three failures", [json({}, 503), network, json({}, 503), completed]], ["three network failures", [network, network, network]],
	["failures apart", [network, network, json({ status: "pending" }), network, network, completed, minted]], ["three broken answers", [text("x"), text("x"), text("x")]],
	["throttled", [json({}, 429, [["retry-after-ms", "50"]]), json({}, 429, [["Retry-After", "600"]]), json({ status: "pending" }), completed, minted]], ["throttled without a time", [json({}, 429), json({}, 429), completed, minted]],
	["denied", [json({ status: "denied" })]], ["expired", [json({ status: "expired" })]], ["an error", [json({ status: "error" })]], ["an error with a text", [json({ status: "error", message: "oh no" })]], ["an unknown state", [json({ status: "odd" })]],
	["a workspace without keys", [completed, json({ error_code: 9004 }, 403)]], ["another 403", [completed, json({ error_code: 9005 }, 403)]], ["never approved", Array(25).fill(json({ status: "pending" }))],
	["throttled to the end", Array(25).fill(json({}, 429))],
] as [string, any[]][]) await record("mistral", name, { answers: [vibeStart, ...list] });
for (const [key, value] of [
	["sign_in_url", "https://evil.example/authenticate"], ["sign_in_url", "https://console.mistral.ai"], ["sign_in_url", "https://console.mistral.ai:443/a b?q=é"], ["sign_in_url", "https://user@console.mistral.ai/x"], ["sign_in_url", "http://console.mistral.ai/x"], ["sign_in_url", "nonsense"],
	["poll_url", "https://console.mistral.ai/api-evil/x"], ["poll_url", "https://console.mistral.ai/api"], ["poll_url", "https://console.mistral.ai/api/../x"], ["poll_url", "https://console.mistral.ai/apix/../api/y"],
	["expires_at", "yesterday"], ["expires_at", "2020-01-01T00:00:00Z"], ["process_id", "a b/ü"],
]) await record("mistral", `${key} ${value}`, { answers: [{ ...vibeStart, body: JSON.stringify({ ...JSON.parse(vibeStart.body), [key]: value }) }, completed, minted] });
await aborts("mistral", { answers: [vibeStart, completed, minted] }, ["fetch 1", "fetch 3"]);

// --- Perplexity ---
const secure = (...cookies: string[]): [string, string][] => cookies.map(c => ["set-cookie", `${c}; Path=/; HttpOnly; Secure`]);
const csrf = json({ csrfToken: "csrf-token" }, 200, secure("next-auth.csrf-token=csrf-cookie", "__cf_bm=cf-cookie"));
const mailed = json({}, 200, secure("next-auth.callback-url=callback-cookie"));
const quiet = { PI_AUTH_NO_BORROW: "1" };
const otp = { typed: [" user@example.com ", " 123456 "], env: quiet };
await sweep("perplexity", "a code by email", { ...otp, answers: [csrf, mailed, json({ token: "test-jwe", status: "success" })] });
await sweep("perplexity", "a challenge token", { ...otp, answers: [csrf, mailed, json({ challenge_token: "test-jwe", status: "success", text: "t", error_code: null })] }, undefined, 2);
const challenge = json({ challenge_token: "test-challenge", status: "totp_challenge_required" });
const totp = { typed: ["email", "user@example.com", "123456", " 654321 "], browser: "unused", env: quiet };
await sweep("perplexity", "an authenticator", { ...totp, answers: [csrf, mailed, challenge, json({ token: "test-jwe", status: "success" })] }, undefined, 3);
for (const cookie of [secure("next-auth.session-token=plain"), secure("next-auth.session-token=plain", "__Secure-next-auth.session-token=safe"), secure("next-auth.session-token="), secure("other=1")]) {
	await record("perplexity", `an authenticator and the cookies ${JSON.stringify(cookie.map(c => c[1]))}`, { ...totp, answers: [csrf, mailed, challenge, json({ redirect_url: "https://www.perplexity.ai/" }, 200, cookie)] });
}
await record("perplexity", "no authenticator code", { ...totp, typed: ["email", "user@example.com", "123456", " "], answers: [csrf, mailed, challenge] });
for (const claims of [{}, { exp: 1_800_000_000 }, { exp: "1800000000" }, { exp: 1.5 }, { name: "é", exp: 1_800_000_000 }]) await record("perplexity", `a JWT with ${JSON.stringify(claims)}`, { ...otp, answers: [csrf, mailed, json({ token: jwt(claims), status: "success" })] });
for (const typed of [[""], ["user@example.com", " "]]) await record("perplexity", `typed ${JSON.stringify(typed)}`, { env: quiet, typed, answers: [csrf, mailed] });
await record("perplexity", "no prompts", { env: quiet });
await record("perplexity", "looks for the app", { typed: [""] });
await record("perplexity", "cookies that go away", { ...otp, answers: [csrf, json({}, 200, [["set-cookie", "__cf_bm=; Max-Age=0"], ["set-cookie", "next-auth.csrf-token=new"], ["set-cookie", "x=1; Expires=Thu, 01 Jan 1970 00:00:00 GMT"], ["set-cookie", "y=a=b; expires=Wed, 01 Jan 2099 00:00:00 GMT"]]), json({ token: "test-jwe", status: "success" })] });
await record("perplexity", "a bad cookie", { ...otp, answers: [json({ csrfToken: "c" }, 200, [["set-cookie", "nonsense"]])] });
await aborts("perplexity", { ...otp, answers: [csrf, mailed, json({ token: "test-jwe", status: "success" })] }, ["start", "prompt 1", "prompt 2", "fetch 1", "fetch 3"]);
await aborts("perplexity", { ...totp, answers: [csrf, mailed, challenge, json({ token: "test-jwe", status: "success" })] }, ["prompt 3", "prompt 4"].map(p => p));
const session = json({ user: { email: " sso@example.com " } });
for (const answer of [" SSO ", ""]) await sweep("perplexity", `a browser after ${JSON.stringify(answer)}`, { env: quiet, typed: [answer], browser: " test-session ", answers: [session] });
for (const user of [{}, { email: null }, { email: " " }, { email: 5 }, "x"]) await record("perplexity", `a session of ${JSON.stringify(user)}`, { env: quiet, typed: [""], browser: "test-session", answers: [json({ user })] });
await record("perplexity", "a session of null", { env: quiet, typed: [""], browser: "test-session", answers: [text("null")] });
for (const browser of ["", "a; b=c", "a b"]) await record("perplexity", `the cookie ${JSON.stringify(browser)}`, { env: quiet, typed: ["sso"], browser, answers: [session] });
for (const answer of ["Vlad <vlad@example.com>", "phone", "a@b", "EMAIL"]) await record("perplexity", `the method ${answer}`, { env: quiet, typed: [answer, "u@example.com", ""], browser: "x", answers: [csrf, mailed] });

// --- Snowflake ---
const flake = { typed: [" MyOrg-My_Acct "], paste: "{redirect}?code=a%20b%2B&state={state}" };
const flakeTokens = json({ access_token: "test-access", refresh_token: "test-refresh", expires_in: 600 });
await sweep("snowflake", "a login", { ...flake, answers: [flakeTokens] });
await record("snowflake", "no prompts", {});
await record("snowflake", "a bad account", { typed: ["https://evil.test"] });
await record("snowflake", "declined", { ...flake, paste: "{redirect}?error=access_denied&state={state}" });
await record("snowflake", "a lifetime without end", { ...flake, answers: [text('{"access_token":"a","expires_in":1e308}')] });
await aborts("snowflake", { ...flake, answers: [flakeTokens] }, ["start", "prompt 1", "fetch 1"]);
const flakeLogin = { access: "old-access", refresh: "old-refresh", expires: 0, enterpriseUrl: "https://myorg-acct.snowflakecomputing.com", email: "a@example.com" };
const flakeRefresh = (credentials: any) => (ctrl: any) => refreshSnowflakeToken(credentials, ctrl.signal);
await sweep("snowflake-refresh", "a refresh", { credentials: flakeLogin, answers: [flakeTokens] }, flakeRefresh(flakeLogin));
for (const more of [{ refresh: " " }, { refresh: "", expires: START + 1 }, { refresh: "", expires: START }, { enterpriseUrl: undefined }, { enterpriseUrl: "https://evil.test" }]) {
	const credentials = { ...flakeLogin, ...more };
	await record("snowflake-refresh", JSON.stringify(more, (_k, v) => v === undefined ? "missing" : v), { credentials, answers: [flakeTokens] }, flakeRefresh(credentials));
}

// --- Google ---
const SCOPE = "https://www.googleapis.com/auth/generative-language.peruserquota";
const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const CLIENT = `194450317564-${atob("dWc2dmoyMjIxYWd0dDQ5MjAwb2hoNG9lYzJiM2hia2w=")}.apps.googleusercontent.com`;
const claims = { iss: "https://accounts.google.com", aud: CLIENT, exp: START / 1000 + 3600, nonce, sub: "109", email: "me@example.com" };
const grant = { access_token: "test-access", expires_in: 3599, token_type: "Bearer", refresh_token: "test-refresh", refresh_token_expires_in: 604_800, scope: `openid email ${SCOPE}`, id_token: jwt(claims) };
const google = { paste: "{redirect}?code=4/0Ab%2Bx&state={state}" };
await sweep("google-ai-ultra", "a login", { ...google, answers: [json(grant)] });
for (const note of ["{}", '{"email":"me@example.com"}', "damaged", '{"email":5}', "[]"]) await record("google-ai-ultra", `after the note ${note}`, { ...google, note, answers: [json(grant)] });
await record("google-ai-ultra", "without the plan, after a note", { ...google, note: "{}", answers: [json({ ...grant, scope: "openid email" })] });
await record("google-ai-ultra", "without a refresh token", { ...google, answers: [json({ ...grant, refresh_token: undefined })] });
for (const more of [{ iss: "accounts.google.com" }, { iss: "evil" }, { aud: "x" }, { exp: START / 1000 - 60 }, { exp: START / 1000 - 61 }, { exp: "9" }, { nonce: "x" }, { sub: "" }, { sub: 5 }, { email: "" }, { email: undefined }]) {
	await record("google-ai-ultra", `an ID token with ${JSON.stringify(more, (_k, v) => v === undefined ? "missing" : v)}`, { ...google, answers: [json({ ...grant, id_token: jwt({ ...claims, ...more }) })] });
}
for (const token of ["x", "a.b.c", "a..c", `a.${Buffer.from("null").toString("base64url")}.c`]) await record("google-ai-ultra", `the ID token ${token}`, { ...google, answers: [json({ ...grant, id_token: token })] });
for (const paste of ["{redirect}?error=access_denied&state={state}", "{redirect}?error=server_error&state={state}"]) await record("google-ai-ultra", `declined with ${paste}`, { paste });

keyed = true;
// The smallest key there is, whose point everybody knows.
const wide = (hex: string) => Buffer.from(hex.padStart(64, "0"), "hex").toString("base64url");
const key = {
	kty: "EC", crv: "P-256", x: wide("6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"), y: wide("4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5"), d: wide("1"),
};
const googleLogin = { access: "test-old", refresh: "test-stored", expires: START - 1, accountId: "109", email: "me@example.com", scope: "openid", dpopKey: key };
const fresh = json({ access_token: "test-new", expires_in: 3599, refresh_token: "test-rotated", scope: SCOPE }, 200, [["DPoP-Nonce", "n2"]]);
const ultraRefresh = (credentials: any) => async (ctrl: any) => {
	// The module's own endpoint remembers a clock offset; every case starts without one.
	const parsed = parseDpopPrivateJwk(credentials.dpopKey);
	if (!parsed) return refreshGoogleAiUltra(credentials, ctrl.signal);
	const got = await new GoogleTokenEndpoint().refresh(await importDpopKey(parsed), { refreshToken: credentials.refresh, nonce: credentials.dpopNonce }, ctrl.signal);
	return { ...credentials, access: got.tokens.access, expires: got.tokens.expires, refresh: got.tokens.refresh ?? credentials.refresh, scope: got.tokens.scope ?? credentials.scope, dpopNonce: got.nonce };
};
await sweep("google-refresh", "a refresh", { credentials: googleLogin, answers: [fresh] }, ultraRefresh(googleLogin));
const ask = (n: string) => json({ error: "use_dpop_nonce" }, 400, [["DPoP-Nonce", n]]);
const skew = (date?: string) => json({ error: "invalid_dpop_proof" }, 400, date ? [["Date", date]] : []);
const ahead = new Date(START + 7_200_400).toUTCString();
for (const [name, more, list] of [
	["a nonce", {}, [ask("n1"), fresh]], ["a stored nonce", { dpopNonce: "n0" }, [fresh]], ["two nonces", {}, [ask("n1"), ask("n2")]], ["a nonce that is not there", {}, [json({ error: "use_dpop_nonce" }, 400)]],
	["a stale nonce repeated", { dpopNonce: "n0" }, [json({ error: "use_dpop_nonce" }, 400), fresh]], ["another clock", {}, [skew(ahead), fresh]], ["another clock twice", {}, [skew(ahead), skew(ahead)]], ["a clock without a date", {}, [skew()]],
	["a nonce and a clock", {}, [ask("n1"), skew(ahead), fresh]], ["a nonce with 401", {}, [json({ error: "use_dpop_nonce" }, 401, [["DPoP-Nonce", "n1"]])]], ["ended", {}, [json({ error: "invalid_grant" }, 400)]], ["a refused client", {}, [json({ error: "unauthorized_client" }, 401)]],
	["no key", { dpopKey: undefined }, [fresh]], ["another curve", { dpopKey: { ...key, crv: "P-384" } }, [fresh]],
] as [string, any, any[]][]) {
	const credentials = { ...googleLogin, ...more };
	await record("google-refresh", name, { credentials, answers: list }, ultraRefresh(credentials));
}
await sweep("google-sign-out", "a sign-out", { credentials: googleLogin, answers: [json({})] }, (ctrl: any) => signOutGoogleAiUltra(googleLogin, { signal: ctrl.signal }).then(() => null));

// --- Antigravity ---
const agyLogin = { access: "test-old", refresh: "test-stored", expires: 5, accountId: "sub-1", email: "me@example.com" };
const agyFresh = json({ access_token: "test-new", expires_in: 3600, refresh_token: "test-rotated", id_token: jwt({ sub: "sub-1", email: "new@example.com" }) });
const agyRefresh = (credentials: any) => (ctrl: any) => refreshAgyCredentials(credentials, ctrl.signal);
await sweep("agy-refresh", "a refresh", { credentials: agyLogin, answers: [agyFresh] }, agyRefresh(agyLogin));
await aborts("agy-refresh", { credentials: agyLogin, answers: [agyFresh] }, ["start", "fetch 1"], agyRefresh(agyLogin));
for (const [name, more, body] of [
	["a short life", {}, { access_token: "a", expires_in: 20 }], ["a long life", {}, { access_token: "a", expires_in: 31_536_001 }], ["a year", {}, { access_token: "a", expires_in: 31_536_000 }], ["another account", {}, { access_token: "a", expires_in: 60, id_token: jwt({ sub: "sub-2" }) }],
	["an account at last", { accountId: undefined }, { access_token: "a", expires_in: 60, id_token: jwt({ sub: "sub-2" }) }], ["a broker's token", { refresh: "__remote__" }, {}], ["no token", { refresh: " " }, {}], ["the broker's token back", {}, { access_token: "a", expires_in: 60, refresh_token: "__remote__" }],
	["a broken ID token", {}, { access_token: "a", expires_in: 60, id_token: "a.b" }],
] as [string, any, any][]) {
	const credentials = { ...agyLogin, ...more };
	await record("agy-refresh", name, { credentials, answers: [json(body)] }, agyRefresh(credentials));
}
for (const code of ["invalid_client", "unauthorized_client", "slow_down"]) for (const status of [400, 401, 403]) await record("agy-refresh", `${code} with ${status}`, { credentials: agyLogin, answers: [json({ error: code }, status)] }, agyRefresh(agyLogin));

const stored = { auth_method: "consumer", id_token_email: "me@example.com", id_token: jwt({ sub: "sub-1", email: "jwt@example.com" }), token: { access_token: "test-access", refresh_token: "test-refresh", expiry: "2026-12-01T00:00:00.5Z", token_type: "Bearer" } };
const storedCases: any[] = [stored, null, 5, [], {}, { ...stored, auth_method: "enterprise" }, { ...stored, id_token: undefined }, { ...stored, id_token: "x", id_token_email: " " }, { ...stored, id_token: jwt({ sub: " ", email: 5 }) }, { ...stored, token: null }, { ...stored, token: [] }];
for (const key of ["access_token", "refresh_token", "expiry"]) for (const value of [undefined, null, "", " ", 5, "__remote__", "1969-01-01T00:00:00Z"]) storedCases.push({ ...stored, token: { ...stored.token, [key]: value } });
for (const v of storedCases) call("agy_stored", JSON.parse(JSON.stringify(v)), () => parseAgyStoredCredentials(JSON.parse(JSON.stringify(v))));

const good = `https://accounts.google.com/o/oauth2/auth?client_id=${AGY_OAUTH_CLIENT_ID}&x=1`;
for (const chunks of [
	[`open ${good}\n`], [`open ${good}`], ["open https://accounts.goo", `gle.com/o/oauth2/auth?client_id=${AGY_OAUTH_CLIENT_ID}`, "&x=2 now"], [`\x1b[1m${good}\x1b[0m`], ["nothing\nhere\n"], ["https://accounts.google.com/?client_id=other\n"], ["https://accounts.google.com/ x"],
	["https://accounts.google.com/a\n"], ["x".repeat(70_000)], [`${"line\n".repeat(20_000)}`, good], ["x".repeat(65_536)], ["é".repeat(40_000)], [`https://accounts.google.com/é?client_id=${AGY_OAUTH_CLIENT_ID} `], [],
]) call("agy_parser", chunks, () => { const p = new agy.AgyAuthUrlParser(); for (const c of chunks) { const u = p.push(c); if (u) return u; } return p.push("", true) ?? null; });
for (const input of ["  4/abc ", "", " ", "https://x.example/cb?code=a%20b&state=s", "HTTP://x.example/?code=1", "http://x.example/?state=1", "https://", "a\nb", "a\rb", "https://x.example/?code=a%0Ab", "code=5", "https://x.example/?code=%zz%41&code=2", "https://x.example/?co%64e=q+r"]) call("agy_code", input, () => agy.agyAuthorizationCode(input));

for (const input of [
	" MyOrg-My_Acct ", "xy12345.us-east-2.aws", "https://app.snowflake.com/myorg/my_acct/#/home", "https://xy12345.us-east-2.privatelink.snowflakecomputing.com/ui?q=1", "acct.snowflakecomputing.com:443", "http://acct.snowflakecomputing.com", "https://evil.test",
	"https://user@acct.snowflakecomputing.com", "https://acct.snowflakecomputing.com:8443", "https://acct.snowflakecomputing.com.evil.test", "bad/value", "acct\\name", "https://app.snowflake.com/myorg/bad%2Fname", "org..account", `${"a".repeat(64)}-acct`, `${"a".repeat(63)}`, "https://snowflakecomputing.com",
	"https://app.snowflake.com/org", "https://-acct.snowflakecomputing.com", "https://app.snowflake.com/us-east-1/xy12345/#/home", "https://app.snowflake.com/us-gov-west-1/xy12345", "https://app.snowflake.com:443/MyOrg/A_B?x#y", "acct.snowflakecomputing.com:8443", "acct.snowflakecomputing.cn", "https://acct.snowflakecomputing.cn", "", " ",
	"HTTPS://Acct.SnowflakeComputing.com/", "https://", "https:///x", "ftp://x", "acct?x", "acct#x", "\u212Acct", "https://acct.snowflakecomputing.com\nx/y", "https://acct.snowflakecomputing.com/a\nb", "1a://x", "a:443", ".snowflakecomputing.com", "https://app.snowflake.com", "https://app.snowflake.com/a?b/c", "é", "-a", "a-", "\\\\x", "https://a\\b",
]) call("snowflake_account", input, () => normalizeSnowflakeAccountUrl(input));
for (const input of ["", " ", "pat", " pat ", ' {"token":', '{"token":" "}', '{"token":123}', '{"token":"tok","enterpriseUrl":123}', '{"token":"tok","enterpriseUrl":""}', '{"token":"tok","enterpriseUrl":"https://evil.test"}', '{"token":"tok"}', '{"token":" tok ","enterpriseUrl":"a-b"}', '{"token":"tok","enterpriseUrl":"https://acct.snowflakecomputing.cn"}', "[1]", '"x"']) {
	call("snowflake_credential", input, () => {
		const model = { baseUrl: "https://snowflake-account.invalid/api" };
		const got: any = snowflakeTransport.prepareRequest!(model as any, { apiKey: input } as any);
		return got.model === model ? null : [got.options.apiKey, got.model.baseUrl.slice(0, -4)];
	}, { SNOWFLAKE_ACCOUNT: "from-env" });
}
for (const [provider, base, apiKey] of [
	["xiaomi", "https://api.xiaomimimo.com/v1", "tp-test"], ["xiaomi", "https://api.xiaomimimo.com/v1", "ttp-test"], ["xiaomi", "https://api.xiaomimimo.com/v1", "sk-test"], ["xiaomi", undefined, "tp-test"], ["xiaomi", "https://proxy.example.com/xiaomimimo.com/v1", "tp-test"],
	["xiaomi", "https://xiaomimimo.com.proxy.example/v1", "tp-test"], ["xiaomi", "https://token-plan-eu.xiaomimimo.com/v1", "tp-test"], ["xiaomi", "nonsense", "tp-test"], ["xiaomi", "", "tp-test"], ["xiaomi", "https://API.xiaomimimo.com:8443/x", "tp-test"], ["xiaomi", "https://api.xiaomimimo.com/v1", undefined],
	["xiaomi-token-plan-sgp", "https://api.xiaomimimo.com/v1", "tp-test"], ["xiaomi-token-plan-ams", "https://api.xiaomimimo.com/v1", "tp-test"], ["xiaomi-token-plan-cn", "https://api.xiaomimimo.com/v1", "ttp-test"], ["xiaomi-token-plan-us", "https://api.xiaomimimo.com/v1", "tp-test"], ["openai", "https://api.openai.com/v1", "tp-test"],
] as [string, any, any][]) call("xiaomi_base_url", [provider, base ?? null, apiKey ?? null], () => resolveXiaomiRequestBaseUrl({ provider, baseUrl: base }, apiKey) ?? null);
for (const env of [{ COREWEAVE_PROJECT: "team/project" }, {}, { WANDB_PROJECT: "p" }, { WANDB_PROJECT: "p", WANDB_ENTITY: "e" }, { WANDB_INFERENCE_PROJECT: " t/i " }]) call("coreweave", env, () => Object.entries(requireCoreWeaveProjectHeaders()), env);
for (const line of ["a=b", "a", "=b", "a=", "a=b=c", "a=%20x", "a=b; Max-Age=0", "a=b; Max-Age=-1", "a=b; Max-Age=10", "a=b; Max-Age=x", "a=b; Expires=Thu, 01 Jan 1970 00:00:00 GMT", "a=b; Expires=Wed, 01 Jan 2099 00:00:00 GMT", "a=b; Expires=junk", "a=b; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=100",
	"a=b; Max-Age=0; Expires=Wed, 01 Jan 2099 00:00:00 GMT", "a=b; max-age=0", "a b=c", "a=b;Max-Age=0", "a=b; Max-Age = 0", "a=b; Expires=0", "a=b; Expires=1970-01-01", "a,b=c", "a=b,c", "a=b; Max-Age=+0", "a=b; Max-Age=0x", "a=b; Max-Age=0; Max-Age=5", "a=b; Expires=Thu, 01-Jan-70 00:00:00 GMT",
	"a=b; Expires=\"Thu, 01 Jan 1970 00:00:00 GMT\"", "a=b;c;d=e", "a=b; Max-Age=99999999999999999999", "a=b; Max-Age=1.5", "a;b=c", "a=b; Expires=Sun Nov  6 08:49:37 1994", "a=b; Expires=1994-11-06T08:49:37Z", "a=b; Max-Age=0; Max-Age=x", "a=b; Max-Age=-", "ä=1", "a=b; Expires=", "ab", "a;", "=", "ä"]) {
	call("set_cookie", line, () => { const c = Bun.Cookie.parse(line); return [c.name, c.value, c.isExpired()]; });
}

// --- installing agy ---
const RELEASE = "https://storage.googleapis.com/antigravity-public/agy";
const payload = Buffer.from("#!/bin/sh\necho new\n");
const sha = (b: Buffer) => new Bun.CryptoHasher("sha512").update(b).digest("hex");
const archive = async (name: string) => Buffer.from(await (new Bun.Archive({ [name]: payload, "README.md": "r" }, { compress: "gzip" })).bytes());
const release = (more: any = {}) => json({ version: "1.2.0", url: RELEASE, sha512: sha(payload), ...more });
const bytes = (b: Buffer, headers: [string, string][] = []) => ({ status: 200, base64: b.toString("base64"), headers });
const installed = (version: string, checkedAt: number) => ({ [`${version}/agy`]: "old", "install.json": JSON.stringify({ version, checkedAt }) });
const listing = (root: string) => (fs.readdirSync(root, { recursive: true }) as string[]).filter(f => fs.statSync(path.join(root, f)).isFile()).sort().map(f => [f, (fs.statSync(path.join(root, f)).mode & 0o777).toString(8), fs.readFileSync(path.join(root, f), "utf8")]);
process.umask(0o022);
async function install(name: string, files: any, list: any[], ensure = false) {
	const root = fs.mkdtempSync(path.join(scratch!, "agy-"));
	for (const f in files) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), files[f]); }
	await record("agy-install", name, { files, answers: list, ensure }, async () => {
		const got = await (ensure ? ensureAgyInstalled : updateAgyBinary)(root, scripted);
		return { path: path.relative(root, got), files: listing(root).filter(f => f[0] !== "install.lock") };
	});
	fs.rmSync(root, { recursive: true });
}
await install("the first release", {}, [release(), bytes(payload)]);
const packed = await archive("antigravity");
await install("a packed release", {}, [release({ url: `${RELEASE}.tar.gz`, sha512: sha(packed) }), bytes(packed)]);
const other = await archive("something");
await install("a packed release without the program", {}, [release({ url: `${RELEASE}.tar.gz`, sha512: sha(other) }), bytes(other)]);
await install("an update keeps two releases", { "1.0.0/agy": "old", "notes/readme": "x", ...installed("1.1.0", 0) }, [release({ sha512: sha(payload).toUpperCase() }), bytes(payload)]);
await install("nothing new", installed("1.2.0", 0), [release()]);
await install("checked today", installed("1.1.0", START - 1000), []);
await install("checked today but gone", { "install.json": JSON.stringify({ version: "1.1.0", checkedAt: START - 1000 }) }, [release(), bytes(payload)]);
await install("installed", installed("1.1.0", START - 1000), [], true);
await install("a damaged record", { "install.json": "{" }, [release(), bytes(payload)]);
await install("an odd record", { "install.json": '{"version":"../x","checkedAt":1}' }, [release(), bytes(payload)]);
await install("another sum", {}, [release({ sha512: "0".repeat(128) }), bytes(payload)]);
await install("no release", {}, [text("", 404)]);
await install("no download", {}, [release(), text("", 403)]);
await install("no connection", {}, [network]);
for (const more of [{ version: "../../x" }, { version: 5 }, { url: "http://storage.googleapis.com/x" }, { url: "https://evil.example/x" }, { url: "nonsense" }, { sha512: "x" }, { sha512: undefined }]) await install(`a manifest with ${JSON.stringify(more, (_k, v) => v === undefined ? "missing" : v)}`, {}, [release(more)]);
await install("a manifest that is no JSON", {}, [text("<html>")]);

// --- signing in with a stand-in for agy ---
const program = (body: string) => `#!/bin/sh\n# $5 is the directory given as --gemini-dir.\n${body}`;
const write = (v: any) => `mkdir -p "$5/antigravity-cli"\nprintf '%s' '${typeof v === "string" ? v : JSON.stringify(v)}' > "$5/antigravity-cli/antigravity-oauth-token"\n`;
const show = `echo "Open this:"\necho "${good}"\nread code\n`;
const { id_token: _t, ...nameless } = { ...stored, id_token_email: undefined };
for (const [name, script, paste] of [
	["a login", `${show}[ "$code" = "4/abc" ] || exit 3\n${write(stored)}`, " 4/abc "], ["an address", `${show}[ "$code" = "a b" ] || exit 3\n${write(stored)}`, "https://x.example/cb?code=a%20b"],
	["its environment and arguments", `[ "$SSH_TTY$AGY_CLI_DISABLE_AUTO_UPDATE" = "omp-agy-file-auth1" ] && [ "$1 $2 $3 $4" = "acp --login --gemini-dir $4" ] && [ "$5 $6" = "--app-data-dir $4/antigravity-cli" ] || exit 9\nset -- a b c d "$4"\n${show}${write(stored)}`, "x"],
	["the address on stderr", `echo "${good}" >&2\nread code\n${write(stored)}`, "x"], ["a refusal", `${show}echo "bad code $code" >&2\nexit 1\n`, "secret-code"], ["no address", "echo hello\n", "x"], ["another client", 'echo "https://accounts.google.com/?client_id=other"\nread x\n', "x"],
	["no login file", show, "x"], ["a damaged login file", `${show}${write("{")}`, "x"], ["an enterprise login", `${show}${write({ ...stored, auth_method: "enterprise" })}`, "x"], ["a login without a name", `${show}${write(nameless)}`, "x"], ["a blank code", show, " "],
] as [string, string, string][]) {
	const file = path.join(scratch, "agy-stand-in");
	const body = name.startsWith("its environment") ? program(script) : program(script.replaceAll("$5", "$4"));
	fs.writeFileSync(file, body, { mode: 0o755 });
	await record("antigravity-cli", name, { script: body, paste }, async ctrl => {
		process.env.PI_AGY_PATH = file;
		const { getAntigravityCliDir } = await import("@oh-my-pi/pi-utils");
		const root = path.join(getAntigravityCliDir(), "gemini", "logins");
		fs.rmSync(root, { recursive: true, force: true });
		try { return await flows["antigravity-cli"](ctrl); } finally { delete process.env.PI_AGY_PATH; /* the second that `agy` gets to end by itself */ events = events.filter(e => e[0] !== "sleep"); events.push(["left", fs.readdirSync(root).length, (fs.statSync(root).mode & 0o777).toString(8)]); }
	});
	fs.rmSync(file);
}
console.error(`${count} cases`);
process.exit(0);
