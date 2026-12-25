// Records what upstream's model hub shows and asks for on its Roles view after keys.
// Use it like screens.ts:
//   <omb>/scripts/offline HOME=<scratch> .. bun --no-install roles.ts <out.jsonl>
// What the host does for an assignment is written here after `selector-controller.ts`; its session is left out.
import "./offline_only";
import * as os from "node:os";
if (!process.env.HOME || os.homedir() !== process.env.HOME || !process.env.OMB_OFFLINE) process.exit(3);
const NOW = Date.UTC(2026, 11, 1, 12);
Date.now = () => NOW;
await import("./src/config/all-settings");
const { getBundledModels } = await import("@oh-my-pi/pi-catalog/models");
const { Settings } = await import("./src/config/settings");
const { cfgCycleOrder, cfgModelPresets, cfgModelRoleStorage } = await import("./src/config/model-settings");
const { editSessionModelRole, sessionModelPresetInEffect } = await import("./src/config/model-presets");
const { cfgDefaultThinkingLevel, cfgRetryFallbackChains } = await import("./src/session/settings");
const { formatModelSelectorValue } = await import("./src/config/model-selector");
const { createModelBrowserSource } = await import("./src/modes/model-browser-source");
const { ModelHub } = await import("./src/ui/overlays/pickers/model-hub");
const { hubGeometry } = await import("./src/ui/styles/pickers/hub-frame");
const { sliceColumns } = await import("@oh-my-pi/pi-tui/text/width");
const { initTheme } = await import("./src/ui/theme/service");
const { firstOfKind, mountLayer } = await import("./test/helpers/layer-terminal");
await initTheme({ symbolPreset: "unicode" } as any);

type Step = string | { type: string };
type Roles = Record<string, string>;
interface Case {
	name: string; settings?: Record<string, unknown>; global?: Roles; project?: Roles; session?: Roles; preset?: Roles;
	/** Providers with a key; all of `PROVIDERS` otherwise. */
	usable?: string[];
	/** The host refuses each assignment. */
	refuses?: boolean;
	steps: Step[];
}
const PROVIDERS = ["openai", "anthropic", "xai", "openrouter", "google"];
const t = (type: string): Step => ({ type });
const down = (n: number): Step[] => Array<Step>(n).fill("down");
const G = "openai/gpt-5.5";
const H = "openai/gpt-5.6";
const S = "anthropic/claude-sonnet-4-5";
const chains = { "retry.fallbackChains": { default: [`${G}:high`, "OpenAI/GPT-5.6", "openrouter/z-ai/glm-4.7@fireworks", "google/*", "no/model:low", "words"], "zz/model": ["x/y"], [`${S}`]: [G], smol: [], "openai/*": [S, `${H}:max`, `${G}:auto`] } };
const cases: Case[] = [
	{ name: "nothing set", steps: ["down", "up", "up", "up", "up", "down", "alt+right", "alt+right", "down", "alt+right", "alt+left", "alt+b", "alt+f", "x", "t", "down", "t", "escape"] },
	{ name: "assign", settings: { modelRoles: { smol: `${G}:low` } }, steps: ["enter", t("gpt-5.6"), "enter", "right", "right", "enter", "down", "enter", "down", "down", "enter", "enter", "enter", "escape", "x", "up", "x", "enter", t("zzqqzz"), "enter", "escape", "down"] },
	{ name: "level of a role", settings: { modelRoles: { default: G, smol: `${S}:auto`, slow: `${H}:xhigh`, image: "openai/gpt-image-1" }, defaultThinkingLevel: "auto" }, steps: ["t", "left", "enter", "down", "t", "right", "enter", "down", "t", "escape", "down", "t", "alt+right", "alt+right", "t"] },
	{ name: "level that the new model does not have", usable: ["anthropic"], settings: { modelRoles: { smol: `${H}:max` } }, steps: ["down", "enter", "end", "enter", "enter", "t"] },
	{ name: "refused", refuses: true, settings: { modelRoles: { default: G } }, steps: ["enter", t("sonnet"), "enter", "enter", "escape", "t", "right", "enter", "down", "enter", "enter"] },
	{ name: "project", settings: { modelRoleStorage: "project" }, global: { default: `${G}:low`, smol: G }, project: { smol: `${S}:high`, slow: "@smol" }, steps: ["t", "enter", "t", "right", "enter", "down", "t", "escape", "x", "x", "down", "t", "escape", "enter", t("gpt-5.6"), "enter", "left", "enter", "enter", "enter", "enter", "enter", "escape", "down"] },
	{ name: "project role of another", settings: { modelRoleStorage: "project" }, global: { smol: `${G}:low,missing/none:high`, default: "@smol" }, project: { smol: `${G}:high`, default: "@smol" }, steps: ["enter", t("gpt-5.6"), "enter", "right", "enter", "enter", "enter", t("gpt-5.6"), "enter", "enter", "escape"] },
	{ name: "project role under the command line's", settings: { modelRoleStorage: "project" }, global: { default: G }, session: { default: H }, steps: ["t", "right", "enter"] },
	{ name: "on a preset", settings: { modelRoleStorage: "project" }, global: { default: G }, preset: { default: H }, steps: ["t", "right", "enter", "down", "enter", "down", "enter", "enter", "x"] },
	{ name: "for the session", settings: { modelRoleStorage: "session", modelRoles: { default: G } }, steps: ["enter", "down", "enter", "right", "right", "enter", "x"] },
	{ name: "chain of a role", steps: ["f", "enter", "f", t("gpt-5.6"), "enter", "f", "down", "enter", "[", "shift+up", "]", "shift+down", "enter", t("sonnet"), "enter", "x", "delete", "backspace", "x"] },
	{ name: "same model twice in a chain", settings: { "retry.fallbackChains": { default: [G, H] } }, steps: ["down", "enter", t("openai/gpt-5.6"), "enter", "f", t("openai/gpt-5.6"), "enter"] },
	{ name: "levels in a chain", settings: chains, steps: ["down", "t", "left", "enter", "down", "t", "right", "enter", "down", "t", "right", "enter", "down", "t", "enter", "escape", "down", "t", "down", "t"] },
	{ name: "chains of models", settings: chains, steps: ["up", "up", "up", "f", "enter", "up", "up", "up", "t", "left", "enter", "up", "t", "x", "down", "x"] },
	{ name: "new chain", steps: ["up", "enter", t("gpt-5.6"), "enter", "right", "enter", t("sonnet"), "enter", "up", "x", "up", "f", "enter", "enter", "enter", "up", "enter", "escape", "enter", "enter", "escape"] },
	{ name: "cycle", steps: ["c", "c", "[", "[", "[", "]", "c", "down", "c", "]", "down", "c", "down", "c", "shift+up"] },
	{ name: "cycle without a role", settings: { cycleOrder: [] }, steps: ["[", "c", "c"] },
	{ name: "new role", steps: ["n", "enter", t("Taste Advisor"), "enter", "left", "backspace", "ctrl+u", t("default"), "enter", "ctrl+u", t("1abc"), "enter", "ctrl+u", t("a.b"), "enter", "ctrl+u", t("reviewer"), "enter", "down", "enter", "enter", "n", "escape", "alt+right"] },
	{ name: "roles for other models", settings: { modelRoles: { judge: G, web: S } }, steps: ["alt+left", "enter", "escape", "down", "enter", "escape", "down", "down", "down", "enter", "down", "enter", "enter", "f", "escape"] },
	{ name: "names and hidden roles", settings: { modelTags: { smol: { name: "Quick" }, slow: { hidden: true }, mine: { name: "My own role", color: "error" }, other: { name: "Other", color: "nocolor" } }, cycleOrder: ["mine", "slow", "default"], modelRoles: { mine: `${G}:high` } }, steps: ["down", "up", "t", "alt+right"] },
	{ name: "nothing usable", usable: [], settings: { modelRoles: { default: G } }, steps: ["enter", "enter", "down", "pageDown", "end", "escape", "f", "escape", "t", "right", "enter"] },
	{ name: "moves in the list", usable: ["anthropic"], steps: ["enter", "down", "down", "up", "end", "down", "up", "home", "up", t("4"), "down", t("5"), "backspace", "backspace", "enter"] },
];

const WIDTH = 120;
const out: string[] = [];
for (const c of cases) {
	const settings = Settings.isolated((c.settings ?? {}) as any);
	for (const [role, text] of Object.entries(c.global ?? {})) settings.setModelRole(role, text);
	for (const [role, text] of Object.entries(c.project ?? {})) settings.setProjectModelRole(role, text);
	if (c.session) settings.overrideModelRoles(c.session);
	if (c.preset) {
		cfgModelPresets.setEntry(settings, "p", { modelRoles: c.preset });
		settings.setSessionModelPreset({ preset: "p" });
	}
	const all = PROVIDERS.flatMap(p => getBundledModels(p as any));
	const usable = all.filter(m => (c.usable ?? PROVIDERS).includes(m.provider));
	const registry = {
		refreshIfStale: async () => false,
		onCatalogLanded: () => () => {},
		refreshProvider: async () => {},
		getError: () => undefined,
		getAvailable: () => usable,
		getAll: () => all,
		find: (p: string, id: string) => all.find(m => m.provider.toLowerCase() === p.toLowerCase() && m.id.toLowerCase() === id.toLowerCase()),
		getDiscoverableProviders: () => [],
		getProviderDiscoveryState: () => undefined,
		authStorage: { keys: { source: () => undefined } },
	} as any;
	const calls: unknown[] = [];
	const storage = () => { const s = cfgModelRoleStorage.get(settings); return s === "session" || sessionModelPresetInEffect(settings) ? "session" : s; };
	const put = (role: string, text: string | undefined, scope?: string) => {
		const target = storage() === "project" ? (scope ?? "project") : storage();
		if (target === "session") editSessionModelRole(settings, { setModelPreset: (p: any) => settings.setSessionModelPreset(p) } as any, role, text);
		else if (target === "global") settings.setModelRole(role, text);
		else if (text === undefined) settings.clearProjectModelRole(role);
		else settings.setProjectModelRole(role, text);
	};
	const callbacks: any = {
		onAssign: (_model: unknown, role: string, level: string, selector: string, scope?: string) => {
			calls.push(["assign", role, selector, level, scope ?? null]);
			if (c.refuses) return false;
			const isAuto = role === "default" && level === "auto" && storage() !== "session";
			put(role, formatModelSelectorValue(selector, isAuto ? undefined : (level as any)), scope);
			if (isAuto) cfgDefaultThinkingLevel.set(settings, "auto");
			return true;
		},
		onUnassign: (role: string, scope?: string) => { calls.push(["unassign", role, scope ?? null]); put(role, undefined, scope); },
		onFallbackChainChange: (key: string, chain: string[]) => { calls.push(["chain", key, chain]); cfgRetryFallbackChains.setEntry(settings, key, chain.length > 0 ? chain : undefined); },
		onCycleOrderChange: (order: string[]) => { calls.push(["cycle", order]); cfgCycleOrder.set(settings, order); },
		onLoginRequest: () => {},
		onCancel: () => void calls.push(["cancel"]),
	};
	const layer = mountLayer(() => ModelHub({ source: createModelBrowserSource(settings), registry, scopedModels: [], callbacks, terminalRows: () => 70 } as any), { columns: WIDTH, rows: 70 });
	const root = layer.term.surface.layer()[0]!;
	const hub = ((firstOfKind(root, "picker") ?? root).props() as any).term.hub;
	const roles = hub.entries.findIndex((e: any) => e.kind === "roles");
	if (roles < 0) throw new Error("no roles");
	for (let i = 0; i < hub.entries.length && hub.activeEntry().kind !== "roles"; i++) layer.press("up");
	layer.press("enter");
	let last: string[] = [];
	const shot = (): Record<string, unknown> => {
		const frame = layer.lines(WIDTH);
		const { sidebar, body } = hubGeometry(WIDTH, hub.entries);
		const strip = hub.strip;
		const picking = hub.assigning;
		// The first row of the pane, and under it the roles.
		let rows = frame.slice(1, 1 + hub.contentRows()).map(row => sliceColumns(row, 5 + sidebar, 5 + sidebar + body).trimEnd());
		if (picking) rows = rows.slice(0, 1);
		const changed = rows.flatMap((row, i) => (row === last[i] ? [] : [[i, row]]));
		last = rows;
		const list = hub.browser.visible.filter((row: any) => !row.separator).map((row: any) => row.selector);
		return {
			width: body, rows: changed, count: rows.length, index: hub.roleIndex, calls: calls.splice(0),
			strip: strip ? { error: strip.error, field: strip.field?.text, row: strip.kind === "name" ? undefined : (frame.at(-2) ?? "").slice(2, -2).trimEnd() } : undefined,
			list: picking ? { count: list.length, first: list.slice(0, 8), selected: hub.browser.selected()?.selector ?? "" } : undefined,
		};
	};
	const shots: unknown[] = [shot()];
	for (const step of c.steps) {
		if (typeof step === "string") layer.press(step);
		else for (const ch of step.type) layer.press(ch === " " ? "space" : ch);
		for (let i = 0; i < 10; i++) await Promise.resolve();
		// A letter goes on with the last search and leaves the roles. omb has no such list.
		if (hub.activeEntry().kind !== "roles") throw new Error(`${c.name}: left the roles at ${JSON.stringify(step)}`);
		shots.push({ step, ...shot() });
	}
	const { steps: _steps, ...setup } = c;
	out.push(JSON.stringify({ ...setup, providers: PROVIDERS, shots }));
	layer.dispose();
}
await Bun.write(process.argv[2]!, `${out.join("\n")}\n`);
process.exit(0);
