// Runs settings scenarios on upstream and writes what each step did. `store_tests.blood` replays them.
// Copy with offline_only.ts into upstream's packages/coding-agent and run it there:
//   <omb>/scripts/offline HOME=<scratch> bun store.ts <out.jsonl> [random scenarios] [seed]
import "./offline_only";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { YAML } from "bun";
import { registerLogSink, setTransports } from "../utils/src/logger";

// Saves run only where a step asks for them, not 100 ms later.
const realTimeout = globalThis.setTimeout;
(globalThis as any).setTimeout = (fn: any, ms?: number, ...rest: any[]) => (ms === 100 ? realTimeout(() => {}, 0) : realTimeout(fn, ms, ...rest));

const { Settings, resetSettingsForTest } = await import("./src/config/settings");
const { AgentStorage } = await import("./src/session/agent-storage");
const registry = await import("./src/config/registry");
await import("./src/config/all-settings");

setTransports({ console: false, file: false });
type Op = [string, ...unknown[]];
interface Scenario {
	name: string;
	ops: Op[];
}

let logs: [string, unknown][] = [];
registerLogSink(e => {
	if (e.level === "warn") logs.push([e.message, e.context ?? null]);
});

const y = (v: unknown) => YAML.stringify(v, null, 2);
const cfg = "agent/config.yml";
const pcfg = "project/.omp/config.yml";
const pjson = "project/.omp/settings.json";
const open = (name = "a", options: Record<string, unknown> = {}): Op => ["open", name, { kind: "init", cwd: "project", ...options }];
const flush: Op = ["flush", "a"];
const reload: Op = ["reload", "a", false];
const w = (file: string, v: unknown): Op => ["write", file, typeof v === "string" ? v : y(v)];
const j = (file: string, v: unknown): Op => ["write", file, JSON.stringify(v)];

const malformed = 'modelRoles:\n  default: "unterminated\n';
const limits = (n: unknown) => ({ providers: { maxInFlightRequests: { openai: n } } });
const chains = (c: Record<string, string[]>) => ({ retry: { fallbackChains: c } });
const OLD = chains({ slow: ["old/slow"], smol: ["old/smol"] });
const FINAL = { slow: ["final/slow"], smol: ["final/smol"] };
const HAND = `# omp global config, hand maintained
# fallback ladder documented below
modelRoles:
  default: anthropic/claude-fable-5-1:xhigh   # daily driver

# deny floor, keep in step with dotfiles
bash:
  patterns:
  - match: "git push --force*"
    approval: deny
defaultThinkingLevel: high
`;
const list: Scenario[] = [];
const add = (name: string, ...ops: Op[]) => list.push({ name, ops });

// settings-manager.test.ts
add("loads, updates, and clones onto an existing config.yaml without creating config.yml", w("agent/config.yaml", { setupVersion: 1 }), open(),
	["set", "a", "setupVersion", 2], flush, ["clone", "a", "b", "other-project"], ["set", "b", "setupVersion", 3], ["flush", "b"]);
add("creates config.yml only once a setting is changed", open(), ["set", "a", "terminal.showProgress", true], flush);
add("writes mapping headers without trailing whitespace and preserves multiline values",
	w(cfg, { custom: { "quoted:key": { nested: [{ value: "first line\nscalar line ending in colon: \nthird line " }] }, emptyObject: {}, emptyArray: [], emptyString: "" }, theme: { dark: "anthracite" } }),
	open(), ["set", "a", "theme.dark", "titanium"], flush);
add("logs each unknown status line segment once per setting while preserving the config",
	w(cfg, { statusLine: { preset: "custom", leftSegments: ["modle", "git", "modle"], rightSegments: ["usage", "sesion", "modle"] } }), open(), reload);
add("keeps malformed configs for read-only loads but moves them aside and refuses to start otherwise", w(cfg, malformed), w(pcfg, malformed),
	open("a", { kind: "readonly" }), open());
add("global config corrupted after startup is preserved and the pending change retried",
	w(cfg, { auth: { broker: { token: "TOP-SECRET" } }, modelRoles: { default: "keep/default" } }), open(), w(cfg, malformed),
	["set", "a", "theme.dark", "anthracite"], flush, flush);
add("project config corrupted after startup is preserved and the pending change retried", w(cfg, {}),
	w(pcfg, { modelRoles: { default: "keep/default" }, custom: { keep: true } }), open(), w(pcfg, malformed), ["projectRole", "a", "smol", "new/smol"], flush, flush);
add("writes through an existing target while preserving every link", w("managed.yml", { setupVersion: 1 }), ["link", "ROOT/managed.yml", cfg], open(), ["set", "a", "setupVersion", 2], flush);
add("writes through a dangling chain while preserving every link", ["link", "ROOT/final.yml", "mid.yml"], ["link", "ROOT/mid.yml", cfg], open(), ["set", "a", "setupVersion", 2], flush);
add("writes through a relative intermediate hop under a symlinked alias", ["mkdir", "physical/deep/sub"], ["link", "ROOT/physical/deep", "alias"],
	["link", "../../final.yml", "alias/sub/mid.yml"], ["link", "ROOT/alias/sub/mid.yml", cfg], open(), ["set", "a", "setupVersion", 2], flush);
add("writes through a physically traversed child/..", ["mkdir", "agent/realdir/child"], ["link", "realdir/child/../final.yml", cfg], open(), ["set", "a", "setupVersion", 2], flush);
for (const kind of ["relative", "absolute"]) {
	const base = kind === "relative" ? "agent" : "base";
	add(`lands a ${kind} alias/.. target where the filesystem resolves it`, ["mkdir", "elsewhere/deep"], ["mkdir", base], ["link", "ROOT/elsewhere/deep", `${base}/alias`],
		["link", kind === "relative" ? "alias/../final.yml" : "ROOT/base/alias/../final.yml", cfg], open(), ["set", "a", "setupVersion", 8], flush);
}
for (const target of ["missing/../final.yml", "missing/child/..", "missing/"])
	add(`never lands a stray file for the dangling target ${target}`, ["link", target, cfg], open(), ["set", "a", "setupVersion", 10], flush);
add("does not mislocate when a dangling symlink component is followed by ..", ["link", "missing", "agent/link"], ["link", "link/..", cfg], open(), ["set", "a", "setupVersion", 11], flush);
add("applies edits to the main config at its overlay position before saving",
	w("base.yml", { compaction: { idleEnabled: false }, modelRoles: { default: "openai/base", smol: "openai/base-smol" } }),
	w(cfg, { modelRoles: { default: "openai/local" } }), w("later.yml", { modelRoles: { smol: "openai/later" } }),
	open("a", { configFiles: ["base.yml", cfg, "later.yml"] }), ["set", "a", "compaction.idleEnabled", true], ["role", "a", "default", "openai/new"],
	["role", "a", "smol", "openai/local-smol"], reload, ["role", "a", "default", null], flush);
add("rejects malformed live configs without moving them aside or replacing effective settings",
	w(cfg, { setupVersion: 1, modelRoles: { global_role: "openai/global" } }), w(pcfg, { modelRoles: { project_role: "openai/project" } }), open(),
	w(cfg, 'setupVersion: 2\nmodelRoles:\n  global_role: "unterminated\n'), w(pcfg, 'modelRoles:\n  project_role: "unterminated\n'), reload);
add("refreshes native project settings without changing overlay or runtime precedence",
	w(cfg, { task: { enableEffort: true, maxConcurrency: 2 }, retry: { modelFallback: true } }), w("over.yml", { task: { enableEffort: false } }),
	open("a", { kind: "isolated-load", configFiles: ["over.yml"], overrides: { "task.maxConcurrency": 7 } }),
	w(pcfg, { task: { agentModelOverrides: { task: "xai-oauth/grok-4.6:medium" }, enableEffort: true, maxConcurrency: 3 }, retry: { modelFallback: false } }), reload,
	["rm", pcfg], reload);
add("preserves runtime overrides and only signals semantic model-role changes", w(cfg, { modelRoles: { default: "openai/original" } }), open(),
	["overrideRoles", "a", { runtime: "openai/runtime" }], reload, w(cfg, { modelRoles: { default: "openai/updated" } }), reload);
add("resolves overrides, schema defaults, and falsey values",
	["isolated", "a", { "display.cacheMissMarker": false, setupVersion: 0, shellPath: "", enabledModels: [] }]);
add("treats a config key written without a value as unset (#13183)", w(cfg, "retry:\n  fallbackChains:\ninlineToolDescriptors:\n"), open("a", { kind: "isolated-load" }));
add("invalidates cached resolved values after set, override, and clearOverride", ["isolated", "a", {}], ["set", "a", "display.cacheMissMarker", true],
	["override", "a", "display.cacheMissMarker", false], ["clear", "a", "display.cacheMissMarker"]);
add("filters path-scoped arrays by cwd prefix and re-resolves them when cwd changes", ["mkdir", "project/work/service"], ["mkdir", "project/private/app"],
	w(cfg, {
		enabledModels: ["claude-sonnet-4-5", { path: "ROOT/project/work", values: ["anthropic/claude-opus-4-5"] }, { path: "ROOT/project/private", models: ["openai/gpt-5.2-codex"] }],
		disabledProviders: ["ollama", { pathPrefix: "ROOT/project/work", providers: ["openai"] }, { path: "ROOT/project/private", values: ["anthropic"] }],
	}), open("a", { cwd: "project/work/service" }), ["rescope", "a", "project/private/app"]);
for (const [id, value] of [["ask.timeout", 2000], ["snapcompact.systemPrompt", true], ["spelling.autocomplete", true], ["spelling.autocomplete", false], ["inlineToolDescriptors", true], ["inlineToolDescriptors", false]] as const)
	add(`migrates a legacy ${id} override of ${value}`, ["isolated", "a", { [id]: value }]);
add("keeps disjoint external edits made before or after a local change", w(cfg, { defaultThinkingLevel: "low" }), open(), ["set", "a", "defaultThinkingLevel", "high"],
	w(cfg, { defaultThinkingLevel: "low", enabledModels: ["openai/gpt-5.2-codex"], shellPath: "/bin/zsh" }), ["set", "a", "theme.dark", "anthracite"], flush);
add("resolves a same-key conflict for a local change made after the external edit", w(cfg, { defaultThinkingLevel: "low" }), open(), w(cfg, { defaultThinkingLevel: "medium" }),
	["set", "a", "defaultThinkingLevel", "high"], flush);
add("resolves a same-key conflict for a local change made before the external edit", w(cfg, { defaultThinkingLevel: "low" }), open(), ["set", "a", "defaultThinkingLevel", "high"],
	w(cfg, { defaultThinkingLevel: "medium" }), flush);
add("reapplies runtime hooks when a later external edit wins", w(cfg, { inlineToolDescriptors: "auto" }), open(), ["set", "a", "inlineToolDescriptors", "on"],
	w(cfg, { inlineToolDescriptors: "off" }), flush);
const sonnet = "anthropic/claude-sonnet-4-5";
const haiku = "anthropic/claude-haiku-4-5";
const codex = "openai/gpt-5.2-codex";
add("keeps runtime overrides out of config.yml and restores persisted roles when they are cleared", w(cfg, { modelRoles: { default: sonnet, smol: haiku } }), open(),
	["overrideRoles", "a", { default: codex, smol: codex }], ["role", "a", "advisor", "moonshot/kimi-k2"], flush, ["role", "a", "smol", "anthropic/claude-opus-4-5"],
	["clear", "a", "modelRoles"]);
add("merges per role: concurrent external edits survive, and an external edit wins over a queued local one",
	w(cfg, { modelRoles: { default: sonnet, advisor: "moonshot/kimi-k2" } }), open(), ["role", "a", "default", codex],
	w(cfg, { modelRoles: { default: "k3", advisor: "k3", vision: haiku } }), ["role", "a", "smol", haiku], flush);
add("does not replay a preserved role after the save writes it", w(cfg, { modelRoles: { default: sonnet } }), open(), ["role", "a", "smol", haiku], ["role", "a", "advisor", "k3:max"], flush,
	w(cfg, { modelRoles: { default: sonnet, smol: haiku, advisor: "external/new-advisor" } }), flush);
for (const over of [false, true])
	add(`clears a role when setModelRole receives undefined (runtime override: ${over})`, ["isolated", "a", { modelRoles: { smol: haiku } }],
		...((over ? [["overrideRoles", "a", { smol: codex }]] : []) as Op[]), ["role", "a", "smol", null]);
add("project settings follow the directory", j(pjson, { edit: { modelVariants: { kimi: "hashline" } } }), j("other/.omp/settings.json", { edit: { modelVariants: { "gpt-5": "apply_patch" } } }),
	open(), ["rescope", "a", "other"]);
add("maps removed atom edit mode settings to hashline", w(cfg, { edit: { mode: "atom", modelVariants: { "claude-opus": "atom", "gpt-5": "apply_patch" } } }), open());
add("persists migrated consent/max keys and drops legacy nested parents on save", w(cfg, { dev: { autoqa: { consent: "denied" } }, todo: { reminders: { max: 1 } } }), open(),
	["set", "a", "display.cacheMissMarker", true], flush, open("b", { kind: "isolated-load" }));
add("moves legacy lastChangelogVersion into the marker file", w(cfg, { lastChangelogVersion: "0.40.0" }), open(), ["set", "a", "display.cacheMissMarker", true], flush);
add("does not clobber an existing changelog marker", ["write", "agent/last-changelog-version", "0.41.0"], w(cfg, { lastChangelogVersion: "0.40.0" }), open());
add("migrates settings.json with comments", ["write", "agent/settings.json", `{\n// comment\n"symbolPreset": "ascii", /* multiline */ "queueMode": "all",\n}`], open());
add("does not resurrect settings.json after config.yml is removed", j("agent/settings.json", { symbolPreset: "ascii" }), open(), ["rm", cfg], open("b", { kind: "isolated-load" }));
add("keeps settings.json when the migrated config.yml write fails", j("agent/settings.json", { symbolPreset: "ascii", queueMode: "all" }), ["mkdir", "ro"], ["chmod", "ro", 0o555],
	["link", "ROOT/ro/config.yml", cfg], open(), ["chmod", "ro", 0o755]);
add("ignores a settings.json that is no object", ["write", "agent/settings.json", "[1]"], open());
for (const [source, limit] of [["config.yml", "2"], ["project settings.json", 0], ["config overlay", -1]] as const)
	add(`rejects invalid provider limits from ${source}`, source === "config.yml" ? w(cfg, limits(limit)) : source === "config overlay" ? w("overlay.yml", limits(limit)) : j(pjson, limits(limit)),
		open("a", source === "config.yml" ? {} : { inMemory: true, configFiles: source === "config overlay" ? ["overlay.yml"] : [] }));
add("reports the extensions source level", w(cfg, { extensions: ["../user-ext"] }), open(), ["override", "a", "extensions", ["../override-ext"]], ["clear", "a", "extensions"],
	j(pjson, { extensions: ["../project-ext"] }), reload);
add("surfaces a project file that becomes malformed after startup once across reloads", open(), ["write", pjson, '{ "symbolPreset": "ascii", }'], reload, reload);
for (const v of ["soon", "-5", "500", "1e16", '"45000"', "1200"])
	add(`composer.predictionTimeoutMs ${v}`, ["write", cfg, `composer:\n  predictionTimeoutMs: ${v}\n`], open("a", { kind: "readonly" }));

// settings-reload.test.ts
const enabled = (on: boolean) => ({ compaction: { enabled: on } });
add("refuses a re-scope or reload whose settings fail validation, keeping the previous layers through a merging save", w(cfg, limits(2)), j(pjson, enabled(false)),
	j("bare/.omp/settings.json", limits(-1)), open(), ["rescope", "a", "bare"], w(cfg, limits(0)), reload, ["set", "a", "temperature", 0.5], flush);
add("reloads the persisted layers behind an overlay only when asked, keeping its own overrides", w(cfg, { modelRoles: { review: "mock/target" }, temperature: 0.1 }),
	open("a", { kind: "isolated-load" }), ["overlay", "a", "o", { temperature: 0.7 }, false], w(cfg, { temperature: 0.2 }), ["reload", "o", false], ["reload", "o", true]);
add("reloads over a save that fails, keeping the unsaved change live until a later save lands", w("store/config.yml", { temperature: 0.1, modelRoles: { default: "openai/base" } }),
	["link", "ROOT/store/config.yml", cfg], ["chmod", "store", 0o555], open(), ["set", "a", "temperature", 0.5], ["role", "a", "default", "openai/session"],
	["projectRole", "a", "slow", "openai/project"], reload, reload, ["chmod", "store", 0o755], reload);
add("keeps the last good global layer when a reload's save moves a malformed config aside", w(cfg, { temperature: 0.1, compaction: { enabled: false }, modelRoles: { default: "openai/base" } }),
	open(), ["set", "a", "temperature", 0.5], w(cfg, "temperature: [\n"), reload, flush);
add("keeps the last good project model roles when a reload's save moves a malformed project config aside", w(pcfg, { modelRoles: { plan: "openai/plan" } }), open(),
	["projectRole", "a", "slow", "openai/project"], w(pcfg, "modelRoles: [\n"), reload, flush);
add("notifies listeners when a reload only reorders a precedence-sensitive record", w(cfg, { edit: { modelVariants: { claude: "patch", sonnet: "replace" } } }), open(),
	w(cfg, { edit: { modelVariants: { sonnet: "replace", claude: "patch" } } }), reload);
add("drops a pinned default once a reloaded or cloned scope configures the setting", j(pjson, enabled(false)), open("a", { cwd: "start" }), ["pin", "a", "compaction.enabled"],
	["clone", "a", "b", "project"], w(cfg, enabled(false)), reload);

// settings-reload-cwd.test.ts
add("applies project role mutations over active runtime overrides", ["isolated", "a", {}], ["overrideRoles", "a", { smol: "anthropic/runtime" }], ["projectRole", "a", "smol", "anthropic/project"],
	["projectRole", "a", "smol", null]);
add("reports effective model-role provenance across merge precedence", ["isolated", "a", {}], ["role", "a", "default", "anthropic/global"], ["projectRole", "a", "default", "anthropic/project"],
	["overrideRoles", "a", { default: "anthropic/global" }], ["projectRole", "a", "default", null]);
add("reports overlay provenance for a null tombstone that blocks the global fallback after project clear", w("overlay.yml", "modelRoles:\n  default: null\n"),
	open("a", { kind: "isolated-load", inMemory: true, configFiles: ["overlay.yml"], overrides: { modelRoleStorage: "project" } }), ["role", "a", "default", "anthropic/global"],
	["projectRole", "a", "default", "anthropic/project"], ["projectRole", "a", "default", null]);
add("re-resolves path-scoped settings against the new directory in place",
	["isolated", "a", { enabledModels: [{ paths: ["ROOT/pa"], models: ["model-a"] }, { paths: ["ROOT/pb"], models: ["model-b"] }], "compaction.enabled": false }], ["rescope", "a", "pa"],
	["rescope", "a", "pa"], ["rescope", "a", "pb"]);
add("loads extra config overlays after project settings", j(pjson, enabled(true)), w("overlay.yml", enabled(false)), open("a", { inMemory: true, configFiles: ["overlay.yml"] }),
	["override", "a", "compaction.enabled", true]);
add("rejects a missing --config overlay instead of silently ignoring it", open("a", { inMemory: true, configFiles: ["nope.yml"] }));
add("rejects a malformed --config overlay", w("bad.yml", "compaction: [unclosed\n"), open("a", { inMemory: true, configFiles: ["bad.yml"] }));
add("rejects a --config overlay that is no mapping", w("bad.yml", "- 1\n"), open("a", { inMemory: true, configFiles: ["bad.yml"] }));
add("loads and drops project settings as the working directory changes", j("scoped/.omp/settings.json", enabled(false)), open("a", { cwd: "start" }), ["rescope", "a", "scoped"], ["rescope", "a", "bare"]);
add("keeps failed project writes bound to their original cwd", open("a", { cwd: "start" }), ["projectRole", "a", "default", "anthropic/project"], ["chmod", "start", 0o555], ["rescope", "a", "bare"],
	["chmod", "start", 0o755], flush);
add("writes project model roles only to the project YAML", open(), ["projectRole", "a", "default", sonnet], flush, open("b", { kind: "isolated-load" }));
add("does not copy unedited roles from other project settings providers", j(pjson, { modelRoles: { default: "anthropic/external" } }), open(), ["projectRole", "a", "smol", "anthropic/smol"], flush);
add("merges concurrent role writes under the project file lock", open("a", { kind: "isolated-load" }), open("b", { kind: "isolated-load" }), ["projectRole", "a", "default", "x/default"],
	["projectRole", "b", "smol", "x/smol"], flush, ["flush", "b"]);
add("falls back to the global role after reloading a project without config", w(cfg, "modelRoles:\n  default: anthropic/global\n"), w(pcfg, "modelRoles:\n  default: anthropic/project\n"), open(),
	["rescope", "a", "bare"]);
add("keeps JSON-backed project roles cleared across later assignments and reload", w(cfg, "modelRoles:\n  default: anthropic/global\n"), j(pjson, { modelRoles: { default: "anthropic/project" } }), open(),
	["projectRole", "a", "default", null], ["projectRole", "a", "smol", "anthropic/project-smol"], flush, open("b", { kind: "isolated-load" }));
{
	const rt = (m: string): Op => ["overrideRoles", "a", { smol: m }];
	const pr = (m: string | null): Op => ["projectRole", "a", "smol", m];
	const gl: Op = ["role", "a", "smol", "x/global"];
	const start: Op[] = [rt("x/runtime"), pr("x/project")];
	const cases: [string, Op[], string?][] = [
		["restores the original", start], ["retains the first original through multiple edits", [...start, pr("x/project-2")]],
		["keeps an override first added after the edit", [pr("x/project"), rt("x/late")]], ["keeps a superseding override", [...start, rt("x/late")]],
		["restores the original after clearing", [...start, pr(null)]], ["keeps a superseding override of the same value", [...start, rt("x/project")]],
		["restores the late override after another project edit", [...start, rt("x/late"), pr("x/project-2")]],
		["keeps a shadowed global edit from replacing the override", [...start, gl], "project"], ["updates the override on a global edit in global mode", [...start, gl]],
		["keeps a global edit after clearing the project role", [...start, pr(null), gl], "project"],
		["updates a late override on a global edit after clearing", [...start, pr(null), rt("x/late"), gl], "project"],
	];
	for (const [name, ops, storage] of cases)
		for (const move of ["rescope", "clone"])
			add(`${name} on ${move}`, open("a", { cwd: "start" }), ...((storage ? [["override", "a", "modelRoleStorage", storage]] : []) as Op[]), ...ops,
				(move === "clone" ? ["clone", "a", "b", "bare"] : ["rescope", "a", "bare"]) as Op);
	add("keeps updating a runtime override after switching from global to project storage without a project edit", open(), rt("x/runtime"), gl, ["override", "a", "modelRoleStorage", "project"],
		["role", "a", "smol", "x/global-2"], ["rescope", "a", "bare"]);
}

// settings-entry-writes.test.ts
for (const [base, config] of [["absent", {}], ["malformed as a list", { retry: { fallbackChains: [] } }]] as const)
	add(`persists one fallback chain without the overlay's chains when the record is ${base}`, w(cfg, config), w("overlay.yml", chains({ smol: ["overlay/cheap"] })),
		open("a", { kind: "isolated-load", configFiles: ["overlay.yml"] }), ["entry", "a", "retry.fallbackChains", "slow", ["user/slow"]], flush);
add("addresses a dotted record key exactly, across an external edit, and deletes it on undefined", w(cfg, chains({ slow: ["user/slow"] })), open(),
	["entry", "a", "retry.fallbackChains", "openai/gpt-5.4", ["openai/gpt-5.4-mini"]], w(cfg, { temperature: 0.3, ...chains({ slow: ["user/slow"] }) }), flush,
	["entry", "a", "retry.fallbackChains", "openai/gpt-5.4", null], flush);
for (const [edited, external] of [["another setting", { temperature: 0.3, ...OLD }], ["an entry only the whole-record write sets", chains({ slow: ["old/slow"], smol: ["external/smol"] })]] as const)
	add(`merges an entry write and a later whole-record write with an external edit of ${edited}`, w(cfg, OLD), open(), ["entry", "a", "retry.fallbackChains", "slow", ["mid/slow"]],
		["set", "a", "retry.fallbackChains", FINAL], w(cfg, external), flush);
add("changes the persisted agent list by the toggled item only while an overlay supplies the list", w(cfg, { task: { disabledAgents: ["reviewer"] } }), w("overlay.yml", { task: { disabledAgents: ["scout"] } }),
	open("a", { configFiles: ["overlay.yml"] }), ["member", "a", "task.disabledAgents", "dev", true], ["member", "a", "task.disabledAgents", "reviewer", false], flush);
add("skips a save that leaves config.yml unchanged, while a real change still writes", w(cfg, {}), open(), ["set", "a", "theme.dark", "anthracite"],
	["entry", "a", "retry.fallbackChains", "slow", ["user/slow"]], ["role", "a", "default", "openai/gpt-5"], flush, ["entry", "a", "retry.fallbackChains", "slow", ["user/slow"]],
	["role", "a", "default", "openai/gpt-5"], ["role", "a", "absent-role", null], ["set", "a", "theme.dark", "titanium"], ["set", "a", "theme.dark", "anthracite"], flush,
	["set", "a", "theme.dark", "titanium"], flush);

// settings-yaml-comments.test.ts
add("keeps comments, quoting, blank lines and list style across a role write and a setting write", w(cfg, HAND), open(), ["role", "a", "smol", haiku], ["set", "a", "theme.dark", "titanium"], flush);
add("keeps the file's own indentation when it nests by four spaces",
	w(cfg, "# note\nmodelRoles:\n    default: a/b\nbash:\n    patterns:\n        - match: x\n          approval: deny\n"), open(), ["role", "a", "smol", "c/d"], flush);
add("rewrites only the replaced value, and removes only the cleared entry", w(cfg, HAND), open(), ["role", "a", "default", "openai/gpt-5"], ["role", "a", "smol", "openai/gpt-5-mini"], flush,
	["role", "a", "smol", null], flush);
add("keeps the project config's comments on a project role write", w(pcfg, "# project pins\nmodelRoles:\n  plan: openai/plan # keep\n"), open(), ["projectRole", "a", "slow", "openai/project"], flush);
add("replaces an aliased mapping it cannot edit through", w(cfg, "shared: &roles\n  default: a/b\nmodelRoles: *roles\n"), open(), ["role", "a", "smol", "c/d"], flush);
add("keeps one entry when the changed key is a number in the file", w(cfg, "# chains\nretry:\n  fallbackChains:\n    1: [a/b]\n"), open(), ["entry", "a", "retry.fallbackChains", "1", ["c/d"]], flush);

// service-tier-migration.test.ts, account-pools.test.ts, cache-retention.test.ts, extension settings
for (const raw of [{ serviceTier: "priority" }, { serviceTier: "openai-only" }, { serviceTier: "claude-only" }, { serviceTier: "flex" }, { serviceTierSubagent: "claude-only", serviceTierAdvisor: "flex" }])
	add(`migrates ${JSON.stringify(raw)}`, w(cfg, raw), open());
for (const value of ["priority", { scout: "turbo" }, [{ scout: "priority" }], { scout: "flex" }])
	add(`task.agentServiceTierOverrides ${JSON.stringify(value)}`, open("a", { kind: "isolated-load", inMemory: true, overrides: { "task.agentServiceTierOverrides": value } }));
for (const value of ["reviewer", [], { reviewer: ["email:a@example.com"] }, { reviewer: { anthropic: "email:a@example.com" } }, { reviewer: { anthropic: [" email:a@example.com"] } }, { reviewer: { anthropic: [] }, cleared: null }])
	add(`task.agentAccountPools ${JSON.stringify(value)}`, open("a", { kind: "isolated-load", inMemory: true, overrides: { "task.agentAccountPools": value } }));
add("keeps an agent named __proto__ restricted across settings layers", w("overlay.yml", "task:\n  agentAccountPools:\n    __proto__:\n      anthropic: []\n"),
	open("a", { kind: "isolated-load", inMemory: true, configFiles: ["overlay.yml"], overrides: { "task.agentAccountPools": { reviewer: { anthropic: [] } } } }));
for (const entry of ["1h", "short"])
	add(`task.agentCacheRetentionOverrides ${entry} on load`, w(cfg, { task: { agentCacheRetentionOverrides: { reviewer: entry } } }), open("a", { kind: "readonly" }));
add("applies a cache retention entry to the named child only", ["isolated", "a", { "providers.cacheRetention": "long" }], ["overlay", "a", "child", { "providers.cacheRetention": "short" }, true],
	["overlay", "a", "plain", {}, true], ["override", "a", "providers.cacheRetention", "short"]);

// settings-registry.test.ts
const rule = (match: string, approval: string) => ({ match, approval });
const env = (name: string, value: string | null): Op => ["env", name, value];
const iso = (name = "a", overrides: Record<string, unknown> = {}): Op => ["isolated", name, overrides];
add("ranks a runtime override over an override env, that env over persisted layers, and a fallback env only over the default", env("PI_EDIT_FUZZY", "0"),
	env("SEARXNG_ENDPOINT", "https://env.example"), iso(), ["set", "a", "edit.fuzzyMatch", true], ["set", "a", "searxng.endpoint", "https://cfg.example"],
	["override", "a", "edit.fuzzyMatch", true], ["clear", "a", "edit.fuzzyMatch"], env("SEARXNG_BASIC_PASSWORD", "env-secret"), iso("b", { "searxng.basicPassword": null }),
	env("SEARXNG_BASIC_PASSWORD", null));
add("parses a boolean env var like parseFlag: empty is unset, unlisted text is false", iso(), ["set", "a", "eval.py", false], env("PI_PY", ""), env("PI_PY", "y"), env("PI_PY", "disabled"));
add("rejects writes whose value does not fit the setting's type", iso("a", { temperature: 0.2 }), ["set", "a", "temperature", "hot"], ["override", "a", "temperature", null],
	["override", "a", "steeringMode", "sometimes"], ["entry", "a", "temperature", "x", 1], ["member", "a", "temperature", "x", true]);
add("delivers every synchronous parent write to overlays at any depth until an overlay's own value pins it", iso(), ["overlay", "a", "b", {}, false], ["overlay", "b", "c", {}, false],
	["override", "a", "temperature", 0.7], ["override", "a", "topP", 0.33], ["override", "a", "steeringMode", "all"], ["set", "b", "temperature", 0.1], ["override", "a", "temperature", 0.8]);
add("keeps host overlays authoritative and inherited values live, across parent changes and cwd clones", iso("a", { temperature: 0.2 }), ["role", "a", "default", "mock/operator"],
	["overlay", "a", "host", { topP: 0.5, modelRoles: { smol: "mock/target" } }, false], ["overlay", "host", "child", { modelRoles: { slow: "mock/other" } }, true],
	["authority", "a", "x"], ["authority", "host", "y"], ["authority", "child", "y"], ["role", "a", "default", "mock/changed"], ["authority", "host", "y"],
	["clone", "child", "c1", "project"], ["authority", "c1", "z1"], ["clone", "host", "c2", "project"], ["authority", "c2", "z2"]);
add("treats a reordered record as a change, since record order carries precedence", iso("a", { "edit.modelVariants": { claude: "patch", sonnet: "replace" } }),
	["override", "a", "edit.modelVariants", { sonnet: "replace", claude: "patch" }]);
add("releases a soft-pinned default on a global write or unset of that setting", iso(), ["pin", "a", "task.maxConcurrency"], ["set", "a", "task.maxConcurrency", 9], iso("b"),
	["pin", "b", "task.maxConcurrency"], ["unset", "b", "task.maxConcurrency"], iso("c"), ["override", "c", "task.maxConcurrency", 4], ["set", "c", "task.maxConcurrency", 9]);
add("warns once per instance about an invalid configured value, unaffected by other instances", w(cfg, { temperature: "hot", statusLine: { leftSegments: ["modle"] } }), open("a", { kind: "readonly" }),
	iso("b"), ["clone", "b", "c", "project"], ["override", "a", "topK", 3], ["overlay", "a", "d", {}, false], ["clone", "a", "e", "project"], ["override", "a", "temperature", 0.5],
	["clear", "a", "temperature"]);
add("migrates, normalizes, and validates constructor overrides like handle writes", iso("a", { temprature: 0.2 }), iso("b"), ["overlay", "b", "c", { "nope.nope": 1 }, false],
	iso("d", { queueMode: "all" }), iso("e", { "providers.maxInFlightRequests": { openai: 2.7 } }), iso("f", { "providers.maxInFlightRequests": { openai: 0 } }),
	["overlay", "b", "g", { "task.agentCompactionThresholdOverrides": { scout: "eighty" } }, false], iso("h", { temperature: "hot" }));
add("resolves path-scoped bash.patterns, bashInterceptor.patterns, and toolInterceptor.rules entries for the current cwd", ["mkdir", "repo-a/prod"], ["mkdir", "repo-b"], ["mkdir", "other"],
	w(cfg, {
		bash: { patterns: [{ path: "ROOT/repo-a", ...rule("rm -rf *", "deny"), patterns: [rule("make*", "allow"), { path: "ROOT/repo-a/prod", ...rule("terraform apply*", "deny") }] },
			{ paths: ["ROOT/repo-b"], patterns: [rule("cargo test*", "allow")] }, { path: null, ...rule("curl *", "prompt") }] },
		bashInterceptor: { patterns: [{ pathPrefix: "ROOT/repo-a", patterns: [{ pattern: "^\\s*repo-a-tool\\b", tool: "read", message: "Use read in repo-a." }] }] },
		toolInterceptor: { rules: [{ pathPrefix: "ROOT/repo-a", rules: [{ tools: ["eval"], pattern: "\\brepoAHelper\\s*\\(", message: "Use read in repo-a." }] }] },
	}), open("a", { kind: "isolated-load", cwd: "repo-a/prod" }), ["rescope", "a", "repo-a"], ["rescope", "a", "repo-b"], ["rescope", "a", "other"]);
add("rejects malformed scoped toolInterceptor.rules containers on config file load",
	w(cfg, { toolInterceptor: { rules: [{ pathPrefix: "ROOT/project", rules: { tools: ["eval"], pattern: "foo", message: "mapping instead of sequence" } }] } }), open("a", { kind: "isolated-load" }));
{
	const projectRule = { pattern: "^\\s*custom\\s+", tool: "read", message: "Use read." };
	add("prepends overlay and project list rules onto global ones; an empty list resets and a null is unset",
		w(cfg, { bash: { patterns: [rule("git status*", "allow")] }, bashInterceptor: { patterns: [{ path: "ROOT/project", patterns: [{ ...projectRule, pattern: "^\\s*scoped\\s+" }] }] } }),
		w(pcfg, { bash: { patterns: [rule("make build*", "allow")] }, bashInterceptor: { patterns: [projectRule] },
			toolInterceptor: { rules: [{ tools: ["eval"], pattern: "\\bcustomEval\\s*\\(", message: "Use read." }] } }),
		w("o1.yml", { bash: { patterns: [rule("cargo test*", "allow")] } }), w("o2.yml", { bash: { patterns: [] } }), w("o3.yml", {}),
		open("a", { kind: "readonly", configFiles: ["o1.yml"] }), ["override", "a", "bash.patterns", [rule("echo *", "allow")]], ["clear", "a", "bash.patterns"],
		open("b", { kind: "readonly", configFiles: ["o2.yml"] }), w(cfg, { bashInterceptor: { patterns: null } }), open("c", { kind: "readonly", configFiles: ["o3.yml"] }));
}

// Random scenarios
let state = Number(process.argv[4] ?? 0x2545f49) | 0;
function rnd(n: number): number {
	state ^= state << 13;
	state ^= state >>> 17;
	state ^= state << 5;
	return (state >>> 0) % n;
}
const pick = <T>(xs: readonly T[]): T => xs[rnd(xs.length)] as T;
const roles = ["default", "smol", "slow"];
const models = ["a/one", "b/two", "c/three:high"];
const pool: Record<string, readonly unknown[]> = {
	"compaction.enabled": [true, false, "x"], temperature: [0.1, 0.5, 2, "hot"], "theme.dark": ["titanium", "anthracite", 5], symbolPreset: ["ascii", "nerd", "newer"],
	enabledModels: [["m1"], ["m1", { path: "ROOT/project", values: ["m2"] }], [], [{ paths: ["ROOT/bare"], models: ["m3"] }], "m4"],
	disabledProviders: [["native"], ["ollama"], [], [{ path: "ROOT/project", providers: ["native"] }]], "retry.fallbackChains": [{ slow: ["x/y"] }, {}, { smol: ["p/q"], slow: ["r/s"] }, []],
	"task.disabledAgents": [["scout"], ["scout", "dev"], []], "edit.modelVariants": [{ claude: "patch", gpt: "replace" }, { gpt: "replace", claude: "patch" }, {}],
	modelRoles: [{ default: "a/one" }, { smol: "b/two", slow: "a/one" }, { default: null }, { default: ["a/one", "b/two"] }, {}], defaultThinkingLevel: ["low", "high", "auto", "nope"],
	modelRoleStorage: ["global", "project"], "providers.maxInFlightRequests": [{ openai: 2 }, { openai: 0 }, {}], extensions: [["../e1"], ["../e2", "../e3"], []],
	modelPresets: [{ fast: { modelRoles: { default: "p/fast", smol: null }, defaultThinkingLevel: "low" } }, { fast: null }, { deep: { modelRoles: { slow: "p/deep" }, defaultThinkingLevel: "hi" } }],
	"statusLine.leftSegments": [["git"], ["git", "modle"]], setupVersion: [1, 2], shellPath: ["/bin/sh"], inlineToolDescriptors: ["on", "off", "auto", true],
};
const ids = Object.keys(pool);
function tree(): Record<string, unknown> {
	const out: Record<string, any> = {};
	for (let n = rnd(5); n >= 0; n--) {
		const id = pick(ids);
		const value = rnd(12) === 0 ? null : pick(pool[id] as unknown[]);
		const parts = id.split(".");
		let at = out;
		for (const p of parts.slice(0, -1)) at = at[p] ??= {};
		at[parts.at(-1) as string] = value;
	}
	if (rnd(6) === 0) out.custom = { keep: [1, "two"] };
	if (rnd(15) === 0) out.tui = "fullscreen";
	return out;
}
function fileText(file: string): string {
	if (rnd(14) === 0) return pick(["a: [\n", '{"x": ', "- 1\n", "just text\n"]);
	const v = tree();
	if (file.endsWith(".json")) return JSON.stringify(v);
	return (rnd(3) === 0 ? "# note\n" : "") + y(v) + (rnd(2) ? "\n" : "");
}
function valid(id: string): unknown {
	return pick(pool[id] as unknown[]);
}
function random(n: number): Scenario {
	const ops: Op[] = [];
	const files = [cfg, pcfg, pjson, "over.yml", "bare/.omp/config.yml"];
	for (const f of files) if (f === "over.yml" || rnd(2)) ops.push(["write", f, fileText(f)]);
	const kind = pick(["init", "init", "init", "isolated-load", "readonly"]);
	const over: Record<string, unknown> = {};
	if (rnd(3) === 0) over[pick(ids)] = valid(pick(ids));
	const id0 = pick(ids);
	if (rnd(3) === 0) over[id0] = valid(id0);
	const names = ["a"];
	ops.push(["open", "a", { kind, cwd: "project", configFiles: rnd(2) ? [pick(["over.yml", "over.yml", cfg])] : [], overrides: over, inMemory: rnd(8) === 0 }]);
	for (let i = 0; i < 14; i++) {
		const s = pick(names);
		const id = pick(ids);
		const r = rnd(24);
		if (r < 4) ops.push(["set", s, id, valid(id)]);
		else if (r < 6) ops.push(["override", s, id, valid(id)]);
		else if (r === 6) ops.push([pick(["unset", "clear", "pin"]), s, id]);
		else if (r === 7) ops.push(["entry", s, pick(["retry.fallbackChains", "modelRoles", "edit.modelVariants"]), pick(roles), pick([["x/1"], "patch", "a/one", null])]);
		else if (r === 8) ops.push(["member", s, pick(["task.disabledAgents", "extensions"]), pick(["scout", "../e1"]), rnd(2) === 0]);
		else if (r === 9) ops.push(["role", s, pick(roles), pick([...models, null])]);
		else if (r === 10) ops.push(["projectRole", s, pick(roles), pick([...models, null])]);
		else if (r === 11) ops.push(["overrideRoles", s, { [pick(roles)]: pick(models) }]);
		else if (r === 12) ops.push(["clearRole", s, pick(roles)]);
		else if (r === 13) ops.push(["preset", s, pick([null, { preset: "fast" }, { preset: "deep", roles: { smol: "e/dit" } }, { roles: { default: "own/x" }, defaultThinkingLevel: "medium" }])]);
		else if (r < 17) ops.push(["write", pick(files), fileText(pick(files.slice(0, 2)))]);
		else if (r < 19) ops.push(["flush", s]);
		else if (r < 21) ops.push(["reload", s, rnd(2) === 0]);
		else if (r === 21) ops.push(["rescope", s, pick(["project", "bare", "empty"])]);
		else if (names.length < 4) {
			const next = "bcd"[names.length - 1] as string;
			names.push(next);
			const what = pick(["overlay", "overlay", "clone", "authority", "preview"]);
			if (what === "overlay") ops.push(["overlay", s, next, { [id]: valid(id) }, rnd(2) === 0]);
			else if (what === "clone") ops.push(["clone", s, next, pick(["project", "bare"])]);
			else if (what === "authority") ops.push(["authority", s, next]);
			else ops.push(["preview", s, next, pick([null, { preset: "fast" }, { preset: "deep" }])]);
			if (what === "authority" || what === "preview") names.pop();
		}
	}
	ops.push(["flush", "a"]);
	return { name: `random ${n}`, ops };
}
for (let n = 0; n < Number(process.argv[3] ?? 40); n++) list.push(random(n));

const norm = (s: string, root: string) =>
	s.replaceAll(root, "ROOT").replace(/\.broken-\d+-\d+-[0-9a-f-]{36}/g, ".broken").replace(/(SyntaxError: )[^\n"]*(?:\\"[^\n"]*)*/g, "$1");
const out = fs.createWriteStream(process.argv[2] as string);

for (const sc of list) {
	const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "omb-store-")));
	for (const d of ["agent", "project/.omp", "start", "bare"]) fs.mkdirSync(path.join(root, d), { recursive: true });
	resetSettingsForTest();
	const scopes: [string, any][] = [];
	const fired = new Map<string, Set<string>>();
	const lastVals = new Map<string, Record<string, string>>();
	const lastInfo = new Map<string, string>();
	let lastFiles: Record<string, string> = {};
	let lastTimes: Record<string, string> = {};
	const at = (p: string) => path.join(root, p);
	const find = (name: unknown) => scopes.find(([n]) => n === name)?.[1];
	const put = (name: string, s: any) => {
		const i = scopes.findIndex(([n]) => n === name);
		if (i >= 0) scopes.splice(i, 1);
		lastVals.delete(name);
		lastInfo.delete(name);
		scopes.push([name, s]);
		const seen = new Set<string>();
		fired.set(name, seen);
		s.onAnyEffectiveChange((x: any) => seen.add(x.id));
		s.onSessionModelPresetEdit(() => seen.add("(preset)"));
	};
	const listFiles = () => {
		const files: Record<string, string> = {};
		const times: Record<string, string> = {};
		const walk = (dir: string) => {
			for (const e of fs.readdirSync(at(dir), { withFileTypes: true })) {
				const p = dir ? `${dir}/${e.name}` : e.name;
				if (/agent\.db|\.lock/.test(p)) continue;
				if (e.isSymbolicLink()) files[norm(p, root)] = `-> ${fs.readlinkSync(at(p)).replaceAll(root, "ROOT")}`;
				else if (e.isDirectory()) walk(p);
				else {
					files[norm(p, root)] = fs.readFileSync(at(p), "utf8").replaceAll(root, "ROOT");
					times[norm(p, root)] = String(fs.statSync(at(p), { bigint: true }).mtimeNs);
				}
			}
		};
		walk("");
		return [files, times] as const;
	};
	const steps: unknown[] = [];
	const envs = new Set<string>();
	for (const raw of sc.ops) {
		const op = JSON.parse(JSON.stringify(raw).replaceAll("ROOT", root)) as any[];
		logs = [];
		for (const f of fired.values()) f.clear();
		let err: string | undefined;
		try {
			const [name, s] = [op[0], find(op[1])];
			const skip = !["env", "write", "rm", "link", "mkdir", "chmod", "open", "isolated"].includes(name) && !s;
			if (skip) {
				steps.push({ skip: true });
				continue;
			}
			const h = () => registry.lookup(op[2]) as any;
			if (name === "env") {
				if (op[2] === null) delete process.env[op[1]];
				else process.env[op[1]] = op[2];
				envs.add(op[1]);
			} else if (name === "write") {
				fs.mkdirSync(path.dirname(at(op[1])), { recursive: true });
				fs.writeFileSync(at(op[1]), op[2]);
			} else if (name === "rm") fs.rmSync(at(op[1]));
			else if (name === "link") fs.symlinkSync(op[1], at(op[2]));
			else if (name === "mkdir") fs.mkdirSync(at(op[1]), { recursive: true });
			else if (name === "chmod") fs.chmodSync(at(op[1]), op[2]);
			else if (name === "open") {
				const o = op[2];
				const options = { cwd: at(o.cwd), agentDir: at("agent"), inMemory: o.inMemory, overrides: o.overrides, configFiles: (o.configFiles ?? []).map(at) };
				put(op[1], await (o.kind === "init" ? Settings.init(options) : o.kind === "readonly" ? Settings.loadReadOnly(options) : Settings.loadIsolated(options)));
			} else if (name === "isolated") put(op[1], Settings.isolated(op[2]));
			else if (name === "set") h().set(s, op[3]);
			else if (name === "override") h().override(s, op[3]);
			else if (name === "unset") h().unset(s);
			else if (name === "clear") h().clearOverride(s);
			else if (name === "pin") h().pinDefault(s);
			else if (name === "entry") h().setEntry(s, op[3], op[4] ?? undefined);
			else if (name === "member") h().setMember(s, op[3], { member: op[4] });
			else if (name === "role") s.setModelRole(op[2], op[3] ?? undefined);
			else if (name === "projectRole") op[3] === null ? s.clearProjectModelRole(op[2]) : s.setProjectModelRole(op[2], op[3]);
			else if (name === "overrideRoles") s.overrideModelRoles(op[2]);
			else if (name === "clearRole") s.clearModelRoleOverride(op[2]);
			else if (name === "preset") s.setSessionModelPreset(op[2] ?? undefined);
			else if (name === "flush") await s.flush();
			else if (name === "reload") await s.reloadFromDisk({ includeParents: op[2] });
			else if (name === "rescope") await s.reloadForCwd(at(op[2]));
			else if (name === "clone") put(op[2], await s.cloneForCwd(at(op[3])));
			else if (name === "overlay") put(op[2], s.overlay(op[3], { derived: op[4] }));
			else if (name === "authority") put(op[2], s.grantAuthority());
			else if (name === "preview") put(op[2], s.previewSessionModelPreset(op[3] ?? undefined));
			else throw new Error(`no op ${name}`);
		} catch (e) {
			err = e instanceof Error ? e.message : String(e);
		}
		const step: Record<string, unknown> = {};
		if (err !== undefined) step.err = norm(err, root);
		const f: Record<string, string[]> = {};
		for (const [n, seen] of fired) if (seen.size) f[n] = [...seen].sort();
		if (Object.keys(f).length) step.fired = f;
		const vals: Record<string, Record<string, unknown>> = {};
		const info: Record<string, unknown> = {};
		for (const [n, s] of scopes) {
			const now: Record<string, string> = {};
			for (const x of registry.all()) {
				const v = JSON.stringify(x.get(s)) ?? "undefined";
				const p = x.provenance(s);
				if (p !== "default" || v !== (JSON.stringify(x.default) ?? "undefined")) now[x.id] = `${p} ${v}`.replaceAll(root, "ROOT");
			}
			const before = lastVals.get(n) ?? {};
			const diff: Record<string, unknown> = {};
			for (const id in now) if (now[id] !== before[id]) diff[id] = now[id];
			for (const id in before) if (!(id in now)) diff[id] = "";
			if (Object.keys(diff).length) vals[n] = diff;
			lastVals.set(n, now);
			const facts = JSON.stringify([
				s.getCwd(), s.extensionsSourceLevel(), s.getSessionModelPreset?.() ?? s.sessionModelPreset ?? null,
				roles.map(r => [s.getModelRole(r) ?? null, s.getGlobalModelRole(r) ?? null, s.getProjectModelRole(r) ?? null, s.getModelRoleProvenance(r), s.isProjectModelRoleRuntimeOverrideActive(r)]),
				["enabledModels", "extensions", "task.disabledAgents"].map(id => s.listReplacedBy(registry.lookup(id)) ?? null), s.getOwnedModelPreset("fast") ?? null,
			]).replaceAll(root, "ROOT").replaceAll(process.cwd(), "CWD");
			if (facts !== lastInfo.get(n)) info[n] = JSON.parse(facts);
			lastInfo.set(n, facts);
		}
		if (Object.keys(vals).length) step.vals = vals;
		if (Object.keys(info).length) step.info = info;
		if (logs.length) step.logs = logs.map(([m, c]) => norm(`${m} ${JSON.stringify(c)}`, root));
		const [files, times] = listFiles();
		const fd: Record<string, unknown> = {};
		for (const p in files) if (files[p] !== lastFiles[p]) fd[p] = files[p];
		for (const p in lastFiles) if (!(p in files)) fd[p] = null;
		const again = Object.keys(times).filter(p => times[p] !== lastTimes[p] && !(p in fd)).sort();
		if (Object.keys(fd).length && !["write", "link", "rm"].includes(op[0])) step.files = fd;
		if (again.length && op[0] !== "write") step.rewritten = again;
		lastFiles = files;
		lastTimes = times;
		steps.push(step);
	}
	out.write(`${JSON.stringify({ name: sc.name, ops: sc.ops, steps })}\n`);
	for (const [, s] of scopes) s.cancelPendingSaves();
	AgentStorage.close();
	for (const name of envs) delete process.env[name];
	fs.rmSync(root, { recursive: true, force: true });
}
out.end();
