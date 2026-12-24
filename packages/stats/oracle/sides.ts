/**
 * Records upstream's answers for `sides_oracle_tests.blood`: usage windows, project paths and frustration rows of
 * made-up inputs. The checkout is only read, and no database is opened.
 *
 *   S=$(mktemp -d); scripts/offline HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s \
 *     XDG_CACHE_HOME=$S/h TZ=UTC OMP=<oh-my-pi checkout> \
 *     bun packages/stats/oracle/sides.ts > packages/stats/fixtures/sides/cases.jsonl
 */
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { prepareUpstream } from "./upstream";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

// Upstream's code opens files under the home directory, so this never runs with the user's own.
const home = os.homedir();
const xdg = ["CONFIG", "DATA", "STATE", "CACHE"].map(kind => process.env[`XDG_${kind}_HOME`]);
if (home !== process.env.HOME || home === os.userInfo().homedir || !xdg.every(directory => directory?.startsWith(`${home}/`))) {
	console.error("start this with a scratch home directory, as the comment above says");
	process.exit(2);
}

const root = process.argv[2];
if (!root) {
	// Upstream's modules look for their home directory when they load, so they get a new one.
	const scratch = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "omb-stats-")));
	try {
		const upstream = await prepareUpstream(scratch);
		const child = Bun.spawn([process.execPath, import.meta.path, upstream], {
			cwd: upstream,
			env: {
				PATH: process.env.PATH ?? "", OMB_OFFLINE: process.env.OMB_OFFLINE ?? "", HOME: scratch, TMPDIR: scratch, TZ: "UTC", LANG: "en_US.UTF-8", NO_COLOR: "1",
				XDG_CONFIG_HOME: `${scratch}/c`, XDG_DATA_HOME: `${scratch}/d`, XDG_STATE_HOME: `${scratch}/s`, XDG_CACHE_HOME: `${scratch}/h`,
			},
			stdout: "inherit",
			stderr: "inherit",
		});
		process.exitCode = await child.exited;
	} finally {
		await fs.rm(scratch, { recursive: true, force: true });
	}
	process.exit();
}
const { computeUsageWindowStats } = await import(`${root}/packages/stats/src/usage-windows.ts`);
const { normalizeProjectPath, dedupeProjects } = await import(`${root}/packages/stats/src/gain-aggregator.ts`);
const { mergeFrustrationRows } = await import(`${root}/packages/stats/src/frustration.ts`);

let seed = 7;
const random = () => {
	seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
	return seed / 2 ** 32;
};
const below = (n: number) => Math.floor(random() * n);
const pick = <T>(xs: readonly T[]): T => xs[below(xs.length)];
const put = (kind: string, input: unknown, output: unknown) => console.log(JSON.stringify({ kind, input, output }));

const limits = ["5h", "7d", "7d:opus", "openai-codex:primary", "openai-codex:secondary", "openai-codex:spark:primary", ":primary"];
const windows = [null, "", "5 hours", "7 Days", "Weekly", "ÄRA"];
const labels = ["Usage", "Claude 7 days", "Limit 5 HOURS", "ära limit", ""];
for (let i = 0; i < 60; i++) {
	const long = i === 59;
	const rows = [];
	let at = 1_790_000_000_000;
	const accounts = 1 + below(4);
	for (let n = long ? 950 : below(24); n > 0; n--) {
		at += below(5) === 0 ? 0 : below(3_600_000);
		const account = below(accounts);
		rows.push({
			recordedAt: at,
			provider: pick(["prov-b", "prov-a", "Prov-a", "zé"]),
			accountKey: `key-${account}`,
			email: pick([null, null, "", `u${account}@example.com`]),
			accountId: pick([null, "", `id-${account}`]),
			limitId: long ? "5h" : pick(limits),
			label: pick(labels),
			windowLabel: pick(windows),
			usedFraction: pick([null, random(), random(), random() * 1.3, 0.999, 1]),
			status: pick([null, "ok", "warning", "exhausted"]),
		});
	}
	const tokens = { "prov-a": below(1e9), "prov-b": 0, "zé": 12345.5 };
	put("windows", { rows, tokens }, computeUsageWindowStats(rows, new Map(Object.entries(tokens))));
}

const parts = ["home", "me", "Code", "app", ".wt", ".worktrees", "app-wt", "x-worktrees", "b.wt", "tmp", "T", ".omp", "wt", "var", "folders", "", "lane", "é", "-wt", "Tmp"];
const somePath = () => pick(["/", "/", "/", "", "\\", "C:\\"]) + Array.from({ length: below(8) }, () => pick(parts)).join(pick(["/", "/", "/", "\\", "//"])) + pick(["", "", "/", "//"]);
for (let i = 0; i < 600; i++) {
	const p = somePath();
	put("path", p, normalizeProjectPath(p));
}
for (let i = 0; i < 40; i++) {
	const ps = Array.from({ length: below(20) }, somePath);
	put("projects", ps, dedupeProjects(new Set(ps)));
}

const models = [
	["openai", "gpt-5.4"], ["openai-codex", "gpt-5.4"], ["openrouter", "openai/gpt-5.4"], ["anthropic", "claude-opus-4-6"], ["anthropic", "claude-opus-4.6"],
	["anthropic", "claude-opus-5"], ["anthropic", "claude-fable-5"], ["deepseek", "deepseek-flash"], ["opencode-zen", "deepseek-v4-flash-free"],
	["custom", "weird-model"], [null, "gpt-5.4-mini"], [null, "other"], ["google", "gemini-3.1-pro-preview"], ["xai", "grok-5"], ["zai", "glm-5.2"], ["custom", ""],
] as const;
for (let i = 0; i < 80; i++) {
	const rows = Array.from({ length: below(12) }, () => {
		const [provider, model] = pick(models);
		return { model, provider, firstSeen: below(50), messages: below(100), judged: below(50), annoyed: below(20), atAssistant: below(10), angry: below(5) };
	});
	put("models", rows, mergeFrustrationRows(rows));
}
