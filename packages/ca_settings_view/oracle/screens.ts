// Records what upstream's settings window shows after keys, and what it saves.
// Copy with offline_only.ts into packages/coding-agent of a copy of upstream with its packages installed
// (`bun install --frozen-lockfile --ignore-scripts`), and run it there:
//   <omb>/scripts/offline HOME=<scratch> .. bun --no-install screens.ts <out.jsonl>
import "./offline_only";
import * as os from "node:os";
if (!process.env.HOME || os.homedir() !== process.env.HOME || !process.env.OMB_OFFLINE) process.exit(3);
const { Settings, settings, resetSettingsForTest } = await import("./src/config/settings");
await import("./src/config/all-settings");
const { createSettingsHost } = await import("./src/config/settings-ui");
const { lookup } = await import("./src/config/registry");
const { createPluginSettingsHost } = await import("./src/extensibility/plugins/settings-host");
const { SettingsWindow } = await import("./src/ui/overlays/settings/settings");
const { mountOverlay } = await import("./test/helpers/overlay-terminal");

type Step = string | { type: string } | { paste: string };
interface Case { name: string; columns?: number; rows?: number; set?: Record<string, unknown>; steps: Step[] }
const t = (type: string): Step => ({ type });
const times = (key: string, n: number): Step[] => Array.from({ length: n }, () => key);
const memory = times("right", 4);
const cases: Case[] = [
	{ name: "first page", steps: ["down", "down", "up", "up", "up", "pageDown", "pageDown", "pageUp", "tab", "down", "down", "up", "enter", "down"] },
	{ name: "small", columns: 80, rows: 24, steps: ["down", "pageDown", "right", "tab", "down", "tab", "right", "left"] },
	{ name: "narrow", columns: 60, rows: 30, steps: ["pageDown", "right", "down", { type: "bash" }, "escape"] },
	{ name: "pages", steps: times("right", 9).concat(["shift+tab", "shift+tab", "left"]) },
	{ name: "switch and plain values", steps: [t("smooth streaming"), "enter", "enter", "escape", "space", "escape"] },
	{ name: "all switches of a page", steps: [...times("right", 2), "enter", "down", "enter", "down", "enter", "down", "enter", "down", "enter", "down", "enter"] },
	{ name: "theme menu", steps: ["enter", "down", "down", "end", "home", t("oce"), "backspace", t("zzz"), "enter", ...times("backspace", 5), "enter"] },
	{ name: "number steps", steps: [t("autocomplete max"), "enter", "down", "down", "pageDown", "home", "end", "enter"] },
	{ name: "threshold", steps: [t("compaction threshold"), "enter", "down", "enter", "enter", "up", "enter"] },
	{ name: "backend", set: { "memory.backend": "off" }, steps: [...memory, "enter", "down", "down", "enter", "down", "enter", "escape", "up", "enter", "up", "up", "enter"] },
	{ name: "text", steps: [t("searxng endpoint"), "enter", t("https://a.example/x y"), "left", "ctrl+w", "home", "right", "delete", "end", "enter", "enter", "ctrl+u", "enter"] },
	{ name: "list as text", steps: [t("extra context files"), "enter", "ctrl+u", t("["), "enter", "ctrl+u", t('{"a":1}'), "enter", "ctrl+u", t('["TEAM.md","A.md"]'), "enter", "enter", "ctrl+u", t('["../x"]'), "enter", "escape"] },
	{ name: "several", steps: [t("usage items"), "up", "enter", "down", "space", "down", "enter", "end", "space", "escape", "escape"] },
	{ name: "ordered", steps: [t("idle compaction method order"), "enter", "space", "down", "space", "left", "right", "1", "9", "end", "space", "1", "escape"] },
	{ name: "limits", steps: [t("in-flight"), "enter", "down", "enter", t("0"), "enter", "backspace", t("2.7"), "enter", "enter", "down", "enter", "ctrl+u", "enter", "enter", "escape", "enter", "up", "down", "escape"] },
	{ name: "clear limits", set: { "providers.maxInFlightRequests": { openai: 3, zai: 1 } }, steps: [t("in-flight"), "enter", "up", "enter"] },
	{ name: "search", steps: [t("c"), t("o"), t("m"), t("p"), t("o"), t("s"), t("e"), t("r"), "backspace", "tab", "tab", "shift+tab", "down", "up", "pageDown", "pageUp", "escape", "down", "escape"] },
	{ name: "search leads nowhere", steps: [t("composerzzz"), "down", "enter", "tab", "backspace", "backspace", "backspace", "escape"] },
	{ name: "search is edited", steps: [t("image provider"), "alt+backspace", "ctrl+a", t("x"), "backspace", "ctrl+e", "ctrl+u"] },
	{ name: "search is pasted", steps: [{ paste: "fetch\nprovider" }, "enter", "escape", "ctrl+u"] },
	{ name: "search for a theme", steps: [t("dark theme"), "down", "down", "up", "up", "enter"] },
	{ name: "advisor", set: { "advisor.enabled": true, "retry.usageAwareFallback": true }, steps: ["right", "tab", ...times("down", 4), "tab", "down", "enter"] },
];

const out: string[] = [];
for (const c of cases) {
	resetSettingsForTest();
	await Settings.init({ inMemory: true });
	for (const [id, value] of Object.entries(c.set ?? {})) (lookup(id) as any).set(settings, value);
	const changes: [string, unknown][] = [];
	let closed = 0;
	const [columns, rows] = [c.columns ?? 120, c.rows ?? 40];
	const term = mountOverlay(
		() => SettingsWindow({
			context: {
				availableThinkingLevels: ["low", "high"], availableThemes: ["alpine", "amber", "aurora", "basalt", "cobalt", "dusk", "ember", "fjord", "glacier", "harbor", "ocean-deep", "titanium", "tundra"],
				providers: ["openai", "anthropic", "zai"], settings: createSettingsHost(), plugins: createPluginSettingsHost(process.env.HOME!),
			},
			callbacks: {
				// Menus hand over the choice's text; what counts is what was stored.
				onChange: path => void changes.push([path, lookup(path)!.layered(settings)]), onCancel: () => void closed++, getStatusLinePreview: () => [{ t: "a status line" }], currentThemeName: () => "titanium" },
		}),
		{ columns, rows, focusKind: "__root__" },
	);
	const screen = (): string[] => {
		term.render();
		return (term.fullscreen() ?? term.screen()).map(row => Bun.stripANSI(row).trimEnd());
	};
	// Only rows that differ from the picture before, as [row, text].
	let last: string[] = [];
	const picture = (): [number, string][] => {
		const now = screen();
		const was = last;
		last = now;
		return now.flatMap((row, i) => (row === was[i] ? [] : [[i, row] as [number, string]]));
	};
	const shots: unknown[] = [{ rows: picture() }];
	for (const step of c.steps) {
		if (typeof step === "string") term.press(step);
		else if ("type" in step) term.type(step.type);
		else term.paste(step.paste);
		shots.push({ step, rows: picture(), changes: changes.splice(0), closed });
	}
	out.push(JSON.stringify({ name: c.name, columns, rows, set: c.set ?? {}, shots }));
	term.dispose();
}
await Bun.write(process.argv[2]!, `${out.join("\n")}\n`);
process.exit(0);
