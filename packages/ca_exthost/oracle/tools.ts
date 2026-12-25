/**
 * Loads small extensions with omp's own loader and calls their tools as its agent loop does, up to the tool's result.
 * `oracle_tests.blood` does the same through the packed host. `$S/upstream` is a copy of the oh-my-pi checkout with its packages
 * and the native addon (`host/test/upstream/run.ts` says from where).
 *
 * scripts/offline ORACLE_SCRATCH=$S HOME=$S/h XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/x \
 *   bun --no-install tools.ts > ../fixtures/tools.json
 */
import "../../ca_discovery/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { CASES } from "./cases";

const SCRATCH = process.env.ORACLE_SCRATCH!;
const PACKAGES = `${SCRATCH}/upstream/packages`;
const SRC = `${PACKAGES}/coding-agent/src`;
// The modules come from a path that is known only at run time.
const { loadExtensions } = await import(`${SRC}/extensibility/extensions/loader.ts`);
const { ExtensionRunner } = await import(`${SRC}/extensibility/extensions/runner.ts`);
const { RegisteredToolAdapter } = await import(`${SRC}/extensibility/extensions/wrapper.ts`);
const { SessionManager } = await import(`${SRC}/session/session-manager.ts`);
const { Settings } = await import(`${SRC}/config/settings.ts`);
const { resolveToolTier } = await import(`${SRC}/tools/approval.ts`);
const { validateToolArguments } = await import(`${PACKAGES}/ai/src/utils/validation.ts`);
const { toolWireSchema } = await import(`${PACKAGES}/ai/src/utils/schema/wire.ts`);

const out: unknown[] = [];
for (const [name, { files, calls }] of Object.entries(CASES)) {
	const work = path.join(SCRATCH, "project", name);
	fs.rmSync(work, { recursive: true, force: true });
	fs.mkdirSync(work, { recursive: true });
	for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(work, file), text);
	const plain = (value: unknown): any => {
		const text = JSON.stringify(value);
		return text === undefined ? null : JSON.parse(text.replaceAll(work, "@WORK@").replaceAll(/\?mtime=\d+/g, "?mtime=@"));
	};
	const loaded = await loadExtensions(Object.keys(files).filter(file => !file.startsWith("_")).map(file => path.join(work, file)), work);
	const sessions = SessionManager.inMemory(work);
	const runner = new ExtensionRunner(loaded.extensions, loaded.runtime, work, sessions, {} as never, undefined, Settings.isolated({}));
	const names = [...new Set(runner.getAllRegisteredTools().map((tool: any) => tool.definition.name))] as string[];
	const tools = names.sort().map(tool => {
		const registered = runner.getRegisteredTool(tool);
		const adapter = new RegisteredToolAdapter(registered, runner);
		return plain({
			name: tool,
			file: registered.extensionPath,
			label: registered.definition.label,
			description: adapter.description,
			parameters: toolWireSchema(registered.definition),
		});
	});
	const answers: unknown[] = [];
	for (const [tool, args] of calls) {
		const registered = runner.getRegisteredTool(tool);
		const adapter = new RegisteredToolAdapter(registered, runner);
		const updates: unknown[] = [];
		const context: string[] = [];
		const answer: Record<string, unknown> = { tool, args };
		try {
			const checked = validateToolArguments(registered.definition, { type: "toolCall", id: "call", name: tool, arguments: structuredClone(args) } as never);
			answer.tier = resolveToolTier(adapter, checked);
			const result: any = await adapter.execute("call", checked, new AbortController().signal, partial => updates.push(plain(partial.content)), {
				addAdditionalContext: (text: string) => context.push(text),
			} as never);
			Object.assign(answer, { content: plain(result?.content), details: plain(result?.details), isError: Boolean(result?.isError) });
		} catch (error) {
			answer.error = plain(error instanceof Error ? error.message : String(error));
		}
		answers.push({ ...answer, updates, context });
	}
	out.push({ name, files, tools, errors: plain(loaded.errors), answers });
}
console.log(JSON.stringify(out, null, "\t"));
process.exit(0);
