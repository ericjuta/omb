/**
 * Turns what `replay-preload.ts` wrote to `CALLS_OUT` into `fixtures/calls.txt`: the function, the
 * input as JSON and the result. A long result is a hash; `FULL=1` keeps it, to look at a difference.
 *
 *     bun oracle/calls.ts <calls> [<out> [<calls to keep for each test file and function>]]
 *
 * `COVERAGE=<file>` lists how many calls each of upstream's test files made.
 */
import * as path from "node:path";
import { canonical, digest, FIXED_NOW, withoutDerived } from "./common";
import { withoutClaudeCode } from "./identity";

const [source, out = path.join(import.meta.dir, "../fixtures/calls.txt"), keep = "12"] = process.argv.slice(2);
// The recorder runs the tests on that day.
const recordedAt = FIXED_NOW;
const lines = new Set<string>();
const counts = new Map<string, number>();
const made = new Map<string, Map<string, number>>();
const left: string[] = [];
const decoder = new TextDecoder();
let rest = "";
const take = (raw: string) => {
	const { call, test = "?", args, now, rules, env, error, mocked, kept, ...more } = JSON.parse(raw);
	let result = more.result;
	delete more.result;
	const functions = made.get(test) ?? new Map<string, number>();
	made.set(test, functions);
	functions.set(call, (functions.get(call) ?? 0) + 1);
	if (call === "resolveProviderModels" && test === "model-manager-unbuildable-rows") return void left.push(`${test}: other rules`);
	if (mocked) return void left.push(`${test}: another bundle`);
	// Only a list is left of an index, and nothing of the usual one.
	if (call === "resolveModelReference") {
		const models = Object.values(args[1].exact);
		args[1] = models.length > 1000 ? undefined : models;
	}
	if (call === "resolveModelReference" && result) result = { provider: result.provider, id: result.id };
	// What differs in shape only.
	if (call === "getEffectiveTokenCost") result = { input: result.input, output: result.output, cacheRead: result.cacheRead, cacheWrite: result.cacheWrite };
	if (call === "providerEntry" && result) delete result.seed;
	if (call === "toPiNativeModelSpec") result.baseUrl = "";
	if (call === "buildFireworksFastSeed") result = withoutDerived(result);
	if (call === "withoutUnverifiedThinking" && !args[0].$bundled && args[0].baseUrl === undefined) return void left.push(`${test} ${call}: not a whole model`);
	if (/Variant/.test(call) && /review-model-9237|CLAUDE-OPUS-5-LOW/.test(JSON.stringify(args)) && call !== "collapseVariants") return void left.push(`${test} ${call}: aliases of an earlier call`);
	if (call === "mapModelsDevToModels") args[1] = args[1].map((d: any) => d.providerId);
	if (call === "collapseVariants" && args[1]) return void left.push(`${test}: families of its own`);
	// Dates near the recording move with it.
	const shift = Math.abs(now - recordedAt) < 86_400_000 ? FIXED_NOW - now : 0;
	const moved = (at: number | undefined) => (at !== undefined && shift && Math.abs(at - now) < 3_600_000 ? (Math.abs(at - now) < 60_000 ? FIXED_NOW : at + shift) : at);
	if (call === "resolveProviderModels") {
		if (more.cache) more.cache.updatedAt = moved(more.cache.updatedAt);
		// Upstream leaves these out of rows that it moves to another host.
		if (args[0].providerId === "stencil" && result) for (const model of result.models) for (const key of ["compat", "supportsComputerUse"]) delete model[key];
		if (result) result = { ...result, updatedAt: moved(result.updatedAt), kept: kept ? { authoritative: kept.authoritative, updatedAt: moved(kept.updatedAt), ids: kept.ids.join(" ") } : undefined };
	}
	const input = withoutClaudeCode({ args, now: Math.abs(now - recordedAt) < 86_400_000 ? FIXED_NOW : now, ...(Object.keys(rules).length && { rules }), ...(Object.keys(env).length && { env }), ...more });
	if (JSON.stringify(input).length > 60_000) return void left.push(`${test} ${call}: large`);
	const shown = error === undefined ? canonical(result) : `!${JSON.stringify(error)}`;
	const line = [call, JSON.stringify(input), shown.length > 200 && !process.env.FULL ? digest(result) : shown].join("\t");
	const key = `${test} ${call}`;
	const most = ["detectEndpointType", "applyThinkingCapability"].includes(call) ? 5 * Number(keep) : Number(keep);
	if (lines.has(line) || (counts.get(key) ?? 0) >= most) return;
	counts.set(key, (counts.get(key) ?? 0) + 1);
	lines.add(line);
};
for await (const chunk of Bun.file(source!).stream()) {
	const parts = (rest + decoder.decode(chunk, { stream: true })).split("\n");
	rest = parts.pop()!;
	for (const part of parts) if (part) take(part);
}
await Bun.write(out, `${[...lines].sort().join("\n")}\n`);
if (process.env.COVERAGE) await Bun.write(process.env.COVERAGE, `${[...made].sort().map(([test, calls]) => `${test}\t${[...calls].map(([name, n]) => `${name}:${n}`).join(" ")}`).join("\n")}\n`);
console.log(`${lines.size} calls; left out:\n${left.sort().join("\n")}`);
