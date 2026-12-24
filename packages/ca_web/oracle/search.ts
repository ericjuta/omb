/** Records what upstream's web search asks and answers, against a scripted fetch. See ../PARITY.md for how to run it. */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { Database } from "bun:sqlite";
import { parseSearchQuery } from "@oh-my-pi/pi-coding-agent/web/search/query";

// No page is ever opened in a browser: each load fails with the words that omb uses.
Bun.plugin({
	name: "no browser",
	setup(build) {
		build.onLoad({ filter: /src\/web\/browse\.ts$/ }, () => ({
			contents: `export async function browse(url) { return { status: 0, url, headers: [], error: "omb cannot open pages in a browser yet" }; }`,
			loader: "ts",
		}));
	},
});

let NOW = Date.UTC(2026, 11, 1, 12);
const RealDate = Date;
globalThis.Date = class extends RealDate {
	constructor(...args: []) {
		super(...((args.length === 0 ? [NOW] : args) as []));
	}
	static override now(): number {
		return NOW;
	}
} as DateConstructor;
Math.random = () => 0;

interface Answer { url?: string; status?: number; headers?: Record<string, string>; body?: string; error?: string }
interface Case {
	name: string; provider: string; call?: "tool"; model: string; sessionModel?: string; env?: Record<string, string>; keys?: Record<string, string>;
	settings?: Record<string, unknown>; params: Record<string, unknown>; answers: Answer[];
}

let answers: Answer[] = [];
let requests: Record<string, unknown>[] = [];
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const plain = (text: string) => text.replaceAll(uuid, "<uuid>").replaceAll(process.env.HOME!, "@HOME@");
const scripted = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
	const request = input instanceof Request ? input : undefined;
	const url = request?.url ?? String(input);
	// Lookups beside the search: the newest version of Codex, and what Copilot bills. They are not part of a case.
	if (url === "https://registry.npmjs.org/@openai/codex/latest" || url.endsWith("/copilot_internal/user")) return new Response("", { status: 404 });
	const headers: Record<string, string> = {};
	for (const [name, value] of new Headers(init?.headers ?? request?.headers)) headers[name] = plain(value);
	const body = init?.body ?? undefined;
	requests.push({
		method: init?.method ?? request?.method ?? "GET", url: plain(url), headers,
		body: body === undefined ? "" : plain(typeof body === "string" ? body : body instanceof URLSearchParams ? body.toString() : await new Response(body as BodyInit).text()),
	});
	const at = answers.findIndex(a => a.url === undefined || url.startsWith(a.url));
	const answer: Answer = at < 0 ? { status: 404, body: "" } : answers.splice(at, 1)[0]!;
	if (answer.error) throw new Error(answer.error);
	const status = answer.status ?? 200;
	return new Response(status === 204 ? null : (answer.body ?? ""), { status, headers: answer.headers });
};
globalThis.fetch = scripted as typeof fetch;

const { resetSettingsForTest, Settings } = await import("@oh-my-pi/pi-coding-agent/config/settings");
const { ModelRegistry } = await import("@oh-my-pi/pi-coding-agent/config/model-registry");
const { AuthStorage, SqliteAuthCredentialStore } = await import("@oh-my-pi/pi-ai/auth-storage");
const { runSearchQuery, WebSearchTool } = await import("@oh-my-pi/pi-coding-agent/web/search");
const { getGroundedSearchProvider, getSearchProvider } = await import("@oh-my-pi/pi-coding-agent/web/search/provider");
const { applyQueryConstraints, formatQuery, formatScraperQuery, GOOGLE_QUERY_SYNTAX } = await import("@oh-my-pi/pi-coding-agent/web/search/query");

const here = import.meta.dir;
const out = process.argv[2]!;
const systemPrompt = "SYSTEM";
const lines: string[] = [];
const base = { ...process.env };
for (const file of fs.readdirSync(path.join(here, "cases")).sort()) {
	for (const line of fs.readFileSync(path.join(here, "cases", file), "utf8").split("\n")) {
		if (!line.trim()) continue;
		const c = JSON.parse(line) as Case;
		// An engine that had too many requests is left alone for minutes; the next case comes later.
		NOW += 3_600_000;
		for (const name of Object.keys(process.env)) if (!(name in base)) delete process.env[name];
		Object.assign(process.env, c.env ?? {});
		resetSettingsForTest();
		const settings = await Settings.init({ inMemory: true, overrides: c.settings ?? {} });
		const authStorage = new AuthStorage(new SqliteAuthCredentialStore(new Database(":memory:")));
		for (const [provider, key] of Object.entries(c.keys ?? {})) authStorage.keys.setRuntime(provider, key);
		const modelRegistry = new ModelRegistry(authStorage, undefined, { settings });
		const find = (selector: string) => {
			const slash = selector.indexOf("/");
			return modelRegistry.find(selector.slice(0, slash), selector.slice(slash + 1));
		};
		answers = structuredClone(c.answers);
		requests = [];
		const record: Record<string, unknown> = {};
		try {
			if (c.call === "tool") {
				const result = await runSearchQuery(c.params as { query: string }, { authStorage, modelRegistry, settings, sessionId: "s1", sessionModel: c.sessionModel ? find(c.sessionModel) : undefined });
				record.text = result.content[0]!.text;
				record.details = result.details;
			} else {
				const model = find(c.model);
				if (!model) throw new Error(`no model ${c.model}`);
				const provider = model.provider === "web" ? await getSearchProvider(model.id) : await getGroundedSearchProvider(model.webSearch!);
				record.available = [await provider.isAvailable(authStorage, model), await provider.isExplicitlyAvailable(authStorage, model), await provider.isKeyless(authStorage, model)];
				const query = c.params.query as string;
				record.response = await provider.search({ systemPrompt, timeoutMs: 60_000, ...c.params, query, parsedQuery: parseSearchQuery(query), authStorage, modelRegistry, model } as never);
			}
		} catch (error) {
			const e = error as Error & { provider?: string; status?: number };
			record.error = { message: plain(e.message), provider: e.name === "SearchProviderError" ? e.provider : undefined, status: e.name === "SearchProviderError" ? e.status : undefined };
		}
		record.requests = requests;
		lines.push(JSON.stringify({ ...c, now: NOW, group: path.basename(file, ".jsonl"), result: JSON.parse(plain(JSON.stringify(record))) }));
		authStorage.close();
	}
}
fs.writeFileSync(path.join(out, "search.jsonl"), `${lines.join("\n")}\n`);

const queries: string[] = [];
const sources = JSON.parse(fs.readFileSync(path.join(here, "sources.json"), "utf8"));
for (const query of JSON.parse(fs.readFileSync(path.join(here, "queries.json"), "utf8")) as string[]) {
	const parsed = parseSearchQuery(query);
	const left = applyQueryConstraints(sources, parsed);
	queries.push(JSON.stringify({
		query, now: NOW, parsed, google: formatQuery(parsed, GOOGLE_QUERY_SYNTAX), plain: formatQuery(parsed), phrases: formatQuery(parsed, { phrases: true, site: true }), scraper: formatScraperQuery(query, parsed),
		left: left.sources.map(s => s.url), dropped: left.dropped,
	}));
}
fs.writeFileSync(path.join(out, "queries.jsonl"), `${queries.join("\n")}\n`);

resetSettingsForTest();
const tools: unknown[] = [];
for (const setup of [{ keys: ["xai"] }, { keys: ["brave", "kagi"], choice: true }] as { keys?: string[]; choice?: boolean }[]) {
	resetSettingsForTest();
	const settings = await Settings.init({ inMemory: true, overrides: { modelRoles: { web: "web/brave" }, "retry.fallbackChains": { web: ["web/kagi"] }, "providers.webSearchProviderChoice": setup.choice === true } });
	const authStorage = new AuthStorage(new SqliteAuthCredentialStore(new Database(":memory:")));
	for (const key of setup.keys ?? []) authStorage.keys.setRuntime(key, "test-key");
	const modelRegistry = new ModelRegistry(authStorage, undefined, { settings });
	const tool = new WebSearchTool({ authStorage, modelRegistry, settings } as never);
	tools.push({ keys: setup.keys ?? [], choice: setup.choice === true, name: tool.name, label: tool.label, summary: tool.summary, loadMode: tool.loadMode, strict: tool.strict, parameters: tool.parameters.toJsonSchema(), description: setup.choice ? undefined : tool.description });
	authStorage.close();
}
fs.writeFileSync(path.join(out, "tool.json"), `${JSON.stringify(tools, null, "\t")}\n`);
process.exit(0);
