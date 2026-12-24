/** Calls for `flows-a-preload.ts`: each flow as it should go, then with each answer broken in turn. */

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const flows = (globalThis as any).__flows;
const load = (name: string) => import(`${process.cwd()}/src/registry/oauth/${name}.ts`);

/** An answer: JSON with 200, or `{ status, body, headers }`, or `{ fail }`, or `{ hang: true }`. */
type Answer = any;
const raw = (status: number, body: unknown, headers: Record<string, string> = {}, statusText = "") => ({ __raw: true, status, body, headers, statusText });

function respond(a: Answer): any {
	if (a?.hang) return { hang: true };
	if (a?.__fail) throw Object.assign(new TypeError(a.__fail), { code: "ECONNRESET" });
	const r = a?.__raw ? a : raw(200, a);
	const text = typeof r.body === "string" ? r.body : r.body === undefined ? "" : JSON.stringify(r.body);
	return new Response(text, { status: r.status, statusText: r.statusText, headers: r.headers });
}

/** Answers by the end of the address (with the method before it, if given); the last of a list repeats. */
function server(answers: Record<string, Answer[]>): typeof fetch {
	const used: Record<string, number> = {};
	return (async (input: any, init: any) => {
		const url = String(input).split("?")[0]!;
		const key = Object.keys(answers).find(k => {
			const [method, end] = k.includes(" ") ? k.split(" ") : [undefined, k];
			return url.endsWith(end!) && (!method || method === (init?.method ?? "GET"));
		});
		if (!key) throw Object.assign(new Error("nobody is there"), { code: "ECONNREFUSED" });
		const list = answers[key]!;
		used[key] = (used[key] ?? 0) + 1;
		return respond(list[Math.min(used[key]!, list.length) - 1]);
	}) as typeof fetch;
}

const BROKEN: Answer[] = [
	raw(500, "Internal Server Error", {}, "Internal Server Error"), raw(503, { message: "slow down" }, { "retry-after": "2" }), raw(429, "", { "retry-after": "120" }),
	raw(401, { error: { code: "bad", message: "nope" } }), raw(400, { error: "invalid_grant", error_description: "gone" }, {}, "Bad Request"), raw(403, "<html>no</html>"), raw(404, ""),
	raw(200, ""), raw(200, "{\"cut\": \"of"), raw(200, "null"), raw(200, "[]"), raw(200, "{}"), raw(200, "\"text\""), raw(200, "7"), { __fail: "socket hang up" },
];

/** `answers` with the answer at each place broken in each way, and with each member missing or odd. */
function* variants(answers: Record<string, Answer[]>, hang: boolean): Generator<Record<string, Answer[]>> {
	yield answers;
	for (const key in answers) {
		const list = answers[key]!;
		for (let i = 0; i < list.length; i++) {
			const put = (a: Answer) => ({ ...answers, [key]: list.with(i, a) });
			for (const broken of hang ? [...BROKEN, { hang: true }] : BROKEN) yield put(broken);
			const good = list[i];
			if (!good || typeof good !== "object" || good.__raw || Array.isArray(good)) continue;
			for (const member in good) {
				const { [member]: _, ...rest } = good;
				yield put(rest);
				yield put({ ...good, [member]: null });
				yield put({ ...good, [member]: "" });
				if (typeof good[member] === "number") for (const odd of [0, -1, 1.5, "3"]) yield put({ ...good, [member]: odd });
			}
		}
	}
}

/** A 200 with JSON that is not what the answer should be. omb takes it for a failure in the two places
 * where upstream goes on without tokens or models: Cursor's poll, and the search for a Kiro key's region. */
const unread = (a: Answer) => a?.__raw && a.status === 200 && ["[]", "{}", "\"text\"", "7"].includes(a.body);

/** Runs one call; what it gives or throws is in the recording. */
async function run(answers: Record<string, Answer[]>, call: (fetch: typeof globalThis.fetch) => unknown, cancelAt?: string): Promise<void> {
	const before = globalThis.fetch;
	const mine = server(answers);
	globalThis.fetch = mine;
	if (cancelAt) flows.cancelNext(cancelAt);
	try {
		await call(mine);
	} catch {
		// Recorded.
	} finally {
		globalThis.fetch = before;
	}
}

const host = (fetch: typeof globalThis.fetch, ...answers: string[]) => ({
	fetch, onAuth() {}, onProgress() {},
	onPrompt: async () => { const a = answers.shift(); if (a === undefined) throw new Error("no more answers"); return a; },
});
const jwt = (claims: unknown) => `h.${Buffer.from(typeof claims === "string" ? claims : JSON.stringify(claims)).toString("base64url")}.s`;
const CANCELS = ["prompt:1", "prompt:2", "auth:1", "request:1", "request:2", "request:3", "request:4", "wait:1", "wait:2"];

// GitHub Copilot
{
	const { loginGitHubCopilotHook, loginGitHubCopilot, refreshGitHubCopilotHook } = await load("github-copilot");
	const good = {
		"/login/device/code": [{ device_code: "dc", user_code: "AB-12", verification_uri: "https://github.com/login/device", interval: 5, expires_in: 900 }],
		"/login/oauth/access_token": [{ error: "authorization_pending" }, { error: "slow_down", interval: 7 }, { access_token: "test-token" }],
		"/copilot_internal/user": [{ endpoints: { api: "https://api.business.githubcopilot.com/" }, token_based_billing: false }],
		"/policy": [{}],
	};
	for (const answers of variants(good, false)) await run(answers, f => loginGitHubCopilotHook(host(f, "")));
	const device = good["/login/device/code"][0]!;
	const polls = (...list: Answer[]) => ({ ...good, "/login/oauth/access_token": list });
	for (const list of [
		[{ error: "slow_down" }], [{ error: "slow_down", interval: 0 }, { access_token: "t" }], [{ error: "access_denied", error_description: "User denied" }], [{ error: "expired_token" }],
		[{ error: "x", error_description: 5 }], [{ error: "x", error_description: ["a", null, { b: 1 }] }], [{ error: 5 }], [{ access_token: 5 }, { access_token: "" }], [{ error: "authorization_pending" }],
	]) await run({ ...polls(...list), "/login/device/code": [{ ...device, expires_in: 60 }] }, f => loginGitHubCopilotHook(host(f, "")));
	for (const at of CANCELS) if (at !== "prompt:2") await run(good, f => loginGitHubCopilotHook(host(f, "")), at);
	for (const domain of ["github.com", "www.github.com", "https://GitHub.com/x", "company.ghe.com", "https://ghe.example.com:8443/a", " ghe.example.com ", "not a valid domain!!!://", "http://", "::", "bücher.example"]) {
		await run(good, f => loginGitHubCopilotHook(host(f, domain)));
	}
	await run(good, () => loginGitHubCopilotHook({}));
	await run({ ...good, "/policy": [raw(403, "no")] }, f => loginGitHubCopilotHook(host(f, "")));
	await run({ ...good, "/policy": [raw(400, { error: { code: "model_not_supported" } })] }, f => loginGitHubCopilotHook(host(f, "")));
	await run({ ...good, "/policy": [raw(400, { error: { code: "other" } })] }, f => loginGitHubCopilotHook(host(f, "")));
	await run({ ...good, "/policy": [raw(403, "no")] }, f => { const { onAuth, ...h } = host(f, ""); return loginGitHubCopilot({ ...h, onAuth, copilotIntegrationId: "vscode-chat" }); });
	process.env.COPILOT_INTEGRATION_ID = " my-client ";
	await run({ ...good, "/policy": [raw(403, "no")] }, f => loginGitHubCopilotHook(host(f, "")));
	delete process.env.COPILOT_INTEGRATION_ID;
	for (const c of [{ refresh: "r", access: "a", expires: 1 }, { refresh: "r", access: "a", expires: 1, enterpriseUrl: "ghe.example.com", apiEndpoint: "https://x.example", email: "a@example.com" }]) await run({}, () => refreshGitHubCopilotHook(c));
}

// Cursor
{
	const { loginCursorHook, refreshCursorHook, extractCursorAccessTokenUserId, cursorSessionHeaders } = await load("cursor");
	const access = jwt({ sub: "github|user_1", exp: 2_000_000_000 });
	const good = {
		"/auth/poll": [raw(404, ""), raw(404, ""), { accessToken: access, refreshToken: "r-1" }],
		"/GetMe": [{ authId: "github|user_1", email: " Ann@example.com " }],
	};
	for (const answers of variants(good, true)) if (!(answers["/auth/poll"] as any[]).some(a => a?.hang || (a?.accessToken !== undefined && !(a.accessToken && a.refreshToken)) || (a?.accessToken === undefined && !a?.__raw && !a?.__fail) || unread(a))) await run(answers, f => loginCursorHook(host(f)));
	for (const list of [[raw(500, "x")], [raw(500, "x"), raw(500, "x"), raw(404, ""), raw(500, "x"), good["/auth/poll"][2]], [raw(404, "")]]) await run({ ...good, "/auth/poll": list }, f => loginCursorHook(host(f)));
	const tokens = {
		"/oauth/token": [{ access_token: access, refresh_token: "r-2", shouldLogout: false }],
		"/GetMe": good["/GetMe"],
	};
	const old = { refresh: "r-1", access: "old", expires: 1 };
	for (const answers of variants(tokens, true)) await run(answers, () => refreshCursorHook(old));
	for (const answers of [{ access_token: "", shouldLogout: true }, { access_token: access, shouldLogout: "true" }, raw(400, { error: "x", access_token: "t" })]) if (!(answers as any).__raw) await run({ ...tokens, "/oauth/token": [answers] }, () => refreshCursorHook(old));
	await run(tokens, () => refreshCursorHook({ ...old, email: "b@example.com" }));
	for (const at of ["request:1", "request:2"]) await run(tokens, () => refreshCursorHook(old), at);
	const odd = [
		{ sub: "auth0|user_2", exp: 0 }, { sub: " auth0| user_3 |x", exp: -5 }, { sub: "plain" }, { sub: "|" }, { sub: "" }, { sub: 5, exp: "9" }, { exp: 1.5 }, "null", "[]", "nope", { sub: "ü|ü" },
	].map(jwt).concat(["", "a.b", "a..c", "a.!!.c", "a.e30.c", "a.e30=.c", "a.e30.c.d", "a.e.c"]);
	for (const token of odd) {
		await run({}, () => extractCursorAccessTokenUserId(token));
		await run({ "/oauth/token": [{ access_token: token || "x" }], "/GetMe": good["/GetMe"] }, () => refreshCursorHook(old));
	}
	await run({}, () => cursorSessionHeaders("user_1", "a.b+c/d=é"));
}

// Devin
{
	const { exchangeWindsurfCode } = await load("devin-windsurf");
	const answer = (bytes: number[] | Uint8Array, status = 200) => async () => new Response(new Uint8Array(bytes), { status });
	const key = (text: string) => [0x0a, text.length, ...Buffer.from(text)];
	for (const f of [
		answer(key("gsk-ws-test")), answer(key("sk-ws-test")), answer([...key("sk-ws-test"), 0x48, 1]), answer(key("")), answer([]), answer([0x0a, 99, 1]), answer(Bun.gzipSync(new Uint8Array(key("gsk-ws-zipped")))),
		answer([...Buffer.from("not authenticated")], 401), answer([], 500), answer([...Buffer.from("  spaced  ")], 403), async () => { throw Object.assign(new TypeError("socket hang up"), { code: "ECONNRESET" }); },
	]) await run({}, () => exchangeWindsurfCode("a code", "a-verifier", { fetch: f }));
}

// Kiro
{
	const { loginKiroHook, refreshKiroHook } = await load("kiro");
	const US = "arn:aws:codewhisperer:us-east-1:123456789012:profile/one";
	const EU = "arn:aws:codewhisperer:eu-central-1:123456789012:profile/two";
	const oidc = {
		"/client/register": [{ clientId: "client-id", clientSecret: "client-secret" }],
		"/device_authorization": [{ deviceCode: "dc", userCode: "ABCD", verificationUriComplete: "https://device.example/c", expiresIn: 60, interval: 2 }],
		"/token": [raw(400, { error: "authorization_pending" }), raw(400, { error: "slow_down" }), { accessToken: "at", refreshToken: "rt", expiresIn: 3600 }],
		"us-east-1.kiro.dev/": [{ profiles: [{ arn: US, profileName: "Personal" }] }],
		"eu-central-1.kiro.dev/": [{ profiles: [{ arn: EU }] }],
	};
	const START = "https://example.awsapps.com/start";
	for (const answers of variants(oidc, true)) await run(answers, f => loginKiroHook(host(f, "1", START, "eu-west-1", "2")));
	const social = {
		"/oauth/device/authorization": [{ deviceCode: "sd", userCode: "PPMS", verificationUriComplete: "https://device.example/c", expiresInMilliseconds: 300_000, intervalInMilliseconds: 1500 }],
		"/oauth/device/poll": [{ status: "authorization_pending" }, { status: "slow_down" }, { status: "complete", accessToken: "sa", refreshToken: "sr", profileArn: EU, expiresAt: "2099-01-02T03:04:05Z" }],
		"us-east-1.kiro.dev/": [{ profiles: [] }],
		"eu-central-1.kiro.dev/": [{ profiles: [] }],
	};
	for (const answers of variants(social, true)) await run(answers, f => loginKiroHook(host(f, "4")));
	await run({ ...social, "/oauth/device/poll": [{ accessToken: "sa", refreshToken: "sr", expiresAt: "2001-01-01" }] }, f => loginKiroHook(host(f, "github")));
	for (const at of CANCELS) {
		await run(oidc, f => loginKiroHook(host(f, "1", START, "eu-west-1", "1")), at);
		await run(social, f => loginKiroHook(host(f, "5")), at);
	}
	for (const at of ["prompt:3", "prompt:4", "request:5"]) await run(oidc, f => loginKiroHook(host(f, "1", START, "eu-west-1", "1")), at);
	for (const first of ["", "0", "6", "1.5", "2", " BUILDER ", "0x2", "Google", "nothing", "-1"]) await run({ ...oidc, ...social }, f => loginKiroHook(host(f, first)));
	for (const url of ["", "http://example.com", "example.com", "https://", "ftp://x"]) await run(oidc, f => loginKiroHook(host(f, "1", url, "eu-west-1", "1")));
	for (const region of ["", "nowhere", "us-gov-west-1", " eu-west-1 "]) await run(oidc, f => loginKiroHook(host(f, "idc", START, region, "1")));
	for (const pick of ["", "0", "3", "1.5", " 2 ", "x", "01"]) await run(oidc, f => loginKiroHook(host(f, "1", START, "eu-west-1", pick)));
	const names = [{ arn: US, profileName: "\u001b[31mRed\u001b[0m  " }, { arn: US.replace("one", "three"), profileName: "   " }, { arn: US }, { arn: "junk" }, "odd", null];
	await run({ ...oidc, "us-east-1.kiro.dev/": [{ profiles: names }] }, f => loginKiroHook(host(f, "1", START, "eu-west-1", "3")));
	const { onPrompt: _p, ...silent } = host(server(oidc));
	await run(oidc, () => loginKiroHook(silent));
	const { onAuth: _a, ...blind } = host(server(oidc), "2");
	await run(oidc, () => loginKiroHook(blind));

	const models = { models: [{ modelId: "m", tokenLimits: { maxInputTokens: 1000, maxOutputTokens: 500 } }] };
	const keyed = { "us-east-1.kiro.dev/": [raw(403, {})], "eu-central-1.kiro.dev/": [models] };
	for (const answers of variants(keyed, true)) if (!Object.values(answers).some(list => list.some(a => unread(a) || a?.body === "null"))) await run(answers, f => loginKiroHook(host(f, "3", " ksk_test \n")));
	for (const key of ["", "test", "{\"kind\":\"api_key\"}"]) await run(keyed, f => loginKiroHook(host(f, "api", key)));
	for (const region of ["eu-central-1", "us-east-1", "bad region"]) {
		process.env.KIRO_API_REGION = region;
		await run(keyed, f => loginKiroHook(host(f, "3", "ksk_test")));
	}
	delete process.env.KIRO_API_REGION;

	const row = { access: "old", refresh: "r-1", expires: 0, accountId: "login", region: "us-east-1", kiroClientId: "client-id", kiroClientSecret: "client-secret", kiroOidcRegion: "eu-west-1", orgName: "one" };
	for (const answers of variants({ "/token": [{ accessToken: "next", refreshToken: "r-2", expiresIn: 60 }] }, true)) await run(answers, () => refreshKiroHook(row));
	for (const error of ["invalid_grant", "InvalidGrantException", "expired_token", "ExpiredTokenException", "invalid_client", "InvalidClientException", "invalid_request", "a#b", 5]) {
		await run({ "/token": [raw(400, { error })] }, () => refreshKiroHook(row));
		await run({ "/token": [raw(400, { __type: `com.amazonaws#${error}` })] }, () => refreshKiroHook(row));
	}
	const mine = { access: "old", refresh: "r-1", expires: 0, accountId: "login", region: "us-east-1", kiroProfileArn: US };
	for (const answers of variants({ "/refreshToken": [{ accessToken: "next", refreshToken: "r-2", profileArn: EU }] }, true)) await run(answers, () => refreshKiroHook(mine));
	for (const broken of [{ ...row, kiroOidcRegion: undefined }, { ...row, kiroClientSecret: "" }, { ...row, refresh: "" }, { ...mine, kiroProfileArn: undefined }, { ...mine, kiroProfileArn: "junk" }]) {
		await run({ "/refreshToken": [{ accessToken: "next" }], "/token": [{ accessToken: "next" }] }, () => refreshKiroHook(broken));
	}
	for (const at of ["request:1", "wait:1"]) await run({ "/token": [raw(500, "x"), { accessToken: "next" }] }, () => refreshKiroHook(row), at);
}

// Z.ai
{
	const { zaiProjectTokenHook, refreshZaiProjectTokenHook } = await load("zai");
	const ok = (data: unknown) => ({ code: 200, success: true, data });
	const good = {
		"/api/auth/z/login": [ok({ access_token: " biz-token " })],
		"/getCustomerInfo": [ok({ organizations: [{ organizationId: "org other" }, { organizationId: "org/1", isDefault: true, projects: [{ projectId: "p0" }, { projectId: "p 1", isDefault: 1 }] }] })],
		"GET /api_keys": [ok([{ name: "zcode-api-key", apiKey: "z" }])],
		"POST /api_keys": [ok({ apiKey: "key/1" })],
		"/access_tokens": [ok({ accessToken: "project-token", expiresIn: 3600, enable: true })],
	};
	const c = { access: "oauth", refresh: "r", expires: 5, email: "a@example.com", accountId: "u", odd: { kept: [1] } };
	for (const answers of variants(good, true)) await run(answers, f => zaiProjectTokenHook(c, { provider: "zai", phase: "login", raw: {}, fetch: f }));
	const stored = { ...c, refresh: "biz-token" };
	for (const answers of variants({ ...good, "GET /api_keys": [{ data: { list: [{ name: "oh-my-pi", apiKey: "k" }] }, code: "0" }] }, true)) await run(answers, () => refreshZaiProjectTokenHook(stored));
	const said = [
		{ code: 401 }, { code: "401", msg: "gone" }, { code: 401.5, msg: null }, { code: true }, { code: null, data: null }, { success: false }, { success: false, code: 200, msg: 7 }, { success: true }, { code: "200" },
		raw(401, "expired"), raw(401, "é".repeat(600)), raw(502, "😀".repeat(300)), { code: { a: 1 } }, { code: [] }, { organizations: [] }, { organizations: [null] }, { organizations: [{ organizationId: 5 }] },
		{ organizations: [{ organizationId: "o", projects: "x" }] },
	];
	for (const answer of said) await run({ ...good, "/getCustomerInfo": [answer] }, () => refreshZaiProjectTokenHook(stored));
	for (const list of [{ keys: [{ name: "oh-my-pi", apiKey: "a" }] }, { apiKeys: [{ name: "oh-my-pi", apiKey: "b" }] }, { records: [{ name: "oh-my-pi" }] }, [null, 5, { name: "oh-my-pi", apiKey: " " }], { list: 5, keys: [] }, 5]) {
		await run({ ...good, "GET /api_keys": [ok(list)] }, () => refreshZaiProjectTokenHook(stored));
	}
	for (const token of [{ enable: false }, { accessToken: "t" }, { accessToken: "t", expiresIn: "60" }, { accessToken: "t", expiresIn: 0 }, { accessToken: " ", expiresIn: 60 }, { accessToken: "t", expiresIn: 0.5 }]) {
		await run({ ...good, "/access_tokens": [ok(token)] }, () => refreshZaiProjectTokenHook(stored));
	}
	await run({}, () => refreshZaiProjectTokenHook({ ...stored, refresh: "" }));
	for (const at of ["request:1", "request:2"]) await run(good, () => refreshZaiProjectTokenHook(stored), at);
}

// Codex
{
	const m = await load("openai-codex");
	const AUTH = "https://api.openai.com/auth";
	const PROFILE = "https://api.openai.com/profile";
	const access = jwt({ [AUTH]: { chatgpt_account_id: "acct-1", chatgpt_plan_type: " Team " }, [PROFILE]: { email: " Ann@Example.com " } });
	const tokens = [
		access, jwt({}), jwt({ [AUTH]: { chatgpt_account_id: "" } }), jwt({ [AUTH]: { chatgpt_account_id: 7 }, [PROFILE]: { email: "" } }), jwt({ [AUTH]: null, [PROFILE]: { email: "b@example.com" } }), jwt("null"), jwt("[1]"), jwt("{cut"),
		"x", "a.b.c", jwt({ [AUTH]: { chatgpt_account_id: null, chatgpt_plan_type: "PRO" } }), jwt({ [PROFILE]: { email: "ÜMIT@example.com" } }),
	];
	const stored = { access: "o", refresh: "r", expires: 1, accountId: "acct-0", email: "old@example.com", orgId: "org-0", orgName: "pro" };
	for (const token of tokens) for (const id of [undefined, access, "junk", 5]) for (const phase of ["login", "refresh", "bare"]) {
		const context = { provider: "openai-codex", phase: phase === "login" ? "login" : "refresh", raw: id === undefined ? {} : { id_token: id }, stored: phase === "refresh" ? stored : phase === "bare" ? { access: "o", refresh: "r", expires: 1 } : undefined };
		await run({}, () => m.openAICodexProfileHook({ access: token, refresh: "n", expires: 9 }, context));
	}
	const bodies = [
		"", "  ", "plain", "null", "[]", "{}", { error: "invalid_grant" }, { error: "invalid_grant", error_description: "gone" }, { error: "same", error_description: "same" }, { error: { code: "c", message: "m" } }, { error: { code: "c" } },
		{ error: { message: "m" } }, { error: { type: "t" } }, { error: { code: "m", message: "m" } }, { error: { error: "e", description: "d" } }, { message: "said" }, { error: 5 }, { error: true, error_description: false }, { error: [] }, { error: " " },
		{ error_description: "only" }, { error: { code: null, error: "x", message: { message: "deep" } } }, { message: { a: 1.50 } }, "{\"error\": \"cut",
	];
	for (const body of bodies) await run({}, () => m.formatOpenAICodexTokenEndpointError(400, typeof body === "string" ? body : JSON.stringify(body)));
	for (const originator of [undefined, "", "  ", " other tool "]) await run({}, () => m.createOpenAICodexAuthorizationUrl({ state: "s&1", redirectUri: "http://localhost:1455/auth/callback", challenge: "c_-~*", originator }));
	const good = {
		"/deviceauth/usercode": [{ device_auth_id: "id-1", user_code: "ABCD-EFGH", interval: "5" }],
		"/deviceauth/token": [raw(403, ""), raw(404, ""), { authorization_code: "code-1", code_verifier: "verifier-1" }],
		"/oauth/token": [{ access_token: access, refresh_token: "rt-1", id_token: jwt({}), expires_in: 3600 }],
	};
	for (const answers of variants(good, true)) await run(answers, f => m.loginOpenAICodexDevice(host(f)));
	for (const interval of [3, "2s", "x", "-4", " 7", "", 0, 0.25, true]) await run({ ...good, "/deviceauth/usercode": [{ device_auth_id: "i", user_code: "u", interval }] }, f => m.loginOpenAICodexDevice(host(f)));
	await run({ ...good, "/deviceauth/token": [raw(403, "")] }, f => m.loginOpenAICodexDevice(host(f)));
	await run({ ...good, "/oauth/token": [{ access_token: jwt({}), refresh_token: "r", expires_in: 1 }] }, f => m.loginOpenAICodexDevice(host(f)));
}

// Muse Code
{
	const { attachMuseCodeApiKey, requestMuseCodeKey, parseMuseCodeCredential } = await load("muse-code");
	const good = { api_key: " model-key ", user_email: " Ann@Example.com ", user_id: "u-1", is_subs_active: true, subs_tier_id: null, subs_usage: { window: { used_percent: 5, resets_at: "x" }, weekly: null } };
	const c = { access: "meta-token", refresh: "r", expires: 5, email: "old@example.com", scope: "s" };
	const context = (fetch: any) => ({ provider: "muse-code", phase: "login", raw: {}, fetch });
	for (const answers of variants({ "/muse-code/key": [good] }, true)) await run(answers, f => attachMuseCodeApiKey(c, context(f)));
	for (const answer of [
		{ ...good, is_subs_active: false }, { require_payment: true }, { require_payment: true, action_url: " https://pay.example " }, { require_payment_action_url: "https://other.example" }, { action_url: "  ", require_payment: false }, { api_key: "k" },
		{ api_key: "k", user_email: "B@Example.com" }, { api_key: "k", user_email: " ", user_id: " " }, { api_key: "k", user_email: " ", user_id: "u" }, { ...good, user_id: 5 }, { ...good, user_id: 5, is_subs_active: "yes" },
		{ ...good, subs_usage: { window: { used_percent: "5" } } }, { ...good, subs_usage: 5 }, { ...good, subs_usage: { weekly: { resets_at: {} } } }, { ...good, extra: 1 }, raw(500, " \n "), raw(500, `  ${"x".repeat(600)}`), raw(302, "", { location: "https://x.example" }),
	]) await run({ "/muse-code/key": [answer] }, f => attachMuseCodeApiKey(c, context(f)));
	const minted = JSON.stringify({ oauthAccessToken: "a", apiKey: "k" });
	for (const text of [minted, "", "{", "null", "[]", "{}", JSON.stringify({ oauthAccessToken: " ", apiKey: "k" }), JSON.stringify({ oauthAccessToken: "a", apiKey: 5 })]) {
		await run({}, () => parseMuseCodeCredential(text));
		await run({ "/muse-code/key": [good] }, f => attachMuseCodeApiKey({ ...c, access: text }, context(f)));
	}
	for (const onboard of [true, false, undefined]) await run({ "/muse-code/key": [good] }, f => requestMuseCodeKey("t", { fetch: f, onboard }));
}

// xAI
{
	const m = await load("xai-oauth");
	const doc = { token_endpoint: " https://auth.x.ai/oauth2/token " };
	for (const answers of variants({ "/openid-configuration": [doc] }, true)) await run(answers, () => m.getXAITokenEndpoint());
	await run({ "/openid-configuration": [doc] }, () => m.getXAITokenEndpoint(), "request:1");
	const urls = ["https://auth.x.ai/token", "https://x.ai", "http://auth.x.ai", "https://x.ai.evil.example", "https://evilx.ai", "https://AUTH.X.AI/T", "https://user:pw@auth.x.ai:8443/a", "auth.x.ai", "", "https://", "javascript:alert(1)", "https://cli-chat-proxy.grok.com/v1", "https://grok.com.example"];
	for (const url of urls) {
		await run({ "/openid-configuration": [{ token_endpoint: url }] }, () => m.getXAITokenEndpoint());
		await run({}, () => m.validateXAIEndpoint(url, "token_endpoint"));
		await run({}, () => m.validateXAIBillingEndpoint(url));
	}
	for (const token of [jwt({ sub: " u-1 " }), jwt({ sub: " " }), jwt({ sub: 5 }), jwt("[]"), jwt("null"), jwt("{"), "", "x", "a.", `a.${Buffer.from("{\"sub\":\"two\"}").toString("base64url")}`]) await run({}, () => m.extractXAIAccessTokenSubject(token));
	for (const answers of variants({ "/oauth2/userinfo": [{ sub: " u ", email: " Ann@X.example ", name: " Ann " }] }, true)) await run(answers, f => m.fetchXAIOAuthIdentity(" t ", f));
	for (const who of [{ sub: "u" }, { email: "E@x.example" }, { name: "n" }, { sub: " ", email: 5 }]) await run({ "/oauth2/userinfo": [who] }, f => m.fetchXAIOAuthIdentity("t", f));
	await run({}, f => m.fetchXAIOAuthIdentity("  ", f));
	for (const format of [undefined, "", "a b&c"]) await run({}, () => m.buildXAICliBillingUrl(format));
	await run({}, () => m.getXAICliBillingHeaders({ accessToken: "t" }));
}
export {};
