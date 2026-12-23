/** Extension views drawn in this process: omb asks for their rows and sends their input. */
import type { JSXNode } from "@oh-my-pi/pi-tui";
import type { FramePlan, InputEvent, TerminalCapabilities, TerminalDriver } from "@oh-my-pi/pi-tui/driver/contract";
import { createRoot, effect, signal, untrack } from "@oh-my-pi/pi-tui/reactive";
import { createSurface } from "@oh-my-pi/pi-tui/surface";
import { TermBackend } from "@oh-my-pi/pi-tui/term/backend";
import { renderBlock } from "@oh-my-pi/pi-tui/term/render";
import { CONSERVATIVE_EMOJI } from "@oh-my-pi/pi-tui/theme/contract";
import { currentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { extensionOutput, renderExtension, singleNode } from "@oh-my-pi/pi-coding-agent/ui/extensions/render-output";
import { notify } from "../host";

export interface Rows {
	readonly rows: readonly string[];
	readonly cursor?: { readonly row: number; readonly col: number };
}

export interface Component {
	readonly id: number;
	/** The rows at `width`; at most `height` of them when it is given. */
	rows(width: number, height?: number): Rows;
	input(event: InputEvent): void;
	/** Draws a rows object again (`ExtensionUiHost.requestRender`). */
	repaint(): void;
	dispose(): void;
}

/** Reports a renderer that failed; the mount point then shows its own default. */
export type ReportError = (error: unknown) => void;

const components = new Map<number, Component>();
let nextId = 1;

export function componentById(id: number): Component | undefined {
	return components.get(id);
}

/** At most one `ui.invalidate` until omb asks for the rows again. */
class Invalidation {
	#told = false;
	constructor(readonly id: number) {}

	changed(): void {
		if (this.#told) return;
		this.#told = true;
		notify("ui.invalidate", { component: this.id });
	}

	drawn(): void {
		this.#told = false;
	}
}

/**
 * A view that only draws: tool calls and results, messages, widgets, headers, footers.
 * `undefined` when `render` returned nothing to draw or threw.
 */
export function mountStatic(render: () => unknown, onError: ReportError): Component | undefined {
	return createRoot(dispose => {
		const revision = signal(0);
		const node = renderExtension(render, { revision, onError });
		if (node === undefined) {
			dispose();
			return undefined;
		}
		const id = nextId++;
		const invalidation = new Invalidation(id);
		const size = signal<{ width: number; height?: number }>({ width: 80 }, { equals: () => false });
		let last: Rows = { rows: [] };
		const root = singleNode(node);
		// Subscribes to everything the painters read, the theme included, and paints again when it changes.
		let asked = false;
		effect(() => {
			const { width, height } = size();
			const block = renderBlock(root, width, { theme: currentTheme(), height });
			last = { rows: [...block.rows], ...(block.cursor ? { cursor: block.cursor } : {}) };
			if (!asked) invalidation.changed();
		});
		const component: Component = {
			id,
			rows(width, height) {
				asked = true;
				try {
					size.set({ width, height });
				} finally {
					asked = false;
				}
				invalidation.drawn();
				return last;
			},
			input() {},
			repaint: () => revision.set(untrack(revision) + 1),
			dispose() {
				if (components.delete(id)) dispose();
			},
		};
		components.set(id, component);
		return component;
	});
}

const CAPABILITIES: TerminalCapabilities = {
	truecolor: true,
	colors: 16_777_216,
	synchronizedOutput: true,
	hyperlinks: true,
	images: null,
	kittyKeyboard: true,
	bracketedPaste: true,
	background: null,
	dark: true,
	cell: null,
	cellAspect: null,
	multiplexer: null,
	textSizing: false,
	tsp: false,
	emoji: CONSERVATIVE_EMOJI,
	styledUnderlines: false,
	italics: true,
	glyphs: false,
};

/** A terminal that exists only as the last painted frame. */
class FrameDriver implements TerminalDriver {
	columns = 80;
	rows = 24;
	readonly capabilities = CAPABILITIES;
	last: FramePlan = { viewport: [], cursor: null };
	readonly #input = new Set<(event: InputEvent) => void>();
	readonly #resize = new Set<(columns: number, rows: number) => void>();

	constructor(readonly presented: () => void) {}

	async start(): Promise<void> {}
	async stop(): Promise<void> {}
	present(frame: FramePlan): number | undefined {
		this.last = frame;
		this.presented();
		return frame.history?.id;
	}
	writeRaw(): void {}
	onInput(listener: (event: InputEvent) => void): () => void {
		this.#input.add(listener);
		return () => this.#input.delete(listener);
	}
	onResize(listener: (columns: number, rows: number) => void): () => void {
		this.#resize.add(listener);
		return () => this.#resize.delete(listener);
	}
	onCapabilities(): () => void {
		return () => {};
	}
	onReplay(): () => void {
		return () => {};
	}
	resetDisplay(): void {}
	setTitle(): void {}

	emit(event: InputEvent): void {
		for (const listener of this.#input) listener(event);
	}
	resize(columns: number, rows: number): void {
		this.columns = columns;
		this.rows = rows;
		for (const listener of this.#resize) listener(columns, rows);
	}
}

/** A view with keyboard focus (`ctx.ui.custom`), run by pi-tui's own terminal backend. */
export function mountInteractive(output: unknown, onError: ReportError): Component {
	const id = nextId++;
	const invalidation = new Invalidation(id);
	let painting = false;
	const driver = new FrameDriver(() => {
		if (!painting) invalidation.changed();
	});
	const revision = signal(0);
	let root: ReturnType<typeof singleNode> | undefined;
	const surface = createSurface(() => {
		const node: JSXNode = extensionOutput(output, { revision, onError, input: true }) ?? "";
		root = singleNode(node);
		return { dock: root };
	});
	const clock = signal(0);
	const backend = new TermBackend({ surface, driver, theme: currentTheme, clock, frameInterval: 16 });
	const timer = setInterval(() => clock.set(Math.round(performance.now())), 80);
	timer.unref();
	const paint = (): void => {
		painting = true;
		try {
			backend.renderNow();
		} finally {
			painting = false;
		}
	};
	backend.start();
	surface.focus(root ?? null);
	const component: Component = {
		id,
		rows(width, height) {
			painting = true;
			try {
				if (driver.columns !== width || driver.rows !== (height ?? driver.rows)) driver.resize(width, height ?? driver.rows);
				backend.renderNow();
			} finally {
				painting = false;
			}
			invalidation.drawn();
			const { viewport, fullscreen, cursor } = driver.last;
			return { rows: [...(fullscreen ?? viewport)], ...(cursor ? { cursor: { row: cursor.row, col: cursor.col } } : {}) };
		},
		input(event) {
			driver.emit(event);
			paint();
			invalidation.changed();
		},
		repaint: () => revision.set(untrack(revision) + 1),
		dispose() {
			if (!components.delete(id)) return;
			clearInterval(timer);
			backend.stop();
			surface.dispose();
		},
	};
	components.set(id, component);
	return component;
}
