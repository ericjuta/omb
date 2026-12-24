/**
 * Records the conversation tree and the branch counts that upstream makes of sessions with random branches.
 *
 * <omb>/scripts/offline .. bun trees.ts <omb>/packages/ca_sessions/fixtures
 */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { sessionConversationTree, sessionLeafCounts } from "@oh-my-pi/pi-coding-agent/session/conversation-tree";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { Calls, Dice } from "../../ca_contract_data/oracle/calls";

const out = process.argv[2]!;
const work = path.join(process.env.ORACLE_SCRATCH!, "trees");
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const dice = new Dice(20261224);
const calls = new Calls();
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
for (let n = 0; n < 160; n++) {
	const size = dice.below(28);
	const forks = 2 + dice.below(8);
	const entries: Record<string, unknown>[] = [];
	for (let i = 0; i < size; i++) {
		// Some follow at the same time, so that their place in the file decides.
		const timestamp = new Date(Date.UTC(2026, 11, 24, 1, 0, i - dice.below(2))).toISOString();
		const parentId = i === 0 || dice.below(25) === 0 ? null : dice.below(forks) === 0 ? `n${dice.below(i)}` : `n${i - 1}`;
		const base = { id: `n${i}`, parentId, timestamp };
		const reply = (stopReason: string, content: object[]) => ({ type: "message", ...base, message: { role: "assistant", api: "a", provider: "p", model: "m", usage, stopReason, timestamp: 1, content } });
		entries.push(dice.pick<() => Record<string, unknown>>([
			() => ({ type: "message", ...base, message: { role: "user", content: dice.pick([`ask ${i}`, `ask\n\t${i} \u001b[31mred`, [{ type: "text", text: "two" }, { type: "text", text: `parts ${i}` }], "", "é".repeat(300)]), timestamp: 1 } }),
			() => ({ type: "message", ...base, message: { role: "user", content: `ask ${i}`, timestamp: 1, ...(dice.below(4) === 0 ? { attribution: "agent" } : {}) } }),
			() => reply("stop", [{ type: "text", text: `answer ${i}` }]),
			() => reply("toolUse", [{ type: "text", text: dice.pick(["", `look ${i}`]) }, { type: "toolCall", id: `c${i}`, name: "read", arguments: {} }]),
			() => ({ type: "message", ...base, message: { role: "toolResult", toolCallId: "c", toolName: "read", content: [], isError: false, timestamp: 1 } }),
			() => ({ type: "custom_message", ...base, customType: "note", content: `note ${i}`, display: true, attribution: dice.pick(["user", "agent"]) }),
			() => ({ type: "custom", ...base, customType: "x" }),
			() => ({ type: "model_usage", ...base, purpose: "p", api: "a", provider: "p", model: "m", usage, stopReason: "stop", ...(i > 0 && dice.below(2) ? { activeLeafId: `n${dice.below(i)}` } : {}) }),
			() => ({ type: "model_change", ...base, model: "p/x" }),
		])());
	}
	const text = [{ type: "session", version: 3, id: `s${n}`, timestamp: "2026-12-24T01:00:00.000Z", cwd: "/" }, ...entries].map(e => JSON.stringify(e)).join("\n");
	const file = path.join(work, `${n}.jsonl`);
	fs.writeFileSync(file, `${text}\n`);
	const m = await SessionManager.open(file, undefined, undefined, { suppressBreadcrumb: true });
	// Also from another place than the last one.
	if (size > 0 && n % 3 === 0) m.branch(`n${dice.below(size)}`);
	const leaf = m.getLeafId();
	calls.add("tree", [`${text}\n`, leaf], { tree: sessionConversationTree(m.getTree(), leaf) ?? null, counts: Object.fromEntries([...sessionLeafCounts(m.getTree(), leaf)].sort(([a], [b]) => (a < b ? -1 : 1))) });
}
await calls.write(`${out}/trees.txt`);
process.exit(0);
