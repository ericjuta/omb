/**
 * Records what upstream's MCP login says to a server on this machine, and what it makes of the answers.
 *
 *     S=<scratch>; bun --no-install <omb>/packages/ai_google/oracle/upstream.ts <oh-my-pi checkout> $S
 *     cp -r <oh-my-pi checkout>/packages/coding-agent $S/upstream/packages/; cd $S/upstream/packages/coding-agent
 *     <omb>/scripts/offline HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s \
 *       XDG_CACHE_HOME=$S/home/h ORACLE_SCRATCH=$S bun --no-install <omb>/packages/ca_mcp/oracle/oauth.ts > <omb>/packages/ca_mcp/fixtures/oauth.jsonl
 *
 * Each line has a case, the answers of the server by path, the bytes of each request, and the result. `PORT` stands for
 * the server's port. Random bytes are `7 i + 3`.
 */
import * as net from "node:net";
import * as os from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("run this with a home directory inside ORACLE_SCRATCH");

const START = 1_790_000_000_000;
Date.now = () => START;
crypto.getRandomValues = ((a: Uint8Array) => { for (let i = 0; i < a.length; i++) a[i] = (i * 7 + 3) & 255; return a; }) as any;

const from = (file: string) => import(`${process.cwd()}/src/mcp/${file}`);
const flow = await from("oauth-flow.ts");
const discovery = await from("oauth-discovery.ts");

type Answer = { status?: number; body?: unknown; type?: string };
let routes: Record<string, Answer> = {};
let seen: string[] = [];
const server = net.createServer(socket => {
	let got = Buffer.alloc(0);
	socket.on("error", () => {});
	socket.on("data", chunk => {
		got = Buffer.concat([got, chunk]);
		const end = got.indexOf("\r\n\r\n");
		if (end < 0) return;
		const head = got.subarray(0, end).toString();
		const length = Number(/content-length: (\d+)/i.exec(head)?.[1] ?? 0);
		if (got.length < end + 4 + length) return;
		seen.push(hide(got.toString()));
		const a = routes[head.split(" ")[1]!] ?? { status: 404, body: "not found" };
		const body = typeof a.body === "string" ? a.body : JSON.stringify(a.body ?? {});
		const text = show(body);
		socket.end(`HTTP/1.1 ${a.status ?? 200} X\r\nContent-Type: ${a.type ?? "application/json"}\r\nContent-Length: ${Buffer.byteLength(text)}\r\nConnection: close\r\n\r\n${text}`);
	});
});
await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
const port = String((server.address() as net.AddressInfo).port);
const show = (text: string) => text.replaceAll("PORT", port);
const hide = (text: string) => text.replaceAll(`:${port}`, ":PORT").replaceAll(`%3A${port}`, "%3APORT");
const real = <T>(v: T): T => (v === undefined ? v : JSON.parse(show(JSON.stringify(v))));

const failed = (e: any) => ({ error: e.message, name: e.name });
const tokens = (c: any) => ({ access: c.access, refresh: c.refresh, lifetime: (c.expires - START) / 1000, scope: c.scope });
const REDIRECT = "http://localhost:3000/callback";

const run: Record<string, (input: any) => Promise<unknown>> = {
	async discover(i) {
		return await discovery.discoverOAuthEndpoints(i.server, i.authServer, i.metadata, { protectedScopes: i.scopes });
	},
	async scopes(i) { return (await discovery.fetchResourceMetadataScopes(i.url)) ?? null; },
	async analyze(i) { return discovery.analyzeAuthError(new Error(i.message), i.server); },
	async wellknown(i) { return discovery.buildWellKnownUrls(i.path, i.base, i.issuer).map(String); },
	async insufficient(i) { return discovery.insufficientScopeOf(i.challenges) ?? null; },
	async login(i) {
		const f = new flow.MCPOAuthFlow(i.config, {});
		const { url } = await f.generateAuthUrl("the state", i.redirect ?? REDIRECT);
		const got = i.code ? tokens(await f.exchangeToken(i.code, "the state", i.redirect ?? REDIRECT)) : undefined;
		return { url, client: f.resolvedClientId, secret: f.registeredClientSecret, resource: f.resource, scope: f.grantedScope, inferred: f.expiresInferred, tokens: got };
	},
	async refresh(i) { return tokens(await flow.refreshMCPOAuthToken(i.token, "refresh-0", i.client, i.secret, i.resource, i.options)); },
};

async function record(name: string, kind: string, input: any, table: Record<string, Answer> = {}) {
	routes = table;
	seen = [];
	let out: unknown;
	try { out = await run[kind]!(real(input)); } catch (e) { out = failed(e); }
	console.log(JSON.stringify({ name, kind, input, routes: table, requests: seen, out: JSON.parse(hide(JSON.stringify(out ?? null))) }));
}

const B = "http://127.0.0.1:PORT";
const PR = "/.well-known/oauth-protected-resource";
const AS = "/.well-known/oauth-authorization-server";
const OIDC = "/.well-known/openid-configuration";
const as = (path: string, extra: any = {}): Answer => ({ body: { authorization_endpoint: `${B}${path}/authorize`, token_endpoint: `${B}${path}/token`, ...extra } });

// Every address that is asked, in order.
for (const server of [`${B}`, `${B}/mcp`, `${B}/a/b/mcp`, `${B}/a/b/mcp/`, `${B}/mcp?tenant=1#x`]) await record(`nothing at ${server}`, "discover", { server });
await record("an issuer that is not there", "discover", { server: `${B}/mcp`, authServer: `${B}/realms/one` });
await record("resource names its issuer", "discover", { server: `${B}/a/mcp` }, {
	[`${PR}/a/mcp`]: { body: { resource: `${B}/a/mcp`, authorization_servers: [`${B}/tenant`, 5], scopes_supported: ["read", 1, "write"] } },
	[`${AS}/tenant`]: as("/tenant", { issuer: `${B}/tenant/`, registration_endpoint: `${B}/tenant/register`, scopes_supported: ["all"], resource: "https://other.example" }),
});
await record("issuer mismatch", "discover", { server: `${B}/a/mcp`, authServer: `${B}`, metadata: `${B}/meta` }, {
	"/meta": { body: { authorization_servers: [`${B}/x`, `${B}/y`] } }, [`${AS}/x`]: as("/x", { issuer: `${B}/other` }), [`/y${OIDC}`]: as("/y", { issuer: "https://y.example" }), [AS]: as(""),
});
await record("challenge scopes win", "discover", { server: `${B}/mcp`, metadata: `${B}/meta`, scopes: "jit" }, { "/meta": { body: { scopes_supported: ["a"], resource: `${B}/r` } }, [`/mcp${AS}`]: as("/z") });
await record("legacy metadata", "discover", { server: `${B}/mcp` }, { "/oauth/metadata": { body: { issuer: "https://i.example", auth: { authorization_url: `${B}/a`, token_url: `${B}/t`, clientId: "legacy", scopes_supported: ["s"] } } } });
await record("documents that are none", "discover", { server: `${B}/mcp` }, {
	[`${PR}/mcp`]: { body: "null" }, [`/mcp${PR}`]: { body: "[1]" }, [PR]: { body: "{broken" }, [`${AS}/mcp`]: { body: "" }, [`/mcp${AS}`]: { status: 500, body: as("/no").body }, [AS]: { body: { authorization_endpoint: 5, token_endpoint: true, client_id: 7 } },
});
await record("scopes of a resource", "scopes", { url: `${B}/meta` }, { "/meta": { body: { scopes_supported: [], scopes: " ", scope: "one two" } } });
await record("no scopes", "scopes", { url: `${B}/meta` }, { "/meta": { status: 403, body: { scope: "one" } } });

for (const [path, base, issuer] of [
	[AS, "https://h.example/a/b/", true], [OIDC, "https://h.example/a", true], [PR, "https://h.example:8443/a/b", false], ["/authorize", "https://h.example/a/b", true], [AS, "https://h.example", false],
	[AS, "no address", true], ["/oauth/metadata", "https://ü.example/a/b?x=1", false], [AS, "https://h.example//", true], [AS, "https://h.example/a//", true],
] as const) await record(`addresses for ${base}`, "wellknown", { path, base, issuer });

const S = "https://mcp.example.com/a/mcp";
for (const message of [
	"HTTP 500: broken", "HTTP 401: Unauthorized", "HTTP 401: missing api key", "HTTP 401: JWT token is required", "HTTP 403: Forbidden", "unauthorized",
	`HTTP 401: no [WWW-Authenticate: Bearer realm="https://a.example/authorize?client_id=c1&scope=s%201", token_url="https://a.example/token", resource="r"]`,
	`HTTP 401: no [WWW-Authenticate: Bearer realm="x", resource_metadata = "https://a.example/meta", scope="one"; Mcp-Auth-Server: ../auth]`,
	`HTTP 401: {"oauth":{"authorization_url":"https://a.example/authorize?scope=q","token_url":"https://a.example/token","scopes_supported":["a",1,"b"],"registrationUri":"https://a.example/r"}}`,
	`HTTP 401: {"authorizationUrl":"https://a.example/authorize?client_id=in-url","tokenEndpoint":"https://a.example/token","resourceUri":"https://r.example"} scope="ch"`,
	`HTTP 401: {"oauth":"no","authorization_endpoint":"","authorization_uri":"https://a.example/x","token_uri":"https://a.example/y","issuer":7,"scope":"z"}`,
	`HTTP 401: {"auth":{"authorization_url":"https://a.example/x"}} and {broken`,
	`HTTP 401: xrealm="https://a.example/x" and token_url="https://a.example/y"`,
	`HTTP 401: authorization_uri="https://a.example/1" authorization_uri="https://a.example/2" token_uri="https://a.example/t" registration_uri="https://a.example/r" issuer_url="https://a.example" SCOPES="s"`,
]) await record(`error: ${message.slice(0, 40)}`, "analyze", { message, server: S });
await record("error without a server", "analyze", { message: "HTTP 401: Mcp-Auth-Server: /x" });
for (const challenges of [
	[], [`Bearer error="invalid_token", scope="x"`], [`Bearer error="invalid_token"`, `Bearer ERROR = insufficient_scope, scope = " a b "`], [`Bearer error="insufficient_scope"`],
	[`Bearer error="insufficient_scopes", scope="x"`],
]) await record(`challenges: ${challenges.length}`, "insufficient", { challenges });

const A = `${B}/authorize`;
const T = `${B}/token`;
const token = (body: any, status = 200) => ({ "/token": { status, body } });
const TOKENS = { access_token: "access-1", refresh_token: "refresh-1", expires_in: 60, scope: " read " };
await record("a whole login", "login", { config: { authorizationUrl: A, tokenUrl: T, clientId: " client ", clientSecret: "s&c/r t", scopes: "read write offline_access", resource: "https://mcp.example.com/mcp" }, code: "co de+1" }, token(TOKENS));
await record("a client that registers itself", "login", { config: { authorizationUrl: `${A}?keep=a%20b&scope=`, tokenUrl: T, scopes: " read ü " }, code: "c" }, {
	[AS]: { body: { registration_endpoint: `${B}/register` } }, "/register": { status: 201, body: { client_id: " dcr ", client_secret: "dcr-secret" } }, ...token({ access_token: "a" }),
});
await record("registration by the issuer", "login", { config: { authorizationUrl: `${B}/r/one/auth`, tokenUrl: T, issuerUrl: `${B}/r/one` } }, { [`/r/one${AS}`]: { body: { registration_endpoint: `${B}/register` } }, "/register": { body: { client_id: "x" } } });
await record("all in the address", "login", { config: { authorizationUrl: `${A}?client_id=%20in-url%20&response_type=token&scope=a%20offline_access&prompt=none&resource=${encodeURIComponent(B)}&access_type=x&resource=2#frag`, tokenUrl: T, scopes: "b", resource: B, stripSameOriginResource: true }, code: "c" }, token({ access_token: "a", expires_in: "120" }));
await record("a guess at the same origin", "login", { config: { authorizationUrl: A, tokenUrl: T, clientId: "c", resource: `${B}/mcp`, stripSameOriginResource: true, prompt: "" }, code: "c" }, token(TOKENS));
await record("Google", "login", { config: { authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth", tokenUrl: T, clientId: "c" } });
await record("not approved", "login", { config: { authorizationUrl: A, tokenUrl: T, registrationUrl: `${B}/register` } }, { "/register": { status: 403, body: "{\"error\":\"unapproved_client\"}\nmore" } });
await record("registration refused, id needed", "login", { config: { authorizationUrl: A, tokenUrl: T, registrationUrl: `${B}/register` } }, {
	"/register": { status: 400, body: `  ${"ü".repeat(250)}\r\nmore` }, [`/authorize?response_type=code&redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Fcallback&state=the+state&code_challenge=Ucth0C-OcYdc4s8JT_o3Lll7KsfpNlpYmwObmzH89UA&code_challenge_method=S256`]: { status: 400, body: "Missing client_id" },
});
await record("registration without JSON", "login", { config: { authorizationUrl: A, tokenUrl: T, registrationUrl: `${B}/register` } }, { "/register": { body: "null" } });
await record("no web address", "login", { config: { authorizationUrl: "file:///etc/passwd", tokenUrl: T, clientId: "c" } });
for (const config of [{ redirectUri: " http://localhost/x" }, { redirectUri: "ftp://localhost/x" }, { redirectUri: "https://localhost:3000/x" }, { redirectUri: "https://127.0.0.1:3000/x", callbackPort: 3000 }, { resource: "https://r.example/ " }, { resource: "https://r.example/#x" }, { resource: "mailto:x" }])
	await record(`refused: ${JSON.stringify(config)}`, "login", { config: { authorizationUrl: A, tokenUrl: T, clientId: "c", ...config } });
for (const [status, body] of [[400, { error: "invalid_grant" }], [200, { ok: false, error: "bad_client_secret" }], [200, { error: "e", error_description: "d" }], [200, { access_token: 5 }], [200, "null"], [200, {}]] as const)
	await record(`exchange refused: ${JSON.stringify(body)}`, "login", { config: { authorizationUrl: A, tokenUrl: T, clientId: "c" }, code: "c" }, token(body, status));

await record("refresh with all", "refresh", { token: T, client: " c ", secret: "s", resource: "https://r.example/x", options: { scope: " a b ", authorizationUrl: "https://a.example" } }, token(TOKENS));
await record("refresh with little", "refresh", { token: T, client: "  ", options: {} }, token({ access_token: "a" }));
await record("refresh with a guess", "refresh", { token: T, resource: "https://a.example/mcp", options: { stripSameOriginResource: true, authorizationUrl: "https://a.example/authorize" } }, token(TOKENS));
await record("refresh with a guess elsewhere", "refresh", { token: T, resource: "https://a.example/mcp", options: { stripSameOriginResource: true } }, token(TOKENS));
await record("refresh refused", "refresh", { token: T, options: {} }, token({ error: "invalid_grant", error_description: "revoked" }, 400));

server.close();
