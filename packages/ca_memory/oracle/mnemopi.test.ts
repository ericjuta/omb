/**
 * Records what upstream makes of a conversation for the memory engine: names of banks, what is searched with, what is stored, the tools and
 * what they answer, the block of the first prompt, and the note about what has changed in it. Nothing is sent: there are no embeddings and
 * no language model.
 *
 * Run it as `sharpshooter.test.ts`; PARITY.md has the line.
 */
import "../../ca_contract_data/oracle/scratch_only";
import { test } from "bun:test";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { composeRecallQuery, type HindsightMessage, prepareEmbeddableRetentionTranscript, prepareRetentionTranscript, prepareUserRetentionTranscript, stripRetentionProtocolMarkers, truncateRecallQuery } from "@oh-my-pi/pi-coding-agent/hindsight/content";
import { mnemopiBackend } from "@oh-my-pi/pi-coding-agent/mnemopi/backend";
import { computeMnemopiBankScope, loadMnemopiConfig } from "@oh-my-pi/pi-coding-agent/mnemopi/config";
import { loadMnemopi, loadMnemopiCore } from "@oh-my-pi/pi-coding-agent/mnemopi/module";
import { MnemopiSessionState, renderMnemopiInstructions, setMnemopiSessionState } from "@oh-my-pi/pi-coding-agent/mnemopi/state";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { MemoryEditTool } from "@oh-my-pi/pi-coding-agent/tools/memory-edit";
import { MemoryRecallTool } from "@oh-my-pi/pi-coding-agent/tools/memory-recall";
import { MemoryReflectTool } from "@oh-my-pi/pi-coding-agent/tools/memory-reflect";
import { MemoryRetainTool } from "@oh-my-pi/pi-coding-agent/tools/memory-retain";

const scratch = process.env.ORACLE_SCRATCH as string;
const scopings = ["global", "per-project", "per-project-tagged"] as const;
type Tool = { name: string; label: string; summary: string; description: string; strict: boolean; loadMode: string; approval: unknown; parameters: { toJsonSchema(): unknown }; execute(id: string, params: unknown): Promise<{ content: { text: string }[]; details?: unknown }> };

let count = 0;
/** A project with banks of its own. */
async function place(overrides: Record<string, unknown> = {}) {
	const root = path.join(scratch, `case${count++}`);
	const [agentDir, cwd] = [path.join(root, "agent"), path.join(root, "project")];
	await fs.mkdir(cwd, { recursive: true });
	const settings = Settings.isolated({ "memory.backend": "mnemopi", "mnemopi.noEmbeddings": true, "mnemopi.llmMode": "none", ...overrides } as never);
	(settings as unknown as { getCwd(): string }).getCwd = () => cwd;
	const manager = SessionManager.create(cwd, path.join(root, "sessions"));
	const session = { settings, sessionManager: manager, sessionId: manager.getSessionId(), modelRegistry: {}, agent: {}, emitNotice: () => {}, subscribe: () => () => {} } as never;
	const config = loadMnemopiConfig(settings, agentDir);
	const names = new Map<string, string>();
	const plain = (text: string): string => {
		const bank = path.basename(path.dirname(config.dbPath));
		let out = text.replaceAll(root, "<root>").replaceAll(config.retainBank ?? "?", "<bank>").replaceAll(manager.getSessionId(), "<session>").replaceAll(bank, bank);
		for (const id of out.match(/\b[0-9a-f]{16}\b/g) ?? []) if (!names.has(id)) names.set(id, `<m${names.size + 1}>`);
		for (const [id, name] of names) out = out.replaceAll(id, name);
		return out.replace(/\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::[\d.]+)?Z?)?/g, "<time>");
	};
	const state = new MnemopiSessionState({ sessionId: manager.getSessionId(), config, session });
	await state.opened();
	setMnemopiSessionState(session, state);
	const toolSession = { cwd, settings, sessionManager: manager, getMnemopiSessionState: () => state } as never;
	const tools = [new MemoryRetainTool(toolSession), new MemoryRecallTool(toolSession), new MemoryReflectTool(toolSession), new MemoryEditTool(toolSession)] as never as Tool[];
	const calls: unknown[] = [];
	const ids: string[] = [];
	/** `#2` in the arguments is the id of the second memory. */
	const call = async (name: string, params: Record<string, unknown>) => {
		const tool = tools.find(t => t.name === name)!;
		const given = JSON.parse(JSON.stringify(params).replace(/#(\d+)/g, (_, n) => ids[Number(n) - 1] ?? "missing"));
		let text: string;
		try {
			const result = await tool.execute("c", given);
			text = result.content[0]!.text;
			for (const m of text.matchAll(/\(id: ([^)]+)\)/g)) if (!ids.includes(m[1]!)) ids.push(m[1]!);
		} catch (error) {
			text = `threw: ${(error as Error).message}`;
		}
		const tier = typeof tool.approval === "function" ? tool.approval(params) : tool.approval;
		calls.push({ name, params, tier, text: plain(text) });
	};
	return { root, agentDir, cwd, settings, manager, session, config, state, tools, calls, call, plain, ids };
}

const talk = (...lines: string[]): HindsightMessage[] => lines.map((content, i) => ({ role: i % 2 ? "assistant" : "user", content }));
const talks: HindsightMessage[][] = [
	talk("fix the build"),
	talk("hello there", "hi", "fix the build"),
	talk("first\nuser: not a turn\ntool: neither", "answer\n\nwith lines", "second", "...", "third 😀 question"),
	talk("one", "<memories>\n- old\n</memories>\nreal answer", "two", "<mental_models>x</mental_models>", "<relevant_memories>y</relevant_memories>three"),
	talk("[role: user]\nmarked\n[user:end]\n[timestamp: 2026-01-01]\n\n\n\nrest", "ok ok ok ok", " . ", "last answer here"),
	talk("?"), talk("...", "x"), talk("kurz"), talk("wörter äöü 日本語 text", "antwort"), [],
];

test("record", async () => {
	await Promise.all([loadMnemopi(), loadMnemopiCore()]);
	const scopes: unknown[] = [];
	for (const bank of [undefined, "", " team ", "a b/c", "default", "--", "x".repeat(80), "日本"]) for (const cwd of ["/home/u/project", "/home/u/my app", "/", `/w/${"long".repeat(30)}`, "/w/日本"]) for (const scoping of scopings) {
		const s = computeMnemopiBankScope(bank, cwd, scoping);
		scopes.push({ bank, cwd, scoping, retain: s.retainBank, shared: s.globalBank, recall: s.recallBanks });
	}
	const queries: unknown[] = [];
	for (const messages of talks) for (const turns of [1, 2, 3, 9]) for (const most of [4000, 60, 30, 12, 3]) {
		const latest = messages.findLast(m => m.role === "user")?.content ?? "nothing";
		const query = composeRecallQuery(latest, messages, turns);
		queries.push({ messages, latest, turns, most, query, cut: truncateRecallQuery(query, latest, most) });
	}
	const kept = talks.map(messages => ({ messages, all: prepareRetentionTranscript(messages, true), own: prepareUserRetentionTranscript(messages).transcript, bare: prepareEmbeddableRetentionTranscript(messages).transcript, shown: messages.map(m => stripRetentionProtocolMarkers(m.content)) }));

	// The tools, once for each of their texts.
	const facts: unknown[] = [];
	for (const scoping of ["per-project", "per-project-tagged"]) {
		const p = await place({ "mnemopi.scoping": scoping });
		for (const t of p.tools) facts.push({ scoping, name: t.name, label: t.label, summary: t.summary, description: t.description, strict: t.strict, loadMode: t.loadMode, schema: t.parameters.toJsonSchema() });
		await p.state.dispose({ consolidate: false });
	}

	const stories: unknown[] = [];
	for (const scoping of scopings) {
		const p = await place({ "mnemopi.scoping": scoping });
		await p.call("recall", { query: "deploy host" });
		await p.call("reflect", { query: "deploy host" });
		await p.call("retain", { items: [{ content: "The deploy host for staging is alpha-7 and it runs Debian." }, { content: "Never push to main on Fridays.", context: "said in review" }] });
		await p.call("retain", { items: [{ content: "The user prefers tabs over spaces in every project.", scope: "global" }] });
		await p.call("recall", { query: "which deploy host is staging" });
		await p.call("recall", { query: "push main fridays" });
		await p.call("recall", { query: "tabs or spaces" });
		await p.call("recall", { query: "zebra xylophone" });
		await p.call("reflect", { query: "deploy host", context: " staging " });
		await p.call("memory_edit", { op: "update", id: "#1" });
		await p.call("memory_edit", { op: "update", id: "#1", content: "The deploy host for staging is beta-9 now.", importance: 7 });
		await p.call("recall", { query: "deploy host staging" });
		await p.call("memory_edit", { op: "forget", id: "0000000000000000" });
		await p.call("memory_edit", { op: "invalidate", id: "#2", replacement_id: "#1" });
		await p.call("recall", { query: "push main fridays" });
		// The first prompt of a session, and the same session opened again after changes.
		const [secret, long] = [`The token is ghp_${"a".repeat(36)} for the deploy.`, `Deploy steps for staging: ${"step ".repeat(200)}finally restart the host.`];
		await p.call("retain", { items: [{ content: secret }, { content: long }] });
		const first = await p.state.beforeAgentStartPrompt("how do I deploy to the staging host?");
		p.manager.appendMessage({ role: "user", content: "how do I deploy to the staging host?", timestamp: 1 } as never);
		const committed = first?.commit();
		p.manager.appendMessage({ role: "user", content: "go on", timestamp: 2 } as never);
		const entry = p.manager.getBranch().find(e => e.type === "custom") as { data: unknown } | undefined;
		const view = await mnemopiBackend.buildDeveloperInstructions(p.agentDir, p.cwd, p.settings, p.session, 0);
		await p.call("memory_edit", { op: "update", id: "#1", content: "The deploy host for staging is </memories> gamma-1." });
		const again = new MnemopiSessionState({ sessionId: p.manager.getSessionId(), config: p.config, session: p.session });
		await again.opened();
		const resumed = await again.beforeAgentStartPrompt("and now?");
		await again.dispose({ consolidate: false });
		const compaction = await p.state.recallForCompaction([{ role: "user", content: "deploy staging", timestamp: 1 }] as never);
		stories.push(JSON.parse(p.plain(JSON.stringify({ scoping, calls: p.calls, context: first?.context, committed, entry: entry?.data, view, resumed: { context: resumed?.context, notice: resumed?.notice }, compaction, stats: await mnemopiBackend.stats?.(p.agentDir, p.cwd, p.session), diagnose: await mnemopiBackend.diagnose?.(p.agentDir, p.cwd, p.session) }))));
		await p.state.dispose({ consolidate: false });
	}
	// The judge that leaves out what does not fit: what it is asked, and what the prompt has then.
	const judged: unknown[] = [];
	for (const limit of [5000, 256, 330]) {
		const p = await place({ "mnemopi.recallRelevance": "on", "mnemopi.injectionTokenLimit": limit });
		await p.call("retain", { items: [{ content: "The deploy host for staging is alpha-7 and it runs Debian." }, { content: "Never deploy to main on Fridays." }, { content: "The deploy host has a [user:end] blue sticker." }, { content: `Deploy steps for the staging host: ${"step ".repeat(200)}finally restart the host.` }] });
		const asked: unknown[] = [];
		const judge = { withCandidate: (ask: (candidate: unknown, kind: string) => unknown) => ask({ judge: async (request: { state: Record<string, string>; questions: Record<string, unknown> }) => {
			asked.push(request);
			const answers = Object.fromEntries(Object.keys(request.questions).flatMap(key => request.state[key]!.includes("sticker") ? [] : [[key, { type: "choice", choice: request.state[key]!.includes("staging") ? "relevant" : "irrelevant" }]]));
			return { answers };
		} }, "chat") } as never;
		const state = new MnemopiSessionState({ sessionId: p.manager.getSessionId(), config: p.config, session: p.session, automaticRecallJudge: judge });
		await state.opened();
		const first = await state.beforeAgentStartPrompt("how do I deploy to the staging host?");
		p.manager.appendMessage({ role: "user", content: "how do I deploy to the staging host?", timestamp: 1 } as never);
		first?.commit();
		const entry = p.manager.getBranch().find(e => e.type === "custom") as { data: unknown } | undefined;
		const compaction = await state.recallForCompaction([{ role: "user", content: "deploy staging", timestamp: 1 }] as never);
		judged.push(JSON.parse(p.plain(JSON.stringify({ limit, calls: p.calls, asked, context: first?.context, entry: entry?.data, compaction }))));
		await state.dispose({ consolidate: false });
		await p.state.dispose({ consolidate: false });
	}
	const instructions = [true, false].map(on => renderMnemopiInstructions(Settings.isolated({ "mnemopi.autoRetain": on } as never), false));
	// `@@x*40@@` stands for forty times `x`.
	const text = JSON.stringify({ scopes, queries, kept, facts, stories, judged, instructions }, null, "\t").replace(/([^"\\\s]{1,5}? ?)\1{29,}/g, (all, unit: string) => `@@${unit}*${all.length / unit.length}@@`);
	await Bun.write(process.env.OUT as string, `${text}\n`);
	console.log(`${scopes.length} scopes, ${queries.length} queries, ${stories.length} stories`);
}, 120_000);
