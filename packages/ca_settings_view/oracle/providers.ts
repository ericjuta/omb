// Records what upstream's setup scene "Sign in" and its list of providers show after keys.
// Use it like screens.ts:
//   <omb>/scripts/offline HOME=<scratch> .. bun --no-install providers.ts <out.jsonl>
import "./offline_only";
import * as os from "node:os";
if (!process.env.HOME || os.homedir() !== process.env.HOME || !process.env.OMB_OFFLINE) process.exit(3);
await import("./src/config/all-settings");
const { getOAuthProviders } = await import("@oh-my-pi/pi-ai/oauth");
const { providerDisplayName } = await import("@oh-my-pi/pi-catalog/compat/auth");
const { getAgentDbPath } = await import("@oh-my-pi/pi-utils/dirs");
const { OAuthSelector } = await import("./src/ui/overlays/pickers/oauth-selector");
const { signInScene } = await import("./src/ui/setup/scenes/sign-in");
const { mountOverlay } = await import("./test/helpers/overlay-terminal");

type Origin = { kind: string; envVar?: string };
type Provider = { id: string; name: string; available: boolean; loginGroup?: { title: string; label: string; order: number }; storeCredentialsAs?: string };
type Step = string | { type: string } | { paste: string };
interface Case {
	name: string; columns?: number; lines?: number; disabled?: string[]; stored?: string[]; origins?: Record<string, Origin>;
	/** Without them it is the scene, with all of upstream's providers. */
	providers?: Provider[];
	/** How a login ends, by provider: an error, or null. Then the provider is signed in. */
	ends?: Record<string, string | null>;
	steps: Step[];
}
const t = (type: string): Step => ({ type });
const some = (n: number): Provider[] => Array.from({ length: n }, (_, i) => ({ id: `vendor-${i}`, name: `Vendor ${i}`, available: true }));
const group = { title: "Example", label: "Example (subscription or API key)" };
const example: Provider[] = [
	{ id: "example-key", name: "Example API key", available: true, loginGroup: { ...group, order: 2 } },
	{ id: "example-subscription", name: "Sign in to Example", available: true, loginGroup: { ...group, order: 1 } },
];
const cases: Case[] = [
	{ name: "scene", steps: ["down", "down", "up", "up", "up", "pageDown", "pageUp", "home", "end", "escape"] },
	{ name: "scene in 24 rows", lines: 24, steps: ["down", t("open"), "backspace", "escape"] },
	{ name: "scene in 12 rows", lines: 12, steps: ["down", "down"] },
	{ name: "scene in 5 rows", lines: 5, steps: ["down", "down"] },
	{ name: "scene, narrow", columns: 40, steps: ["down", t("anth")] },
	{ name: "a login works", lines: 40, ends: { deepseek: null }, steps: [t("deepseek"), "enter", "down", "ctrl+u", "escape"] },
	{ name: "a login fails", lines: 30, ends: { deepseek: "Request failed (401)" }, steps: [t("deepseek"), "enter", t("x"), "backspace", "enter", "escape"] },
	{ name: "search", steps: [t("api key"), "left", "backspace", "ctrl+a", "delete", "ctrl+e", "alt+backspace", { paste: "open\nai" }, "ctrl+u", "space", "backspace"] },
	{ name: "nothing found", steps: [t("zzzzqq"), "enter", "down", "end", "ctrl+u", "enter"] },
	{ name: "signed in", stored: ["deepseek", "anthropic"], origins: { deepseek: { kind: "api_key" }, anthropic: { kind: "oauth" }, openai: { kind: "env", envVar: "OPENAI_API_KEY" }, zai: { kind: "config" }, groq: { kind: "runtime" }, mistral: { kind: "env" } },
		steps: [t("logged in"), "down", "ctrl+u", t("openai_api"), "ctrl+u", t("config")] },
	{ name: "turned off", disabled: ["deepseek", "openai-codex"], steps: [t("deepseek"), "ctrl+u", t("codex")] },
	{ name: "group", providers: [...example, ...some(10)], steps: ["enter", "down", "down", "enter", "escape", t("example-sub"), "enter", "enter", "escape", "enter", "down", "enter", "escape", "escape"] },
	{ name: "group, signed in", providers: [...example, ...some(2)], stored: ["example-subscription"], origins: { "example-subscription": { kind: "oauth" } }, steps: ["down", "up", "enter", t("x"), "escape", "escape"] },
	{ name: "group, second one signed in", providers: [...some(1), ...example], stored: ["example-key"], origins: { "example-key": { kind: "api_key" } }, steps: ["down", "enter", "end", "home", "escape"] },
	{ name: "group of one", providers: [example[0]!, ...some(1)], steps: ["down", "up", "enter"] },
	{ name: "few", providers: some(3), steps: [t("v"), "up", "down", "pageDown", "end", "home", "enter"] },
	{ name: "unavailable", providers: [{ id: "far", name: "Far away", available: false }, ...some(12)], steps: ["enter", "down", "up", "enter", t("vendor 1"), "enter"] },
	{ name: "none", providers: [], steps: ["enter", "down", t("a"), "escape"] },
	{ name: "scrolled", providers: some(30), lines: 9, steps: ["pageDown", "pageDown", "down", "down", "end", "up"] },
];

const db = getAgentDbPath();
const out: string[] = [];
for (const c of cases) {
	const stored = new Set(c.stored ?? []);
	const origins = new Map<string, Origin>(Object.entries(c.origins ?? {}));
	const picked: string[] = [];
	const auth = {
		credentials: { has: (id: string) => stored.has(id) },
		keys: { source: (id: string) => origins.get(id) },
		oauth: {
			login: async (id: string) => {
				picked.push(id);
				const end = c.ends?.[id];
				if (end) throw new Error(end);
				stored.add(id);
				origins.set(id, { kind: "api_key" });
			},
		},
	} as any;
	const [columns, lines] = [c.columns ?? 100, c.lines];
	let closed = 0;
	const all: Provider[] = c.providers ?? (getOAuthProviders() as Provider[]);
	const logins = all.map(p => ({ ...p, known: providerDisplayName(p.id), stored: stored.has(p.storeCredentialsAs ?? p.id), origin: origins.get(p.id) }));
	const term = mountOverlay(
		() => c.providers
			? OAuthSelector({ mode: "login", auth, providers: c.providers as any, disabledProviders: c.disabled ?? [], maxHeight: () => lines, onSelect: id => void picked.push(id), onCancel: () => void closed++ })
			: signInScene.mount({ host: { authStorage: auth, disabledProviders: c.disabled ?? [] } as any, finish: () => void closed++, maxLines: () => lines }).body,
		{ columns, rows: 50 },
	);
	let last: string[] = [];
	const picture = (): [number, string][] => {
		term.render();
		const now = term.screen().map(row => Bun.stripANSI(row).trimEnd().replace(db, "<db>"));
		while (now.length > 0 && now.at(-1) === "") now.pop();
		const was = last;
		last = now;
		const rows = now.flatMap((row, i) => (row === was[i] ? [] : [[i, row] as [number, string]]));
		return rows;
	};
	const shots: unknown[] = [{ rows: picture(), count: last.length }];
	for (const step of c.steps) {
		if (typeof step === "string") term.press(step);
		else if ("type" in step) term.type(step.type);
		else term.paste(step.paste);
		for (let i = 0; i < 20; i++) await Promise.resolve();
		await Bun.sleep(1);
		shots.push({ step, rows: picture(), count: last.length, picked: picked.splice(0), closed });
	}
	out.push(JSON.stringify({ name: c.name, columns, lines, scene: !c.providers, disabled: c.disabled ?? [], ends: c.ends ?? {}, logins: c.providers || c.stored || c.name === "scene" ? logins : undefined, shots }));
	term.dispose();
}
await Bun.write(process.argv[2]!, `${out.join("\n")}\n`);
process.exit(0);
