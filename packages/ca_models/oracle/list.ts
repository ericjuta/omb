// Records how upstream orders, searches and prices lists of the bundled models.
// `list_tests.blood` replays it. See README.md in this directory for the command.
import * as os from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("the home directory must be inside ORACLE_SCRATCH");

const now = Date.parse("2026-12-01T12:00:00Z");
Date.now = () => now;
const src = "@oh-my-pi/pi-coding-agent";
const B = await import(`${src}/modes/view-model/overlays/model-browser`);
const { getBundledModels } = await import("@oh-my-pi/pi-catalog/models");

const providers = ["anthropic", "openai", "openai-codex", "google", "openrouter", "cursor", "groq", "xai", "github-copilot", "stencil", "amazon-bedrock"];
const models = providers.flatMap(p => [...getBundledModels(p)]);
const items = B.buildBrowserItems(models);
const byKey = new Map(items.map((i: any) => [i.selector, i]));
const lines: string[] = [];
/** omb strikes a price out with U+0336 behind each character; upstream hands its renderers a span. */
const plain = (text: any): string => (Array.isArray(text) ? text.map(plain).join("") : typeof text === "string" ? text : text.s === "strike" ? plain(text.t).replace(/./gu, "$&\u0336") : plain(text.t));
const keep = 15;

let state = Number(process.argv[4] ?? 7) >>> 0;
const random = (n: number) => {
	state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
	return Math.floor((state / 4294967296) * n);
};
const pick = () => items[random(items.length)].selector as string;
const roleNames = ["default", "smol", "slow", "plan", "task", "vision", "mine"];
const queries = [
	"", " ", "gpt-5", "sonnet", "claude opus", "opus 4.5", "free", "kimi free", "anthropic/", "open/gpt", "openai/gpt-5", "google/gem", "GPT5", "codex mini", "gemini-2.5-pro", "grok", "flsh", "o3", "/x", "a b/c", "bedrock claude",
	"openrouter/anthropic", "latest", "4.5", "haiku 3", "zzzz", "é", "github copilot", "copilot/", "llama 70b", "o/", "stencil/muse", "cursor/auto", "mini-high", "-", "...", "sonnet:free", "deepseek/r1",
];
for (let round = 0; round < Number(process.argv[3] ?? 12); round++) {
	const recent = Array.from({ length: [0, 1, 3, 8][round % 4] }, pick);
	if (round === 5) recent.push("nope/gone", recent[0]);
	const roles: Record<string, any> = {};
	const shown: [string, string, boolean][] = [];
	for (let i = 0; i < [0, 2, 6][round % 3]; i++) {
		const role = roleNames[random(roleNames.length)];
		const key = pick();
		const auto = random(4) === 0;
		roles[role] = { model: (byKey.get(key) as any).model, thinkingLevel: "inherit", autoSelected: auto };
	}
	for (const role in roles) shown.push([role, `${roles[role].model.provider}/${roles[role].model.id}`, roles[role].autoSelected]);
	const order = round % 5 === 4 ? ["OpenRouter", " groq "] : [];
	const sorted = [...items];
	B.sortModelItems(sorted, { roles, mruOrder: recent });
	const affinity = B.buildSearchAffinity(order, roles, recent);
	const ranker = new B.ModelItemRanker(items, { roles, mruOrder: recent, affinity });
	const answers = queries.map(q => {
		const found = ranker.rank(q).map((i: any) => i.selector);
		return [q, found.length, found.slice(0, keep)];
	});
	lines.push(JSON.stringify({ recent, roles: shown, providers: order, block: B.recentBlockLength(sorted, roles, recent), sorted: sorted.slice(0, 60).map((i: any) => i.selector), last: sorted.slice(-10).map((i: any) => i.selector), answers }));
}
// One model for each price that looks different.
const seen = new Set<string>();
for (const { model, selector } of items) {
	const next = B.nextPriceChange(model);
	const shape = `${plain(B.previewPrice(model))}|${next}|${model.pricingStatus}`;
	if (seen.has(shape)) continue;
	seen.add(shape);
	lines.push(JSON.stringify([selector, B.isFreeModel(model), plain(B.formatCostPair(model)), plain(B.pickerPrice(model)), plain(B.formatCostDetail(model)), plain(B.previewPrice(model)), Number.isFinite(next) ? next : null]));
}
for (const n of [0, 0.001, 1e-7, 1.5e-9, 1.234567e-12, 0.005, 0.01, 0.014, 0.015, 0.125, 1, 1.005, 2.5, 3.14159, 9.999, 10, 10.25, 12.34, 99.95, 100, 100.5, 1234.5, -1, Number.NaN, Number.POSITIVE_INFINITY]) lines.push(JSON.stringify({ leg: String(n), text: B.formatCostLeg(n) }));
for (const p of ["amazon-bedrock", "anthropic", "x", "", "llama.cpp", "a b_c", "--x", "é-ß", "-", "--..", "a--b-c"]) lines.push(JSON.stringify({ mark: p, text: B.defaultProviderMark(p).text }));
await Bun.write(process.argv[2], `${lines.join("\n")}\n`);
