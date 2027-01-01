/** One omb session as extensions see it: upstream's runner over actions that omb performs. */
import * as fs from "node:fs";
import * as path from "node:path";
import type { AgentTool, AgentToolContext } from "@oh-my-pi/pi-agent-core";
import { KeybindingsManager } from "@oh-my-pi/pi-coding-agent/config/keybindings/keybindings";
import type { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import type { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { loadCustomCommands } from "@oh-my-pi/pi-coding-agent/extensibility/custom-commands/loader";
import type { LoadedCustomCommand } from "@oh-my-pi/pi-coding-agent/extensibility/custom-commands/types";
import { loadCustomTools, type ToolPathWithSource } from "@oh-my-pi/pi-coding-agent/extensibility/custom-tools/loader";
import {
	bindPreparedExtensions,
	importExtensionModule,
	loadExtensionFromFactory,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions/loader";
import { ExtensionRunner } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/runner";
import type {
	Extension,
	ExtensionActions,
	ExtensionAgentIdentity,
	ExtensionCommandContextActions,
	ExtensionContextActions,
	ExtensionFactory,
	ExtensionMode,
	LoadExtensionsResult,
	PreparedExtension,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions/types";
import { createCustomToolsExtension, createFileCustomToolsExtension, isCustomTool } from "@oh-my-pi/pi-coding-agent/sdk";
import type { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { EventBus } from "@oh-my-pi/pi-coding-agent/utils/event-bus";
import { call, callSync, notify, type Params } from "../host";
import { takeInline } from "../replace/create-agent-session";
import { describeExtension, watchExtension } from "./describe";
import { extensionFiles } from "./files";
import { allowFiles, chooseFile, watchLoading } from "./guard";
import { messageOf } from "./exposed";
import { jobManager } from "./jobs";
import { type ProviderRegistration, toWireRegistration } from "./provider";
import { createSessionUi, isSilent, type SessionUi, type UiFeatures } from "./ui";

/** The root of the project, by its real path. */
export interface ProjectPlace {
	readonly root: string;
}

/** Parameters of `session.open`. */
export interface OpenSession {
	readonly session: string;
	readonly cwd: string;
	readonly agentDir: string;
	/** Extension and hook modules, in load order. */
	readonly extensions: readonly string[];
	/** For extensions that run only with this content: the digest of `ext.files`, by path. */
	readonly digests?: Readonly<Record<string, string>>;
	/** Where the project is: its folder is no extension's own. */
	readonly project?: ProjectPlace;
	readonly customTools?: readonly ToolPathWithSource[];
	readonly customCommands?: ReadonlyArray<{ path: string; source: "user" | "project" }>;
	/** Built-in tools by name with the guidance a same-named replacement inherits. */
	readonly nativeTools?: Readonly<Record<string, string>>;
	readonly settings: Settings;
	readonly sessionManager: SessionManager;
	readonly modelRegistry: ModelRegistry;
	readonly agent?: ExtensionAgentIdentity;
	readonly flags?: Readonly<Record<string, boolean | string>>;
	/** Services this session has; an absent one leaves its member off `ctx`. */
	readonly features?: { readonly memory?: boolean; readonly jobs?: boolean; readonly agents?: boolean };
	/** Set by omb when `sessions.create` named inline parts. */
	readonly inline?: number;
}

/** Parameters of `session.initialize`. */
export interface InitializeSession {
	readonly session: string;
	readonly mode: ExtensionMode;
	/** Absent: no interface, `ctx.hasUI` is false. */
	readonly ui?: UiFeatures;
	readonly keybindings?: Record<string, never>;
	/** Which optional members `ctx` has. */
	readonly features?: {
		readonly commands?: boolean;
		readonly sessionModes?: boolean;
		readonly ephemeralTurns?: boolean;
		readonly live?: boolean;
	};
}

const sessions = new Map<string, HostSession>();
/** Modules are evaluated once per process and bound to every session, as upstream shares them with subagents. */
const imported = new Map<string, Promise<PreparedExtension>>();

export function sessionById(id: string): HostSession {
	const session = sessions.get(id);
	if (!session) throw new Error(`No session ${id} is open in the extension host`);
	return session;
}

export function allSessions(): Iterable<HostSession> {
	return sessions.values();
}

/** Forgets evaluated modules, so that the next `session.open` reads edited files. */
export function forgetModules(): void {
	imported.clear();
}

/** Runs nothing of an extension that is not what the user agreed to. */
async function importApproved(path: string, cwd: string, digest: string | undefined, project: ProjectPlace | undefined): Promise<PreparedExtension> {
	if (digest !== undefined) {
		const now = await extensionFiles(path, cwd, project?.root);
		if (now.digest !== digest) return { path, factory: null, resolvedPath: path, error: `Failed to load extension: ${now.error ?? "its files have changed since they were allowed"}` };
		allowFiles(now.hashes);
	}
	return importExtensionModule(path, cwd);
}

/** Before the first import: what these ask for from then on is the user's too. */
function chooseOwn(paths: readonly string[], digests: Readonly<Record<string, string>>, cwd: string): void {
	watchLoading();
	for (const file of paths) {
		const at = path.resolve(cwd, file);
		if (digests[file] === undefined && fs.existsSync(at)) chooseFile(fs.realpathSync(at));
	}
}

function importOnce(path: string, cwd: string, digest: string | undefined, project: ProjectPlace | undefined): Promise<PreparedExtension> {
	const key = `${cwd}\0${path}\0${digest ?? ""}`;
	let load = imported.get(key);
	if (!load) {
		load = importApproved(path, cwd, digest, project);
		imported.set(key, load);
		void load.then(prepared => {
			// A module that failed is tried again.
			if (prepared.error !== null) imported.delete(key);
		});
	}
	return load;
}

export class HostSession {
	readonly id: string;
	readonly runner: ExtensionRunner;
	readonly loaded: LoadExtensionsResult;
	readonly events: EventBus;
	readonly commands: readonly LoadedCustomCommand[];
	readonly modelRegistry: ModelRegistry;
	readonly settings: Settings;
	ui: SessionUi | undefined;
	readonly #changed = new Set<Extension>();
	#parameters = new Map<string, object>();
	readonly #project: ProjectPlace | undefined;
	#open = true;

	private constructor(params: OpenSession, loaded: LoadExtensionsResult, events: EventBus, commands: readonly LoadedCustomCommand[]) {
		const { session, features = {} } = params;
		this.id = session;
		this.loaded = loaded;
		this.events = events;
		this.commands = commands;
		this.modelRegistry = params.modelRegistry;
		this.settings = params.settings;
		this.#project = params.project;
		for (const [name, value] of Object.entries(params.flags ?? {})) loaded.runtime.flagValues.set(name, value);
		this.runner = new ExtensionRunner(
			loaded.extensions,
			loaded.runtime,
			params.cwd,
			params.sessionManager,
			params.modelRegistry,
			features.memory
				? () => ({
						status: () => call("memory.status", { session }),
						search: (query, options) => call("memory.search", { session, query, options }),
						save: input => call("memory.save", { session, input }),
					})
				: undefined,
			params.settings,
			undefined,
			{
				getSnapshot: () => callSync("jobs.snapshot", { session }) ?? null,
				cancel: id => callSync("jobs.cancel", { session, id }) === true,
				manager: features.jobs ? (jobManager(session) as never) : undefined,
				// Only its presence matters: src/replace/agent-run.ts starts agents in omb.
				agents: features.agents ? ({} as never) : undefined,
			},
			params.agent,
			() => ({
				submit: request => call("annotations.submit", { session, request }),
				open: request => call("annotations.open", { session, request }),
			}),
		);
		// A guard that asks nobody without an interface has to see that an agent has none.
		const hasUI = this.runner.hasUI.bind(this.runner);
		this.runner.hasUI = () => hasUI() && !isSilent();
		// Approvals are gated in omb, which therefore also knows the open ones.
		Object.defineProperty(this.runner, "approvalBroker", {
			value: {
				resolve: (approvalId: string, answer: unknown) => callSync("approvals.resolve", { session, approvalId, answer }) === true,
				list: () => callSync("approvals.pending", { session }),
			},
		});
		this.runner.setNativeToolResolver(name => {
			const guidance = params.nativeTools?.[name];
			return guidance === undefined ? undefined : { tool: this.#nativeTool(name, guidance), makeContext: () => ({}) as AgentToolContext };
		});
		this.runner.setApprovalModeReader(() => callSync("session.approvalMode", { session }) as never);
		this.runner.onError(error => notify("ext.error", { session, ...error }));
		for (const extension of loaded.extensions) this.#watch(extension);
	}

	static async open(params: OpenSession): Promise<HostSession> {
		if (sessions.has(params.session)) throw new Error(`Session ${params.session} is already open`);
		const { cwd } = params;
		const events = new EventBus();
		chooseOwn(params.extensions, params.digests ?? {}, cwd);
		const loaded = await bindPreparedExtensions(
			await Promise.all(params.extensions.map(path => importOnce(path, cwd, params.digests?.[path], params.project))),
			cwd,
			events,
		);
		const errors = loaded.errors as Array<{ path: string; error: string }>;
		const inline = params.inline === undefined ? undefined : takeInline(params.inline);
		const factories: Array<[name: string, factory: ExtensionFactory]> = [];
		if (params.customTools?.length) {
			const tools = await loadCustomTools([...params.customTools], cwd, Object.keys(params.nativeTools ?? {}), (() => {}) as never);
			errors.push(...tools.errors.map(({ path, error }) => ({ path, error })));
			const factory = createFileCustomToolsExtension(tools.tools);
			if (factory) factories.push([`<custom-tools:${cwd}>`, factory]);
		}
		for (const [index, factory] of (inline?.factories ?? []).entries()) factories.push([`<inline-${index}>`, factory as ExtensionFactory]);
		if (inline?.customTools.length) factories.push(["<inline-tools>", inlineToolsFactory(inline.customTools)]);
		for (const [name, factory] of factories) {
			try {
				loaded.extensions.push(await loadExtensionFromFactory(factory, cwd, events, loaded.runtime, name));
			} catch (error) {
				errors.push({ path: name, error: `Failed to load extension: ${messageOf(error)}` });
			}
		}
		const custom = await loadCustomCommands({ cwd, agentDir: params.agentDir, paths: params.customCommands ?? [] } as never);
		errors.push(...custom.errors);
		const session = new HostSession(params, loaded, events, custom.commands);
		sessions.set(session.id, session);
		return session;
	}

	/** What omb needs to offer everything the extensions registered. */
	describe(): object {
		return {
			extensions: this.runner.getLoadedExtensions().map(extension => describeExtension(extension, this.runner)),
			errors: this.loaded.errors,
			customCommands: this.commands.map(({ command, resolvedPath, source }) => ({
				name: command.name,
				description: command.description,
				completions: typeof command.getArgumentCompletions === "function",
				path: resolvedPath,
				source,
			})),
		};
	}

	/** Providers registered since the last call, before `initialize` sends them directly. */
	takeProviders(): object[] {
		const pending = this.loaded.runtime.pendingProviderRegistrations.splice(0) as ProviderRegistration[];
		return pending.map(registration => toWireRegistration(registration, this.modelRegistry));
	}

	initialize({ mode, ui, keybindings, features = {} }: InitializeSession): void {
		const keymap = KeybindingsManager.inMemory(keybindings);
		this.ui?.close();
		this.ui = ui
			? createSessionUi(this.id, ui, keymap, (event, error, owner) =>
					this.runner.emitError({
						extensionPath: owner ?? "<ui>",
						event,
						error: messageOf(error),
						stack: error instanceof Error ? error.stack : undefined,
					}),
				)
			: undefined;
		this.runner.initialize(
			this.#actions(),
			{ ...this.#contextActions(features), keybindings: keybindings ? keymap : undefined },
			features.commands ? this.#commandActions() : undefined,
			this.ui?.context,
			mode,
		);
	}

	async add(paths: readonly string[], digests: Readonly<Record<string, string>> = {}): Promise<object> {
		const cwd = this.runner.cwd;
		chooseOwn(paths, digests, cwd);
		const prepared = await Promise.all(paths.map(path => importOnce(path, cwd, digests[path], this.#project)));
		const added = await bindPreparedExtensions(prepared, cwd, this.events, this.loaded.runtime);
		for (const extension of added.extensions) this.#watch(extension);
		await this.runner.addExtensions(added.extensions);
		return { ...this.describe(), errors: added.errors };
	}

	async close(): Promise<void> {
		if (!this.#open) return;
		this.#open = false;
		sessions.delete(this.id);
		this.runner.disposeFileFallbacks();
		this.runner.clearManagedTimers();
		this.ui?.close();
		this.events.clear();
		await this.runner.closeExtensionAgents();
	}

	#watch(extension: Extension): void {
		watchExtension(extension, () => {
			if (!this.#open) return;
			this.#changed.add(extension);
			queueMicrotask(() => this.#tellChanges());
		});
	}

	/** Before an extension asks about its tools, omb must know those that it has just registered. */
	#tellChanges(): void {
		const changed = [...this.#changed];
		this.#changed.clear();
		if (this.#open) for (const extension of changed) notify("ext.changed", { session: this.id, extension: describeExtension(extension, this.runner) });
	}

	/** omb sends the list anew each time. As in omp, the infos are new and `parameters` is the same object while a tool's have not changed: extensions compare by that. */
	#sameParameters(tools: readonly { name: string; parameters: object }[]): object[] {
		const now = new Map<string, object>();
		const infos = tools.map(tool => {
			const key = JSON.stringify([tool.name, tool.parameters]);
			const parameters = this.#parameters.get(key) ?? tool.parameters;
			now.set(key, parameters);
			return { ...tool, parameters };
		});
		this.#parameters = now;
		return infos;
	}

	#nativeTool(name: string, delegationGuidance: string): AgentTool {
		return {
			name,
			delegationGuidance,
			execute: (toolCallId: string, params: unknown, signal?: AbortSignal, onUpdate?: unknown, context?: AgentToolContext) =>
				call("tools.native", {
					session: this.id,
					tool: name,
					toolCallId,
					params,
					signal,
					onUpdate,
					toolCall: context?.toolCall,
				}),
		} as never;
	}

	/** Calls and reads of this session in omb. */
	#omb() {
		const session = this.id;
		return {
			read: (name: string, params?: Params): any => callSync(`session.${name}`, { session, ...params }),
			tell: (name: string, params?: Params): void => notify(`session.${name}`, { session, ...params }),
			ask: (name: string, params?: Params): Promise<any> => call(`session.${name}`, { session, ...params }),
		};
	}

	#actions(): ExtensionActions {
		const { read, tell, ask } = this.#omb();
		return {
			sendMessage: (message, options) => tell("sendMessage", { message, options }),
			// The loader adds the file of the extension (`build/rules.ts`).
			sendUserMessage: (content, options, ...[extension]: unknown[]) => ask("sendUserMessage", { content, options, extension }),
			appendEntry: (customType, data) => tell("appendEntry", { customType, data }),
			setLabel: (targetId, label) => tell("setLabel", { targetId, label }),
			getActiveTools: () => (this.#tellChanges(), read("activeTools")),
			getAllTools: () => (this.#tellChanges(), this.#sameParameters(read("allTools") as { name: string; parameters: object }[])),
			setActiveTools: names => (this.#tellChanges(), ask("setActiveTools", { names })),
			getCommands: () => read("commands"),
			setModel: model => ask("setModel", { model }),
			getThinkingLevel: () => read("thinkingLevel") ?? undefined,
			setThinkingLevel: (level, persist) => tell("setThinkingLevel", { level, persist }),
			getServiceTiers: () => read("serviceTiers"),
			setServiceTier: (family, tier) => tell("setServiceTier", { family, tier }),
			getSessionName: () => read("name") ?? undefined,
			setSessionName: name => ask("setName", { name }),
		};
	}

	#compact = (options?: unknown): Promise<void> => {
		if (typeof options !== "object" || options === null) return this.#omb().ask("compact", { instructions: options });
		const { onComplete, onError, ...rest } = options as { onComplete?(result: never): void; onError?(error: Error): void };
		// omb answers with the compaction result, so the callbacks run here.
		return this.#omb()
			.ask("compact", { options: rest })
			.then(
				result => onComplete?.(result as never),
				error => {
					if (!onError) throw error;
					onError(error);
				},
			);
	};

	#contextActions(features: NonNullable<InitializeSession["features"]>): ExtensionContextActions {
		const { read, tell, ask } = this.#omb();
		return {
			getModel: () => read("model") ?? undefined,
			isIdle: () => read("isIdle"),
			abort: () => tell("abort"),
			hasPendingMessages: () => read("hasPendingMessages"),
			shutdown: () => tell("shutdown"),
			resolvePlanReview: (reviewId, choice, input) => read("resolvePlanReview", { reviewId, choice, input }) === true,
			getPendingPlanReview: () => read("pendingPlanReview") ?? undefined,
			openPlanReview: () => ask("openPlanReview"),
			sessionModes: features.sessionModes
				? { getState: () => read("modeState"), set: request => ask("setMode", { request }) }
				: undefined,
			getContextUsage: () => read("contextUsage") ?? undefined,
			compact: this.#compact,
			getSystemPrompt: () => read("systemPrompt"),
			getSkills: () => read("skills"),
			setSkillHidden: (name, hidden) => ask("setSkillHidden", { name, hidden }),
			getContextBreakdown: async () => (await ask("contextBreakdown")) ?? undefined,
			runEphemeralTurn: features.ephemeralTurns
				? ({ signal, ...options }) => ask("ephemeralTurn", { options, signal })
				: undefined,
			startLive: features.live
				? async options => {
						const { stop, ...live } = await ask("startLive", { options });
						return { ...live, stop: () => stop() };
					}
				: undefined,
		};
	}

	#commandActions(): ExtensionCommandContextActions {
		const { read, ask } = this.#omb();
		return {
			getContextUsage: () => read("contextUsage") ?? undefined,
			waitForIdle: () => ask("waitForIdle"),
			newSession: ({ parentSession, setup } = {}) =>
				// omb passes `setup` the new session's manager, valid until it returns.
				ask("newSession", { parentSession, setup: setup && ((manager: SessionManager) => setup(manager)) }),
			branch: entryId => ask("branch", { entryId }),
			navigateTree: (targetId, options) => ask("navigateTree", { targetId, options }),
			compact: this.#compact,
			switchSession: path => ask("switch", { path }),
			reload: () => ask("reload"),
		};
	}
}

function inlineToolsFactory(tools: readonly unknown[]): ExtensionFactory {
	return api => {
		for (const tool of tools) if (!isCustomTool(tool as never)) api.registerTool(tool as never);
		return createCustomToolsExtension(tools.filter(tool => isCustomTool(tool as never)) as never)(api);
	};
}
