/**
 * Records what upstream's `usage` prints for reports, logins and snapshots made up here. Nothing is asked of a provider: the store answers with them. No saved
 * reset is about to expire: omb has no reset to offer, and so no warning.
 * See ../PARITY.md for how to run it.
 */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import chalk from "@oh-my-pi/pi-utils/chalk";
import { setProjectDir } from "@oh-my-pi/pi-utils";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { runUsageCommand } from "@oh-my-pi/pi-coding-agent/cli/usage-cli";
import { discoverAuthStorage } from "@oh-my-pi/pi-coding-agent/sdk";
import { initTheme } from "@oh-my-pi/pi-coding-agent/ui/theme/service";

chalk.level = 0;
initTheme();
const root = path.dirname(process.env.HOME!);
fs.mkdirSync(`${root}/project`, { recursive: true });
setProjectDir(`${root}/project`);

const now = 1767323045000;
const [minute, hour, day] = [60_000, 3_600_000, 86_400_000];
const percent = (used: number) => ({ used, limit: 100, usedFraction: used / 100, unit: "percent" });
const window = (id: string, label: string, durationMs: number, resetsAt: number) => ({ id, label, durationMs, resetsAt });
const five = window("5h", "5 hours", 5 * hour, now + 2 * hour);
const week = window("7d", "Weekly", 7 * day, now + 3 * day);
const codex = (email: string, accountId: string, fetchedAt: number, used: number, more: object = {}, extra: object = {}) => ({
	provider: "openai-codex",
	fetchedAt,
	limits: [
		{ id: "openai-codex:primary", label: "Chat", scope: { provider: "openai-codex", accountId, windowId: "5h", shared: true }, window: five, amount: percent(used) },
		{ id: "openai-codex:secondary", label: "Chat", scope: { provider: "openai-codex", accountId, windowId: "7d", shared: true }, window: week, amount: percent(used / 2), status: used > 90 ? "exhausted" : "ok" },
	],
	metadata: { email, accountId, planType: "pro", ...more },
	...extra,
});
const reports = [
	codex("one@example.test", "acct-aaaa-1", now - minute, 25, {}, { raw: { hidden: "never shown" }, resetCredits: { availableCount: 2, credits: [{ id: "c1", status: "available", expiresAt: "2026-01-19T00:00:00.000Z" }, { id: "c2", expiresAt: "2026-02-09T00:00:00Z" }] } }),
	codex("one@example.test", "acct-aabb-2", now - 5 * minute, 97, { orgId: "org-2", daybreak: true }, { resetCredits: { availableCount: 1, redeemableCount: 0, credits: [{ id: "c3", status: "available", usable: false, blocking: ["7d"], expiresAt: "2026-01-20T00:00:00Z" }] } }),
	{
		provider: "openai-codex",
		fetchedAt: now,
		limits: [
			{ id: "openai-codex:spark", label: "Spark", scope: { provider: "openai-codex", accountId: "acct-3", tier: "spark", windowId: "5h" }, window: five, amount: percent(82), notes: ["runs on its own"], modelUsages: [{ modelId: "gpt-a", usedPercentage: 12.5 }] },
			{ id: "openai-codex:credits", label: "Credits", scope: { provider: "openai-codex", accountId: "acct-3" }, amount: { remaining: 12.345, unit: "credits" } },
		],
		metadata: { accountId: "acct-3" },
		notes: ["Told by the provider.", "Told\tonce."],
	},
	{
		provider: "openrouter",
		fetchedAt: now - 30_000,
		limits: [
			{ id: "or:credits", label: "Credits", scope: { provider: "openrouter" }, amount: { used: 3.5, limit: 10, unit: "usd" } },
			{ id: "or:left", label: "Balance", scope: { provider: "openrouter" }, amount: { remaining: 6.5, unit: "usd" } },
			{ id: "or:req", label: "Requests", scope: { provider: "openrouter", windowId: "day" }, amount: { used: 1500, unit: "requests" } },
			{ id: "or:tok", label: "Tokens", scope: { provider: "openrouter", tier: "free" }, amount: { used: 2000000, limit: 1000000, unit: "tokens" } },
			{ id: "or:none", label: "Unknown", scope: { provider: "openrouter" }, amount: { unit: "unknown" } },
		],
	},
	{ provider: "zai", fetchedAt: now, limits: [], metadata: { email: "zed@example.test" } },
];
const login = (id: number, provider: string, more: object) => ({ id, provider, credential: { type: "oauth", access: `made-up-access-${id}`, refresh: `made-up-refresh-${id}`, expires: now + 50 * day, ...more } });
const stored = [
	login(1, "openai-codex", { email: "one@example.test", accountId: "acct-aaaa-1" }),
	login(2, "openai-codex", { email: "one@example.test", accountId: "acct-aabb-2", orgId: "org-2", orgName: "Second Place" }),
	login(3, "openai-codex", { email: "gone@example.test", accountId: "acct-4" }),
	{ id: 4, provider: "openrouter", credential: { type: "api_key", key: "made-up-key-4" } },
	login(5, "zai", { email: "refused@example.test" }),
	login(6, "github-copilot", { email: "one@example.test", enterpriseUrl: "ghe.example.test" }),
	{ id: 7, provider: "exa", credential: { type: "api_key", key: "made-up-key-7" } },
	login(8, "anthropic", { email: "late@example.test", expires: now + hour, refreshExpires: now + 2 * day }),
	login(9, "anthropic", { email: "later@example.test", expires: now - 2 * hour, authorizedAt: now - 40 * day, orgId: "org-9" }),
];
const disabled = [
	{ id: 20, provider: "openai-codex", type: "oauth", email: "lost@example.test", cause: 'oauth refresh failed: HTTP 400 {"error":"invalid_grant","error_description":"The token is gone"}; more', disabledAtMs: now - 3 * day },
	{ id: 21, provider: "xai", type: "oauth", accountId: "acct-x", orgName: "Lost Org", cause: `OAuth refresh failed: ${"a long reason ".repeat(12)}; rest` },
	{ id: 22, provider: "openai-codex", type: "oauth", email: "one@example.test", cause: "oauth refresh failed: replaced since" },
	{ id: 23, provider: "openai-codex", type: "oauth", email: "other@example.test", cause: "replaced by a new login" },
	{ id: 24, provider: "openrouter", type: "api_key", cause: "no such key" },
];
const policies = [{ provider: "openai-codex", accountId: "acct-aaaa-1", policy: { priority: 5, reservePct: 80, reclaimAbovePct: 90 } }];
const blocks = [{ credentialId: 6, providerKey: "github-copilot:oauth", blockScope: "oauth-org-policy", blockedUntilMs: now + 90 * minute }];
const rejected: Record<number, number> = { 5: 401 };
const snapshot = (ago: number, used: number | undefined, more: object = {}) => ({ recordedAt: now - ago, provider: "openai-codex", accountKey: "email:one@example.test|acct-aaaa-1", email: "one@example.test", accountId: "acct-aaaa-1", limitId: "openai-codex:primary", label: "Chat", windowLabel: "5 hours", usedFraction: used, status: "ok", resetsAt: now + hour, ...more });
const history = [
	snapshot(6 * day, 0.2),
	snapshot(5 * day, 0.85, { status: "warning" }),
	snapshot(5 * day, 0.1, { limitId: "openai-codex:secondary", windowLabel: "Weekly", status: undefined }),
	snapshot(4 * day, 0.5, { accountKey: "acct-aabb-2", accountId: "acct-aabb-2" }),
	snapshot(day, undefined, { provider: "zai", accountKey: "key:1", email: undefined, accountId: undefined, limitId: "zai:x", label: "Tokens", windowLabel: "Quota window", status: "unknown", resetsAt: undefined }),
	snapshot(minute, 1, { status: "exhausted" }),
];
const provider = (name: string, requests: number, tokens: number, costUsd: number, app?: string) => ({ app, provider: name, requests, inputTokens: tokens, outputTokens: tokens / 10, cacheReadTokens: tokens * 1000, cacheWriteTokens: 0, costUsd });
const clients = [
	{ installId: "0123456789abcdef", hostname: "desk", firstSeen: now - 9 * day, lastSeen: now - 2 * hour, providers: [provider("openai-codex", 1200, 4_500_000, 12.345, "omp"), provider("openrouter", 3, 999, 0)] },
	{ installId: "fedcba9876543210", firstSeen: now - 9 * day, lastSeen: now + minute, providers: [] },
];

// The store answers with these.
const settings = await Settings.loadReadOnly();
const storage = await discoverAuthStorage(undefined, { settings });
let empty = false;
const answers = (part: object, more: Record<string, unknown>) => Object.assign(Object.getPrototypeOf(part), more);
const rows = () => (empty ? [] : stored);
answers(storage.usage, {
	reports: async () => (empty ? [] : reports),
	providerFor: (name: string) => (name === "exa" ? undefined : { id: name }),
	authRejection: (_provider: string, id: number) => rejected[id],
	clientSummary: () => ({ clients: empty ? [] : clients }),
	history: ({ provider }: { provider?: string }) => (empty ? [] : history.filter(e => !provider || e.provider === provider)),
	invalidate: async () => {},
});
answers(storage.credentials, {
	snapshot: () => ({ credentials: rows() }),
	list: (name?: string) => rows().filter(r => !name || r.provider === name),
	listDisabled: async () => (empty ? [] : disabled),
	revalidate: async () => {},
});
answers(storage.blocks, { list: () => (empty ? [] : blocks) });
answers(storage.oauth, { policy: (name: string, who: { accountId?: string }) => policies.find(p => p.provider === name && p.accountId === who.accountId)?.policy });

const [stdout, stderr] = [process.stdout.write, process.stderr.write];
async function record(cmd: object): Promise<{ code: number; out: string; err: string }> {
	let [out, err] = ["", ""];
	process.exitCode = 0;
	process.stdout.write = ((text: string) => ((out += text), true)) as typeof process.stdout.write;
	process.stderr.write = ((text: string) => ((err += text), true)) as typeof process.stderr.write;
	const clock = Date.now;
	Date.now = () => now;
	try {
		await runUsageCommand({ noExtensions: true, ...cmd });
	} finally {
		Date.now = clock;
		process.stdout.write = stdout;
		process.stderr.write = stderr;
	}
	const code = Number(process.exitCode ?? 0);
	process.exitCode = 0;
	return { code, out, err };
}
const runs = [];
for (const cmd of [
	{}, { redact: true }, { json: true }, { json: true, redact: true }, { provider: "OpenRouter" }, { provider: "exa" }, { provider: "exa", json: true }, { provider: "nobody" }, { provider: "zai", redact: true },
	{ history: true }, { history: true, redact: true, days: 30 }, { history: true, json: true, redact: true }, { history: true, provider: "zai" }, { history: true, provider: "nobody" },
	{ action: "clients", days: 30 }, { action: "clients", json: true }, { action: "accounts" }, { action: "accounts", json: true }, { action: "accounts", provider: "openrouter" }, { action: "accounts", redact: true },
	{ action: "invalidate" }, { action: "invalidate", provider: "OpenRouter" },
])
	runs.push({ cmd, ...(await record(cmd)) });
empty = true;
const without = [];
for (const cmd of [{}, { json: true }, { provider: "zai" }, { history: true }, { action: "clients" }, { action: "accounts" }]) without.push({ cmd, ...(await record(cmd)) });
fs.writeFileSync(process.env.OUT!, `${JSON.stringify({ now, reports, stored, disabled, policies, blocks, rejected, history, clients, runs, without }, null, 1)}\n`);
console.log(`${runs.length} commands, ${without.length} without a login`);
process.exit(0);
