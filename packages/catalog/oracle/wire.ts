/**
 * Records the provider and sign-in tables, and how upstream reads credentials and names endpoints
 * and headers. `fixtures/wire.txt` has a kind, its input as JSON and the result on each line.
 *
 *     scripts/offline HOME=<scratch> OMP=<oh-my-pi checkout> bun packages/catalog/oracle/wire.ts [count] [seed] [file]
 */
import * as path from "node:path";
import { canonical, FIXED_NOW, random, upstream } from "./common";

const count = Number(process.argv[2] ?? 60);
const { next, pick, chance } = random(Number(process.argv[3] ?? 5));
const file = process.argv[4] ?? path.join(import.meta.dir, "../fixtures/wire.txt");

const VARIABLES = ["COREWEAVE_PROJECT", "WANDB_INFERENCE_PROJECT", "WANDB_PROJECT", "WANDB_ENTITY", "KIRO_API_REGION", "STENCIL_BASE_URL", "STENCIL_CLOUD_URL", "STENCIL_API_URL", "STENCIL_SEARCH_URL",
	"LITELLM_BASE_URL", "MODAL_BASE_URL", "OTARI_BASE_URL", "BIFROST_BASE_URL", "PI_AI_CODEX_CLIENT_VERSION"];
for (const name of VARIABLES) delete process.env[name];

const providers = await upstream("compat/providers");
const auth = await upstream("compat/auth");
const wire = Object.assign({}, ...(await Promise.all(["alibaba-token-plan", "charm-hyper", "cline-pass", "cloudflare", "codex", "coreweave", "cursor", "devin", "github-copilot", "image-fetchers",
	"kiro", "kiro-cli", "modal", "otari", "singularityapi", "stencil-cloud", "subq", "xiaomi-token-plan"].map(name => upstream(`wire/${name}`)))));
const { resolveModelCacheProviderId, getDefaultModelDiscoveryBaseUrl } = await upstream("provider-models/cache-provider-id");

const lines: string[] = [];
const orNull = (value: unknown) => value ?? null;
const record = (kind: string, input: unknown[], run: () => unknown) => {
	let result: unknown;
	try {
		result = orNull(run());
	} catch (error) {
		result = `!${(error as Error).message}`;
	}
	// Sign-in rules are data that omb hands on byte for byte.
	lines.push([kind, JSON.stringify(input), canonical(result, kind === "auth")].join("\t"));
};
/** Runs with variables set, which are the first part of the input. */
const inEnv = (kind: string, env: Record<string, string>, input: unknown[], run: () => unknown) => {
	Object.assign(process.env, env);
	record(kind, [env, ...input], run);
	for (const name in env) delete process.env[name];
};

for (const id in providers.providerEntries()) {
	const { seed: _seed, ...entry } = providers.providerEntries()[id];
	record("entry", [id], () => ({ entry, seeds: providers.seedModels(id), url: orNull(providers.providerBaseUrl(id)), env: orNull(providers.providerBaseUrlEnv(id)) }));
}
record("endpoints", [], () => ({ types: providers.endpointTypes(), aliases: providers.endpointTypeAliases() }));
record("order", [], () => auth.authProviders().map((p: any) => p.id));
const instants = new Set([0, FIXED_NOW]);
for (const p of auth.authProviders()) if (p.disabledFrom !== undefined) for (const d of [-1, 0, 1]) instants.add(p.disabledFrom + d);
for (const at of instants) record("disables", [at], () => auth.scheduledDisablesInEffect(at));
for (const id of [...auth.authProviders().map((p: any) => p.id), "nobody"]) {
	const p = auth.authPolicyFor(id);
	const { login, refresh, ...policy } = p ?? {};
	record("auth", [id], () => ({
		policy: p ? policy : null, login: orNull(login), refresh: orNull(refresh), off: [...instants].map(at => orNull(auth.providerDisabledReason(id, at))),
		from: orNull(auth.providerListedFrom(id)), bound: auth.providerDeviceBound(id), name: auth.providerDisplayName(id),
		texts: [auth.providerLoginWarning, auth.providerLogo, auth.providerActiveNotice, auth.providerLoginNotice, auth.providerManageUrl, auth.providerRequiredScope].map(f => orNull(f(id))),
		access: [undefined, "", "openid", `openid ${auth.providerRequiredScope(id) ?? "x"} email`].map(scope => auth.providerAccessOff(id, scope)),
	}));
}

const TOKENS = ["", " ", "sk-abc", "sk-sp-A.b_c~d+e/f-g==", "sk-abc===", "sk-", "tp-1", "ttp-9", "ksk_abc", " ksk_1 ", "gho_x", "a.b.c", "devin-session-token$a.b.c", "x y", "é"];
const URLS = ["", " ", "https://eu.api.otari.ai/api/v1//", "https://api.otari.ai/api/v1", "https://x.test", "https://x.test/", "https://x.test/v1", "https://x.test/v1/", " https://x.test/api/v1 ", "http://localhost:8080", "x.test",
	"HTTPS://API.Example.com/Path/", "not a url", "https://api.githubcopilot.com", "https://github.com", "ghe.example.com", "https://ghe.example.com/x", "copilot-api.ghe.example.com", "www.GitHub.com", "https://api.subq.ai/v1/systemone",
	"https://hyper.charm.land", "https://chatgpt.com/backend-api", "https://chatgpt.com/backend-api/codex/", "https://chatgpt.com.evil.test/backend-api", "https://api.singularityapi.dev", "ftp://x.test/v1", "https://user:pw@x.test/v1?q=1#f"];
const ODD = [undefined, null, 5, true, "", " v ", "us-east-1", "eu-central-1", "nowhere", "arn:aws:codewhisperer:eu-central-1:123456789012:profile/ABC", "arn:aws:x"];
const object = (keys: Record<string, readonly unknown[]>) => {
	const out: Record<string, unknown> = {};
	for (const key in keys) if (chance(75)) out[key] = pick(keys[key]!);
	const text = JSON.stringify(out);
	return chance(6) ? text.slice(0, -1) : chance(10) ? ` ${text}\n` : text;
};
for (let i = 0; i < count; i++) {
	const plain = pick(TOKENS);
	const alibaba = chance(30) ? plain : object({ token: TOKENS, cookie: ODD, baseUrl: [...URLS, ...ODD] });
	record("alibaba", [alibaba], () => wire.parseAlibabaTokenPlanCredential(alibaba));
	const [token, cookie, url] = [pick(TOKENS), pick(["", " c=1 "]), pick(URLS)];
	record("alibaba-out", [token, cookie, url], () => wire.serializeAlibabaTokenPlanCredential(token, cookie, url));
	const cloudflare = chance(30) ? plain : object({ token: [...TOKENS, 5], accountId: ODD, gatewayId: ODD });
	record("cloudflare", [cloudflare], () => { const c = wire.parseCloudflareCredential(cloudflare); return c && [c, wire.serializeCloudflareCredential(c)]; });
	const otari = chance(30) ? plain : object({ token: [...TOKENS, 5], baseUrl: [...URLS, ...ODD] });
	record("otari", [otari], () => { const c = wire.parseOtariCredential(otari); return c && [c, wire.serializeOtariCredential(c)]; });
	const copilot = chance(20) ? plain : object({ token: [...TOKENS, 5], enterpriseUrl: [...URLS, 5], apiEndpoint: [...URLS, 5], tokenBasedBilling: ODD });
	record("copilot", [copilot], () => { const c = wire.parseGitHubCopilotApiKey(copilot); return { ...c, url: wire.getGitHubCopilotBaseUrl(c.enterpriseUrl) }; });
	const report = { token_based_billing: pick(ODD), quota_snapshots: chance(30) ? pick(ODD) : { premium_interactions: { token_based_billing: pick([true, false, undefined, 1]) } } };
	record("billing", [report], () => wire.readCopilotTokenBilling(JSON.parse(JSON.stringify(report))));
	const id = pick([" a ", "", "a\r\nb", "vscode-chat", "a\nb"]);
	record("integration", [id], () => wire.normalizeCopilotIntegrationId(id));
	const kiro = chance(25) ? plain : object({ kind: ["oauth", "oauth", "api_key", "api_key", "x"], token: [...TOKENS, 5], region: ODD, loginId: ["l1", "", 5], profileArn: ODD });
	const regionEnv = (chance(30) ? { KIRO_API_REGION: pick(["us-east-1", "bad region", "eu-west-1"]) } : {}) as Record<string, string>;
	inEnv("kiro", regionEnv, [kiro], () => { const c = wire.decodeKiroCredential(kiro); return { ...c, scope: wire.kiroCredentialCacheScope(c), text: wire.encodeKiroCredential(c) }; });
	const row = { access: pick(TOKENS), region: pick(["us-east-1", undefined, "x"]), accountId: pick(["a", "", undefined]), kiroProfileArn: pick(["arn:aws:x", "", undefined]) };
	record("kiro-row", [row], () => wire.encodeKiroOAuthRow(row));

	const claims = { "https://api.openai.com/auth": chance(10) ? pick([null, 5]) : { chatgpt_account_id: pick(["acc-1", "", undefined]), chatgpt_data_residency: pick(["us", " eu ", "NO_CONSTRAINT", "", undefined, 5]), chatgpt_compute_residency: pick(["us", "no_constraint", undefined]) }, name: "é?>~" };
	const body = Buffer.from(JSON.stringify(claims)).toString(chance(50) ? "base64url" : "base64");
	const jwt = pick([`h.${body}.s`, `h.${body}.s`, `h.${body}.s`, `h.${body}`, "h.!!.s", "plain"]);
	const headers: Record<string, string> = {};
	for (const [name, value] of [["X-OpenAI-Internal-Codex-Residency", "jp"], ["session-id", "old"], ["x-client-request-id", "old"], ["x-oai-attestation", "old"], ["x-codex-routing-hint", "old"], ["other", "1"]] as const)
		if (chance(20)) headers[name] = value;
	const options: any = { accessToken: jwt };
	if (chance(20)) options.accountId = pick(["own", ""]);
	if (chance(30)) options.attestation = pick(["att", ""]);
	if (chance(60)) options.sessionId = pick(["s1", "", undefined]);
	if (chance(30)) options.affinitySessionId = "aff";
	if (chance(50)) options.routing = { model: "gpt-5", serviceTier: pick([null, undefined, "flex", ""]) };
	if (chance(30)) options.betaFeature = "remote_compaction_v2";
	if (chance(30)) options.responsesLite = chance(70);
	record("codex", [{ ...headers }, { ...options, hasSession: "sessionId" in options }], () => { const h = { ...headers }; wire.applyCodexRequestHeaders(h, options); return [h, orNull(wire.getCodexAccountId(jwt)), orNull(wire.getCodexResidency(jwt))]; });

	const env: Record<string, string> = {};
	for (const [name, values] of [["COREWEAVE_PROJECT", [" ", "e/p"]], ["WANDB_INFERENCE_PROJECT", ["w/p"]], ["WANDB_PROJECT", ["p", "e/p", ""]], ["WANDB_ENTITY", ["ent", " "]]] as const) if (chance(40)) env[name] = pick(values);
	inEnv("coreweave", env, [], () => wire.coreWeaveProjectHeaders(process.env));
	const bag: Record<string, string> = {};
	for (const name of ["OpenAI-Project", "openai-project", "x"]) if (chance(50)) bag[name] = pick(["", " ", "p"]);
	record("coreweave-bag", [{ ...bag }], () => { const has = wire.hasCoreWeaveProjectHeader(bag); wire.removeBlankCoreWeaveProjectHeaders(bag); return [has, bag]; });
	const agent: Record<string, string> = {};
	if (chance(90)) agent[pick(["user-agent", "User-Agent"])] = pick(["Google", "Claude-User", "OpenAI File Downloader", "XaiImageApiFetch/1.0 (x)", "XaiImageApiFetch/1.0", "Mozilla Claude-User/1.0; +x", "xClaude-User/1", "Claude-User/1.0x", "Claude-User/1.", "curl", ""]);
	for (const name of ["X-XaiFetchId", "x-openai-host-hash", "x-openai-request-id", "openai-host-hash", ...wire.IMAGE_FETCHERS["openai-file-downloader"].markerHeaders]) if (chance(70)) agent[name] = "1";
	record("fetcher", [agent], () => { const m = wire.identifyImageFetcher(agent); return m && [m.id, m.corroborated, m.identity.vendor, m.identity.label, m.identity.markerHeaders, m.identity.observedVia, m.identity.note]; });
	const attempt = { attempt: 1 + next(4), maxAttempts: 4 };
	const operation = pick(["GenerateAssistantResponse", "ListAvailableModels", "ListAvailableProfiles", "GetUsageLimits"]);
	const anonymous = (h: Record<string, string>) => ({ ...h, "amz-sdk-invocation-id": h["amz-sdk-invocation-id"]!.replace(/[0-9a-f]/g, "0") });
	record("kiro-headers", [operation, plain, attempt], () => [anonymous(wire.kiroCliServiceHeaders(operation, plain, attempt)), anonymous(wire.kiroCliOidcHeaders(attempt))]);
}
for (const own of [null, {}, { "user-agent": "x", "X-Initiator": "agent", accept: "y", "X-Interaction-Type": "z" }]) record("copilot-headers", [own], () => [wire.mergeCopilotApiHeaders(own ?? undefined), wire.COPILOT_GITHUB_HEADERS, wire.COPILOT_CAPI_IDENTITY_HEADERS, wire.COPILOT_API_HEADERS, wire.COPILOT_DISCOVERY_HEADERS, wire.KIRO_CLI_SOCIAL_HEADERS]);
for (const token of TOKENS) {
	record("token", [token], () => ({
		xiaomi: wire.isXiaomiTokenPlanKey(token), cursor: [wire.cursorClientHeaders(token), wire.cursorClientHeaders(token, { clientVersion: "v", contentType: "application/connect+proto" })],
		cline: [wire.clinePassClientHeaders(token), wire.clinePassClientHeaders()], devin: [wire.devinCliMetadata(token, "jwt"), wire.devinDiscoveryMetadata(token)],
		region: [wire.isKiroRegion(token), wire.kiroProfileRegions(token)],
	}));
}
for (const text of ODD) if (typeof text === "string") record("place", [text], () => [wire.isKiroRegion(text), orNull(wire.kiroProfileRegion(text)), wire.kiroProfileRegions(text), wire.kiroRuntimeBaseUrl(text), wire.kiroManagementBaseUrl(text)]);
const stencilEnv = providers.providerBaseUrlEnv("stencil") as string;
delete process.env[stencilEnv];
for (const url of URLS) {
	const guarded = (run: () => unknown) => { try { return orNull(run()); } catch (error) { return `!${(error as Error).message}`; } };
	record("url", [url], () => ({
		modal: wire.normalizeModalBaseUrl(url), charm: wire.normalizeCharmHyperBaseUrl(url), subq: [wire.normalizeSubqBaseUrl(url), wire.subqSystemOneBaseUrl(url)],
		singularity: wire.normalizeSingularityApiBaseUrl(url, wire.SINGULARITYAPI_DEV_API_BASE_URL), codex: wire.isOfficialCodexApiUrl(url), personal: wire.isPersonalGitHubCopilotBaseUrl(url), host: wire.isPublicGitHubHost(url),
		domain: guarded(() => wire.normalizeDomain(url)), enterprise: guarded(() => wire.normalizeGitHubCopilotEnterpriseDomain(url)), endpoint: guarded(() => wire.normalizeGitHubCopilotApiEndpoint(url)), copilot: guarded(() => wire.getGitHubCopilotBaseUrl(url)),
		models: ["openai-responses", "openai-completions", "openai-images", "anthropic-messages"].map(api => wire.stencilModelBaseUrl(api, url)),
	}));
	for (const env of [{}, { [stencilEnv]: "https://own.test/v1/" }, { [stencilEnv]: " ", STENCIL_SEARCH_URL: "https://search.test/x" }] as Record<string, string>[])
		inEnv("stencil", env, [url], () => [wire.normalizeStencilCloudOrigin(url), wire.stencilCloudTunnelUrl(url), wire.stencilCloudUrl("/v1/search", "STENCIL_SEARCH_URL"), orNull(wire.stencilCloudOriginOverride())]);
	for (const provider of [...Object.keys(providers.providerEntries()), "nobody"]) if (chance(12))
		for (const key of ["", "k1"]) if (provider !== "openai-codex" && !(provider === "kiro" && key)) record("cache", [provider, key, url], () => resolveModelCacheProviderId(provider, { apiKey: key || undefined, baseUrl: url || undefined }));
}
for (const provider of [...Object.keys(providers.providerEntries()), "nobody"]) record("default-url", [provider], () => getDefaultModelDiscoveryBaseUrl(provider));
await Bun.write(file, `${lines.join("\n")}\n`);
