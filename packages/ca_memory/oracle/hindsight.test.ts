/**
 * Records what upstream makes of a conversation for a Hindsight server: names of banks and tags, the requests that it sends to one on loopback,
 * the files that wait for it, the block of the first prompt, that of the mental models, and what `/memory mm` shows of them.
 *
 * Run it as `sharpshooter.test.ts`; PARITY.md has the line.
 */
import "../../ca_contract_data/oracle/scratch_only";
import { test } from "bun:test";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { computeBankScope } from "@oh-my-pi/pi-coding-agent/hindsight/bank";
import { HindsightApi } from "@oh-my-pi/pi-coding-agent/hindsight/client";
import { loadHindsightConfig } from "@oh-my-pi/pi-coding-agent/hindsight/config";
import { composeRecallQuery, HINDSIGHT_RECALL_MAX_QUERY_TOKENS, type HindsightMessage, prepareRetentionTranscript, truncateRecallQuery } from "@oh-my-pi/pi-coding-agent/hindsight/content";
import { diffMentalModelContent, renderMentalModelsBlock, resolveSeedsForScope, summarizeMentalModel, tryLoadMentalModelsBlock } from "@oh-my-pi/pi-coding-agent/hindsight/mental-models";
import { HindsightOutbox } from "@oh-my-pi/pi-coding-agent/hindsight/outbox";
import { HindsightSessionState } from "@oh-my-pi/pi-coding-agent/hindsight/state";
import { MemoryRecallTool } from "@oh-my-pi/pi-coding-agent/tools/memory-recall";
import { MemoryReflectTool } from "@oh-my-pi/pi-coding-agent/tools/memory-reflect";
import { MemoryRetainTool } from "@oh-my-pi/pi-coding-agent/tools/memory-retain";

const scratch = process.env.ORACLE_SCRATCH as string;
const scopings = ["global", "per-project", "per-project-tagged"] as const;
const model = (id: string, name: string, content: string | undefined, more: Record<string, unknown> = {}) => ({ id, bank_id: "omp", name, content, ...more });
const found = [
	{ id: "a", text: "The staging host is alpha-7.", type: "world", mentioned_at: "2026-01-02T03:04:05Z", score: 1 },
	{ id: "b", text: "Fridays are quiet." }, { text: "Two\nlines", type: null, mentioned_at: null },
];
/** What the server says to a request; `n` counts those with the same method and path. */
function reply(method: string, where: string): unknown {
	if (where.endsWith("/memories/recall")) return { results: found };
	if (where.endsWith("/reflect")) return { text: "  Deploy to alpha-7.\n" };
	if (where.endsWith("/history")) return [{ previous_content: "one\ntwo", changed_at: "2026-02-02" }, { previous_content: null, changed_at: "2026-01-01" }];
	if (method === "GET" && where.includes("/mental-models/")) return model("style", "Style", "one\nthree");
	if (where.endsWith("/mental-models")) return { items: [model("style", "Style", "Use tabs.")] };
	return {};
}

test("record", async () => {
	const requests: { method: string; path: string; authorization: string | null; type: string | null; agent: boolean; body: unknown }[] = [];
	let failure: { status: number; body: string } | undefined;
	const server = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(r) {
			const url = new URL(r.url);
			const text = await r.text();
			requests.push({ method: r.method, path: url.pathname + url.search, authorization: r.headers.get("authorization"), type: r.headers.get("content-type"), agent: (r.headers.get("user-agent") ?? "").startsWith("omp/"), body: text ? JSON.parse(text) : null });
			if (failure) return new Response(failure.body, { status: failure.status });
			return Response.json(reply(r.method, url.pathname));
		},
	});
	const base = `http://127.0.0.1:${server.port}`;
	const settings = (more: Record<string, unknown>) => Settings.isolated({ "memory.backend": "hindsight", "hindsight.apiUrl": `${base}/`, ...more } as never);
	const plain = (v: unknown) => JSON.parse(JSON.stringify(v).replaceAll(base, "<base>").replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)/g, t => (t.startsWith("2026-01-0") ? t : "<time>")));

	const scopes: unknown[] = [];
	for (const [bank, prefix] of [[undefined, undefined], [" team ", " my "], ["", "x"], ["a/b", undefined]]) for (const cwd of ["/home/u/General", "/home/u/my app", "/", "/w/ÄÖ"]) for (const scoping of scopings) {
		const s = computeBankScope({ bankId: bank ?? null, bankIdPrefix: prefix ?? "", scoping } as never, cwd);
		scopes.push({ bank, prefix, cwd, scoping, id: s.bankId, tag: s.retainTags?.[0] });
	}

	// The directory of the outbox for an address.
	const places: unknown[] = [];
	for (const [i, url] of ["http://localhost:8888", "http://localhost:8888/", "HTTP://LocalHost:80/a/b//", "https://user:pass@memory.example.com:443/x?key=1#y", "https://memory.example.com:8443"].entries()) {
		const agentDir = path.join(scratch, `case-place${i}`);
		const box = new HindsightOutbox({ agentDir, apiUrl: url, bankId: "my bank", apiToken: null, client: {} as never, ensureBank: async () => {} });
		await box.enqueue({ sessionId: "s", toolCallId: "c", context: "", tags: [] }, [{ content: "x" }]);
		places.push({ url, dir: (await fs.readdir(path.join(agentDir, "hindsight-outbox")))[0] });
	}

	const seeds: unknown[] = [];
	for (const scoping of scopings) for (const [tag, most] of [["project:my app/x", undefined], ["project:--", 512]] as const) {
		const tags = scoping === "per-project-tagged" ? [tag] : undefined;
		for (const s of resolveSeedsForScope({ bankId: "omp", retainTags: tags }, scoping, most)) seeds.push({ scoping, tag, most, id: s.id, body: { id: s.id, name: s.name, source_query: s.sourceQuery, ...(s.tags.length ? { tags: s.tags } : {}), max_tokens: s.maxTokens, trigger: s.trigger }, older: s.legacyIds?.[0] });
	}

	const long = (n: number, word: string) => Array.from({ length: n }, (_, i) => `${word} ${i}`).join("\n");
	const sets = [
		[], [model("a", "A", undefined), model("b", "B", "  \n")],
		[model("b", "beta", " Second. "), model("a", "Alpha", "First."), model("c", "other", "Not here.", { tags: ["project:else"] }), model("d", "mine", "Mine.", { tags: ["project:else", "project:p"] })],
		[model("a", "A", long(400, "line")), model("b", "B", "short"), model("c", "C", long(200, "row 😀"))],
		Array.from({ length: 30 }, (_, i) => model(`m${i}`, `Model ${i}`, long(20, `m${i}`))),
	];
	const blocks: unknown[] = [];
	for (const [set, items] of sets.entries()) for (const most of [16000, 4000, 900, 200, 99, 90]) for (const tags of [undefined, ["project:p"]]) {
		const r = await tryLoadMentalModelsBlock({ listMentalModels: async () => ({ items: structuredClone(items) }) } as never, "omp", most, tags);
		blocks.push({ set, most, tag: tags?.[0], block: r.ok ? (r.block ?? null) : "failed" });
	}
	void renderMentalModelsBlock;
	const changes = [["a\nb\nc", "a\nx\nc\nd"], ["", "new"], ["old", ""], ["same", "same"], [long(300, "o"), long(300, "n")], [long(1200, "x"), `${long(1200, "x")}\nend`]].map(([before, after]) => ({ before, after, diff: diffMentalModelContent(before!, after!) }));
	const lines = [model("a", "A", ""), model("b", "B", "", { tags: ["x", "y"], last_refreshed_at: "2026-01-02" })].map(m => ({ model: m, line: summarizeMentalModel(m as never) }));

	const talk: HindsightMessage[] = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `${i % 2 ? "answer" : "question"} ${i} ${"about the thing 😀 ".repeat(20)}`, timestamp: `2026-01-02T03:04:${String(i).padStart(2, "0")}.000Z` }));
	const queries: unknown[] = [];
	for (const turns of [1, 3, 6]) for (const latest of ["short question", "wörter äöü 日本語 ".repeat(200), "x ".repeat(900)]) {
		const query = composeRecallQuery(latest, [...talk, { role: "user", content: latest }], turns);
		queries.push({ latest, turns, cut: truncateRecallQuery(query, latest, 0, HINDSIGHT_RECALL_MAX_QUERY_TOKENS) });
	}
	const kept = [talk, [{ role: "user", content: "no time here" }, { role: "assistant", content: "." }, { role: "assistant", content: "<memories>\nold\n</memories>\nyes, so it is", timestamp: "2026-01-01" }], [{ role: "user", content: "kurz" }]].map(messages => ({ messages, text: prepareRetentionTranscript(messages, true, { includeTimestamps: true }).transcript }));

	const failures: unknown[] = [];
	const api = new HindsightApi({ baseUrl: base });
	for (const [status, body] of [[500, '{"detail":"no space"}'], [422, '{"detail":[{"loc":["items"],"msg":"bad"}]}'], [403, '{"message":"who are you"}'], [502, "<html>bad gateway</html>"], [500, ""], [500, '"text"'], [500, "null"], [400, '{"other":1}'], [500, `"${"y".repeat(3000)}"`]] as const) {
		failure = { status, body };
		failures.push({ status, body, message: await api.recall("omp", "q").then(() => "none", e => (e as Error).message) });
	}
	failure = undefined;

	// Tools, the first prompt, and what goes to the server.
	const stories: unknown[] = [];
	for (const [name, more] of [["tagged", { "hindsight.apiToken": "token-1", "hindsight.globalScope": true, "hindsight.bankMission": " Help. ", "hindsight.conversationTags": ["work", " "] }], ["plain", { "hindsight.scoping": "global", "hindsight.recallTypes": [], "hindsight.recallBudget": "high", "hindsight.recallMaxTokens": 10 }]] as const) {
		requests.length = 0;
		const agentDir = path.join(scratch, `case-${name}`);
		const cwd = "/w/General";
		const own = settings(more);
		const config = loadHindsightConfig(own);
		const scope = computeBankScope(config, cwd);
		const client = new HindsightApi({ baseUrl: config.hindsightApiUrl!, apiKey: config.hindsightApiToken ?? undefined });
		const entries: unknown[] = [];
		const noted: unknown[] = [];
		const manager = { getEntries: () => entries, getBranch: () => entries, getHeader: () => ({ id: "sess", timestamp: "2026-01-02T03:04:05.678Z" }), appendCustomEntry: (customType: string, data: unknown) => noted.push({ customType, data }) };
		const holder: { state?: HindsightSessionState } = {};
		const session = { settings: own, sessionManager: manager, subscribe: () => () => {}, getHindsightSessionState: () => holder.state, emitNotice: () => {}, proposeHeadRefresh: async () => {} } as never;
		const state = new HindsightSessionState({ agentDir, sessionId: "sess", client, bankId: scope.bankId, retainTags: scope.retainTags, recallTags: scope.recallTags, recallTagsMatch: scope.recallTagsMatch, config, session, banksSet: new Set() });
		holder.state = state;
		const tools = { settings: own, cwd, getHindsightSessionState: () => state } as never;
		const calls: unknown[] = [];
		const run = async (tool: { name: string; description: string; parameters: { toJsonSchema(): unknown }; execute(id: string, p: never): Promise<{ content: unknown }> }, params: unknown) => {
			const text = await tool.execute("call", params as never).then(r => (r.content as { text: string }[])[0]!.text, e => `threw: ${(e as Error).message}`);
			calls.push({ name: tool.name, params, description: tool.description, schema: tool.parameters.toJsonSchema(), text });
		};
		await run(new MemoryRecallTool(tools) as never, { query: "where is staging" });
		await run(new MemoryReflectTool(tools) as never, { query: "where to deploy", context: "now" });
		await run(new MemoryRetainTool(tools) as never, { items: [{ content: "Never push on Fridays.", context: "said in review" }, { content: "key password-aaaaaaaaaaaaaaaaaaaaaaaa token-1" }] });
		await run(new MemoryRetainTool(tools) as never, { items: [{ content: "For all.", scope: "global" }] });
		const box = path.join(agentDir, "hindsight-outbox");
		const dir = path.join(box, (await fs.readdir(box))[0]!);
		const files: Record<string, unknown> = {};
		for (const f of (await fs.readdir(dir)).sort()) if (!f.endsWith(".lock")) files[f] = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
		const waiting = { mode: ((await fs.stat(dir)).mode & 0o777).toString(8), files: plain(files) };
		state.retainQueue.dispose();
		await state.flushRetainQueue();
		const first = await state.beforeAgentStartPrompt("where is the staging host?");
		first?.commit();
		const messages: HindsightMessage[] = [{ role: "user", content: "fix the build", timestamp: "2026-01-02T03:05:00.000Z" }, { role: "assistant", content: "It is fixed.", timestamp: "2026-01-02T03:06:00.000Z" }];
		await state.retainSession(messages);
		stories.push({ name, more, calls, waiting, context: first?.context, noted: plain(noted), requests: plain(requests), left: (await fs.readdir(dir)).filter(f => f.startsWith("omp-")).length });
		requests.length = 0;
		const bank = scope.bankId;
		await client.createBank(bank, { reflectMission: config.bankMission.trim() || undefined });
		await client.listMentalModels(bank, { detail: "metadata" });
		await client.getMentalModel(bank, "my style/1");
		await client.createMentalModel(bank, "N", "Q", { id: "i", tags: ["t"], maxTokens: 9, trigger: { mode: "delta" } });
		await client.refreshMentalModel(bank, "style");
		await client.deleteMentalModel(bank, "style");
		await client.getMentalModelHistory(bank, "style");
		(stories.at(-1) as { models?: unknown }).models = plain(requests);
	}
	server.stop(true);
	await Bun.write(process.env.OUT as string, `${JSON.stringify({ scopes, places, seeds, sets, blocks, changes, lines, talk, queries, kept, failures, found, stories }, null, 1)}\n`);
}, 60_000);
