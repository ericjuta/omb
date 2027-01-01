/**
 * Tells small extensions about events with omp's own loader and runner, and records what they saw and answered. `events_tests.blood`
 * does the same through the packed host. Run it as `tools.ts`: `bun --no-install events.ts > ../fixtures/events.json`.
 */
import "../../ca_discovery/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { EVENT_CASES } from "./event_cases";

const SCRATCH = process.env.ORACLE_SCRATCH!;
const SRC = `${SCRATCH}/upstream/packages/coding-agent/src`;
const { loadExtensions } = await import(`${SRC}/extensibility/extensions/loader.ts`);
const { emitSessionShutdownEvent, ExtensionRunner } = await import(`${SRC}/extensibility/extensions/runner.ts`);
const { SessionManager } = await import(`${SRC}/session/session-manager.ts`);
const { Settings } = await import(`${SRC}/config/settings.ts`);

const out: unknown[] = [];
for (const [name, { files, events }] of Object.entries(EVENT_CASES)) {
	const work = path.join(SCRATCH, "project", `events-${name}`);
	fs.rmSync(work, { recursive: true, force: true });
	fs.mkdirSync(work, { recursive: true });
	for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(work, file), text);
	process.chdir(work);
	const plain = (value: unknown): any => {
		const text = JSON.stringify(value);
		return text === undefined ? null : JSON.parse(text.replaceAll(work, "@WORK@"));
	};
	const loaded = await loadExtensions(Object.keys(files).map(file => path.join(work, file)), work);
	if (loaded.errors.length > 0) throw new Error(JSON.stringify(loaded.errors));
	const runner = new ExtensionRunner(loaded.extensions, loaded.runtime, work, SessionManager.inMemory(work), {} as never, undefined, Settings.isolated({}));
	let told: unknown[] = [];
	let errors: unknown[] = [];
	runner.onError((error: any) => errors.push(plain({ path: error.extensionPath, event: error.event, error: error.error })));
	const ui = {
		notify: (message: string, type?: string) => told.push({ notify: message, type: type ?? null }),
		setStatus: (key: string, text?: string) => told.push({ status: key, text: text ?? null }),
	};
	runner.initialize({} as never, {} as never, undefined, ui as never, "tui");
	const answers: unknown[] = [];
	for (const event of events) {
		told = [];
		errors = [];
		const { type, ...fields } = structuredClone(event) as any;
		const { signal } = new AbortController();
		// As omp's session calls it.
		const result =
			type === "session_stop" ? await runner.emitSessionStop({ ...fields, signal }) : type === "tool_call_final" ? await runner.emitFinalToolCall({ type, ...fields }, signal) : type === "session_shutdown" ? void (await (fields.reason ? runner.emit({ type, ...fields }) : emitSessionShutdownEvent(runner))) : await runner.emit({ type, ...fields });
		answers.push(plain({ type, wanted: runner.hasHandlers(type), result: result ?? null, told, errors }));
	}
	out.push({ name, files, events, answers });
}
console.log(JSON.stringify(out, null, "\t"));
process.exit(0);
