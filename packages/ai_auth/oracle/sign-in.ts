/**
 * Runs upstream's login and refresh engines against scripted answers and writes down what they ask, show and give.
 * Every provider whose rules use the api-key, oauth-code or device-code engine is there. Hooks are taken out of
 * the rules first (`withoutHooks`); `registry/sign_in_replay_tests.blood` does the same.
 *
 *     S=<scratch>; bun <omb>/packages/ai_google/oracle/upstream.ts <oh-my-pi checkout> $S; cd $S/upstream/packages/ai
 *     <omb>/scripts/offline HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s \
 *       XDG_CACHE_HOME=$S/home/h ORACLE_SCRATCH=$S bun <omb>/packages/ai_auth/oracle/sign-in.ts > <omb>/packages/ai_auth/fixtures/sign_in.jsonl
 *
 * `shorten.ts` keeps a part of it for the repository.
 *
 * Nothing goes to a network: `fetch` is replaced, and so is the server of the callback.
 */
import * as os from "node:os";
import { hideClients } from "./clients.ts";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("run this with a home directory inside ORACLE_SCRATCH");

const START = 1_790_000_000_000;
let now = START;
let requests: any[] = [];
let answers: any[] = [];
let events: any[] = [];

const RealDate = Date;
Date.now = () => now;
crypto.getRandomValues = ((a: Uint8Array) => { for (let i = 0; i < a.length; i++) a[i] = (i * 7 + 3) & 255; return a; }) as any;
crypto.randomUUID = (() => {
	const b = crypto.getRandomValues(new Uint8Array(16));
	b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
	const h = Buffer.from(b).toString("hex");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}) as any;
Bun.sleep = (async (ms: number) => { events.push(["sleep", ms]); now += ms; }) as any;
Bun.serve = ((o: any) => ({ port: o.port || 40000, stop() {} })) as any;
const scripted = async (input: any, init: any = {}) => {
	const headers = [...new Headers(init.headers)].sort((a, b) => (a[0] < b[0] ? -1 : 1));
	requests.push({ url: String(input), method: init.method ?? "GET", headers, body: init.body === undefined ? "" : String(init.body) });
	const a = answers.shift();
	if (!a) throw new Error("one request too many");
	if (a.after) now += a.after;
	if (a.error) throw Object.assign(new Error(a.error), a.code ? { code: a.code } : {});
	return new Response(a.body ?? "", { status: a.status ?? 200, headers: a.headers ?? {} });
};
globalThis.fetch = scripted as any;

const from = (path: string) => import(`${process.cwd()}/${path}`);
const { NativeOAuthCallback } = await import("@oh-my-pi/pi-natives");
Object.assign(NativeOAuthCallback.prototype, { start: async () => { throw new Error("no desktop here"); }, dispose: async () => {}, cancel() {} });
const { authProviders } = await from("../catalog/src/compat/auth.ts");
const { buildProviderDefinition } = await from("src/registry/build.ts");
const { classify } = await from("src/error/flags.ts");

const TOKEN_ENDPOINT = "https://auth.x.ai/oauth2/token";
function withoutHooks(v: any): any {
	if (Array.isArray(v)) return v.map(withoutHooks);
	if (v === null || typeof v !== "object") return v;
	if (typeof v.hook === "string") return { value: TOKEN_ENDPOINT };
	const out: any = {};
	for (const k in v) if (k !== "headersHook" && k !== "afterExchange" && k !== "afterRefresh") out[k] = withoutHooks(v[k]);
	return out;
}

const jwt = (payload: object) => `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;
const json = (body: any, status = 200, more: any = {}) => ({ status, body: JSON.stringify(body), headers: { "content-type": "application/json" }, ...more });
const text = (body: string, status = 200, more: any = {}) => ({ status, body, ...more });
const errorOf = (e: any): any => ({
	name: e.name, message: e.message, status: e.status, code: e.code, kind: e.kind, provider: e.provider, definitive: e.definitive, flags: classify(e),
	cause: e.cause ? errorOf(e.cause) : undefined,
});

let count = 0;
async function record(name: string, policy: any, kind: "login" | "refresh", c: any) {
	now = START; requests = []; events = []; answers = structuredClone(c.answers ?? []);
	const saved: any = {};
	for (const k in c.env ?? {}) { saved[k] = process.env[k]; process.env[k] = c.env[k]; }
	const pastes = [...(c.pastes ?? [])];
	const ctrl: any = {
		fetch: scripted,
		onProgress: (m: string) => events.push(["progress", m]),
		onAuth: (i: any) => events.push(["auth", i.url, (i.launchUrl ?? "").replace(/:\d+\/launch$/, ":PORT/launch"), i.instructions ?? null]),
	};
	if (c.prompt !== undefined) ctrl.onPrompt = async (p: any) => { events.push(["prompt", p.message, p.placeholder ?? null, p.allowEmpty === true]); return c.prompt; };
	if (c.pastes) ctrl.onManualCodeInput = async () => pastes.shift() ?? new Promise(() => {});
	if (c.aborted) ctrl.signal = AbortSignal.abort();
	const def = buildProviderDefinition(withoutHooks(policy));
	let result: any, error: any;
	try {
		result = kind === "login" ? await def.login(ctrl) : await def.refreshToken(c.credentials, ctrl.signal, c.reason);
	} catch (e) { error = errorOf(e); }
	for (const k in saved) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
	console.log(hideClients(JSON.stringify({ name: `${policy.id} ${kind}: ${name}`, provider: policy.id, kind, case: c, events, requests, result, error })));
	count++;
}

const REFUSALS: [string, any][] = [
	["401", text("invalid key", 401)], ["403", json({ error: { message: "no access", type: "permission_error" } }, 403)],
	["429", json({ error: "slow down" }, 429, { headers: { "Retry-After": "17", "content-type": "application/json" } })], ["503", text("", 503)],
	["denied model", json({ error: { code: "invalid_model", message: "no such model" } }, 401)], ["detail", json({ detail: { error_type: "authentication_error" } }, 401)],
	["network", { error: "fetch failed", code: "ECONNRESET" }], ["not json", text("<html>é", 500)],
];
const seenChecks = new Set<string>();

for (const policy of authProviders()) {
	if (policy.id.startsWith("anthropic")) continue;
	const rule = policy.login;
	if (rule?.kind === "api-key") {
		const v = withoutHooks(rule).validate;
		const good = json({ data: v?.model ? [{ id: "other" }, { id: v.model }] : [] });
		await record("a key", policy, "login", { prompt: "  test-key-1 \n", answers: v ? [good] : [] });
		await record("an empty answer", policy, "login", { prompt: "  " });
		if (v) await record("a refused key", policy, "login", { prompt: "test-key-2", answers: [text("invalid key", 401)] });
		const shape = JSON.stringify([rule.normalize, v?.kind, v?.optional, v?.trustForbidden, v?.maxTokensField, v?.tolerateModelDenied, v?.baseUrlEnv, !!v?.model]);
		if (seenChecks.has(shape)) continue;
		seenChecks.add(shape);
		await record("no prompts", policy, "login", {});
		await record("cancelled", policy, "login", { prompt: "test-key", aborted: true });
		for (const paste of ["Bearer test-key", "bearer", "BEARER  ", "bearertest", "bearer:x"]) await record(`paste ${JSON.stringify(paste)}`, policy, "login", { prompt: paste, answers: [good] });
		if (!v) continue;
		for (const [name, answer] of REFUSALS) await record(name, policy, "login", { prompt: "test-key", answers: [answer] });
		if (v.model) for (const body of ["not json", '{"data":{"id":"x"}}', '{"data":[{"name":"x"},null,7]}', "null", '{"data":[]}']) await record(`list ${body}`, policy, "login", { prompt: "test-key", answers: [text(body)] });
		if (v.baseUrlEnv) for (const base of ["https://own.example/", "https://own.example/v1//", "  ", " https://own.example "]) await record(`base ${JSON.stringify(base)}`, policy, "login", { prompt: "test-key", env: { [v.baseUrlEnv]: base }, answers: [good] });
	}

	/** An answer of a token endpoint that fits the credential map. */
	const tokens = (map: any, more: any = {}) => {
		const body: any = {};
		const put = (path: string | undefined, value: any) => { if (!path) return; const keys = path.split("."); let at = body; for (const k of keys.slice(0, -1)) at = at[k] ??= {}; at[keys.at(-1)!] = value; };
		for (const key in map) if (map[key]?.path && key !== "expires") put(map[key].path, `test-${key}`);
		if (map.expires.mode === "seconds") put(map.expires.path, 3600);
		if (map.expires.mode === "timestamp") put(map.expires.path, "2027-01-02T03:04:05Z");
		if (map.expires.fromPath) put(map.expires.fromPath, 1_789_000_000);
		if (map.expires.mode === "jwt" || map.accountId?.claim) put(map.access.path, jwt({ sub: "jwt-sub", user_id: "", exp: 1_800_000_000 }));
		return { ...body, ...more };
	};
	const who = json({ sub: "user-1", email: "someone@example.com" });
	const failures = (map: any): [string, any[]][] => [
		["refused", [json({ error: "invalid_grant", error_description: "gone" }, 400)]], ["refused with a type", [json({ error: { type: "invalid_client", message: "x" } }, 401)]],
		["html", [text("<html>busy</html>", 502)]], ["cut", [text('{"access_token":"test-', 200)]], ["empty", [text("", 200)]], ["null", [text("null", 200)]], ["list", [text("[1,2]", 200)]],
		["envelope", [json({ code: 500, msg: "no such code", success: false })]], ["long", [text("x".repeat(700), 500)]],
		["network", [{ error: "fetch failed", code: "ECONNRESET" }]],
		["no expiry", [json((() => { const b = tokens(map); if (map.expires.path) delete b[map.expires.path]; return b; })()), who]],
		["text expiry", [json((() => { const b = tokens(map); if (map.expires.path) b[map.expires.path] = "soon"; return b; })()), who]],
		["numbers", [json((() => { const b = tokens(map); for (const k in b) if (typeof b[k] === "string" && k !== map.access.path) b[k] = 12.5; return b; })()), who]],
	];

	if (rule?.kind === "oauth-code") {
		const good = [json(tokens(rule.credential)), who];
		const state = { hex: "030a11181f262d343b424950575e656c", uuid: "030a1118-1f26-4d34-bb42-4950575e656c", none: "other" }[rule.state as string];
		await record("a code", policy, "login", { pastes: ["test-code"], answers: good });
		await record("an address", policy, "login", { pastes: [" ", `http://x.example/cb?state=wrong&code=c0`, "code=c1&state=wrong", `https://x.example/cb?code=a%20b%2B&state=${state}`], answers: good });
		await record("a code with a state", policy, "login", { pastes: [`c2#${state}`], answers: good });
		await record("the provider said no", policy, "login", { pastes: [`?error=access_denied&state=${state}`, "c3"], answers: good });
		await record("cancelled", policy, "login", { pastes: ["test-code"], aborted: true, answers: good });
		for (const [name, a] of failures(rule.credential)) await record(name, policy, "login", { pastes: ["test-code"], answers: a });
		if (rule.pasteKey) for (const a of [json({}), text("revoked", 401)]) await record(`a key, ${a.status}`, policy, "login", { pastes: [`${rule.pasteKey.prefix}test`], answers: [a] });
		if (rule.userinfo) for (const [name, a] of [["503", text("", 503)], ["text", text("hello")], ["network", { error: "fetch failed" }], ["numbers", json({ sub: 77, email: "" })]] as [string, any][]) await record(`userinfo ${name}`, policy, "login", { pastes: ["test-code"], answers: [good[0], a] });
		const redirectEnv = rule.callback.redirectUri?.env?.[0];
		if (redirectEnv) for (const uri of ["http://127.0.0.1:40111/own?x=1", "https://login.example.com/cb", "not a uri", "https://localhost:8443/callback", "ftp://x.example/", " "]) await record(`redirect ${uri}`, policy, "login", { pastes: ["test-code"], env: { [redirectEnv]: uri }, answers: good });
		for (const field of ["clientId", "baseUrl", "authUrl", "authorizeUrl"]) for (const name of rule[field]?.env ?? []) await record(`with ${name}`, policy, "login", { pastes: ["test-code"], env: { [name]: field === "clientId" ? " own-client " : "https://own.example//" }, answers: good });
		if (rule.token.url.env) await record(`with ${rule.token.url.env[0]}`, policy, "login", { pastes: ["test-code"], env: { [rule.token.url.env[0]]: "https://own.example/token" }, answers: good });
	}
	if (rule?.kind === "device-code") {
		const device = (more: any = {}) => json({ device_code: "test-device", user_code: "ABCD-EFGH", verification_uri: "https://x.example/activate", verification_uri_complete: "https://x.example/activate?user_code=ABCD-EFGH", expires_in: 600, interval: 2, ...more });
		const good = [json(tokens(rule.credential)), who];
		const pending = json({ error: "authorization_pending" }, 400), slow = json({ error: "slow_down" }, 400);
		await record("at once", policy, "login", { answers: [device(), ...good] });
		await record("pending, slower", policy, "login", { answers: [device(), pending, slow, pending, slow, ...good] });
		await record("no interval, no whole address", policy, "login", { answers: [device({ interval: undefined, expires_in: undefined, verification_uri_complete: "" }), pending, ...good] });
		await record("a short interval", policy, "login", { answers: [device({ interval: 0.2 }), pending, ...good] });
		await record("expires", policy, "login", { answers: [device({ expires_in: 5 }), pending, pending, pending, pending] });
		await record("expires slowly", policy, "login", { answers: [device({ expires_in: 5 }), slow, slow, slow] });
		await record("an answer after the end", policy, "login", { answers: [device({ expires_in: 5 }), { ...good[0], after: 9000 }, who] });
		await record("a failure after the end", policy, "login", { answers: [device({ expires_in: 5 }), { ...json({ error: "access_denied" }, 400), after: 9000 }] });
		for (const [name, a] of [["expired", json({ error: "expired_token" }, 400)], ["denied", json({ error: "access_denied" }, 403)], ["other", json({ error: "server_error", error_description: "try later" }, 500)], ["unknown", json({ error: { type: "x" } }, 400)], ["ok with an error", json({ error: null })], ["html", text("<html>", 502)], ["network", { error: "fetch failed" }], ["cut", text('{"access_token":')], ["empty", text("")]] as [string, any][])
			await record(name, policy, "login", { answers: [device(), a, who] });
		for (const [name, a] of [["no device code", device({ device_code: undefined })], ["no page", device({ verification_uri: 7 })], ["refused", json({ error: "invalid_client" }, 401)], ["html", text("<html>", 500)], ["network", { error: "fetch failed" }], ["empty", text("")]] as [string, any][])
			await record(`device ${name}`, policy, "login", { answers: [a] });
		await record("cancelled", policy, "login", { aborted: true, answers: [device(), ...good] });
		for (const name of rule.baseUrl?.env ?? []) await record(`with ${name}`, policy, "login", { env: { [name]: " https://own.example/ " }, answers: [device(), ...good] });
		if (rule.baseUrl?.env) await record("with all hosts", policy, "login", { env: Object.fromEntries(rule.baseUrl.env.map((n: string, i: number) => [n, `https://own${i}.example`])), answers: [device(), ...good] });
	}
	if (policy.refresh?.kind === "request") {
		const map = policy.refresh.credential;
		const credentials = { refresh: "test-refresh-old", access: "test-access-old", expires: 5, email: "old@example.com", accountId: "old" };
		const good = [json(tokens(map)), who];
		await record("new tokens", policy, "refresh", { credentials, answers: good });
		await record("after a 401", policy, "refresh", { credentials, reason: "auth-recovery", answers: good });
		await record("for a report", policy, "refresh", { credentials, reason: "usage-probe", answers: good });
		await record("no new refresh token", policy, "refresh", { credentials, answers: [json((() => { const b = tokens(map); delete b.refresh_token; return b; })()), who] });
		await record("invalid scope", policy, "refresh", { credentials, answers: [json({ error: "invalid_scope" }, 400), ...good] });
		await record("cancelled", policy, "refresh", { credentials, aborted: true, answers: good });
		for (const [name, a] of failures(map)) await record(name, policy, "refresh", { credentials, answers: a });
		for (const name of [...(rule?.clientId?.env ?? []), ...(rule?.callback?.redirectUri?.env ?? [])]) await record(`with ${name}`, policy, "refresh", { credentials, env: { [name]: "https://own.example/x" }, answers: good });
		for (const name of [...(rule?.baseUrl?.env ?? []), ...(rule?.authUrl?.env ?? [])]) await record(`with ${name}`, policy, "refresh", { credentials, env: { [name]: "https://own.example//" }, answers: good });
	}
}
process.stderr.write(`${count} cases\n`);
process.exit(0);
