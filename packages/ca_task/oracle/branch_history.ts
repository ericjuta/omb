/**
 * Records `history://current/full` of upstream (`formatCurrentBranchFullHistory`) for a branch with every kind of entry.
 *
 *     scripts/offline HOME=<scratch>/home ORACLE_SCRATCH=<scratch> bun --no-install <this file in scratch> <out.json>
 */
import "./scratch_only";
import { formatCurrentBranchFullHistory } from "@oh-my-pi/pi-coding-agent/internal-urls/history-protocol";

const time = "2026-01-02T03:04:05.678Z";
const usage = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 3, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const message = (m: unknown): unknown => ({ type: "message", message: m });
const kinds: unknown[] = [
	message({ role: "user", content: "hello\n", timestamp: 1 }),
	message({ role: "user", content: [{ type: "text", text: "look" }, { type: "image", data: "aGk=", mimeType: "image/png" }], timestamp: 1 }),
	message({
		role: "assistant", api: "anthropic-messages", provider: "anthropic", model: "m", usage, stopReason: "toolUse", timestamp: 2,
		content: [
			{ type: "thinking", thinking: "hm" }, { type: "redactedThinking", data: "abcdef" }, { type: "text", text: "I read" },
			{ type: "toolCall", id: "c1", name: "read", arguments: { path: "a.ts", note: "``` and ````" } },
			{ type: "anthropicServerTool", block: { type: "web_search_tool_result", tool_use_id: "s", content: [], caller: { type: "direct" } } },
			{ type: "fallback", from: { model: "a" }, to: { model: "b" } },
		],
	}),
	message({ role: "toolResult", toolCallId: "c1", toolName: "read", content: [{ type: "text", text: "one" }, { type: "image", data: "aGk=", mimeType: "image/png" }], isError: true, timestamp: 3 }),
	message({ role: "bashExecution", command: "ls", output: "a\nb", exitCode: 1, cancelled: false, truncated: false, timestamp: 4 }),
	message({ role: "pythonExecution", code: "1", output: "1", exitCode: 0, cancelled: false, truncated: true, timestamp: 4 }),
	message({ role: "fileMention", files: [{ path: "x.ts", content: "x" }, { path: "p.png", content: "", image: { type: "image", data: "aGk=", mimeType: "image/png" } }], timestamp: 5 }),
	message({ role: "developer", content: [{ type: "text", text: "do" }], attribution: "agent", timestamp: 6 }),
	{ type: "custom_message", customType: "interrupted-thinking", content: "secret thoughts", display: true },
	{ type: "custom_message", customType: "irc:incoming", content: "hi", display: true, details: { from: "Main" } },
	{ type: "custom", customType: "experimental_context_notes", data: { version: 1, text: "n" } },
	{ type: "custom", customType: "provider_refusal", data: { provider: "p", model: "m", partial: "private", category: null } },
	{ type: "compaction", summary: "S", firstKeptEntryId: "e1", tokensBefore: 1234.5 },
	{ type: "branch_summary", fromId: "e2", summary: "B" },
	{ type: "model_change", model: "a/b" },
	{ type: "reset_boundary" },
];
const entries = kinds.map((k, i) => ({ type: "", id: `e${i}`, parentId: i ? `e${i - 1}` : null, timestamp: time, ...(k as object) }));
await Bun.write(process.argv[2] as string, `${JSON.stringify({ entries, with: formatCurrentBranchFullHistory(entries as never, { includeThinking: true }), without: formatCurrentBranchFullHistory(entries as never, { includeThinking: false }) }, null, "\t")}\n`);
process.exit(0);
