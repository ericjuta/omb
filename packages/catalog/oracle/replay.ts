/**
 * Turns the recordings of `replay-preload.ts` into `fixtures/replay.txt`: the call, the provider,
 * the input as JSON, and the models that came out or `!` and the error.
 */
import * as path from "node:path";
import { canonical, FIXED_NOW, withoutDerived } from "./common";
import { withoutClaudeCode } from "./identity";

// The recorder runs the tests on that day.
const recordedAt = FIXED_NOW;
const lines = new Set<string>();
const left: string[] = [];
for (const line of (await Bun.file(process.argv[2]!).text()).split("\n")) {
	if (!line) continue;
	const { call, provider = "", result, error, mocked, test: _test, ...input } = JSON.parse(line);
	// These ran with another bundle, which this package has no place for.
	if (mocked) { left.push(`${call} ${provider}: another bundle`); continue; }
	// Upstream lists the agent's models a second time after it chose the namespace by them.
	if (call === "fetchGitLabDuoWorkflowModels") {
		const last = input.exchanges.at(-1);
		const first = input.exchanges.find((x: any) => x !== last && x.body === last.body);
		if (first && first.text !== last.text) { left.push(`${call}: the second list differs`); continue; }
		if (first) input.exchanges.pop();
	}
	// The first list decides; upstream asks for all at the same time.
	if (provider === "openrouter" && result === null) input.exchanges.length = Math.min(1, input.exchanges.length);
	if (provider === "stencil" && !(result as unknown[] | null)?.length) input.exchanges.length = Math.min(1, input.exchanges.length);
	const given = Array.isArray(input.config) ? input.config[0] : input.config;
	if (given?.signal) for (const exchange of input.exchanges) if (exchange.error === "AbortError") exchange.error = "Cancelled";
	// This resolver gives every model the same API, which here needs none; upstream still asks on for it.
	if (given?.resolveApi && given.api === "anthropic-messages") input.exchanges.pop();
	// Upstream remembers what Ollama said of a model.
	const asked = input.exchanges.filter((x: any) => x.url.endsWith("/api/show")).length;
	if (provider === "ollama" && !asked && Array.isArray(result) && result.some((m: any) => m.contextWindow !== 128000)) { left.push(`${call} ${provider}: remembers an earlier call`); continue; }
	for (const exchange of input.exchanges) {
		// Bun's test server adds these; nothing reads them.
		if (exchange.answer) for (const name of ["content-length", "date"]) delete exchange.answer[name];
	}
	// What differs from run to run says nothing.
	if (Math.abs(input.now - recordedAt) < 86_400_000) input.now = FIXED_NOW;
	const cwd: string | undefined = (Array.isArray(input.config) ? input.config[0] : input.config)?.cwd;
	let text = JSON.stringify(withoutClaudeCode(input));
	if (cwd) text = text.replaceAll(cwd.replace(/(catalog-test-\w+).*$/, "$1"), "/work");
	text = text.replace(/(localhost|127\.0\.0\.1):(?!(?:11434|1234|8000|8080|30000)\b)\d{4,5}/g, "$1:4000").replace(/("(?:x-request-id|amz-sdk-invocation-id|x-opencode-session)":")([^"]*)/g, (_, name, id) => name + id.replace(/[0-9a-f]/g, "0"));
	const shown = error === undefined ? canonical(withoutDerived(result)).replace(/(localhost|127\.0\.0\.1):(?!(?:11434|1234|8000|8080|30000)\b)\d{4,5}/g, "$1:4000") : `!${JSON.stringify(error)}`;
	lines.add([call, provider, text, shown].join("\t"));
}
await Bun.write(process.argv[3] ?? path.join(import.meta.dir, "../fixtures/replay.txt"), `${[...lines].sort().join("\n")}\n`);
console.log(`${lines.size} calls; left out:\n${left.sort().join("\n")}`);
