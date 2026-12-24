/**
 * Records every call that upstream's own tests make to the functions this package ports.
 *
 * <omb>/scripts/offline .. bun record_tests.ts <upstream checkout> <scratch directory> <omb>/packages/ca_contract_data/fixtures
 *
 * It copies the tests to the scratch directory, puts a recorder between them and the functions, and runs them with a
 * stand-in for `bun:test` that checks nothing: upstream's answers are the fixture. A test that needs more than these
 * modules may fail; its calls up to there count.
 */
import "./scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { getPatchInputMode } from "@oh-my-pi/pi-coding-agent/tools/details/edit";

type Args = unknown[];
/** What a line of the fixture gets instead of the arguments and the result, or nothing to leave the call out. */
type Adapt = (args: Args, result: unknown, after: Args) => [Args, unknown] | undefined;
const as: Adapt = (args, result) => [args, result ?? null];
const only = (n: number): Adapt => (args, result) => (args.slice(n).some(x => x !== undefined) ? undefined : [args.slice(0, n), result ?? null]);
const messages: Adapt = (args, result) => (args[1] === undefined && args[2] === undefined ? [[args[0], false], result] : undefined);
const clean: Adapt = (args, result) => [[args[0], (args[1] as { placeholders?: boolean } | undefined)?.placeholders === true], result];
/** Tests give only the members that matter; a fixture has whole messages. */
const ASSISTANT = { role: "assistant", content: [], api: "a", provider: "p", model: "m", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 0 };
const assistant: Adapt = (args, result) => [[{ ...ASSISTANT, ...(args[0] as object) }], result ?? null];
const text: Adapt = (args, result) => (typeof args[0] === "string" ? [args, result] : undefined);
const options: Adapt = (args, result) => [[args[0], args[1] ?? {}], result];
export const WATCHED: Record<string, Record<string, Adapt>> = {
	"tools/streaming-output": { truncateHeadBytes: text, truncateTailBytes: text, truncateLineBytes: text, truncateLine: only(2), truncateHead: options, truncateTail: options, truncateMiddle: options, formatTailTruncationNotice: options, formatHeadTruncationNotice: options },
	"tools/output-meta-format": { formatOutputNotice: (args, result) => (args[0] ? [args, result] : undefined), stripGeneratedOutputNotice: as, isColumnTruncationNotice: as, hasColumnTruncationClause: as },
	"tools/details/edit": { getEditInputPaths: (args, result) => (getPatchInputMode(String(args[0])) || (args[1] && args[1] !== "hashline") ? undefined : [[args[0]], result]), diffStats: as },
	"tools/details/todo": { formatPhaseDisplayName: as, todoTaskTargets: as },
	"utils/text-width": { truncateToWidth: only(2), replaceTabs: only(1) },
	"utils/render-utils": { shortenPath: only(1), shortenEmbeddedPaths: only(1), shortenToolArgumentPaths: only(2) },
	"session/messages": {
		convertToLlm: messages, buildReplanTitleContext: as, buildTitleDriftTurns: as, dedupeEphemeralReply: as, demoteInterruptedThinking: assistant, didSessionMessagesChange: as, isEmptyAssistantStop: assistant, isEmptyErrorTurn: assistant,
		assistantTurnProducedOutput: assistant, operatorTitleText: as, sanitizeAssistantForReparentedHistory: as, sanitizeRehydratedOpenAIResponsesAssistantMessage: as, usageContextTokens: as, titleContextWordCount: as, stripImagesFromMessage: (args, result, after) => [args, [result, after[0]]], replaceLlmImagesWithText: (args, result) => (args[1] === "[image]" ? [[args[0]], result] : undefined),
	},
	"session/transcript/messages": { normalizeCustomMessagePayload: only(1), isSilentAbort: assistant, isUserInterruptAbort: assistant, resolveAbortLabel: (args, result) => [[args[0], args[1] ?? 0], result] },
	"session/transcript/skill-title-input": { skillPromptTitleInput: as, titleTextFromSkillPrompt: (args, result) => [[{ content: "", display: true, timestamp: 0, ...(args[0] as object) }], result ?? null] },
	"tiny/message-preproc": { cleanTinyMessage: clean, preprocessTinyMessage: as, formatTitleUserMessage: as },
	"session/runtime-identity": { formatRuntimeIdentity: (args, result) => [[args[0] ?? null], result], runtimeIdentityHistory: as },
	"session/aiu-billing": { callAiu: (args, result) => [[(args[0] as { usage?: unknown }).usage ?? null], result ?? null] },
	"session/transcript/transcript-render-helpers": { splitAssistantMessageToolTimeline: () => undefined, resolveAssistantErrorPresentation: (args, result) => [[args[0], args[1] ?? 0], result] },
	"task/yield-sections": { lastCompleteResultIndex: as, endsRunOnYield: as, isYieldType: as },
	"task/task-details": { parseFindingDetails: as, oneLineLabel: as, formatTaskId: as },
	"goals/state": { goalContinuationActivity: as },
};

const TESTS = [
	"session-messages", "session/empty-error-turn", "session/interrupted-thinking-demote", "session/skill-title-input", "strip-images-from-message", "session-manager/runtime-identity",
	"streaming-output", "edit-input-paths", "render-utils-home-paths", "truncate-to-width",
	"task/yield-sections",
];

const lines = new Set<string>();
/** The functions of `real` with a recorder around the watched ones. */
export function recorded(module: string, real: Record<string, (...args: Args) => unknown>): Record<string, unknown> {
	const made: Record<string, unknown> = {};
	for (const [fn, adapt] of Object.entries(WATCHED[module]!)) {
		const original = real[fn];
		if (!original) throw new Error(`${module} has no ${fn}`);
		made[fn] = (...args: Args) => {
			let given: Args | undefined;
			try {
				given = JSON.parse(JSON.stringify(args)) as Args;
			} catch {}
			const result = original(...args);
			const line = given && adapt(given, result, args);
			if (line) {
				const text = `${fn}\t${JSON.stringify(line[0])}\t${JSON.stringify(line[1]) ?? "null"}`;
				if (text.length < 12_000) lines.add(text);
			}
			return result;
		};
	}
	return made;
}

if (import.meta.main) {
	const [checkout, scratch, out] = process.argv.slice(2) as [string, string, string];
	const root = path.join(scratch, "recorded-tests");
	fs.rmSync(root, { recursive: true, force: true });
	for (const name of ["coding-agent", "ai"]) fs.cpSync(path.join(checkout, "packages", name, "test"), path.join(root, name, "test"), { recursive: true });
	for (const module of Object.keys(WATCHED)) {
		const names = Object.keys(WATCHED[module]!);
		const file = path.join(root, "watched", `${module}.ts`);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		const source = `@oh-my-pi/pi-coding-agent/${module}`;
		fs.writeFileSync(file, `import * as real from "${source}";\nimport { recorded } from "${import.meta.path}";\nexport * from "${source}";\nconst made = recorded("${module}", real as never) as never as typeof real;\n${names.map(n => `export const ${n} = made.${n};`).join("\n")}\n`);
	}
	const shim = path.join(import.meta.dir, "no_checks.ts");
	for (const file of fs.readdirSync(root, { recursive: true }) as string[]) {
		const full = path.join(root, file);
		if (!file.endsWith(".ts") || file.startsWith("watched") || !fs.statSync(full).isFile()) continue;
		const text = fs.readFileSync(full, "utf8")
			.replaceAll('"bun:test"', JSON.stringify(shim))
			.replace(/"(?:\.\.\/)+src\/([^"]+)"/g, (whole, module: string) => (file.startsWith("ai/") ? JSON.stringify(`@oh-my-pi/pi-ai/${module}`) : whole))
			.replace(/"(?:(?:\.\.\/)+src|@oh-my-pi\/pi-coding-agent)\/([^"]+)"/g, (_, module: string) => JSON.stringify(WATCHED[module] ? path.join(root, "watched", `${module}.ts`) : `@oh-my-pi/pi-coding-agent/${module}`));
		fs.writeFileSync(full, text);
	}
	const { run } = await import("./no_checks");
	for (const test of TESTS) {
		const before = lines.size;
		let note = "";
		try {
			await import(path.join(root, "coding-agent/test", `${test}.test.ts`));
			note = await run();
		} catch (error) {
			note = `not loaded: ${(error as Error).message.split("\n")[0]}`;
		}
		console.log(`${test}: ${lines.size - before} calls; ${note}`);
	}
	fs.writeFileSync(path.join(out, "upstream_tests.txt"), `${[...lines].join("\n").replaceAll(process.env.HOME!, "/home/user")}\n`);
	process.exit(0);
}
