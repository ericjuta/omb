// Writes generated settings of older versions and what upstream loads them as.
// Copy with offline_only.ts into upstream's packages/coding-agent and run it there:
//   <omb>/scripts/offline HOME=<scratch> bun migrations.ts <out.jsonl> [count]
import "./offline_only";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Settings } from "./src/config/settings";

let state = 0x1234567;
function rnd(n: number): number {
	state ^= state << 13;
	state ^= state >>> 17;
	state ^= state << 5;
	return (state >>> 0) % n;
}
function pick<T>(xs: readonly T[]): T {
	return xs[rnd(xs.length)] as T;
}
const words = ["auto", "x", "priority"];
const providers = ["gemini", "anthropic", "codex", "xai", "auto", "exa", "brave", "nope", "openai", "openai-codex", "openrouter", "deepinfra"];
const keys: Record<string, readonly unknown[]> = {
	queueMode: ["all"], steeringMode: ["one-at-a-time"], doubleEscapeAction: ["branch", "tree"], lastChangelogVersion: ["1.2.3"],
	collapseChangelog: [true, false], "startup.changelogMode": ["hidden", "odd"], encourageEdits: [true], "provider.appendOnlyContext": [true],
	theme: ["dark", "light", "pearl", "nothere", { dark: "x" }], "inspect_image.timeoutMs": [5, "x"], "inspect_image.enabled": [true],
	"images.questionTimeoutMs": [9], "task.simple": ["x"], "task.eager": [true, false, "always"], "todo.eager": [true, false],
	"features.unexpectedStopDetection": [true, false, "smart"], "task.isolation.mode": ["none", "worktree", "fuse-overlay", "auto", 5],
	"task.isolation.enabled": [true, false], "isolation.backend": ["worktree", "fuse-projfs", "zfs"], "edit.mode": ["atom", "vim", "patch"],
	"edit.modelVariants": [{ a: "vim", b: "patch" }], "compaction.strategy": ["context-full", "handoff", "shake", "shake-summary", "snapcompact", "off", "q"],
	"compaction.remoteEnabled": [true, false], "compaction.methodOrder": [["soft"], "x"], "snapcompact.systemPrompt": [true, false, "all"],
	"display.hideToolActivity": [true, false], "display.toolActivity": ["concise"], "display.showTokenUsage": [true, false],
	"display.showTurnTime": [true, false], "display.usage.items": [["turn.time"]], inlineToolDescriptors: [true, false, "on"],
	"find.enabled": [true, false], "spelling.autocomplete": [true, false, "off"], "statusLine.leftSegments": [["plan_mode", "git"]],
	"statusLine.segmentOptions": [{ plan_mode: { a: 1 } }, { plan_mode: 1, mode: 2 }], "providers.parallelFetch": [true],
	"providers.stencilDeltaTunnel": [true, false, "x"], "providers.deltaTunnel": [true], "providers.tinyModel": ["lfm2-350m", "gemma-270m", "online", "own"],
	"codexResets.autoRedeem": [true, false, "unset"], "claudeResets.autoRedeem": [true, null], "claudeResets.autoRedeem5h": ["yes"],
	"memories.enabled": [true, false], "memory.backend": ["mnemosyne", "off"], mnemosyne: [{ bank: "b" }], mnemopi: [{ bank: "c" }],
	"hindsight.dynamicBankId": [true, false], "hindsight.scoping": ["global"], "hindsight.agentName": ["omp", "me", " "], "hindsight.bankId": ["bk"],
	"hindsight.mentalModelRefreshIntervalMs": [5], "power.preventIdleSleep": [true, false], "power.preventSystemSleep": [true, false],
	"power.declareUserActive": [true, false], "power.preventDisplaySleep": [true, false], "power.sleepPrevention": ["off"],
	"images.autoResize": [true], "search.enabled": [true, false], "search.contextBefore": [3], "grep.enabled": [false], "grep.contextBefore": [4], readHashLines: [true],
	serviceTier: ["priority", "openai-only", "claude-only", "flex", "odd"], serviceTierSubagent: ["openai-only", "inherit"], serviceTierAdvisor: ["claude-only"],
	"tier.openai": ["none"], fastModeScope: ["x"], "advisor.subagents": [true, false], "task.agentAdvisor": [{ task: "on" }, { x: true, y: "m" }],
	"task.completionProbeMs": [0, 5], "task.completionProbe": [true], "task.agentPrewalk": [{ a: true, b: false, c: "z" }],
	"dev.autoqa": [true, false, { consent: "granted" }, { consent: "x", other: 1 }], "dev.autoqa.consent": ["denied"], "dev.autoqaConsent": ["unset"],
	"todo.reminders": [true, { max: 4 }], "todo.reminders.max": [6], "tts.localVoice": ["af_heart", "bm_x", "harper"], "speech.voice": ["bf_q"],
	"modelRoles.speech": ["local/kokoro", ["local/kokoro", "b/c"]], "modelRoles.dictation": ["local/parakeet-tdt-0.6b-v3"], "modelRoles.tiny": ["a/b, c/d"],
	"modelRoles.web": ["web/exa"], "retry.fallbackChains.speech": [["local/kokoro"]], "retry.fallbackChains.web": [["a/b", "openai-codex/gpt-5.6", "openai-codex/gpt-5.5", "z/z"]],
	"secrets.enabled": [true, false, "on"], "tools.discoveryMode": ["x"], "mcp.discoveryMode": ["x"], "providers.webSearch": providers,
	"providers.webSearchOrder": [["gemini", "exa"], ["codex", "nope", "anthropic"], ["xai", "brave", "web"]],
	"providers.webSearchExclude": [["exa"], ["gemini", "anthropic"], ["codex", "xai"], ["nope"]], "providers.webSearchGeminiModel": ["g-x", " "],
	"providers.image": providers, "providers.imageOrder": [["gemini", "xai"], ["openrouter", "deepinfra"]], "providers.tts": ["local", "xai", "deepinfra", "auto"],
	"providers.judgmentProvider": ["llm", "auto", "typesafe"], "providers.autoThinkingModel": ["online", "q"], "providers.unexpectedStopModel": ["online", "q", "r"],
	"providers.memoryModel": ["online", "mm", ""], "stt.modelName": ["fast", "balanced", "turbo", "x"], "tts.localModel": ["k"],
	"exa.enabled": [true, false], "exa.enableSearch": [true, false], "exa.enableResearcher": [true], "computer.backend": ["x"],
	"computer.backgroundFallback": ["refuse", "takeover"], "computer.takeover": ["always"], "ext.own": [{ keep: [1, "a"] }], other: words,
};
const names = Object.keys(keys);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "migrations-"));
const count = Number(process.argv[3] ?? 400);
const lines: string[] = [];
const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
while (lines.length < count) {
	const raw: Record<string, unknown> = {};
	const start = rnd(names.length);
	const n = lines.length < names.length ? 1 : 1 + rnd(9);
	for (let i = 0; i < n; i++) {
		// Neighbours in the list touch the same parts, so half of the names come from around one place.
		const name = lines.length < names.length ? (names[lines.length] as string) : rnd(2) ? pick(names) : (names[(start + rnd(6)) % names.length] as string);
		const value = structuredClone(pick(keys[name] as readonly unknown[]));
		if (rnd(3) === 0) raw[name] = value;
		else {
			let at = raw;
			const parts = name.split(".");
			for (const part of parts.slice(0, -1)) {
				if (!isRecord(at[part])) at[part] = {};
				at = at[part] as Record<string, unknown>;
			}
			at[parts[parts.length - 1] as string] = value;
		}
	}
	const agentDir = path.join(dir, String(lines.length));
	fs.mkdirSync(agentDir);
	fs.writeFileSync(path.join(agentDir, "config.yml"), JSON.stringify(raw));
	try {
		const settings = await Settings.loadReadOnly({ cwd: agentDir, agentDir });
		lines.push(JSON.stringify({ raw, out: settings.getGlobalSettings() }));
	} catch (error) {
		// A value the current version refuses after the migration.
		if (error instanceof TypeError) throw error;
	}
	fs.rmSync(agentDir, { recursive: true });
}
fs.rmSync(dir, { recursive: true });
fs.writeFileSync(process.argv[2] as string, `${lines.join("\n")}\n`);
console.log(lines.length, "cases");
