/** A small omb session for {@link FakeOmb}: the live objects and reads that extension contexts use. */
import * as fs from "node:fs";
import * as path from "node:path";
import { FakeOmb, type Json, type StartOptions } from "./fake-omb";

export interface SessionOptions extends StartOptions {
	readonly session?: string;
	readonly extensions?: readonly string[];
	/** Source files written into the project directory first, by relative path. */
	readonly files?: Readonly<Record<string, string>>;
	readonly open?: Record<string, Json>;
	/** Parameters of `session.initialize`; `false` leaves the session uninitialized. */
	readonly initialize?: Record<string, Json> | false;
	/** Overrides of settings, by layer. */
	readonly settings?: Json;
}

export interface TestSession {
	readonly omb: FakeOmb;
	readonly id: string;
	readonly project: string;
	readonly opened: Json;
	/** Entries `sessionManager` reads; push to it and call {@link TestSession.touch}. */
	readonly entries: Json[];
	touch(): void;
	emit(type: string, fields?: Json, extra?: Json): Promise<Json>;
	[Symbol.asyncDispose](): Promise<void>;
}

export function settingsObject(omb: FakeOmb, cwd: string, overrides: Json = {}): Json {
	let generation = 1;
	const layers = { global: {}, project: {}, configOverlay: {}, overrides };
	const state = () => ({ generation, cwd, agentDir: path.join(omb.dir, "home/.omp/agent"), configFiles: [], ...layers, derived: false });
	const written: Json[] = [];
	const object = omb.object("settings", {
		attach: () => ({ state: state(), parent: null, storage: null }),
		write: write => {
			written.push(write);
			generation++;
			return state();
		},
		refresh: () => state(),
	});
	return Object.assign(object, {});
}

export const MODELS = [
	{ id: "alpha", name: "Alpha", provider: "test", api: "openai-completions", kind: "chat", baseUrl: "http://127.0.0.1:9", input: ["text"], cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1000, maxTokens: 100, reasoning: false },
	{ id: "beta", name: "Beta", provider: "test", api: "openai-completions", kind: "chat", baseUrl: "http://127.0.0.1:9", input: ["text"], cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1000, maxTokens: 100, reasoning: false },
];

export async function openSession(options: SessionOptions = {}): Promise<TestSession> {
	const omb = await FakeOmb.start(options);
	const id = options.session ?? "s1";
	const project = path.join(omb.dir, "project");
	for (const [name, text] of Object.entries(options.files ?? {})) {
		const file = path.join(project, name);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, text);
	}
	fs.mkdirSync(project, { recursive: true });
	const entries: Json[] = [];
	let revision = 1;
	const reads: Record<string, Json> = {
		isIdle: true,
		hasPendingMessages: false,
		model: MODELS[0],
		contextUsage: { tokens: 10, contextWindow: 1000, percent: 1 },
		systemPrompt: ["You are a test."],
		skills: [],
		activeTools: ["read", "bash"],
		allTools: [],
		commands: [],
		thinkingLevel: "low",
		serviceTiers: {},
		name: "Test session",
	};
	for (const [name, value] of Object.entries(reads)) omb.handlers[`session.${name}`] ??= () => value;
	const settings = settingsObject(omb, project, options.settings);
	const sessionManager = omb.object("session-manager", {
		sync: known =>
			known === revision
				? null
				: { revision, reset: true, header: { type: "session", version: 3, id, timestamp: "2026-01-01T00:00:00.000Z", cwd: project }, entries, leafId: entries.at(-1)?.id ?? null, cwd: project, sessionId: id, sessionName: "Test session" },
		getSessionFile: () => path.join(omb.dir, "session.jsonl"),
	});
	const modelRegistry = omb.object("model-registry", {
		sync: known => (known === 1 ? null : { revision: 1, models: MODELS, available: [0] }),
		getApiKey: () => "test-key",
		registerProvider: () => undefined,
	});
	await omb.request("init", { cwd: project, settings });
	const opened = await omb.request("session.open", {
		session: id,
		cwd: project,
		agentDir: path.join(omb.dir, "home/.omp/agent"),
		extensions: (options.extensions ?? []).map(file => path.resolve(project, file)),
		settings,
		sessionManager,
		modelRegistry,
		...options.open,
	});
	if (options.initialize !== false) await omb.request("session.initialize", { session: id, mode: "print", ...options.initialize });
	return {
		omb,
		id,
		project,
		opened,
		entries,
		touch: () => void revision++,
		emit: (type, fields = {}, extra = {}) => omb.request("ext.emit", { session: id, event: { type, ...fields }, ...extra }),
		[Symbol.asyncDispose]: () => omb.stop(),
	};
}
