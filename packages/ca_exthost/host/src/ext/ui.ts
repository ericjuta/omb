/** `ctx.ui` of one session: dialogs and notices are omb's, views and their callbacks stay here. */
import { AsyncLocalStorage } from "node:async_hooks";
import type {
	ExtensionCustomFactory,
	ExtensionCustomOptions,
	ExtensionUiFactory,
	ExtensionUiHost,
} from "@oh-my-pi/pi-coding-agent/extensibility/extensions/types";
import type { ExtensionHostUIContext } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/runner";
import { searchSelect } from "@oh-my-pi/pi-coding-agent/extensibility/extensions/search-select";
import type { KeybindingsManager } from "@oh-my-pi/pi-coding-agent/config/keybindings/keybindings";
import { extensionTheme } from "@oh-my-pi/pi-coding-agent/ui/extensions/render-output";
import { createRoot, signal } from "@oh-my-pi/pi-tui/reactive";
import { currentTheme, setCurrentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { createTheme } from "@oh-my-pi/pi-tui/theme/theme";
import { call, callSync, notify, type Params } from "../host";
import { type Component, componentById, mountInteractive, mountStatic, type ReportError } from "./component";
import { exposed } from "./exposed";

/** What the interface omb runs can do; a missing entry leaves the member off `ctx.ui`, as upstream does. */
export interface UiFeatures {
	readonly askDialog?: boolean;
	readonly formDialog?: boolean;
	readonly declinableFormDialog?: boolean;
	readonly approve?: boolean;
	readonly searchSelect?: boolean;
	readonly openTerminal?: boolean;
	readonly composer?: boolean;
	readonly supportsEditor?: boolean;
	readonly timeoutStartsOnPresentation?: boolean;
	/** omb shows views that an extension draws. Without it `custom` fails at once, and a drawn widget is refused in words. */
	readonly drawing?: boolean;
}

/** For whom extension code runs now. */
interface DialogScope {
	/** The call that it works on: once that is stopped, nobody waits for its questions any more. */
	readonly signal?: AbortSignal;
	/** An agent has no interface, so nobody is asked. */
	readonly silent?: boolean;
}
const dialogScope = new AsyncLocalStorage<DialogScope>();

export function withDialogs<T>(scope: DialogScope, run: () => T): T {
	return dialogScope.run(scope, run);
}

/** Whether extension code runs for an agent, which has no interface. */
export function isSilent(): boolean {
	return dialogScope.getStore()?.silent === true;
}

/** A theme as it crosses: the theme file and what the terminal can draw. */
export interface WireTheme {
	readonly json: never;
	readonly options?: never;
}

export function applyTheme(theme: WireTheme): void {
	setCurrentTheme(createTheme(theme.json, theme.options));
}

const terminalSize = signal({ columns: 80, rows: 24 });

export function setTerminalSize(size: { columns: number; rows: number }): void {
	terminalSize.set(size);
}

type Hook = "terminalInput" | "composerKey" | "composerDecorator" | "composerSubmit" | "composerVim" | "autocomplete";
let nextHook = 1;

export interface SessionUi {
	readonly context: ExtensionHostUIContext;
	/** Drops every view; pending `ui.custom` promises reject. */
	close(): void;
	/** omb closed or never showed the view of a `ui.custom` call. */
	dismiss(component: number, reason: unknown): void;
}

export function createSessionUi(
	session: string,
	features: UiFeatures,
	keybindings: KeybindingsManager,
	report: (event: string, error: unknown, owner?: string) => void,
): SessionUi {
	const tell = (kind: string, params: Params = {}): void => notify("ui.tell", { session, kind, ...params });
	/** As upstream, a question that was stopped has no answer, and is no error. */
	const ask = async (kind: string, params: Params, options?: object): Promise<any> => {
		const { signal: own, ...rest } = (options ?? {}) as { signal?: AbortSignal };
		const scope = dialogScope.getStore();
		if (scope?.silent) return undefined;
		const abort = own && scope?.signal ? AbortSignal.any([own, scope.signal]) : (own ?? scope?.signal);
		if (abort?.aborted) return undefined;
		try {
			return await call("ui.request", { session, kind, ...params, options: rest, signal: abort });
		} catch (error) {
			if (abort?.aborted) return undefined;
			throw error;
		}
	};
	const read = (name: string): any => callSync("ui.get", { session, name });

	const hook = (kind: Hook, handler: (...args: never[]) => unknown): (() => void) => {
		const id = nextHook++;
		notify("ui.hook", { session, hook: id, kind, handler });
		let active = true;
		return () => {
			if (!active) return;
			active = false;
			notify("ui.unhook", { session, hook: id });
		};
	};

	/** Views shown in a place of omb's own interface, by that place. */
	const mounted = new Map<string, Component>();
	const uiHost = (view: () => Component | undefined): ExtensionUiHost => ({
		requestRender: () => view()?.repaint(),
		size: () => terminalSize(),
		async suspend(run) {
			await call("ui.suspend", { session });
			try {
				return await run();
			} finally {
				await call("ui.resume", { session });
			}
		},
	});
	/** Places that got words instead of a view: an extension may set one many times a second. */
	const refused = new Set<string>();
	const refuse = (place: string, params: Params, why: string): void => {
		tell("unmount", params);
		if (refused.has(place)) return;
		refused.add(place);
		tell("notify", { extension: params.owner, type: "warning", message: `The widget "${params.key}" is not shown: ${why}` });
	};
	const mount = (place: string, factory: ExtensionUiFactory | readonly string[] | undefined, params: Params): void => {
		// Upstream's terminal shows no header and no footer of extensions either.
		if (!features.drawing && params.place !== "widget") return;
		const previous = mounted.get(place);
		mounted.delete(place);
		if (factory === undefined || factory === null) tell("unmount", params);
		else if (Array.isArray(factory)) tell("lines", { ...params, lines: [...factory] });
		else if (typeof factory !== "function") refuse(place, params, "widget content must be a string array or a render function");
		else if (!features.drawing) refuse(place, params, "omb shows widgets of plain lines only, and does not draw those of an extension yet");
		else {
			let component: Component | undefined;
			const onError: ReportError = error => report(place, error, params.owner as string | undefined);
			component = mountStatic(() => factory(uiHost(() => component), extensionTheme(currentTheme())), onError);
			if (component) mounted.set(place, component);
			tell("mount", { ...params, component: component?.id });
		}
		previous?.dispose();
	};

	const customs = new Map<number, (reason: unknown) => void>();
	const custom = async <T>(factory: ExtensionCustomFactory<T>, options: ExtensionCustomOptions = {}): Promise<T> => {
		if (isSilent()) return undefined as never;
		if (!features.drawing) throw new Error("omb does not offer extensions `ui.custom` yet: it cannot draw a view of an extension");
		const { promise, resolve, reject } = Promise.withResolvers<T>();
		let component: Component | undefined;
		let disposeOwner: (() => void) | undefined;
		let settled = false;
		let closed = false;
		const closeView = (): void => {
			if (closed) return;
			closed = true;
			if (component) {
				customs.delete(component.id);
				tell("customClose", { component: component.id });
				component.dispose();
			}
			disposeOwner?.();
		};
		const settle = (finish: () => void): void => {
			if (settled) return;
			settled = true;
			options.signal?.removeEventListener("abort", onAbort);
			closeView();
			finish();
		};
		const onAbort = (): void =>
			settle(() => reject(options.signal?.reason ?? new DOMException("Dialog aborted", "AbortError")));
		if (options.signal?.aborted) {
			onAbort();
			return promise;
		}
		options.signal?.addEventListener("abort", onAbort, { once: true });
		try {
			const output = await createRoot(dispose => {
				disposeOwner = dispose;
				return factory(
					uiHost(() => component),
					extensionTheme(currentTheme()),
					keybindings,
					result => settle(() => resolve(result)),
				);
			});
			if (settled) {
				// Done while the factory ran: the view is never shown, but its rows still get disposed.
				if (output && typeof output === "object" && "dispose" in output) (output as { dispose?(): void }).dispose?.();
				return promise;
			}
			component = mountInteractive(output, error => report("custom view", error));
			const { id } = component;
			customs.set(id, reason => settle(() => reject(reason)));
			tell("custom", {
				component: id,
				overlay: options.overlay === true,
				fullscreen: options.fullscreen === true,
				mouse: options.mouse,
			});
			if (options.overlay) {
				options.onHandle?.({
					get closed() {
						return closed;
					},
					// The promise stays pending until `done`, as upstream documents.
					close: closeView,
					isFocused: () => !closed && callSync("ui.get", { session, name: "focused", component: id }) === true,
				});
			}
		} catch (error) {
			settle(() => reject(error));
		}
		return promise;
	};

	const optional = <T>(enabled: boolean | undefined, member: T): T | undefined => (enabled ? member : undefined);
	/** What omb shows with the name of the extension that asks. */
	const dialogs = (extension?: string) => {
		const named = (params: Params): Params => (extension === undefined ? params : { ...params, extension });
		const askAs = (kind: string, params: Params, options?: object) => ask(kind, named(params), options);
		const basic = {
			select: (title, options, dialog) => askAs("select", { title, items: options }, dialog),
			input: (title, placeholder, dialog) => askAs("input", { title, placeholder }, dialog),
			notify: (message, type) => tell("notify", named({ message, type })),
			setStatus: (key, text) => tell("status", named({ key, text })),
		} satisfies Partial<ExtensionHostUIContext>;
		return {
			...basic,
			confirm: async (title, message, dialog) => (await askAs("confirm", { title, message }, dialog)) === true,
			editor: (title, prefill, dialog, editor) => askAs("editor", { title, prefill, editor }, dialog),
			askDialog: optional(features.askDialog, (questions, dialog) => askAs("ask", { questions }, dialog)),
			formDialog: optional(features.formDialog, (html, dialog) => askAs("form", { html }, dialog)),
			declinableFormDialog: optional(features.declinableFormDialog, (html, dialog) =>
				askAs("declinableForm", { html }, dialog),
			),
			approve: optional(features.approve, (prompt, dialog) => askAs("approve", { prompt }, dialog)),
			openTerminal: optional(features.openTerminal, request => askAs("openTerminal", { request })),
			searchSelect: async (title, source, dialog) => {
				// Without a list that omb can change while it is open: upstream's way for such interfaces, a list and a field in turn.
				if (!features.searchSelect) return searchSelect(basic, title, source, dialog);
				// Values may be anything; only their number crosses.
				const values: unknown[] = [];
				const numbered = (items: readonly { value: unknown }[]) => items.map(item => ({ ...item, value: values.push(item.value) - 1 }));
				const { search, direct, ...data } = source;
				const picked = await askAs(
					"searchSelect",
					{
						title,
						source: {
							...data,
							search: async (query: string, cursor: string | undefined, abort: AbortSignal) => {
								const page = await search.call(source, query, cursor, abort);
								return { ...page, items: numbered(page.items) };
							},
							direct: direct && ((query: string) => numbered(direct.call(source, query))),
						},
					},
					dialog,
				);
				return typeof picked === "number" ? (values[picked] as never) : undefined;
			},
		} satisfies Partial<ExtensionHostUIContext>;
	};

	const context: ExtensionHostUIContext & { named(extension: string): ExtensionHostUIContext } = {
		named: extension => Object.create(context, Object.getOwnPropertyDescriptors(dialogs(extension))),
		timeoutStartsOnPresentation: features.timeoutStartsOnPresentation,
		supportsEditor: features.supportsEditor,
		...dialogs(),
		onTerminalInput: handler => hook("terminalInput", handler),
		rerenderMessage: timestamp => tell("rerenderMessage", { timestamp }),
		refreshTranscript: ids => tell("refreshTranscript", { ids: [...ids] }),
		getLinkClicksAvailable: () => read("linkClicksAvailable"),
		setWorkingMessage: message => tell("workingMessage", { message }),
		setWidget: (key, content, options) => mount(`widget:${key}`, content, { place: "widget", key, ...options }),
		setOwnedWidget: (owner, key, content, options) =>
			mount(`widget:${owner}\0${key}`, content, { place: "widget", owner, key, ...options }),
		setFooter: factory => mount("footer", factory, { place: "footer" }),
		setHeader: factory => mount("header", factory, { place: "header" }),
		setTitle: title => tell("title", { title }),
		custom,
		setEditorText: text => tell("editorText", { text }),
		pasteToEditor: text => tell("paste", { text }),
		getEditorText: () => read("editorText"),
		addAutocompleteProvider: factory => {
			hook("autocomplete", ((current: never) => exposed(factory(current))) as never);
		},
		composer: optional(features.composer, {
			addKeyHandler: handler => hook("composerKey", handler),
			addDecorator: decorator => hook("composerDecorator", decorator as never),
			setSubmitTransform: transform => {
				submitTransform?.();
				submitTransform = transform && hook("composerSubmit", transform as never);
			},
			setShape: (id, paddingX) => tell("composerShape", { id, paddingX }),
			vimState: () => read("vimState"),
			onVimChange: listener => hook("composerVim", listener),
		}),
		get theme() {
			return extensionTheme(currentTheme());
		},
		getAllThemes: () => call("ui.themes", { session }),
		getTheme: async name => {
			const theme = (await call("ui.loadTheme", { session, name })) as WireTheme | null;
			return theme ? extensionTheme(createTheme(theme.json, theme.options)) : undefined;
		},
		setTheme: async theme => {
			const name = typeof theme === "string" ? theme : (theme as { name?: string }).name;
			if (name === undefined) return { success: false, error: "The theme has no name" };
			return call("ui.setTheme", { session, name });
		},
		getToolsExpanded: () => read("toolsExpanded"),
		setToolsExpanded: expanded => tell("toolsExpanded", { expanded }),
	};
	let submitTransform: (() => void) | undefined;

	return {
		context,
		close() {
			for (const component of mounted.values()) component.dispose();
			mounted.clear();
			for (const dismiss of Array.from(customs.values())) dismiss(new DOMException("The session closed", "AbortError"));
		},
		dismiss(component, reason) {
			customs.get(component)?.(reason);
			if (!customs.has(component)) componentById(component)?.dispose();
		},
	};
}
