/**
 * Records every context that upstream's own tests build.
 *
 * <omb>/scripts/offline .. bun record_tests.ts <upstream checkout> <scratch directory> <omb>/packages/ca_sessions/fixtures
 *
 * It copies the tests to the scratch directory, puts a recorder before `buildSessionContext`, and runs them without
 * their checks: upstream's answers are the fixture.
 */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import type { BuildSessionContextOptions, SessionContext } from "@oh-my-pi/pi-coding-agent/session/session-context";
import { recordedContext } from "./contexts";

const TESTS = [
	"session-manager/build-context", "session/session-context", "session-context-archive-overflow", "session/transcript-replay-prefix", "session/off-branch-leaf-replay", "session-bare-custom-message",
	"custom-message-exclude-from-context", "session-manager/compaction-count", "session-manager/tree-traversal", "session-manager/labels", "compaction", "session/shake-delta", "session-manager/save-entry",
];
const MODULE = "session/session-context";
const lines = new Set<string>();
/** `name` differs per test, so that a report can say which one it was. */
let current = "";
export function record(entries: unknown[], leaf: unknown, options: BuildSessionContextOptions | undefined, result: SessionContext): void {
	const { model, resolveFrameData, maxFrameDataBytes, retainedMessageTokenBudget, inFlightToolCallIds, diagnosticTranscript, ...rest } = options ?? {};
	if (model || diagnosticTranscript) return;
	const given = { ...rest, inFlight: [...(inFlightToolCallIds ?? [])], leaf, hasLeaf: leaf !== undefined };
	const text = `context\t${JSON.stringify([entries, given, current])}\t${JSON.stringify(recordedContext(result))}`;
	if (text.length < 60_000) lines.add(text);
}

if (import.meta.main) {
	const [checkout, scratch, out] = process.argv.slice(2) as [string, string, string];
	const root = path.join(scratch, "recorded-tests");
	fs.rmSync(root, { recursive: true, force: true });
	for (const name of ["coding-agent", "ai"]) fs.cpSync(path.join(checkout, "packages", name, "test"), path.join(root, name, "test"), { recursive: true });
	const source = `@oh-my-pi/pi-coding-agent/${MODULE}`;
	const watched = path.join(root, "watched.ts");
	fs.writeFileSync(watched, `import * as real from "${source}";
import { record } from "${import.meta.path}";
export * from "${source}";
export const buildSessionContext: typeof real.buildSessionContext = (entries, leaf, byId, options) => {
	const before = JSON.parse(JSON.stringify(entries));
	const result = real.buildSessionContext(entries, leaf, byId, options);
	record(before, leaf, options, result);
	return result;
};
`);
	const shim = path.resolve(import.meta.dir, "../../ca_contract_data/oracle/no_checks.ts");
	for (const file of fs.readdirSync(root, { recursive: true }) as string[]) {
		const full = path.join(root, file);
		if (!file.endsWith(".ts") || file === "watched.ts" || !fs.statSync(full).isFile()) continue;
		const text = fs.readFileSync(full, "utf8")
			.replaceAll('"bun:test"', JSON.stringify(shim))
			.replace(/"(?:\.\.\/)+src\/([^"]+)"/g, (whole, module: string) => (file.startsWith("ai/") ? JSON.stringify(`@oh-my-pi/pi-ai/${module}`) : whole))
			.replace(/"(?:(?:\.\.\/)+src|@oh-my-pi\/pi-coding-agent)\/([^"]+)"/g, (_, module: string) => JSON.stringify(module === MODULE ? watched : `@oh-my-pi/pi-coding-agent/${module}`));
		fs.writeFileSync(full, text);
	}
	const { run } = await import("../../ca_contract_data/oracle/no_checks");
	for (const test of TESTS) {
		const before = lines.size;
		current = test;
		let note = "";
		try {
			await import(path.join(root, "coding-agent/test", `${test}.test.ts`));
			note = await run();
		} catch (error) {
			note = `not loaded: ${(error as Error).message.split("\n")[0]}`;
		}
		console.log(`${test}: ${lines.size - before} contexts; ${note}`);
	}
	fs.writeFileSync(path.join(out, "upstream_tests.txt"), `${[...lines].join("\n").replaceAll(process.env.HOME!, "/home/user")}\n`);
	process.exit(0);
}
