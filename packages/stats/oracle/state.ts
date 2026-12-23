/**
 * Makes the files beside the sessions that endpoints read, under `fixtures/api/state/`, packed. `record.ts` runs it.
 *
 * - `agent.sql`: `usage_history` of `agent.db`, the usage limits that omp noted over time;
 * - `snapcompact-savings.jsonl`: the journal beside `stats.db` for the Gain page;
 * - `judge.json`: what the scripted judge answers;
 * - `broker.json`: what the scripted auth broker answers.
 */
import * as path from "node:path";
import { FIXTURES, NOW, packed } from "./sessions";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

interface Limit {
	at: number;
	provider: string;
	account: string;
	limit: string;
	label: string;
	window?: string | null;
	used: number | null;
	status?: string | null;
	email?: string;
	id?: string;
}

function limits(): Limit[] {
	const out: Limit[] = [];
	const claude = { provider: "anthropic", limit: "5h", label: "Claude 5 Hour", window: "5 Hour" };
	// Two accounts. The first goes 0.1, 0.5, 0.9 and starts over; the second is used up in between.
	for (const [hours, account, used, status] of [
		[-30, "a1", 0.1], [-29, "a2", 0.3], [-28, "a1", 0.5], [-27, "a2", 0.8], [-26, "a1", 0.9], [-25, "a2", 1, "exhausted"],
		[-24.5, "a2", 0.9995], [-24, "a1", 0.2], [-23, "a2", 0.1], [-22, "a1", 0.17], [-5, "a1", 0.4], [-4, "a1", null], [-0.5, "a1", 0.45, "warning"],
	] as [number, string, number | null, string?][]) {
		out.push({ ...claude, at: NOW + hours * HOUR, account, used, status, ...(account === "a1" ? { email: "one@example.com", id: "acct-one" } : {}) });
	}
	// One label for two limits, and one limit whose label changes.
	for (const [days, limit, label, used] of [[-20, "7d", "Claude 7 Day", 0.8], [-19, "7d:opus", "Claude 7 Day (Opus)", 0.1], [-3, "7d", "Claude 7 Day", 0.85], [-2, "7d:opus", "Claude 7 Day (new Opus)", 0.15]] as const) {
		out.push({ provider: "anthropic", at: NOW + days * DAY, account: "a1", limit, label, window: "7 Day", used, id: "acct-one" });
	}
	// Codex names places in its report, not windows.
	for (const [hours, account, slot, window, used] of [
		[-12, "team", "primary", "5 hours", 0.2], [-12, "team", "secondary", "7 days", 0.1], [-11, "team", "primary", "5 hours", 0.5], [-11, "team", "secondary", "7 days", 0.2],
		[-10, "lite", "primary", "7 days", 0.3], [-9, "lite", "primary", "7 days", 0.6], [-9, "team", "spark:secondary", "7 days", 0.05], [-8, "old", "primary", null, 0.4],
	] as const) {
		out.push({ provider: "openai-codex", at: NOW + hours * HOUR, account, limit: `openai-codex:${slot}`, label: window ?? "7 days", window, used });
	}
	for (const [limit, window] of [["g:daily", "Daily"], ["g:weekly", "Weekly"]] as const) {
		out.push({ provider: "Zed-custom", at: NOW - 6 * HOUR, account: "z", limit, label: "Usage", window, used: 0.2 });
	}
	// More points than a series may have.
	for (let i = 0; i < 1000; i++) out.push({ provider: "github-copilot", at: NOW - 6 * DAY + i * 8 * MINUTE, account: "c", limit: "premium", label: "Premium", used: i % 97 === 0 ? null : (i % 50) / 50 });
	return out.sort((a, b) => a.at - b.at);
}

export async function writeState(): Promise<void> {
	const write = (name: string, text: string) => Bun.write(path.join(FIXTURES, "state", `${name}.gz`), packed(text));
	const quote = (value: unknown) => (value === null || value === undefined ? "NULL" : typeof value === "number" ? String(value) : `'${String(value).replaceAll("'", "''")}'`);
	const rows = limits().map(l => `(${[l.at, l.provider, l.account, l.email, l.id, l.limit, l.label, l.window, l.used, l.status].map(quote).join(",")})`);
	await write("agent.sql",
		`CREATE TABLE usage_history (
	id INTEGER PRIMARY KEY AUTOINCREMENT, recorded_at INTEGER NOT NULL, provider TEXT NOT NULL,
	account_key TEXT NOT NULL, email TEXT, account_id TEXT, limit_id TEXT NOT NULL, label TEXT NOT NULL,
	window_label TEXT, used_fraction REAL, status TEXT, resets_at INTEGER
);
INSERT INTO usage_history (recorded_at, provider, account_key, email, account_id, limit_id, label, window_label, used_fraction, status) VALUES
${rows.join(",\n")};
`,
	);

	const sessions = "<ROOT>/.omp/agent/sessions";
	const saved = (at: number, session: string, toolCallId: string, savedTokens: unknown) =>
		JSON.stringify({ ts: at, session, provider: "anthropic", model: "claude-opus-4-5", toolCallId, savedTokens });
	const tool = `${sessions}/--work--shop--/2026-11-05T14-00-00-000Z_tool.jsonl`;
	const lane = `${sessions}/--work--shop--.worktrees--lane--src/2026-11-04T16-00-00-000Z_comp.jsonl`;
	const scratch = `${sessions}/--tmp--scratch--/2026-10-20T16-00-00-000Z_comt.jsonl`;
	await write("snapcompact-savings.jsonl",
		[
			saved(NOW - 100 * DAY, tool, "s0", 1000),
			saved(NOW - 6 * DAY, tool, "s1", 1200),
			// The first record of a call counts, among those in the range.
			saved(NOW - HOUR, tool, "s1", 9999),
			"{ damaged",
			"",
			saved(NOW - 2 * HOUR, lane, "s2", 300),
			saved(NOW - 2 * DAY, scratch, "s3", 50),
			saved(NOW - 2 * DAY, `${sessions}/gone.jsonl`, "s4", 7),
			// Just before and after midnight in New York.
			saved(Date.parse("2026-11-04T04:59:59.999Z"), tool, "s5", 11),
			saved(Date.parse("2026-11-04T05:00:00.000Z"), tool, "s6", 13),
			saved(NOW - 24 * HOUR, tool, "s7", 17),
			saved(NOW - 24 * HOUR - 1, tool, "s8", 19),
			`${saved(NOW - 1000, tool, "s9", 23)}   `,
			'{"ts":1',
		].join("\n"),
	);

	await write("judge.json",
		`${JSON.stringify(
			{
				about: "primary: catalog model that prices the estimate. rules: the first whose `contains` is in the prose answers; `fail` errors come first, one for each attempt. The usage of every answer costs 0.0009765625.",
				primary: { provider: "typesafe", id: "jev-1.16.0" },
				answers: { provider: "scripted", model: "judge-1", costUsd: 0.0009765625 },
				rules: [
					{ contains: "rename the variable", fail: ["429 slow down"], annoyed: [0.9, 0.1, 0, 0], target: "none" },
					{ contains: "looks good", fail: ["500 one", "500 two", "500 three"] },
					{ contains: "fuck", annoyed: [0, 0.05, 0.15, 0.8], target: "assistant" },
					{ contains: "you broke", annoyed: [0, 0.25, 0.5, 0.25], target: "assistant" },
					{ contains: "still", annoyed: [0.25, 0.25, 0.25, 0.25], target: "assistant" },
					{ contains: "damn", annoyed: [0.1, 0.2, 0.3, 0.4], target: "other" },
					{ contains: "", annoyed: [0.75, 0.25], target: "none" },
				],
			},
			null,
			"\t",
		)}\n`,
	);

	const entry = (at: number, accountKey: string, usedFraction: number | undefined, extra = {}) => ({ recordedAt: at, provider: "anthropic", accountKey, limitId: "5h", label: "Claude 5 Hour", windowLabel: "5 Hour", usedFraction, ...extra });
	const client = (installId: string, providers: [string, number, number, number, number][]) => ({
		installId,
		hostname: `${installId}.example`,
		firstSeen: NOW - DAY,
		lastSeen: NOW,
		providers: providers.map(([provider, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens]) => ({ provider, requests: 1, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, costUsd: 0 })),
	});
	const history = {
		status: 200,
		body: { generatedAt: NOW, entries: [entry(NOW - 3 * HOUR, "b1", 0.1, { email: "b@example.com" }), entry(NOW - 2 * HOUR, "b2", 0.4, { accountId: "acct-b2", status: "exhausted" }), entry(NOW - HOUR, "b1", 0.9), entry(NOW - 1, "b2", undefined)] },
	};
	const clients = { status: 200, body: { generatedAt: NOW, clients: [client("one", [["anthropic", 1000, 2000, 30_000, 400], ["openai", 1, 2, 3, 4]]), client("two", [["anthropic", 5, 6, 7, 8]])] } };
	await write("broker.json",
		`${JSON.stringify(
			{
				works: { "/v1/usage/history": history, "/v1/usage/clients": clients },
				"no-clients": { "/v1/usage/history": history, "/v1/usage/clients": { status: 200, body: { generatedAt: NOW, clients: [] } } },
				"clients-fail": { "/v1/usage/history": history, "/v1/usage/clients": { status: 404, body: { error: "not found" } } },
				"history-fails": { "/v1/usage/history": { status: 401, body: { error: "unauthorized" } }, "/v1/usage/clients": clients },
				"history-invalid": { "/v1/usage/history": { status: 200, body: { generatedAt: NOW, entries: [{ recordedAt: "soon" }] } }, "/v1/usage/clients": clients },
			},
			null,
			"\t",
		)}\n`,
	);
}
