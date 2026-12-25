/**
 * Records what upstream's `/tree` shows of generated sessions, and what comes of keys in it.
 *
 * Copy upstream with its `node_modules` to a scratch directory `$S/up`, and this file to
 * `$S/up/packages/coding-agent/test/oracle_tree.ts`. Then, in `$S/up/packages/coding-agent`:
 *
 *   scripts/offline HOME=$S/home PI_AI_CODEX_CLIENT_VERSION=0.172.0 bun --no-install test/oracle_tree.ts <fixture>
 *
 * Paths in the scratch home are written as if it were `/home/me`. A line has the entries of a session as its file has them, the id that the conversation was taken back to, the filter
 * at the start, and for each key the rows of the list and what the screen asked for.
 */
import "./offline_only";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { KeybindingsManager, setKeybindings } from "@oh-my-pi/pi-coding-agent/config/keybindings/keybindings";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { mountTreeSelector } from "./helpers/tree-selector";

let state = 4711;
const random = (n: number) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 2147483648) * n); };
const pick = <T>(list: readonly T[]): T => list[random(list.length)]!;
const maybe = (o: object, times = 2) => (random(times) ? {} : o);
const WORDS = ["fix", "the", "parser", "add tests", "why?", "naïve\tcase", "two\nlines", "日本語", "run", "\u001b[31mred\u001b[0m", "review", "done"];
const text = () => Array.from({ length: 1 + random(4) }, () => pick(WORDS)).join(" ");
const PATHS = [`${os.homedir()}/a.ts`, "src/b.ts", "/etc/hosts"];
const call = (id: string) => {
	const [name, args] = pick<() => [string, object]>([
		() => ["read", { path: pick(PATHS), ...maybe({ offset: random(5) }), ...maybe({ limit: random(9) }) }],
		() => ["edit", { file_path: pick(PATHS) }], () => ["write", { path: pick(PATHS), content: "x" }],
		() => ["bash", { command: pick(["ls", "echo one\necho two", "x".repeat(60)]) }],
		() => ["grep", { pattern: "a+", ...maybe({ paths: pick<unknown>([["a", "b"], "[\"c\",\"d\"]", "e"]) }) }],
		() => ["glob", { ...maybe({ path: "src" }), ...maybe({ paths: ["x", "y"] }) }], () => ["ls", maybe({ path: pick(PATHS) })],
		() => ["custom_tool", { deep: { list: [1, 2.5, "long enough to be cut off"] } }],
	])();
	return { type: "toolCall", id, name, arguments: args };
};
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const TIERS = ["priority", "flex", "default"];

function makeEntry(ids: string[], calls: string[], n: number): any {
	const reply = (content: object[], more: object = {}) => ({ type: "message", message: { role: "assistant", content, api: "openai-responses", provider: "openai", model: "m", usage, stopReason: "stop", timestamp: n, ...more } });
	const said = () => [{ type: "text", text: text() }];
	return pick<() => any>([
		...Array(5).fill(() => ({ type: "message", message: { role: "user", content: random(2) ? text() : said(), timestamp: n } })),
		...Array(3).fill(() => reply(said())),
		...Array(3).fill(() => { const id = `call${n}`; calls.push(id); return reply([...(random(2) ? said() : []), call(id)], { stopReason: "toolUse" }); }),
		...Array(3).fill(() => ({ type: "message", message: { role: "toolResult", toolCallId: calls.length && random(5) ? pick(calls) : "gone", toolName: "read", content: said(), isError: false, timestamp: n } })),
		() => reply([], { stopReason: pick(["stop", "aborted", "error"]), ...maybe({ errorMessage: `it ${text()}` }) }),
		() => ({ type: "message", message: { role: "developer", content: said(), timestamp: n } }),
		() => ({ type: "message", message: { role: "bashExecution", command: pick(["ls", "a\nb"]), output: "o", exitCode: 0, cancelled: false, truncated: false, timestamp: n } }),
		() => ({ type: "custom_message", customType: pick(["note", "skill-prompt", "async-result"]), content: pick([text(), `<system-reminder>${text()}</system-reminder>`, `<system-x a="b>c"> ${text()} </System-X>`, "<system-y>open"]), display: random(2) > 0, attribution: pick(["user", "agent"]) }),
		() => ({ type: "custom_message", customType: "advisor", content: "x", display: true, details: { notes: [{ note: text(), ...maybe({ advisor: pick(["default", "sec"]) }), ...maybe({ severity: pick(["nit", "blocker"]) }) }, { note: "more", severity: "nit" }] } }),
		() => ({ type: "custom_message", customType: "handoff", content: text(), display: true }),
		() => ({ type: "custom_message", customType: "idle-compaction-marker", content: "x", display: true, details: { method: pick(["shake", "soft"]), trigger: pick(["idle-timer", "shake", "cold-resume"]), tokensBefore: 120000, ...maybe({ tokensAfter: 40000 }) } }),
		() => ({ type: "model_change", model: "openai/gpt-5.4" }), () => ({ type: "thinking_level_change", thinkingLevel: pick([null, "high"]) }),
		() => ({ type: "compaction", summary: text(), firstKeptEntryId: ids[0] ?? "x", tokensBefore: pick([1499, 1500, 98765]), ...maybe({ method: pick(["remote", "snapcompact", "soft"]) }) }),
		() => ({ type: "branch_summary", fromId: "root", summary: text() }), () => ({ type: "custom", customType: pick(["tool_execution_start", "marker"]), data: {} }),
		() => ({ type: "custom", customType: "shake-delta-v1", data: { edits: [], ...maybe({ marker: { method: "shake", trigger: "shake", tokensBefore: 5000, tokensFreed: 1200 } }) } }),
		...Array(3).fill(() => ({ type: "label", targetId: ids.length ? pick(ids) : "x", ...maybe({ label: pick(["start", "good one", "日本"]) }, 4) })),
		() => ({ type: "title_change", title: text(), source: "user" }), () => ({ type: "mode_change", mode: "plan" }),
		() => ({ type: "service_tier_change", serviceTier: pick<unknown>([null, { openai: pick(TIERS) }, { openai: "flex", google: "priority" }]) }),
		() => ({ type: "credential_pin", provider: pick(["anthropic", "openai-codex", "nobody"]), hash: "h" }),
		() => ({ type: "model_usage", purpose: "title", api: "a", provider: "openai", model: "m", usage, stopReason: "stop", ...maybe({ role: "tiny" }) }),
		() => ({ type: "model_preset", preset: pick([null, "fast"]), ...maybe({ roles: { default: "a/b" } }) }),
		() => ({ type: "reset_boundary" }), () => ({ type: "ttsr_injection", injectedRules: ["one", "two"] }),
	])();
}

const KEYS = ["up", "up", "down", "down", "alt+up", "alt+down", "ctrl+up", "ctrl+down", "home", "end", "pageUp", "right", "ctrl+o", "ctrl+shift+o", "alt+b", "alt+b", "alt+d", "alt+t", "alt+u", "alt+l", "alt+a", "enter", "shift+enter", "escape", "r", "t", "e", "space", "backspace", "x", "shift+l"];
const MODES = ["branches", "branches", "default", "no-tools", "user-only", "labeled-only", "all"] as const;
setKeybindings(KeybindingsManager.inMemory({ "app.tree.previousBranch": "ctrl+up", "app.tree.nextBranch": "ctrl+down" }));
const dir = fs.mkdtempSync(path.join(os.homedir(), "sessions-"));
const lines: string[] = [];
for (let n = 0; n < 160; n++) {
	const entries: any[] = [];
	const ids: string[] = [];
	const calls: string[] = [];
	const size = pick([1, 3, 8, 15, 25, 36, 45]);
	const branches = pick([3, 6, 15, 60]);
	for (let i = 0; i < size; i++) {
		const id = `e${i}`;
		const parentId = i === 0 || !random(60) ? null : random(branches) ? ids.at(-1)! : pick(ids);
		const at = new Date(1767225600000 + (random(9) ? i : random(40)) * 1000).toISOString();
		entries.push({ ...makeEntry(ids, calls, i), id, parentId, timestamp: at });
		ids.push(id);
	}
	const file = path.join(dir, `${n}.jsonl`);
	fs.writeFileSync(file, `${[{ type: "session", version: 3, id: `s${n}`, timestamp: "2026-01-01T00:00:00.000Z", cwd: dir }, ...entries].map(e => JSON.stringify(e)).join("\n")}\n`);
	const session = await SessionManager.open(file);
	const back = random(2) ? pick(ids) : undefined;
	if (back) session.branch(back);
	const mode = pick(MODES);
	const asked: unknown[] = [];
	const term = mountTreeSelector({ roots: session.getTree(), currentLeafId: session.getLeafId(), initialFilterMode: mode, onSelect: (id, o) => asked.push({ id, summarize: o.summarize }), onCancel: () => asked.push("closed"), onLabelChange: (id, label) => asked.push({ id, label: label ?? null }) }, { columns: 104, rows: 100 });
	const look = () => {
		const screen = term.screen();
		const start = screen.findIndex(row => row.startsWith("├"));
		const end = screen.findIndex((row, i) => i > start && row.startsWith("╰"));
		const rows = screen.slice(start + 1, end).map(row => row.slice(2, -1).trimEnd()).filter(row => row !== "");
		return rows.some(row => row.startsWith("Label (empty")) ? null : rows;
	};
	const steps: object[] = [{ key: "", rows: look(), asked: [] }];
	for (let k = 0; k < 14; k++) {
		const key = pick(KEYS);
		term.press(key);
		steps.push({ key, rows: look(), asked: asked.splice(0) });
	}
	const shown = term.screen().map(row => row.slice(2, -1).trimEnd());
	const help = shown.slice(shown.findIndex(row => row.startsWith(" Session Tree")) + 2, shown.findIndex(row => row.startsWith("Search:")));
	term.dispose();
	lines.push(JSON.stringify({ entries, back, leaf: session.getLeafId(), mode, help, steps }));
}
fs.writeFileSync(process.argv[2]!, `${lines.join("\n")}\n`.replaceAll(os.homedir(), "/home/me"));
console.log(`${lines.length} lines, ${new Set(lines).size} distinct`);
process.exit(0);
