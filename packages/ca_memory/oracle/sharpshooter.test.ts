/**
 * Records what upstream makes of the files of sharpshooter: names of banks, the block of the prompt, what the two models are asked,
 * and what their answers do to the files. The model is a function here; nothing is sent.
 *
 *     scripts/offline HOME=$S/home ORACLE_SCRATCH=$S OUT=<out.json> .. bun --no-install test packages/ca_memory/oracle/sharpshooter.test.ts
 *
 * PARITY.md has the whole line. It is a test only because Bun replaces a function of a module nowhere else.
 */
import "../../ca_contract_data/oracle/scratch_only";
import { test, vi } from "bun:test";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { AgentMessage } from "@oh-my-pi/pi-agent-core";
import * as ai from "@oh-my-pi/pi-ai";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { sharpshooterBackend } from "@oh-my-pi/pi-coding-agent/sharpshooter/backend";
import { runSharpshooterConsolidation, sharpshooterConsolidationMaxTokens, sharpshooterNextConsolidationAt } from "@oh-my-pi/pi-coding-agent/sharpshooter/consolidate";
import { buildSharpshooterEnvelope, flushSharpshooterExtraction, maybeStartSharpshooterExtraction } from "@oh-my-pi/pi-coding-agent/sharpshooter/extract";
import { sharpshooterBankDir, sharpshooterBankId } from "@oh-my-pi/pi-coding-agent/sharpshooter/paths";
import { sanitizeSessionId } from "@oh-my-pi/pi-coding-agent/sharpshooter/queue";

const scratch = process.env.ORACLE_SCRATCH as string;
const NOW = 1_766_700_000_000;
Date.now = () => NOW;
const model = getBundledModel("anthropic", "claude-haiku-4-5")!;
const registry = { getAll: () => [model], getAvailable: () => [model], resolver: () => async () => "test-key" } as never;

type Files = Record<string, string>;
let count = 0;
/** A project and an agent directory of its own. Files of the bank are given by name, those of the project behind `w/`. */
async function place(files: Files, overrides: Record<string, unknown> = {}) {
	const root = path.join(scratch, `case${count++}`);
	const [agentDir, cwd] = [path.join(root, "agent"), path.join(root, "project")];
	await fs.mkdir(cwd, { recursive: true });
	const bank = sharpshooterBankDir(agentDir, cwd);
	for (const [name, text] of Object.entries(files)) await Bun.write(name.startsWith("w/") ? path.join(cwd, name.slice(2)) : path.join(bank, name), text);
	const settings = Settings.isolated({ "memory.backend": "sharpshooter", "sharpshooter.model": `${model.provider}/${model.id}`, ...overrides } as never);
	const plain = (text: string) => text.replaceAll(path.basename(bank), "<bank>").replaceAll(root, "<root>");
	const left = async (): Promise<Files> => {
		const found: [string, string][] = [];
		for (const name of await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: bank, dot: true, onlyFiles: true })).catch(() => [])) {
			if (name !== "consolidate.lock") found.push([name.replace(/-[0-9a-z]{4}\.json$/, "-<nonce>.json"), plain(await Bun.file(path.join(bank, name)).text())]);
		}
		const out: Files = {};
		// Several of the same millisecond differ only in the noise.
		for (const [name, text] of found.sort((x, y) => (x.join("\0") < y.join("\0") ? -1 : 1))) out[name in out ? `${name} ${Object.keys(out).length}` : name] = text;
		return out;
	};
	return { agentDir, cwd, settings, bank, plain, left };
}

const user = (text: unknown) => ({ role: "user", content: text, timestamp: 1 }) as unknown as AgentMessage;
const assistant = (content: unknown) => ({ role: "assistant", content, timestamp: 1 }) as unknown as AgentMessage;
const text = (t: string) => ({ type: "text", text: t });

function reply(content: unknown[], stopReason = "toolUse", errorMessage?: string) {
	return {
		role: "assistant", api: model.api, provider: model.provider, model: model.id, content, stopReason, errorMessage, timestamp: NOW,
		usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	} as unknown as ai.AssistantMessage;
}
const call = (name: string, args: unknown) => ({ type: "toolCall", id: "c", name, arguments: args });

let asked: unknown[] = [];
/** What is the same in every request of a kind. */
const fixed: Record<string, unknown> = {};
function answerWith(message: ai.AssistantMessage) {
	asked = [];
	vi.spyOn(ai, "completeSimple").mockImplementation((async (m: { id: string }, context: any, options: any) => {
		fixed[context.tools[0].name] = { system: context.systemPrompt, tools: context.tools.map((t: any) => ({ name: t.name, description: t.description, schema: t.parameters.toJsonSchema() })) };
		asked.push({
			model: m.id, tool: context.tools[0].name, messages: context.messages.map((x: any) => ({ role: x.role, text: x.content[0].text })), maxTokens: options.maxTokens, reasoning: options.reasoning, toolChoice: options.toolChoice,
		});
		return message;
	}) as never);
}

const CWDS = [
	"/", "/home/u/omb", "/home/u/omb/", "/home/u/../u/omb", "/srv/My Project", "/srv/--x--", "/srv/ü", "/srv/日本語", "/srv/a.b.c", "/srv/über-app", "/srv/a  b",
	`/srv/${"long".repeat(20)}`, `/srv/${"a".repeat(49)}`, `/srv/${"a".repeat(50)}`, `/srv/${"a".repeat(51)}`, `/srv/${"a-".repeat(40)}`, `/srv/${"é".repeat(70)}`, "/home/u/_x_", "/a/-", "/tmp/w",
];

const three = (a: string, p: string, s: string): Files => ({ "architecture.md": a, "product.md": p, "style.md": s });
const BLOCKS: { name: string; files: Files; limit?: number }[] = [
	{ name: "no files", files: {} },
	{ name: "all three", files: three("## Matching\n- Do not impose a hard cap.\n", "- Direct.\n", "- Terse.\n") },
	{ name: "blank ones are left out", files: three("\n \t\n", "- Direct.", "") },
	{ name: "only blank ones", files: three(" ", "\n", "") },
	{ name: "white space around", files: three("\n\n  - a\n- b  \n\n", "\u00a0- p\u2028", "\ufeff- s\n") },
	{ name: "marks and other line ends", files: three("- a\r\n- b\r\n", "\ufeffcaf\u00e9 \u{1f600}\n", "<b> & {{x}} $1 `y`\n") },
	{ name: "limit", files: three("- one two three four five six seven\n", "- p\n", "- s\n"), limit: 40 },
	{ name: "limit at white space", files: three(`${"x".repeat(26)}     y\n`, "", ""), limit: 40 },
	{ name: "limit exact", files: three("- a", "", ""), limit: 34 },
	{ name: "limit of nothing", files: three("- a", "", ""), limit: 0 },
	{ name: "limit below nothing", files: three("- a", "", ""), limit: -3 },
	{ name: "limit with a part", files: three("- a b c d e f g h i j k", "", ""), limit: 33.4 },
	{ name: "other files do not count", files: { "notes.md": "x", "state.json": "{}", "style.md": "- s" } },
];

const LONG = "word ".repeat(300);
const TALKS: { name: string; messages: AgentMessage[]; current?: number | "new"; prompt?: string }[] = [
	{ name: "nobody spoke", messages: [assistant([text("Hi")])] },
	{ name: "one prompt", messages: [user([text("  Keep the status bar cyan.\n")])] },
	{ name: "text without blocks", messages: [user("Older one"), user("Keep the status bar cyan.")] },
	{
		name: "nearest of each", current: 5,
		messages: [
			user([text("oldest")]), assistant([text("old answer")]), user([text("before\n```ts\nconst a = 1;\n```\nafter ~~~\nx\n~~~ end")]),
			assistant([{ type: "thinking", thinking: "private" }, text("Option 1 or"), { type: "toolCall", id: "1", name: "bash", arguments: {} }, text("option 2?")]),
			{ role: "toolResult", toolCallId: "1", content: [text("result")], timestamp: 1 } as never, user([text("opt 2")]), assistant([text("later")]),
		],
	},
	{ name: "not in the list yet", current: "new", messages: [user([text("first")]), assistant([text("second")])], prompt: "third" },
	{ name: "long ones are cut", messages: [user([text(LONG)]), assistant([text(`${LONG}${LONG}`)]), user([text("Take the long way round, please")])] },
	{ name: "an open fence", messages: [assistant([text("```\nnever closed")]), user([text("Take the long way round, please")])] },
	{ name: "a blank answer", messages: [user([text("yes?")]), assistant([text("  ")]), user([text("Take the long way round, please")])] },
	{ name: "blank prompt", messages: [user([text(" \n ")])] },
	{ name: "pictures", messages: [user([{ type: "image", data: "x", mimeType: "image/png" }, text("Keep this look for all dialogs")])] },
	{ name: "a command", messages: [user([text("/memory view all of it")])] },
	{ name: "too short", messages: [user([text("fifteen chars.!")])] },
	{ name: "long enough", messages: [user([text("sixteen chars.!!")])] },
	{ name: "characters, not units", messages: [user([text("👍👍👍👍👍👍👍👍")])] },
];

const good = {
	kind: "style_decision", statement: "  Status bar is cyan. ", rejectedAlternative: " Magenta ", rationale: "  ", source: "explicit_user", evidence: "status bar cyan",
	friction: { corrective: true, regression: false, subtle: true },
};
const PROMPT = "Keep the status bar cyan, never magenta.";
const REPLIES: { name: string; content: unknown[]; stop?: string }[] = [
	{ name: "one good", content: [call("record_deltas", { deltas: [good] })] },
	{
		name: "bad ones among good ones", content: [call("record_deltas", {
			deltas: [
				null, "x", 3, [], { ...good, statement: " " }, { ...good, statement: 4 }, { ...good, evidence: "" }, { ...good, evidence: "always green" }, { ...good, kind: "toString" }, { ...good, source: "assistant" },
				{ ...good, friction: null }, { ...good, friction: { corrective: true, regression: 0, subtle: false } }, { ...good, rejectedAlternative: 7, rationale: " Because " }, { ...good, kind: "constraint", extra: 1 },
			],
		})],
	},
	{ name: "another tool and text", content: [text("hm"), call("other", { deltas: [good] })] },
	{ name: "malformed", content: [call("record_deltas", { deltas: "none" }), call("record_deltas", null), call("record_deltas", { deltas: [good] })] },
	{ name: "nothing", content: [call("record_deltas", { deltas: [] })] },
	{ name: "stopped by its length", content: [call("record_deltas", { deltas: [good] })], stop: "length" },
];

const delta = (sessionId: string, ts: number, statement: string, more: Record<string, unknown> = {}) => JSON.stringify({
	v: 1, kind: "architecture_decision", statement, source: "explicit_user", evidence: statement, friction: { corrective: false, regression: false, subtle: true }, sessionId, ts, ...more,
});
const queued: Files = {
	"queue/s-b/00000000a0-aaaa.json": delta("s-b", 30, "Third \"one\"\nwith a line."),
	"queue/s-b/000000001a-aaaa.json": delta("s-b", 20, "Second.", { kind: "rejected_approach", rejectedAlternative: "A", rationale: "B \u2028 avoids drift é", friction: { corrective: true, regression: true, subtle: false } }),
	"queue/s-a/0000000010-aaaa.json": delta("s-a", 25, "First.", { sessionId: "s-a", rejectedAlternative: "" }),
	"queue/s-a/broken.json": "{", "queue/s-a/v2.json": delta("s-a", 1, "New form.", { v: 2 }), "queue/s-a/notes.txt": "x", "queue/not a session/1.json": delta("x", 1, "Lost."),
	"queue/s-c/empty.txt": "",
};
const file = (name: string, content: unknown) => ({ name, content });
const full = [file("architecture.md", "# Architecture\n\n- One.\n"), file("product.md", "- Two."), file("style.md", "")];
const replaced = (files: unknown) => [call("replace_memory_files", { files })];
const old = three("old a", "old p\n", "");
const CONSOLIDATIONS: { name: string; files: Files; content: unknown[]; stop?: string; error?: string; force?: boolean; settings?: Record<string, unknown> }[] = [
	{ name: "all three", files: { ...old, ...queued, "w/AGENTS.md": " Use tabs.\n", "w/CLAUDE.md": "Be kind.\n" }, content: replaced(full) },
	{ name: "one file only", files: { ...old, ...queued }, content: replaced([full[1]]) },
	{ name: "a secret in the answer", files: queued, content: replaced([file("style.md", "- password-aaaaaaaaaaaaaaaaaaaaaaaa stays out")]) },
	{ name: "long project documents", files: { ...queued, "w/AGENTS.md": "é word ".repeat(5000) }, content: replaced(full) },
	{ name: "nothing queued", files: old, content: [] },
	{ name: "not due", files: { ...queued, "state.json": JSON.stringify({ v: 1, lastConsolidatedAt: NOW - 1000 }) }, content: replaced(full), force: false },
	{ name: "due", files: { ...queued, "state.json": JSON.stringify({ v: 1, lastConsolidatedAt: NOW - 300_000, lastResult: { at: 5, sessions: 1, deltas: 1, model: "m" } }) }, content: replaced(full), force: false },
	{ name: "two calls", files: { ...old, ...queued }, content: [...replaced(full), ...replaced(full)] },
	{ name: "no call", files: { ...old, ...queued }, content: [text("done")] },
	{ name: "another call", files: { ...old, ...queued }, content: [call("record", {})] },
	{ name: "no list", files: { ...old, ...queued }, content: replaced("x") },
	{ name: "another name", files: { ...old, ...queued }, content: replaced([file("../x.md", "a")]) },
	{ name: "content of another kind", files: { ...old, ...queued }, content: replaced([file("style.md", 4)]) },
	{ name: "an entry without content", files: { ...old, ...queued }, content: replaced([{ name: "style.md" }]) },
	{ name: "the same file twice", files: { ...old, ...queued }, content: replaced([full[0], full[0]]) },
	{ name: "120 lines", files: queued, content: replaced([file("style.md", "x\n".repeat(120))]) },
	{ name: "121 lines", files: { ...old, ...queued }, content: replaced([file("style.md", `${"x\n".repeat(120)}x`)]) },
	{ name: "all empty over something", files: { ...old, ...queued }, content: replaced([file("style.md", " \n"), file("product.md", ""), file("architecture.md", "")]) },
	{ name: "all empty over nothing", files: queued, content: replaced([file("style.md", "")]) },
	{ name: "cut off", files: { ...old, ...queued }, content: [], stop: "length" },
	{ name: "a failure after failures", files: { ...old, ...queued, "state.json": JSON.stringify({ v: 1, lastConsolidatedAt: 3, lastError: { at: 9, message: "before", failures: 4 } }) }, content: [], stop: "error", error: "no quota" },
	{ name: "a failure after a success", files: { ...queued, "state.json": JSON.stringify({ v: 1, lastConsolidatedAt: 30, lastError: { at: 9, message: "before" } }) }, content: [], stop: "error" },
	{ name: "a broken state", files: { ...queued, "state.json": "{" }, content: replaced(full), force: false },
	{ name: "a state of another version", files: { ...queued, "state.json": JSON.stringify({ v: 2, lastConsolidatedAt: NOW }) }, content: replaced(full), force: false },
];

const at = 1_000 * 60_000;
const DUE = [
	{ state: { v: 1, lastConsolidatedAt: 0 }, minutes: 5 }, { state: { v: 1, lastConsolidatedAt: at }, minutes: 0.5 }, { state: { v: 1, lastConsolidatedAt: at }, minutes: -4 },
	...[1, 3, 9, 40].map(failures => ({ state: { v: 1, lastConsolidatedAt: 0, lastError: { at, message: "x", failures } }, minutes: 5 })),
	{ state: { v: 1, lastConsolidatedAt: 0, lastError: { at, message: "x" } }, minutes: 0 }, { state: { v: 1, lastConsolidatedAt: at + 1, lastError: { at, message: "x", failures: 9 } }, minutes: 5 },
];
const BUDGETS = [
	[64_000, 200_000, 10_000], [8192, 200_000, 10_000], [64_000, 132_000, 100_000], [64_000, 32_000, 40_000], [null, null, 500_000], [0, 0, 1], [64_000, 132_000, 99_999],
] as [number | null, number | null, number][];

const LOOKS: { name: string; files: Files; search: [string, number?][] }[] = [
	{ name: "nothing", files: {}, search: [["x"]] },
	{ name: "files, a queue and a result", files: { ...three("- One\r\n- two ONE\n\n", "é\n", ""), ...queued, "state.json": JSON.stringify({ v: 1, lastConsolidatedAt: 1_766_600_000_123, lastResult: { at: 1_766_600_000_123, sessions: 2, deltas: 5, model: "m-1" } }) }, search: [["one"], ["one", 1], [""], ["É"], ["absent"], ["one", 0], ["one", -1]] },
	{ name: "an error", files: { "state.json": JSON.stringify({ v: 1, lastConsolidatedAt: 0, lastError: { at: 1_766_699_990_000, message: "no quota", failures: 3 } }) }, search: [] },
];

test("record", async () => {
	const out: Record<string, unknown> = {
		banks: CWDS.map(cwd => [cwd, sharpshooterBankId(cwd)]),
		sessions: ["", "a b", "--x--", "../..", "0199-ab_C", "é"].map(id => [id, sanitizeSessionId(id)]),
		due: DUE.map(c => ({ ...c, next: sharpshooterNextConsolidationAt(c.state as never, c.minutes) })),
		budgets: BUDGETS.map(([maxTokens, contextWindow, prompt]) => [maxTokens, contextWindow, prompt, sharpshooterConsolidationMaxTokens({ maxTokens, contextWindow } as never, prompt)]),
	};

	const blocks: unknown[] = [];
	for (const c of BLOCKS) {
		const p = await place(c.files, c.limit === undefined ? {} : { "sharpshooter.injectionTokenLimit": c.limit });
		blocks.push({ ...c, block: (await sharpshooterBackend.buildDeveloperInstructions(p.agentDir, p.cwd, p.settings)) ?? null });
	}
	out.blocks = blocks;

	const extraction = async (messages: AgentMessage[], message: AgentMessage | undefined, answer: ai.AssistantMessage) => {
		const p = await place({});
		answerWith(answer);
		const session = { isDisposed: false, messages, sessionId: "s 1", model, sessionManager: { getCwd: () => p.cwd } } as never;
		maybeStartSharpshooterExtraction({ session, settings: p.settings, modelRegistry: registry, agentDir: p.agentDir, message });
		await flushSharpshooterExtraction(session);
		return { asked, files: await p.left() };
	};
	const talks: unknown[] = [];
	for (const c of TALKS) {
		const current = c.current === "new" ? user([text(c.prompt!)]) : c.current === undefined ? undefined : c.messages[c.current];
		talks.push({ ...c, envelope: buildSharpshooterEnvelope(c.messages, current) ?? null, input: ((await extraction(c.messages, current, reply([]))).asked as any[])[0]?.messages[0].text ?? null });
	}
	out.talks = talks;
	const extractions: unknown[] = [];
	for (const c of REPLIES) extractions.push({ ...c, prompt: PROMPT, ...(await extraction([user([text(PROMPT)])], undefined, reply(c.content, c.stop))) });
	out.extractions = extractions;

	const consolidations: unknown[] = [];
	for (const c of CONSOLIDATIONS) {
		const p = await place(c.files, c.settings);
		answerWith(reply(c.content, c.stop, c.error));
		const result = await runSharpshooterConsolidation({ ...p, modelRegistry: registry, sessionId: "s", force: c.force ?? true, getSessionProvider: () => "anthropic" });
		consolidations.push({ ...c, asked, result, left: await p.left() });
	}
	out.consolidations = consolidations;

	const looks: unknown[] = [];
	for (const c of LOOKS) {
		const p = await place(c.files);
		const session = { settings: p.settings, modelRegistry: registry, model } as never;
		const context = { agentDir: p.agentDir, cwd: p.cwd, session };
		looks.push({
			...c, status: p.plain(JSON.stringify(await sharpshooterBackend.status!(context))), stats: p.plain((await sharpshooterBackend.stats!(p.agentDir, p.cwd, session)) ?? ""),
			diagnose: p.plain((await sharpshooterBackend.diagnose!(p.agentDir, p.cwd, session)) ?? ""), queue: p.plain((await sharpshooterBackend.queuePreview!(context)) ?? ""),
			found: await Promise.all(c.search.map(([query, limit]) => sharpshooterBackend.search!(context, query, limit === undefined ? undefined : { limit }))),
		});
	}
	out.looks = looks;
	out.fixed = fixed;
	const lines = Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}: ${Array.isArray(v) ? `[\n${v.map(x => JSON.stringify(x)).join(",\n")}\n]` : JSON.stringify(v)}`);
	await Bun.write(process.env.OUT as string, `{\n${lines.join(",\n")}\n}\n`);
}, 60_000);
