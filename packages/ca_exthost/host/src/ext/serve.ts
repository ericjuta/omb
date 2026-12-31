/** The methods omb calls. PROTOCOL.md section 6 describes each. */
import type { AgentToolContext } from "@oh-my-pi/pi-agent-core";
import { validateToolArguments } from "@oh-my-pi/pi-ai/utils/validation";
import { RegisteredToolAdapter } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/wrapper";
import type { RegisteredTool } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/types";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { consultDeleteFallbacks, consultWriteFallbacks } from "@oh-my-pi/pi-coding-agent/tools/file-write-fallback";
import { currentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { extensionTheme } from "@oh-my-pi/pi-coding-agent/ui/extensions/render-output";
import { logger, setProjectDir } from "@oh-my-pi/pi-utils";
import { callSync, connected, lastWords, notify, serve } from "../host";
import { type Component, componentById, mountStatic } from "./component";
import { emit, emitContext } from "./emit";
import { extensionFiles } from "./files";
import { keepToBundle } from "./guard";
import { exposed, messageOf } from "./exposed";
import { importLiveObjects } from "./objects";
import { allSessions, forgetModules, HostSession, sessionById } from "./session";
import { applyTheme, setTerminalSize, type WireTheme, withDialogs } from "./ui";

interface InitParams {
	readonly cwd: string;
	readonly settings?: Settings;
	readonly theme?: WireTheme;
	readonly terminal?: { columns: number; rows: number };
}

function registered(session: HostSession, name: string): RegisteredTool {
	const tool = session.runner.getRegisteredTool(name);
	if (!tool) throw new Error(`No extension tool ${name} in session ${session.id}`);
	return tool;
}

/** Draws with a renderer an extension registered: the view's id, or nothing to draw. */
function draw(session: HostSession, owner: string, event: string, render: () => unknown): { component: number | null } {
	const component = mountStatic(render, error =>
		session.runner.emitError({
			extensionPath: owner,
			event,
			error: messageOf(error),
			stack: error instanceof Error ? error.stack : undefined,
		}),
	);
	return { component: component?.id ?? null };
}

function view(id: number): Component {
	const component = componentById(id);
	if (!component) throw new Error(`No view ${id}`);
	return component;
}

function theme() {
	return extensionTheme(currentTheme());
}

export function start(): void {
	keepToBundle();
	const link = connected();
	importLiveObjects(link);
	// Code that runs outside any handler (a timer, a forgotten promise) must not take every session down.
	const uncaught = (event: string) => (error: unknown) =>
		lastWords("ext.error", {
			extensionPath: "<uncaught>",
			event,
			error: messageOf(error),
			stack: error instanceof Error ? error.stack : undefined,
		});
	process.on("uncaughtException", uncaught("uncaught_exception"));
	process.on("unhandledRejection", uncaught("unhandled_rejection"));
	logger.setLogForwarder({
		emit: ({ level, message, context, timestamp }) => notify("log", { level, message, context: loggable(context), timestamp }),
		flush: () => {},
	});

	serve("init", ({ cwd, settings, theme, terminal }: InitParams) => {
		setProjectDir(cwd);
		if (settings) Settings.installGlobalMirror(settings);
		if (theme) applyTheme(theme);
		if (terminal) setTerminalSize(terminal);
		return {};
	});
	link.onNotify("theme", (next: WireTheme) => applyTheme(next));
	link.onNotify("terminal", setTerminalSize);

	serve("session.open", async params => {
		const session = await HostSession.open(params);
		return { ...session.describe(), providers: session.takeProviders() };
	});
	serve("session.initialize", params => {
		const session = sessionById(params.session);
		const providers = session.takeProviders();
		session.initialize(params);
		return { providers };
	});
	serve("session.add", ({ session, extensions, digests }) => sessionById(session).add(extensions, digests));
	serve("ext.files", async ({ cwd, extensions, project }) => ({
		extensions: await Promise.all(
			extensions.map(async (path: string) => {
				const { hashes: _hashes, ...found } = await extensionFiles(path, cwd, project?.root);
				return found;
			}),
		),
	}));
	serve("session.close", ({ session }) => sessionById(session).close());
	serve("session.describe", ({ session }) => sessionById(session).describe());
	serve("session.setFlags", ({ session, flags }) => {
		for (const [name, value] of Object.entries(flags)) sessionById(session).runner.setFlagValue(name, value as string | boolean);
	});
	serve("session.suspend", ({ session, extensions }) => {
		const suspended = new Set(extensions);
		sessionById(session).runner.setSuspendedExtensions(extension => suspended.has(extension.path));
	});
	serve("ext.reload", () => {
		if (Array.from(allSessions()).length > 0) throw new Error("Close every session before reloading extensions");
		forgetModules();
	});

	serve("ext.emit", params => withDialogs({ signal: params.signal, silent: params.ui === false }, () => emit(sessionById(params.session), params)));
	serve("ext.context", params => withDialogs({ signal: params.signal }, () => emitContext(sessionById(params.session), params)));
	link.onNotify("bus.emit", ({ session, channel, data }) => sessionById(session).events.emit(channel, data));
	serve("bus.watch", ({ session, channel, listener }) => {
		const stop = sessionById(session).events.on(channel, data => void listener(data));
		return () => void stop();
	});

	serveTools();
	serveCommands();
	serveViews();
	serveTodo();

	serve("files.write", request => consultWriteFallbacks(request));
	serve("files.delete", request => consultDeleteFallbacks(request));
}

function serveTools(): void {
	serve("tool.validate", ({ session, tool, toolCallId, params }) =>
		validateToolArguments(registered(sessionById(session), tool).definition as never, {
			type: "toolCall",
			id: toolCallId,
			name: tool,
			arguments: params,
		} as never),
	);
	serve("tool.approval", ({ session, tool, params }) => {
		const { definition } = registered(sessionById(session), tool);
		const approval = definition.approval as unknown;
		return {
			approval: typeof approval === "function" ? approval.call(definition, params) : approval,
			targets: definition.approvalCacheTargets?.call(definition, params),
		};
	});
	serve("tool.shellEnv", ({ session, tool, command, cwd, env }) =>
		registered(sessionById(session), tool).definition.shellEnv?.({ command, cwd, env }),
	);
	serve("tool.onSession", ({ session, tool, event }) => {
		const { runner } = sessionById(session);
		return registered(sessionById(session), tool).definition.onSession?.(event, runner.createContext());
	});
	serve("tool.run", async ({ session: id, tool, toolCallId, params, signal, onUpdate, toolCall, hasUI }) => {
		const session = sessionById(id);
		const { runner } = session;
		const additionalContext: string[] = [];
		const context = {
			ui: hasUI ? runner.getUIContext() : undefined,
			hasUI: hasUI === true,
			toolCall,
			addAdditionalContext: (text: string) => additionalContext.push(text),
		} as unknown as AgentToolContext;
		const update = onUpdate && ((partial: unknown) => void Promise.resolve(onUpdate(partial)).catch(() => {}));
		const result = await withDialogs({ signal }, () =>
			runner.runScoped(() =>
				new RegisteredToolAdapter(registered(session, tool), runner).execute(toolCallId, params, signal, update, context),
			),
		);
		return { result, additionalContext };
	});
}

function serveCommands(): void {
	serve("command.run", ({ session: id, name, args }) => {
		const { runner } = sessionById(id);
		const command = runner.getCommand(name);
		if (!command) throw new Error(`No extension command ${name}`);
		return runner.runScoped(() => command.handler(args, runner.createCommandContext(command.extensionPath)));
	});
	serve("command.complete", ({ session, name, prefix }) =>
		sessionById(session).runner.getCommand(name)?.getArgumentCompletions?.(prefix) ?? null,
	);
	const custom = (session: HostSession, name: string) => {
		const found = session.commands.find(({ command }) => command.name === name);
		if (!found) throw new Error(`No custom command ${name}`);
		return found;
	};
	serve("customCommand.run", async ({ session: id, name, args, rawArgs }) => {
		const session = sessionById(id);
		const { command } = custom(session, name);
		return session.runner.runScoped(() => command.execute(args, session.runner.createCommandContext() as never, rawArgs)) ?? null;
	});
	serve("customCommand.complete", ({ session, name, prefix, cwd }) =>
		custom(sessionById(session), name).command.getArgumentCompletions?.(prefix, cwd) ?? null,
	);
	serve("shortcut.run", ({ session: id, shortcut }) => {
		const { runner } = sessionById(id);
		const found = runner.getShortcuts().get(shortcut);
		if (!found) throw new Error(`No extension shortcut ${shortcut}`);
		return runner.runScoped(() => found.handler(runner.createCommandContext(found.extensionPath)));
	});
	// The shortcuts that win when several extensions claim a chord.
	serve("shortcut.list", ({ session }) =>
		Array.from(sessionById(session).runner.getShortcuts(), ([shortcut, { description, extensionPath }]) => ({
			shortcut,
			description,
			extensionPath,
		})),
	);
}

function serveViews(): void {
	serve("ui.rows", ({ component, width, height }) => view(component).rows(width, height));
	serve("ui.input", ({ component, event }) => view(component).input(event));
	serve("ui.dispose", ({ session, component, reason }) => {
		if (session !== undefined) sessionById(session).ui?.dismiss(component, new DOMException(reason ?? "The view closed", "AbortError"));
		componentById(component)?.dispose();
	});
	serve("render.toolCall", ({ session: id, tool, args, options }) => {
		const session = sessionById(id);
		const found = registered(session, tool);
		return draw(session, found.extensionPath, "renderCall", () =>
			new RegisteredToolAdapter(found, session.runner).renderCall?.(args, options, currentTheme()),
		);
	});
	serve("render.toolResult", ({ session: id, tool, result, options, args }) => {
		const session = sessionById(id);
		const found = registered(session, tool);
		return draw(session, found.extensionPath, "renderResult", () =>
			new RegisteredToolAdapter(found, session.runner).renderResult?.(result, options, currentTheme(), args),
		);
	});
	serve("render.message", ({ session: id, message, options }) => {
		const session = sessionById(id);
		const renderer = session.runner.getMessageRenderer(message.customType);
		if (!renderer) return { component: null };
		return draw(session, "<message-renderer>", "message_renderer", () => renderer(message, options, theme()));
	});
	serve("render.thinking", ({ session: id, context }) => {
		const session = sessionById(id);
		return session.runner.getAssistantThinkingRenderers().map(renderer => {
			let component: number | null = null;
			const requestRender = (): void => {
				if (component !== null) componentById(component)?.repaint();
			};
			({ component } = draw(session, "<thinking-renderer>", "thinking_renderer", () =>
				renderer({ ...context, requestRender }, theme()),
			));
			return component;
		});
	});
	serve("render.text", ({ session: id, context }) => {
		const { runner } = sessionById(id);
		let { text } = context;
		for (const renderer of runner.getAssistantTextRenderers()) {
			try {
				const next = renderer({ ...context, message: structuredClone(context.message), text });
				if (typeof next === "string") text = next;
			} catch (error) {
				runner.emitError({ extensionPath: "<text-renderer>", event: "text_renderer", error: messageOf(error) });
			}
		}
		return text;
	});
	serve("render.present", ({ session, block }) => {
		for (const presenter of sessionById(session).runner.getTranscriptPresenters()) {
			const answer = presenter(block);
			if (answer !== undefined) return answer;
		}
		return null;
	});
	serve("composer.shape", ({ session, shape: id, method, args }) => {
		const shape = sessionById(session).runner.getComposerShapes().find(candidate => candidate.id === id);
		if (!shape) throw new Error(`No composer shape ${id}`);
		const members = exposed(shape);
		const member = members[method];
		if (typeof member !== "function") throw new Error(`Composer shape ${id} has no ${method}`);
		// Every context a shape draws with names the theme, which lives here.
		return member(...args.map((arg: unknown) => (typeof arg === "object" && arg !== null && !Array.isArray(arg) ? { theme: theme(), ...arg } : arg)));
	});
}

function serveTodo(): void {
	serve("todo.replace", ({ session, backend, phases }) => sessionById(session).runner.syncTodoBackend(backend, phases));
	serve("todo.apply", ({ session: id, backend, change, signal }) => {
		const ask = (name: string): any => callSync(`todo.${name}`, { session: id });
		// Blocking, because upstream checks and commits in one step.
		return sessionById(id).runner.applyTodoBackend({
			backend,
			change,
			signal,
			current: () => ask("current"),
			commit: () => ask("commit"),
			closing: () => ask("closing") === true,
			selected: () => ask("selected") ?? undefined,
		});
	});
	serve("todo.settled", ({ session }) => sessionById(session).runner.todoBackendSettled());
	serve("todo.close", ({ session }) => sessionById(session).runner.closeTodoBackend());
}

/** Log fields as data: whatever cannot cross is described. */
function loggable(context: unknown): unknown {
	try {
		return JSON.parse(JSON.stringify(context ?? null, (_key, value) => (value instanceof Error ? { name: value.name, message: value.message, stack: value.stack } : value))) ?? undefined;
	} catch {
		return { note: "The log fields could not be sent" };
	}
}
