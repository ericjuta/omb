/**
 * Records upstream's behaviour for `config_oracle_tests.blood`: the names of tools, elicitations, server names and
 * configs, the config writer, prompt arguments, namespaces, message framing and JSON-RPC over HTTP. One JSON line
 * for each case: `kind`, what goes in, and `out`.
 *
 * scripts/offline PATH=<bun>:/usr/bin:/bin ORACLE_SCRATCH=$S HOME=$S/home XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d \
 *   XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/h UPSTREAM=<copy of oh-my-pi with its packages> \
 *   bun --no-install config.ts > ../fixtures/config.jsonl
 *
 * It adds the file `src/mcp/client.oracle.ts` to that copy, to reach a function that is not exported.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const SCRATCH = process.env.ORACLE_SCRATCH;
if (!SCRATCH || !os.homedir().startsWith(`${SCRATCH}/`) || process.env.PI_SESSION_FILE || process.env.PI_TOUCH_SOCK) {
	console.error("start this with scripts/offline and HOME below ORACLE_SCRATCH");
	process.exit(2);
}
const MCP = `${process.env.UPSTREAM}/packages/coding-agent/src/mcp`;
fs.writeFileSync(`${MCP}/client.oracle.ts`, `${fs.readFileSync(`${MCP}/client.ts`, "utf8")}\nexport { elicitRequestOf };\n`);
const { elicitRequestOf } = await import(`${MCP}/client.oracle.ts`);
const bridge = await import(`${MCP}/tool-bridge.ts`);
const { elicitHandler } = await import(`${MCP}/elicitation.ts`);
const config = await import(`${MCP}/config.ts`);
const writer = await import(`${MCP}/config-writer.ts`);
const { builtinDropFor } = await import(`${MCP}/transforms.ts`);
const { buildMCPServerTrees, namespacedMCPToolNames } = await import(`${MCP}/namespaces.ts`);
const { mapPromptArguments } = await import(`${MCP}/prompt-args.ts`);
const { readMcpJsonRpcResponse } = await import(`${MCP}/json-rpc.ts`);
const { MessageFramer } = await import(`${MCP}/../jsonrpc/message-framing.ts`);

// Most inputs are wrong on purpose, and the modules come from a path that is known only at run time.
type Json = any;
const lines: string[] = [];
const record = (kind: string, given: Json, out: Json) => lines.push(JSON.stringify({ kind, ...given, out }, (_, v) => (typeof v === "string" ? v.toWellFormed() : v)));
const attempt = (f: () => Json): Json => {
	try {
		return { ok: f() ?? null };
	} catch (e) {
		return { error: String(e) };
	}
};

let seed = 20261223;
const random = () => {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const below = (n: number) => Math.floor(random() * n);
const pick = <T>(items: readonly T[]): T => items[below(items.length)];
const some = <T>(count: number, make: () => T): T[] => Array.from({ length: count }, make);

// Names of tools.
const long = "a_very_long_tool_name_that_definitely_overflows_the_sixty_four_char_cap";
const PARTS = [
	"foo", "bar", "a", "Z", "7", "42", "_", "__", "___", "-", ".", " ", ":", "é", "ß", "İ", "Σ", "ΑΣ", "你好", "🌍", "\u212a", "\n", "server", "tool",
	"get", "x".repeat(30), "mcp__", "$", "\\", "/", "%",
];
const oddName = () => some(1 + below(6), () => pick(PARTS)).join("");
const names: [string, string][] = [
	["seedpatch-client", "bank"], ["context7", "resolve-library-id"], ["MaaS Slack 7", "send"], ["puppeteer", "puppeteer_screenshot"], ["foo__bar", "foo_bar_baz"],
	["foo", "bar__foo_bar_baz"], ["srv", long], ["seedpatch-client", long], ["...", "bank"], ["123", "456"], ["", ""], ["", "server"], ["a", "a"], ["a", "a_"], ["a", "a_a_a"],
	["atlassian:atlassian", "get_issue"], ["s".repeat(200), "t".repeat(500)], ["a".repeat(29), "b".repeat(29)], ["a".repeat(29), "b".repeat(28)], ["a".repeat(29), "b".repeat(30)],
	["server", ""], ["mcp", "mcp__mcp"], ["İstanbul", "ΟΔΟΣ"],
];
while (names.length < 330) names.push([oddName(), oddName()]);
for (const [server, tool] of names) {
	const emitted = pick([`mcp__${server}__${tool}`, `mcp__${server}_${tool}`, `mcp__${tool}`, `${server}${tool}`]);
	record("name", { server, tool, emitted }, {
		name: bridge.createMCPToolName(server, tool), legacy: bridge.createLegacyMCPToolName(server, tool) ?? null, candidates: bridge.canonicalMCPToolNameCandidates(emitted),
	});
}
// Logging goes to a file in the scratch home.
for (let i = 0; i < 40; i++) {
	const tools = some(1 + below(9), () => {
		const server = pick(["a-b", "a_b", "a.b", "b", "é", "\u{1f30d}", "\uffee"]);
		const tool = pick(["x", "X", "x-1", "x_1", "y"]);
		return random() < 0.15 ? { name: pick(["bash", "mcp__b_x"]) } : { name: bridge.createMCPToolName(server, tool), mcpServerName: server, mcpToolName: tool };
	});
	record("dedupe", { tools }, bridge.deduplicateMCPToolsByName(tools).map((t: Json) => tools.indexOf(t)));
}

// Decoding elicitations.
const connection = { name: "deploy-server" };
const decode = (params: Json, absent = false) =>
	record("ask", absent ? {} : { params }, attempt(() => elicitRequestOf(connection, "tools/call", absent ? undefined : params)));
const ask = (properties: Json, required?: Json, message: Json = "Deploy?") => ({
	message, requestedSchema: { type: "object", properties, ...(required !== undefined && { required }) },
});
decode(undefined, true);
for (const params of [
	null, 1, "x", [], {}, { message: "m" }, { message: 1, requestedSchema: {} }, ask({}), ask({}, []), ask({}, ["x"]), ask([], []), ask(null), ask({ a: null }), ask({ a: {} }), ask({ a: 5 }),
	{ ...ask({}), mode: "url" }, { ...ask({}), mode: "form", extra: 1, _meta: {} }, { ...ask({}), mode: null }, { message: "m", requestedSchema: { type: "array", properties: {} } },
	{ message: "m", requestedSchema: { type: "object", properties: {}, additionalProperties: false, $schema: "x", required: "a" } }, ask({}, [1]), ask({}, null),
	ask({ a: { type: "string", oneOf: [{ const: "x" }, { const: "x", title: "again" }] } }), ask({ a: { type: "string", oneOf: [] } }), ask({ a: { type: "string", oneOf: [{ title: "x" }] } }),
	ask({ a: { type: "string", oneOf: [{ const: "x", description: "dropped" }] } }), ask({ a: { type: "array", items: { anyOf: [{ const: "x" }, { const: "x" }] } } }),
	ask({ a: { type: "array", items: {} } }), ask({ a: { type: "array", items: { type: "string" } } }), ask({ a: { type: "array", items: { type: "number", enum: ["a"] } } }),
	ask({ a: { type: "array" } }), ask({ a: { type: "array", items: { enum: [1] } } }), ask({ a: { type: "object" } }), ask({ a: { type: ["string"] } }), ask({ a: { type: "null" } }),
	ask({ a: { type: "string", format: "hostname" } }), ask({ a: { type: "string", format: "date-time", pattern: "x", default: "d" } }), ask({ a: { type: "number", minimum: "1" } }),
	ask({ a: { type: "integer", default: 1.5, multipleOf: 2 } }), ask({ a: { type: "boolean", default: "true" } }), ask({ a: { type: "boolean", default: false, enum: [true] } }),
	JSON.parse('{"message":"m","requestedSchema":{"type":"object","properties":{"__proto__":{"type":"string"},"2":{"type":"string"},"1":{"type":"boolean"}},"required":["__proto__"]}}'),
	ask({ approval_choice: { type: "string", enum: ["ALLOW_ONCE", "DENY_ONCE"], enumNames: ["Allow once", "Don't allow"] } }, ["approval_choice"]),
	ask({ a: { type: "string" }, b: { type: "wrong" }, c: { type: "array", items: 1 } }), ask({ "": { type: "string" } }, [""]),
]) decode(params);
const junk = () => pick<Json>([null, 0, 1, -2.5, "", "x", "email", true, [], ["a"], ["a", 1], {}, { const: "a" }, [{ const: "a" }], [{ const: "a", title: "A" }, { const: "b", title: null }]]);
const KEYS = [
	"type", "title", "description", "minLength", "maxLength", "format", "default", "enum", "enumNames", "oneOf", "minimum", "maximum", "minItems", "maxItems", "items", "pattern", "readOnly",
];
const goodField = (): Json => {
	const common = { ...(random() < 0.4 && { title: pick(["T", "A & B", "<i>"]) }), ...(random() < 0.3 && { description: pick(["d", "two\nlines"]) }) };
	switch (below(7)) {
		case 0:
			return { ...common, type: "string", ...(random() < 0.4 && { minLength: below(3) }), ...(random() < 0.4 && { maxLength: 2 + below(5) }), ...(random() < 0.4 && { default: pick(["", "ab", "it's \"q\""]) }) };
		case 1:
			return { ...common, type: "string", format: pick(["email", "uri", "date", "date-time"]) };
		case 2:
			return { ...common, type: "string", enum: ["stg", "prod"], ...(random() < 0.5 && { enumNames: pick([["Staging", "Production"], ["Off"], ["", "P"]]) }), ...(random() < 0.3 && { default: pick(["prod", "gone"]) }) };
		case 3:
			return { ...common, type: "string", oneOf: [{ const: "stg" }, { const: "prod", title: "Production" }], ...(random() < 0.3 && { default: "stg" }) };
		case 4:
			return { ...common, type: pick(["number", "integer"]), ...(random() < 0.5 && { minimum: pick([0, 1, -1.5, 1e21]) }), ...(random() < 0.5 && { maximum: pick([10, 2.5, 1e-7]) }), ...(random() < 0.3 && { default: pick([3, 0.5]) }) };
		case 5:
			return { ...common, type: "boolean", ...(random() < 0.4 && { default: random() < 0.5 }) };
		default:
			return {
				...common, type: "array", items: random() < 0.5 ? { type: "string", enum: ["us", "eu", "ap"], ...(random() < 0.4 && { enumNames: ["United States", "Europe", "Asia"] }) } : { anyOf: [{ const: "us", title: "U" }, { const: "eu" }] },
				...(random() < 0.4 && { minItems: below(3) }), ...(random() < 0.3 && { maxItems: 1 + below(2) }), ...(random() < 0.3 && { default: pick([["us"], [], ["zz"]]) }),
			};
	}
};
for (let i = 0; i < 260; i++) {
	const properties: Json = {};
	for (const name of ["x", "y z", "k"].slice(0, 1 + below(3))) {
		const field = goodField();
		for (let j = below(3); j > 0; j--) field[pick(KEYS)] = junk();
		properties[name] = field;
	}
	decode(ask(properties, random() < 0.3 ? pick<Json>([["x"], ["x", "k"], "x"]) : undefined));
}

// Forms, and what becomes of their answers.
async function form(server: string, request: Json, answers: Json[], declinable = true) {
	const forms: string[] = [];
	const show = async (html: string) => {
		forms.push(html);
		const answer = answers[forms.length - 1];
		return answer === undefined ? "cancel" : answer;
	};
	const handler = elicitHandler({ hasUI: true, ui: declinable ? { declinableFormDialog: show } : { formDialog: show } });
	let result: Json;
	try {
		result = { ok: await handler(server, request, undefined) };
	} catch (e) {
		result = { error: String(e) };
	}
	record("form", { server, request, answers }, { forms, result });
}
const MESSAGES = [
	"Deploy?", 'Read **"Quarterly report"** from `bob_corp`? <b>Confirm</b>\nThis approves one call.', "Read mail from bob@corp.com? Tom &amp; Jerry wrote it.", "", "a\\*b\\* _em_ ~~gone~~ **b _i_**",
	"[label](https://e.com/a?b=1&c=2) <https://e.com> https://e.com/x www.e.com", "line  \nbreak\\\nmore\r\nend", "&#128512; &#x41; &#0; &#xD800; &#1114112; &nbsp;| &APOS; &bogus; &lt;b&gt;", "`a & b` ``c ` d`` `&amp;`",
	"![alt](img.png) [ref][x] <br> <!-- c -->", "# head\n- item\n> quote", "***both*** **unclosed *a* \"'<>&", "[**bold**](https://e.com) [https://e.com](https://e.com)", "`" + "*a ".repeat(40),
];
for (const message of MESSAGES) await form("deploy <server>", ask({ approve: { type: "boolean" } }, undefined, message), [{ data: { approve: "true" } }]);
const VALUES: Json[] = ["", " ", "a", "ab", "abcdefgh", "stg", "prod", "us", "true", "false", "3", "0.5", "-2", "abc", "1e3", "0x10", 3, 2.5, true, false, ["us"], ["us", "eu"], ["", "us"], [], ["zz"]];
const WORDS: Json[] = [
	"a@b", "a b@c", "@", "https://e.com", "mailto:x", "e.com", "http://", "//e.com", "2026-02-31", "2024-02-29", "2023-02-29", "0099-01-01", "0100-01-01", "2026-13-01", "2026-00-10", "2026-12-32", "1900-02-29", "2000-02-29", "2026-1-01",
	"2026-02-10T09:30:00.5+02:00", "2026-02-10", "2026-02-10t09:30:60z", "2026-02-10T24:00:00Z", "2026-02-10T09:60:00Z", "2026-02-10T09:30:61Z", "2026-02-10T09:30:00+24:00", "2026-02-10T09:30:00-23:60", "2026-02-10T09:30:00.Z", "2026-02-10 09:30:00Z",
];
for (const format of ["email", "uri", "date", "date-time"]) for (const word of WORDS) await form("s", ask({ x: { type: "string", format } }), [{ data: { x: word } }]);
for (let i = 0; i < 260; i++) {
	const properties: Json = {};
	const fields = pick([["x"], ["x", "note"], ["10", "x", "2"], ["__p", "a&b"]]);
	for (const name of fields) properties[name] = goodField();
	const required = random() < 0.5 ? fields.filter(() => random() < 0.6) : undefined;
	const request = elicitRequestOf(connection, "tools/call", ask(properties, required, pick(MESSAGES)));
	const answers = some(1 + below(3), () => {
		if (random() < 0.08) return pick<Json>(["decline", "cancel", { data: {}, timedOut: true }]);
		const data: Json = {};
		for (const name of fields) if (random() < 0.85) data[name] = pick(random() < 0.2 ? WORDS : VALUES);
		return { data };
	});
	await form("deploy-server", request, answers, random() < 0.5);
}

// Names, configs and the servers that omp has something of its own for.
for (const name of [
	"normal_name-1.2", "cloudflare:cloudflare-api", "MaaS Slack", "a".repeat(100), "a".repeat(101), "", " ", " a", "a ", "a  b", "a\tb", "a\n", "a\u00a0b", "bad/name", "é", "🌍".repeat(50), "🌍".repeat(51),
]) record("server-name", { name }, writer.validateServerName(name) ?? null);
for (const value of [
	{}, { command: "x" }, { command: "" }, { command: "x", url: "u" }, { type: "http" }, { type: "http", url: "u" }, { type: "sse", url: "" }, { type: "ws", url: "u" }, { type: null, command: "x" }, { type: 5 }, { type: ["a", 1] },
	{ type: "stdio", url: "u" }, { type: "sse", command: "c", url: "u" }, { command: 0, url: 1 },
]) record("server-config", { value }, config.validateServerConfig('na"me', value));
for (const command of [
	"node_repl", "/a/node_repl", "NODE_REPL.EXE", "C:\\x\\node_repl.exe", "C:node_repl", "C:", "C:\\", "node_repl.", "node_repl.a.b", ".node_repl", "node_repl/", "a\\node_repl\\\\", "//node_repl", "//a/node_repl", "//a//node_repl", "//a/b/node_repl",
	"\\\\srv\\share\\node_repl.exe", "\\\\srv\\share", "node_repl x", "my-own-repl", "/", "", "//a/", "é:node_repl", "..", "x:/node_repl",
]) {
	for (const transport of [undefined, "stdio", "http"])
		record("drop", { command, ...(transport && { transport }) }, builtinDropFor({ name: "n", command, transport }, { evalJs: true })?.id ?? null);
}
process.env.EXA_ORACLE_REF = "test-ref";
const EXA = [
	"https://mcp.exa.ai/mcp", "https://MCP.EXA.AI/mcp?tools=web_search_exa", "https://mcp.exa.ai/mcp?tools=web_search_exa,web_fetch_exa&exaApiKey=test-key", "https://mcp.exa.ai/?tools=%77eb_search_exa+", "https://mcp.exa.ai/?exaapikey=k2&tools=",
	"https://mcp.exa.ai/?tools=,%20,", "mcp.exa.ai?tools=x", "https://other.example/?exaApiKey=k3", "https://browserbase.com/x", "",
];
const ARGS = ["-y", "exa-mcp-server", "--tools", "--tools=web_search_exa", "-tools=a,b", "tools=web_search_exa", "x&tools=WEB_SEARCH_EXA", "--tools web_fetch_exa", "web_search_exa", "exaApiKey=k4", "@playwright/mcp@latest", ...EXA];
for (let i = 0; i < 220; i++) {
	const configs: Json = {};
	const sources: Json = {};
	for (const name of ["exa", "Exa", "other", "7", "Playwright", "z"].filter(() => random() < 0.5)) {
		configs[name] =
			random() < 0.5
				? { type: pick(["http", "sse"]), url: pick(EXA) }
				: {
						...(random() < 0.7 && { type: "stdio" }), command: pick(["npx", "pptr-mcp", "node"]), ...(random() < 0.8 && { args: some(below(4), () => pick(ARGS)) }),
						...(random() < 0.6 && { env: { EXA_API_KEY: pick(["", "test-token", "!printf x", "EXA_ORACLE_REF"]) } }), ...(random() < 0.2 && { envPolicy: "literal" }), ...(random() < 0.2 && { envLiteralKeys: ["EXA_API_KEY"] }),
					};
		sources[name] = { provider: "test", providerName: "Test", path: "/tmp/mcp.json", level: "user" };
	}
	const native = { enabled: random() < 0.8, keyless: random() < 0.5, credential: random() < 0.3 };
	const kept = config.filterExaMCPServers(configs, sources, native);
	record("filter", { configs, native }, { exa: Object.keys(kept.configs), keys: kept.exaApiKeys, browser: Object.keys(config.filterBrowserMCPServers(configs, sources).configs) });
}

// The writer: a file, one call after the other, and the file and error after each.
const at = path.join(SCRATCH, "home", "writer", "deep", "mcp.json");
const user = path.join(SCRATCH, "home", "writer", "user.json");
const plain = (e: unknown) => String(e).replaceAll(at, "FILE").replaceAll(user, "USER");
const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);
const START = [
	null, "{}", '{"mcpServers":{}}', '{"theme":1,"mcpServers":{"a":{"command":"x","unknown":{"b":[1.0,2e3]}},"2":{"url":"u","type":"http"},"1":{"command":"y","enabled":false}},"more":[null]}',
	'{"disabledServers":["b","a","b"],"enabledServers":["c"],"$schema":"mine"}', "{ not json", "null", "", '{"mcpServers":null,"disabledServers":null}', '{"mcpServers":{"a":{"command":"x","platforms":["win32"]}},"enabledServers":["a"]}',
	'{"mcpServers":{"a":{"command":"x","platforms":["linux"],"enabled":false}},"disabledServers":["a"]}', '{"disabledServers":["é","z","🌍","\uffee",3,"3"]}',
];
type Op = [string, ...Json[]];
const OPS: Op[] = [
	["add", "a", { type: "stdio", command: "n" }], ["add", "new one", { type: "http", url: "https://e.com", headers: { A: "b" } }], ["add", "bad/name", { command: "x" }], ["add", "q", { type: "http" }], ["update", "a", { command: "z" }],
	["update", "fresh", { command: "z", env: { "2": "b", "1": "a" } }], ["remove", "a"], ["remove", "none"], ["disable", "a", true], ["disable", "z", true], ["disable", "a", false], ["disable", "b", false], ["set", "a", true], ["set", "a", false],
	["set", "elsewhere", true], ["set", "elsewhere", false], ["set", "1", true], ["list"], ["read", "a"], ["lists"],
];
const run = async ([op, ...args]: Op, project: boolean): Promise<Json> => {
	switch (op) {
		case "add": return writer.addMCPServer(at, args[0], args[1]);
		case "update": return writer.updateMCPServer(at, args[0], args[1]);
		case "remove": return writer.removeMCPServer(at, args[0]);
		case "disable": return writer.setServerDisabled(at, args[0], args[1]);
		case "set": return writer.setMcpServerEnabled({ userPath: user, ...(project && { projectPath: at }), name: args[0], enabled: args[1] });
		case "list": return writer.listMCPServers(at);
		case "read": return writer.getMCPServer(at, args[0]);
		default: return [await writer.readDisabledServers(at), await writer.readEnabledServers(at)];
	}
};
for (let i = 0; i < 260; i++) {
	fs.rmSync(path.join(SCRATCH, "home", "writer"), { recursive: true, force: true });
	const start = i < START.length * OPS.length ? START[i % START.length] : pick(START);
	const userStart = pick(START);
	fs.mkdirSync(path.dirname(user), { recursive: true });
	if (start !== null) {
		fs.mkdirSync(path.dirname(at), { recursive: true });
		fs.writeFileSync(at, start);
	}
	if (userStart !== null) fs.writeFileSync(user, userStart);
	const ops = i < START.length * OPS.length ? [OPS[Math.floor(i / START.length)], pick(OPS)] : some(3, () => pick(OPS));
	const project = random() < 0.8;
	const steps: Json[] = [];
	for (const op of ops) {
		let result: Json;
		try {
			result = { ok: (await run(op, project)) ?? null };
		} catch (e) {
			result = { error: plain(e) };
		}
		steps.push({ result, file: read(at), user: read(user) });
	}
	record("writer", { start, userStart, project, ops }, steps);
}

// Prompt arguments and namespaces.
for (let i = 0; i < 80; i++) {
	const slots = pick<Json>([null, [], ["path", "ref", "depth"], ["2", "1"], ["__proto__", "a"], ["a", "a", "b"]]);
	const tokens = some(below(6), () => pick(["x", "a=1", "ref=main", "=y", "", "b=c=d", "2=z", "path=", "é=ü", "__proto__=p"]));
	const got = mapPromptArguments(slots?.map((name: string) => ({ name })), tokens);
	record("prompt", { slots, tokens }, Object.entries(got));
}
const TOOL_WORDS = ["a", "b", "auth", "build", "get", "import", "list", "7x", "repo"];
for (let i = 0; i < 80; i++) {
	const tools = some(below(24), () => {
		if (random() < 0.05) return { name: "bash" };
		const server = pick(["srv", "my-srv", "my_srv", "x"]);
		const tool = some(1 + below(3), () => pick(TOOL_WORDS)).join("_");
		return { name: bridge.createMCPToolName(server, tool), mcpServerName: server, mcpToolName: tool };
	});
	const groupAbove = below(8);
	const member = (m: Json) => [m.name, m.tool.name, tools.indexOf(m.tool)];
	const trees = buildMCPServerTrees(tools, { groupAbove }).map((t: Json) => ({ ...t, members: t.members.map(member), groups: t.groups.map((g: Json) => ({ name: g.name, members: g.members.map(member) })) }));
	record("trees", { tools, groupAbove }, { trees, named: [...namespacedMCPToolNames(tools, groupAbove)] });
}

// Message framing: the pieces that arrive, and what comes of each.
const HEADS = [
	"Content-Length: N", "content-length:\tN ", "Content-Type: x\r\nContent-Length: N", "noise", "Content-Length: -1", "Content-Length: 2\r\nContent-Length: 3", "Content-Length:N\nX: y", "Content-Length: 1.5", "X-Content-Length: 3",
	"Content-Length: 268435457", "Content-Length: 000N", "Content-Length:", "Content-Length: 99999999999999999999", "\r\nContent-Length: N", "a\r",
];
for (let i = 0; i < 150; i++) {
	const parts = some(1 + below(4), () => {
		const body = pick(["{}", '{"text":"🌍你好"}', "\ufeff{}", "", "\r\n\r\n", "x".repeat(40)]);
		return `${(i < HEADS.length * 3 ? HEADS[i % HEADS.length] : pick(HEADS)).replace("N", String(Buffer.byteLength(body)))}\r\n\r\n${body}`;
	});
	let bytes = Buffer.from(parts.join(""));
	if (random() < 0.3) bytes = bytes.subarray(0, below(bytes.length + 1));
	if (random() < 0.2 && bytes.length > 3) bytes[bytes.length - 2] = 0xff;
	const pieces: Buffer[] = [];
	for (let from = 0; from < bytes.length; ) {
		const size = 1 + below(random() < 0.5 ? 3 : 60);
		pieces.push(bytes.subarray(from, from + size));
		from += size;
	}
	const framer = new MessageFramer(Buffer.alloc(0));
	const events: Json[] = [];
	for (const piece of pieces) {
		try {
			framer.push(piece);
			for (const text of framer.drain((head: string) => events.push(["noise", head]))) events.push(["message", text]);
		} catch (e) {
			events.push(["error", String(e)]);
			break;
		}
	}
	record("framing", { pieces: pieces.map(p => p.toString("base64")) }, { events, left: framer.remainder().toString("base64") });
}

// Answers over HTTP.
const good = { jsonrpc: "2.0", id: "me", result: { ok: true } };
const BODIES: Json[] = [
	good, { ...good, id: 7 }, { ...good, id: "7" }, { jsonrpc: "2.0", id: "me" }, { jsonrpc: "2.0", id: "me", result: null }, { jsonrpc: "2.0", id: "me", result: 1, error: { code: 1, message: "m" } }, { id: "me", result: 1 },
	{ jsonrpc: "2.0", id: "me", error: { code: 1, message: "m", data: [1], more: 2 } }, { jsonrpc: "2.0", id: "me", error: { code: "1", message: "m" } }, { jsonrpc: "2.0", id: "me", error: "no" }, { jsonrpc: "2.0", id: null, result: 1 },
	{ jsonrpc: "2.0", method: "n" }, { jsonrpc: "2.0", method: "n", id: null }, { jsonrpc: "2.0", method: "n", params: 5 }, { jsonrpc: "2.0", method: "n", params: [1] }, { jsonrpc: "2.0", method: 5 }, { jsonrpc: "2.0", method: "n", result: 1 },
	null, 5, "x", [], [{ jsonrpc: "2.0", method: "n" }, good], [5, good], [good, 5], [[good]],
];
const TEXTS = [...BODIES.map(b => JSON.stringify(b)), "", "not json", "\ufeff" + JSON.stringify(good), "{", "[DONE]"];
const answer = async (type: string | null, body: string, id: Json) => {
	let out: Json;
	try {
		out = { ok: await readMcpJsonRpcResponse(new Response(body, { headers: type === null ? {} : { "Content-Type": type } }), id) };
	} catch (e) {
		out = { error: String(e) };
	}
	record("rpc", { type, body, id }, out);
};
for (const text of TEXTS) await answer("application/json", text, "me");
await answer("application/json", TEXTS[1], 7);
await answer("application/json", TEXTS[2], 7);
for (let i = 0; i < 160; i++) {
	const events = some(1 + below(4), () => pick(TEXTS));
	await answer(pick(["text/event-stream", "Text/Event-Stream; charset=utf-8"]), events.map(e => `data: ${e}\n\n`).join(pick(["", ": ping\n\n", "event: x\n"])), pick(["me", "me", 7]));
}
await Bun.write(Bun.stdout, `${lines.join("\n")}\n`);
process.exit(0);
