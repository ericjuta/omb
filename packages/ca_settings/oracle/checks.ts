// Writes what upstream's settings make of probe values: parse, the environment, the write check.
// Copy with offline_only.ts into upstream's packages/coding-agent and run it there:
//   <omb>/scripts/offline HOME=<scratch> bun checks.ts <out.json>
import "./offline_only";
import { orderedSettings } from "./src/config/all-settings";
import {
	formatCompactionPointInput,
	matchModelCompactionThreshold,
	parseCompactionPointInput,
	parseModelCompactionEntry,
} from "./src/config/compaction-threshold";

const values: unknown[] = [
	null, true, 0, -1, 1, 1.5, 0.5, 50, 49, 120, 121, 300, 999, 1000, 700000, 1e21, "", " ", "x", "0", "80", "none", "1h30m", "90s", "5x", "30m1h",
	"http://a/b", "ftp://a", "nope", "ladder", [], {}, [1, "a"], ["a", " "], ["AGENTS.md"], ["a/b"], ["LOCAL.md"], [".."], [["a"], {}],
	{ a: 1 }, { a: 1.7, b: 3 }, { a: 0, b: -2 }, { a: null }, { a: "80%" }, { "p/m": "80%", "p/*": "f900" }, { "p/m": "101%" }, { "a*b/c": 1 },
	{ "p/": 5 }, { a: "auto" }, { a: "priority" }, { a: "huge" }, { a: ["x"] }, { a: { p: ["email:a"] } }, { a: { p: [" x"] } }, { a: { p: 1 } },
	{ a: "/x/y" }, { a: "~/x" }, { " ": "/x" }, { a: "rel" }, { a: [1] }, { "x y": { z: [1, { q: 1 }] } },
	[{ pattern: "a" }], [{ pattern: "a", message: "m" }], [{ pattern: "(", message: "m" }], [{ question: "q", message: "m", threshold: 2 }],
	[{ path: "/a", rules: [{ pattern: "a", message: "m" }] }], [{ rules: [] }], [{ message: "m" }], [{ pattern: "a", message: "m", tools: [] }],
	[{ pattern: "a", message: "m", whenPolicy: "deny" }], [{ pattern: "a", message: "m", flags: 1 }], [{ path: "/a", rules: 1 }], ["s"],
	[{ pattern: "a", message: "m", suggestedTool: "" }], [{ pattern: "a", message: "m", tools: "bash", whenPolicy: "allow" }],
];
const texts = [
	"true", "NO", "On", "maybe", "0", " 12 ", "1e3", "0x10", "abc", "", "  ", '"q"', '"open', "auto", "AUTO", "off", "[1]", '["a"]', "{}", '{"a":2.5}', "[", "null",
	"-3", "0.25", "50", "f4", "cpu", " CPU ", "a, b,,c", "12abc", ".5x", "300", "1", "ladder", "/x",
];
const attempt = (run: () => unknown): unknown => {
	try {
		const value = run();
		return value === undefined ? { none: true } : { value };
	} catch (error) {
		return { error: error instanceof Error ? error.message : String(error) };
	}
};
const seen = new Map<string, number>();
const rows: unknown[] = [];
for (const setting of orderedSettings()) {
	const { definition } = setting;
	const special = definition.validate || definition.normalize || typeof definition.env === "object" || definition.type === "enum" && definition.values.length > 9;
	const count = seen.get(definition.type) ?? 0;
	seen.set(definition.type, count + 1);
	if (!special && count > 1 && !("items" in definition)) continue;
	const written = values.map(value => {
		const result = attempt(() => setting.assertWritable(value)) as { error?: string };
		return result.error ?? "";
	});
	const parsed = texts.map(text => attempt(() => setting.parse(text)));
	const env = setting.envName
		? texts.map(text => {
				Bun.env[setting.envName as string] = text;
				const result = attempt(() => setting.envValue());
				delete Bun.env[setting.envName as string];
				return result;
			})
		: undefined;
	rows.push({ id: setting.id, written, parsed, env });
}
const points = ["", " 80% ", "0%", "101%", "90000", "90k", "1M", "f400k", "F2b", "f", "k", "1.5k", "99999999999999999", "0", "x"].map(text => ({
	text,
	point: attempt(() => parseCompactionPointInput(text)),
}));
const formats = [90000, 1500000, 123456, 2e9, "f90000", "80%", "12.5%"].map(entry => {
	const threshold = parseModelCompactionEntry(entry);
	return { entry, text: threshold ? formatCompactionPointInput(threshold) : null };
});
const thresholds = { "openai/gpt-5": 100, "openai/*": "80%", "openai/gpt*": "f900", "deepseek/*": null };
const matches = [["openai", "gpt-5"], ["openai", "gpt-6"], ["openai", "o9"], ["deepseek", "x"], ["a", "b"]].map(([provider, id]) => ({
	provider,
	id,
	key: matchModelCompactionThreshold(thresholds, { provider: provider as string, id: id as string })?.key ?? null,
}));
await Bun.write(process.argv[2] as string, `${JSON.stringify({ values, texts, points, formats, thresholds, matches })}\n${rows.map(row => JSON.stringify(row)).join("\n")}\n`);
console.log(rows.length, "settings");
