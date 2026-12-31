/** `ctx.ui`: dialogs answered by omb, and views drawn here from the input omb forwards. */
import { afterEach, expect, test } from "bun:test";
import type { Json } from "./fake-omb";
import { openSession, type SessionOptions, type TestSession } from "./session";

const open: TestSession[] = [];
afterEach(async () => {
	for (const started of open.splice(0)) await started.omb.stop();
});

/** A TUI session with one command, `go`. */
async function session(body: string, options: SessionOptions = {}): Promise<TestSession> {
	const started = await openSession({
		files: { "ext.ts": `export default pi => pi.registerCommand("go", { handler: async (args, ctx) => {\n${body}\n} });` },
		extensions: ["ext.ts"],
		initialize: { mode: "tui", ui: { composer: true, searchSelect: true, supportsEditor: true, drawing: true }, features: { commands: true } },
		...options,
	});
	open.push(started);
	return started;
}
const go = (s: TestSession) => s.omb.request("command.run", { session: s.id, name: "go", args: "" });
const entries = (s: TestSession) => s.omb.notes.filter(n => n.method === "session.appendEntry").map(n => n.params.data);
const told = (s: TestSession, kind: string) => s.omb.note("ui.tell", p => p.kind === kind);
const rows = async (s: TestSession, component: number, width = 30, height?: number) =>
	((await s.omb.request("ui.rows", { component, width, height })).rows as string[]).map(row => Bun.stripANSI(row).trimEnd());
const key = (name: string, text?: string) => ({ type: "key", key: { key: name, text, ctrl: false, alt: false, shift: false, super: false, event: "press", raw: text ?? "" } });

test("dialogs ask omb and return its answer", async () => {
	const s = await session(
		`pi.appendEntry("a", [ctx.hasUI, await ctx.ui.select("Pick", ["x", "y"]), await ctx.ui.confirm("Sure?", "really"), await ctx.ui.input("Name", "you"), ctx.ui.getEditorText(), typeof ctx.ui.askDialog]);
		ctx.ui.notify("done", "info"); ctx.ui.setStatus("k", "busy");`,
		{
			handlers: {
				"ui.request": ({ kind, title }) => ({ select: "y", confirm: true, input: title })[kind as "select"],
				"ui.get": ({ name }) => (name === "editorText" ? "draft" : null),
			},
		},
	);
	await go(s);
	expect(entries(s)).toEqual([[true, "y", true, "Name", "draft", "undefined"]]);
	// omb shows who asks, so the host says it and not the extension.
	const extension = s.opened.extensions[0].resolvedPath;
	expect(extension).toEndWith(".ts");
	expect(await told(s, "notify")).toMatchObject({ session: s.id, message: "done", type: "info", extension });
	expect(await told(s, "status")).toMatchObject({ key: "k", text: "busy", extension });
	expect(s.omb.log.filter(m => m.method === "ui.request").map(m => m.params.extension)).toEqual([extension, extension, extension]);
});

test("a handler of an event asks under the name of its extension, and a command's context has all members", async () => {
	const s = await session("", {
		files: {
			"ext.ts": `export default pi => {
				pi.on("turn_start", (_event, ctx) => ctx.ui.notify("an event"));
				pi.registerCommand("go", { handler: async (args, ctx) => pi.appendEntry("a", ["annotations", "skills", "model", "sessionManager"].map(name => name in ctx)) });
			}`,
		},
	});
	await go(s);
	expect(entries(s)).toEqual([[true, true, true, true]]);
	await s.emit("turn_start", { turnIndex: 0, timestamp: 0 });
	expect(await told(s, "notify")).toMatchObject({ message: "an event", extension: s.opened.extensions[0].resolvedPath });
});

test("aborting a dialog's signal cancels it in omb, and the extension gets no answer", async () => {
	const never = Promise.withResolvers<Json>();
	const s = await session(
		`const c = new AbortController(); const asked = ctx.ui.select("t", ["a"], { signal: c.signal }); setTimeout(() => c.abort(new Error("changed my mind")), 0);
		pi.appendEntry("e", [typeof await asked, await ctx.ui.confirm("t", "m", { signal: c.signal })]);`,
		{ handlers: { "ui.request": () => never.promise } },
	);
	const run = go(s);
	await s.omb.until(() => s.omb.log.some(m => m.method === "$/abort"));
	never.resolve(undefined);
	await run;
	expect(entries(s)).toEqual([["undefined", false]]);
	expect(s.omb.log.filter(m => m.method === "ui.request")).toHaveLength(1);
});

test("a dialog belongs to the call that asks: a stopped tool waits for none, and an agent's call asks nobody", async () => {
	const s = await session("", {
		files: {
			"ext.ts": `export default pi => {
				pi.registerCommand("go", { handler() {} });
				pi.registerTool({ name: "t", label: "T", description: "d", parameters: pi.zod.object({}), async execute(id, params, signal, onUpdate, ctx) {
					return { content: [{ type: "text", text: String(await ctx.ui.input("Name")) }] };
				} });
				pi.on("tool_call", async (_event, ctx) => ({ block: true, reason: [ctx.hasUI, await ctx.ui.confirm("Sure?", "x")].join() }));
			}`,
		},
		handlers: { "ui.request": ({ kind }) => (kind === "confirm" ? true : new Promise(() => {})) },
	});
	const call = { toolCallId: "1", toolName: "bash", input: {} };
	expect((await s.emit("tool_call", call)).result.reason).toBe("true,true");
	expect((await s.emit("tool_call", call, { ui: false })).result.reason).toBe("false,false");
	expect(s.omb.log.filter(m => m.method === "ui.request")).toHaveLength(1);
	const signal = s.omb.signal();
	void s.omb.request("tool.run", { session: s.id, tool: "t", toolCallId: "1", params: {}, signal: signal.tag, hasUI: true }).catch(() => {});
	await s.omb.until(() => s.omb.log.some(m => m.method === "ui.request" && m.params.kind === "input"));
	// omb ends the question itself, by the signal that it knows.
	expect(s.omb.log.findLast(m => m.method === "ui.request").params.signal).toMatchObject({ __rpc: "back", id: signal.tag.id });
});

test("without a list that omb can change, searchSelect asks with a list and a field", async () => {
	const s = await session(
		`const found = { "": [{ label: "one", value: { n: 1 } }], tw: [{ label: "two", value: { n: 2 } }] };
		pi.appendEntry("p", await ctx.ui.searchSelect("Pick", { noun: "things", search: async query => ({ items: found[query] }) }));`,
		{
			initialize: { mode: "tui", ui: {}, features: { commands: true } },
			handlers: { "ui.request": ({ kind, items }) => (kind === "input" ? "tw" : items.includes("two") ? "two" : "Search things…") },
		},
	);
	await go(s);
	expect(entries(s)).toEqual([{ n: 2 }]);
});

test("an omb that draws nothing refuses custom at once, and a drawn widget once in words", async () => {
	const s = await session(
		`try { await ctx.ui.custom(() => { pi.appendEntry("ran", true); return { render: () => ["x"] }; }); } catch (error) { pi.appendEntry("e", error.message); }
		ctx.ui.setFooter(() => ({ render: () => ["foot"] }));
		ctx.ui.setWidget("w", ["plain"]);
		for (let n = 0; n < 20; n++) ctx.ui.setWidget("w", () => ({ render: () => ["n" + n] }));`,
		{ initialize: { mode: "tui", ui: {}, features: { commands: true } } },
	);
	await go(s);
	expect(entries(s)).toEqual([expect.stringContaining("omb does not offer extensions `ui.custom` yet")]);
	expect(await told(s, "notify")).toMatchObject({ type: "warning", message: expect.stringContaining("plain lines only"), extension: s.opened.extensions[0].resolvedPath });
	const kinds = s.omb.notes.filter(n => n.method === "ui.tell").map(n => n.params.kind);
	expect(kinds.filter(kind => kind === "notify")).toHaveLength(1);
	expect(new Set(kinds)).toEqual(new Set(["lines", "unmount", "notify"]));
});

test("a custom view gets keys, asks to be drawn again and ends with its result", async () => {
	const s = await session(
		`const picked = await ctx.ui.custom((ui, theme, keys, done) => {
			let n = 0;
			return { render: width => ["count " + n, "w" + width], handleInput(data) { if (data === "q") done(n); else n++; } };
		});
		pi.appendEntry("picked", picked);`,
	);
	const run = go(s);
	const { component } = await told(s, "custom");
	expect(await rows(s, component)).toEqual(["count 0", "w30"]);
	s.omb.notes.length = 0;
	await s.omb.request("ui.input", { component, event: key("a", "a") });
	await s.omb.note("ui.invalidate", p => p.component === component);
	expect(await rows(s, component, 12)).toEqual(["count 1", "w12"]);
	await s.omb.request("ui.input", { component, event: key("q", "q") });
	await run;
	expect(entries(s)).toEqual([1]);
	expect(await told(s, "customClose")).toMatchObject({ component });
});

test("a view omb closes rejects its promise", async () => {
	const s = await session(`try { await ctx.ui.custom(() => ({ render: () => ["x"] })); } catch (error) { pi.appendEntry("e", [error.name, error.message]); }`);
	const run = go(s);
	const { component } = await told(s, "custom");
	await s.omb.request("ui.dispose", { session: s.id, component, reason: "no terminal" });
	await run;
	expect(entries(s)).toEqual([["AbortError", "no terminal"]]);
});

test("widgets: lines, a drawn one that repaints, its replacement and removal", async () => {
	const s = await session(
		`ctx.ui.setWidget("plain", ["one", "two"]);
		let n = 1; let host;
		ctx.ui.setWidget("drawn", ui => { host = ui; return { render: () => ["n" + n], dispose: () => pi.appendEntry("d", "disposed") }; });
		pi.events.on("bump", () => { n++; host.requestRender(); });
		pi.events.on("drop", () => ctx.ui.setWidget("drawn", undefined));`,
	);
	await go(s);
	expect((await told(s, "lines")).lines).toEqual(["one", "two"]);
	const { component, key: name } = await told(s, "mount");
	expect(name).toBe("drawn");
	expect(await rows(s, component)).toEqual(["n1"]);
	s.omb.notify("bus.emit", { session: s.id, channel: "bump", data: null });
	await s.omb.note("ui.invalidate", p => p.component === component);
	expect(await rows(s, component)).toEqual(["n2"]);
	s.omb.notify("bus.emit", { session: s.id, channel: "drop", data: null });
	expect(await told(s, "unmount")).toMatchObject({ key: "drawn" });
	await s.omb.until(() => entries(s).includes("disposed"));
});

test("a view whose drawing fails shows the error and reports it once", async () => {
	const s = await session(`ctx.ui.setWidget("bad", () => ({ render() { throw new Error("no paint"); } }));`);
	await go(s);
	const { component } = await told(s, "mount");
	expect((await rows(s, component, 60)).join("")).toContain("no paint");
	await rows(s, component, 61);
	expect(s.omb.notes.filter(n => n.method === "ext.error")).toHaveLength(1);
});

test("composer hooks and editors run here, and stop when they are removed", async () => {
	const s = await session(
		`const stop = ctx.ui.onTerminalInput(data => data === "x" ? { consume: true } : undefined);
		pi.events.on("stop", stop);
		pi.appendEntry("e", await ctx.ui.editor("Title", "old"));`,
		{ handlers: { "ui.request": ({ kind, prefill }) => `${kind} ${prefill}` } },
	);
	await go(s);
	expect(entries(s)).toEqual(["editor old"]);
	const { hook, handler } = await s.omb.note("ui.hook", p => p.kind === "terminalInput");
	expect(await s.omb.callFn(handler, "x")).toEqual({ consume: true });
	s.omb.notify("bus.emit", { session: s.id, channel: "stop", data: null });
	expect(await s.omb.note("ui.unhook")).toMatchObject({ hook });
});

test("without an interface ctx.hasUI is false and dialogs answer their defaults", async () => {
	const s = await session(`pi.appendEntry("a", [ctx.hasUI, await ctx.ui.confirm("t", "m"), (await ctx.ui.select("t", ["a"])) === undefined]);`, {
		initialize: { mode: "print", features: { commands: true } },
	});
	await go(s);
	expect(entries(s)).toEqual([[false, false, true]]);
	expect(s.omb.log.some(m => m.method === "ui.request")).toBe(false);
});
