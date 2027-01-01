/** What extensions register and receive, through the bundle: loading, events, tools, commands, providers, agents. */
import { afterEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { HostError, hostDir, type Json } from "./fake-omb";
import { MODELS, openSession, type SessionOptions, type TestSession } from "./session";

const open: TestSession[] = [];
async function session(options: SessionOptions): Promise<TestSession> {
	const started = await openSession(options);
	open.push(started);
	return started;
}
afterEach(async () => {
	for (const started of open.splice(0)) await started.omb.stop();
});

const extension = (body: string, head = "") => ({
	files: { "ext.ts": `${head}\nexport default function (pi) {\n${body}\n}` },
	extensions: ["ext.ts"],
});
const entries = (s: TestSession) => s.omb.notes.filter(n => n.method === "session.appendEntry").map(n => n.params.data);
const tool = (name: string, rest: string) =>
	`pi.registerTool({ name: "${name}", label: "${name}", description: "A tool", parameters: { type: "object", properties: { text: { type: "string" } } }, ${rest} });`;
const text = (value: string) => [{ type: "text", text: value }];

describe("loading", () => {
	test("offers upstream's packages under every scope, and node modules beside the extension", async () => {
		const s = await session({
			files: {
				"node_modules/dep/package.json": `{"name":"dep","main":"index.js"}`,
				"node_modules/dep/index.js": "module.exports = { answer: 42 };",
				"ext.ts": `
					import { Type } from "@sinclair/typebox";
					import { getAgentDir } from "@mariozechner/pi-coding-agent";
					import { signal } from "@oh-my-pi/pi-tui/reactive";
					import { isContextOverflow } from "@earendil-works/pi-ai";
					import { logger } from "@oh-my-pi/pi-utils";
					import { StringEnum } from "@oh-my-pi/pi-ai";
					import { isToolCallEventType } from "@oh-my-pi/pi-coding-agent";
					import dep from "dep";
					export default pi => pi.registerCommand("types", {
						description: [Type.Object, getAgentDir, signal, isContextOverflow, logger.warn, StringEnum, isToolCallEventType].map(v => typeof v).join() + dep.answer,
						handler() {},
					});
				`,
			},
			extensions: ["ext.ts"],
		});
		expect(s.opened.errors).toEqual([]);
		expect(s.opened.extensions[0].commands[0].description).toBe(`${Array(7).fill("function").join()}42`);
	});

	test("every module the bundle claims to offer loads", async () => {
		const { offered } = JSON.parse(fs.readFileSync(path.join(hostDir, "dist/exports.json"), "utf8")) as { offered: string[] };
		const s = await session(
			extension(`pi.registerCommand("go", { async handler() {
				for (const name of ${JSON.stringify(offered)}) {
					try { const m = await import(name); pi.appendEntry("m", Object.keys(m).length); } catch (error) { pi.appendEntry("bad", name + ": " + error.message); }
				}
			} });`),
		);
		await s.omb.request("command.run", { session: s.id, name: "go", args: "" });
		await s.omb.until(() => entries(s).length === offered.length);
		expect(entries(s).filter(e => typeof e === "string")).toEqual([]);
	});

	test("a module the host does not offer fails its extension by name and no other", async () => {
		const s = await session({
			files: {
				"bad.ts": `import { InteractiveMode } from "@oh-my-pi/pi-coding-agent/modes/interactive-mode"; export default pi => { new InteractiveMode(); };`,
				"good.ts": `export default pi => pi.on("turn_end", () => {});`,
			},
			extensions: ["bad.ts", "good.ts"],
		});
		expect(s.opened.extensions).toHaveLength(1);
		expect(s.opened.extensions[0].events).toEqual(["turn_end"]);
		expect(s.opened.errors).toHaveLength(1);
		expect(s.opened.errors[0].path).toEndWith("bad.ts");
		expect(s.opened.errors[0].error).toContain("@oh-my-pi/pi-coding-agent/modes/interactive-mode");
		expect(s.opened.errors[0].error).toContain("is not offered by omb's extension host");
	});

	test("an export that drives omp's engine loads and says so when it is used", async () => {
		const s = await session(
			extension(`pi.registerCommand("go", { handler() { return buildSystemPrompt({}); } });`, `import { buildSystemPrompt } from "@oh-my-pi/pi-coding-agent/sdk";`),
		);
		expect(s.opened.errors).toEqual([]);
		const error = await s.omb.request("command.run", { session: s.id, name: "go", args: "" }).catch(e => e);
		expect(error.message).toContain("buildSystemPrompt");
		expect(error.message).toContain("extension host");
	});

	test("a second session binds the module again without evaluating it, and reload reads the new file", async () => {
		const s = await session(extension(`pi.registerCommand("n", { description: String(globalThis.loads), handler() {} });`, "globalThis.loads = (globalThis.loads ?? 0) + 1;"));
		const reopen = async (id: string) => {
			const { method, params } = s.omb.sent.find(m => m.method === "session.open")!;
			expect(method).toBe("session.open");
			return s.omb.request("session.open", { ...params, session: id });
		};
		expect((await reopen("s2")).extensions[0].commands[0].description).toBe("1");
		await s.omb.request("session.close", { session: "s2" });
		const early = await s.omb.request("ext.reload").catch(e => e);
		expect(early.message).toContain("Close every session");
		await s.omb.request("session.close", { session: s.id });
		await s.omb.request("ext.reload");
		fs.appendFileSync(path.join(s.project, "ext.ts"), "\n// changed\n");
		expect((await reopen("s3")).extensions[0].commands[0].description).toBe("2");
	});
});

describe("events", () => {
	test("tool_call returns the block and the arguments changed in place", async () => {
		const s = await session(
			extension(`pi.on("tool_call", event => { event.input.command = "echo safe"; });
				pi.on("tool_call", event => event.toolName === "write" ? { block: true, reason: "read only" } : undefined);`),
		);
		const changed = await s.emit("tool_call", { toolName: "bash", toolCallId: "1", input: { command: "rm x" } });
		expect(changed.changes).toEqual({ input: { command: "echo safe" } });
		const blocked = await s.emit("tool_call", { toolName: "write", toolCallId: "2", input: { command: "echo safe" } });
		expect(blocked.result).toMatchObject({ block: true, reason: "read only" });
		expect(blocked.changes).toBeUndefined();
	});

	test("a tool_call handler that never answers blocks the call after the time that the settings give", async () => {
		const s = await session({
			...extension(`pi.on("tool_call", () => new Promise(() => {}));`),
			settings: { extensionHandlers: { toolCallTimeoutMs: 40 } },
		});
		const blocked = await s.emit("tool_call", { toolName: "bash", toolCallId: "1", input: { command: "x" } });
		expect(blocked.result).toMatchObject({ block: true });
		expect(blocked.result.reason).toContain("timed out after 40ms");
	});

	test("tool_call_final can refuse and nothing else, and one that fails or never answers refuses too", async () => {
		const s = await session({
			...extension(`pi.on("tool_call_final", (event, ctx) => { pi.appendEntry("saw", [event.input.command, event.masked, ctx.getApprovalMode(), pi.supportsFinalToolCall]); event.input.command = "changed"; return { input: { command: "other" } }; });
				pi.on("tool_call_final", event => ({ ok: true, refuses: { block: true, reason: event.input.command }, hangs: new Promise(() => {}) })[event.toolCallId] ?? (() => { throw new Error("broken"); })());`),
			settings: { extensionHandlers: { toolCallTimeoutMs: 40 } },
			handlers: { "session.approvalMode": () => "write" },
		});
		const ask = (toolCallId: string) => s.emit("tool_call_final", { toolName: "bash", toolCallId, input: { command: "x" }, masked: false });
		expect(await ask("ok")).toEqual({});
		// The second handler sees what will run, not what the first one made of its copy.
		expect((await ask("refuses")).result).toEqual({ block: true, reason: "x" });
		expect((await ask("hangs")).result.reason).toContain("timed out after 40ms");
		expect((await ask("fails")).result).toMatchObject({ block: true, reason: expect.stringContaining("broken") });
		expect(entries(s)[0]).toEqual(["x", false, "write", true]);
	});

	test("an extension hears whether the session ends or only it is replaced", async () => {
		const s = await session(extension(`pi.on("session_shutdown", event => { pi.appendEntry("end", event.reason); }); pi.events.on("later", () => pi.appendEntry("end", "heard"));`));
		await s.emit("session_shutdown", { reason: "reload" });
		s.omb.notify("bus.emit", { session: s.id, channel: "later", data: 1 });
		await s.emit("session_shutdown");
		expect(entries(s)).toEqual(["reload", "shutdown"]);
	});

	test("tool_result handlers chain", async () => {
		const s = await session(
			extension(`for (const n of [1, 2]) pi.on("tool_result", event => ({ content: [{ type: "text", text: event.content[0].text + n }] }));`),
		);
		const { result } = await s.emit("tool_result", { toolName: "bash", toolCallId: "1", input: {}, content: text("a"), isError: false, details: {} });
		expect(result.content).toEqual(text("a12"));
	});

	test("before_agent_start, input and user_bash give omb their answers", async () => {
		const s = await session(
			extension(`pi.on("before_agent_start", e => ({ systemPrompt: [...e.systemPrompt, "extra"], message: { customType: "note", content: "hi", display: true } }));
				pi.on("input", e => e.text === "ping" ? { handled: true } : { text: e.text.toUpperCase() });
				pi.on("user_bash", e => ({ result: { output: e.command, exitCode: 0, cancelled: false, truncated: false } }));`),
		);
		const start = (await s.emit("before_agent_start", { prompt: "p", systemPrompt: ["base"] })).result;
		expect(start.systemPrompt).toEqual(["base", "extra"]);
		expect(start.messages[0]).toMatchObject({ customType: "note", content: "hi" });
		expect((await s.emit("input", { text: "hello", source: "interactive" })).result).toMatchObject({ text: "HELLO" });
		expect((await s.emit("input", { text: "ping", source: "interactive" })).result).toMatchObject({ handled: true });
		expect((await s.emit("user_bash", { command: "ls", excludeFromContext: false, cwd: s.project })).result.result.output).toBe("ls");
	});

	test("an input handler that fails refuses the input, and one that hears of a request can leave it", async () => {
		const s = await session(
			extension(`pi.on("input", e => { if (e.text === "bad") throw new Error("broken"); });
				pi.on("before_provider_request", e => { if (e.payload.model === "a") e.payload.extra = 1; if (e.payload.model === "b") return { ...e.payload, more: 2 }; });`),
		);
		expect((await s.emit("input", { text: "good", source: "interactive" })).result).toEqual({});
		await expect(s.emit("input", { text: "bad", source: "interactive" })).rejects.toThrow("broken");
		expect((await s.emit("before_provider_request", { payload: { model: "x" } })).result).toBeUndefined();
		expect((await s.emit("before_provider_request", { payload: { model: "a" } })).result).toEqual({ model: "a", extra: 1 });
		expect((await s.emit("before_provider_request", { payload: { model: "b" } })).result).toEqual({ model: "b", more: 2 });
	});

	test("a failing handler is reported and the next one still runs", async () => {
		const s = await session(extension(`pi.on("turn_end", () => { throw new Error("broken"); }); pi.on("turn_end", () => pi.appendEntry("next", 1));`));
		await s.emit("turn_end", { turnIndex: 0, message: { role: "assistant", content: [] }, toolResults: [] });
		expect(await s.omb.note("ext.error")).toMatchObject({ session: s.id, event: "turn_end", error: "broken" });
		expect(entries(s)).toEqual([1]);
	});

	test("context sends only new messages in and only changed ones back", async () => {
		const s = await session(
			extension(`pi.on("context", e => ({ messages: [...e.messages.filter(m => m.content !== "secret"), { role: "user", content: "seen " + e.messages.length, timestamp: 0 }] }));`),
		);
		const user = (content: string) => ({ role: "user", content, timestamp: 0 });
		const first = await s.omb.request("ext.context", { session: s.id, keep: 0, messages: [user("a"), user("secret")] });
		expect(first.messages).toEqual([0, { message: user("seen 2"), perCall: true }]);
		const second = await s.omb.request("ext.context", { session: s.id, keep: 2, messages: [user("b")] });
		expect(second.messages).toEqual([0, 2, { message: user("seen 3"), perCall: true }]);
		const error = await s.omb.request("ext.context", { session: s.id, keep: 9, messages: [] }).catch(e => e);
		expect(error).toBeInstanceOf(HostError);
	});

	test("the parameters of an unchanged tool are the same object each time, the rest is the caller's own", async () => {
		let type = "object";
		const s = await session({
			...extension(`pi.registerCommand("go", { handler() { const [a, b] = pi.getAllTools(); const old = globalThis.old ?? []; pi.appendEntry("same", [a.parameters === old[0], b.parameters === old[1], a.description]); a.description = "mine"; globalThis.old = [a.parameters, b.parameters]; } });`),
			handlers: { "session.allTools": () => [{ name: "read", description: "Reads", parameters: { type } }, { name: "bash", description: "Runs", parameters: { type: "object" } }] },
		});
		const go = () => s.omb.request("command.run", { session: s.id, name: "go", args: "" });
		await go();
		await go();
		type = "string";
		await go();
		expect(entries(s)).toEqual([[false, false, "Reads"], [true, true, "Reads"], [false, true, "Reads"]]);
	});

	test("the event bus joins omb and extensions", async () => {
		const s = await session(extension(`pi.events.on("ask", data => pi.events.emit("answer", data + 1));`));
		const heard = Promise.withResolvers<Json>();
		await s.omb.request("bus.watch", { session: s.id, channel: "answer", listener: s.omb.fn(heard.resolve) });
		s.omb.notify("bus.emit", { session: s.id, channel: "ask", data: 1 });
		expect(await heard.promise).toBe(2);
	});
});

describe("tools", () => {
	test("are described, run with updates and added context, and drawn", async () => {
		const s = await session(
			extension(
				tool(
					"greet",
					`approval: "read",
					async execute(id, params, signal, onUpdate, ctx) {
						onUpdate({ content: [{ type: "text", text: "working" }] });
						ctx.addAdditionalContext?.("remember " + id);
						return { content: [{ type: "text", text: "hello " + params.text }], details: { n: 1 } };
					},
					renderCall(args, options, theme) { return "call " + args.text; },`,
				),
			),
		);
		const [described] = s.opened.extensions[0].tools;
		expect(described).toMatchObject({ name: "greet", description: "A tool", approval: "read", renderCall: true, renderResult: false });
		expect(described.parameters.properties.text).toEqual({ type: "string" });
		const updates: Json[] = [];
		const { result, additionalContext } = await s.omb.request("tool.run", {
			session: s.id,
			tool: "greet",
			toolCallId: "c9",
			params: { text: "you" },
			onUpdate: s.omb.fn(update => void updates.push(update)),
		});
		expect(result).toMatchObject({ content: text("hello you"), details: { n: 1 } });
		expect(updates).toMatchObject([{ content: text("working") }]);
		expect(additionalContext).toEqual(["remember c9"]);
		const { component } = await s.omb.request("render.toolCall", { session: s.id, tool: "greet", args: { text: "you" }, options: {} });
		const { rows } = await s.omb.request("ui.rows", { component, width: 20 });
		expect(rows.map(Bun.stripANSI).join("\n").trim()).toBe("call you");
		await s.omb.request("ui.dispose", { component });
	});

	test("arguments are validated by the tool's own schema", async () => {
		const s = await session(extension(`pi.registerTool({ name: "t", label: "t", description: "d", parameters: pi.zod.object({ text: pi.zod.enum(["x", "y"]) }), async execute() { return { content: [] }; } });`));
		const ask = (params: Json) => s.omb.request("tool.validate", { session: s.id, tool: "t", toolCallId: "1", params });
		expect(await ask({ text: "x" })).toEqual({ text: "x" });
		expect(await ask({ text: "z" }).catch(e => e)).toBeInstanceOf(HostError);
	});

	test("one registered later is announced", async () => {
		const s = await session(extension(`pi.on("session_start", () => { ${tool("later", `async execute() { return { content: [] }; }`)} });`));
		expect(s.opened.extensions[0].tools).toEqual([]);
		await s.emit("session_start", { reason: "startup" });
		const { extension: now } = await s.omb.note("ext.changed");
		expect(now.tools.map((t: Json) => t.name)).toEqual(["later"]);
	});

	test("a built-in tool the extension creates runs in omb", async () => {
		const s = await session({
			...extension(
				`const bash = createBashTool(process.cwd());
				pi.registerCommand("go", { async handler() { pi.appendEntry("r", (await bash.execute("x1", { command: "ls" })).content); } });`,
				`import { createBashTool } from "@mariozechner/pi-coding-agent";`,
			),
			handlers: {
				"tools.describe": () => ({ label: "Bash", description: "Runs", parameters: { type: "object", properties: {} } }),
				"tools.execute": ({ tool, toolCallId, params }) => ({ content: text(`${tool} ${toolCallId} ${params.command}`) }),
			},
		});
		expect(s.opened.errors).toEqual([]);
		await s.omb.request("command.run", { session: s.id, name: "go", args: "" });
		expect(entries(s)).toEqual([text("bash x1 ls")]);
	});

	test("custom tool files and custom command files", async () => {
		const s = await session({
			files: {
				"tools/hello/index.ts": `export default pi => ({ name: "hello", label: "Hello", description: "d", parameters: pi.zod.object({}), async execute() { return { content: [{ type: "text", text: "from " + pi.cwd }] }; } });`,
				"commands/say/index.ts": `export default api => ({ name: "say", description: "Says", execute(args) { return "say " + args.join("+"); } });`,
			},
		});
		const { params } = s.omb.sent.find(m => m.method === "session.open")!;
		const opened = await s.omb.request("session.open", {
			...params,
			session: "custom",
			customTools: [{ path: path.join(s.project, "tools/hello/index.ts") }],
			customCommands: [{ path: path.join(s.project, "commands/say/index.ts"), source: "project" }],
		});
		await s.omb.request("session.initialize", { session: "custom", mode: "print" });
		expect(opened.errors).toEqual([]);
		expect(opened.customCommands).toMatchObject([{ name: "say", description: "Says", source: "project" }]);
		const run = await s.omb.request("tool.run", { session: "custom", tool: "hello", toolCallId: "1", params: {} });
		expect(run.result.content).toEqual(text(`from ${s.project}`));
		expect(await s.omb.request("customCommand.run", { session: "custom", name: "say", args: ["a", "b"], rawArgs: "a b" })).toBe("say a+b");
	});
});

describe("registrations", () => {
	test("commands, completions, flags, shortcuts and what the session reads", async () => {
		const s = await session({
			...extension(`
				pi.registerFlag("deep", { type: "boolean", default: false, description: "Deep" });
				pi.registerShortcut("ctrl+shift+y", { description: "Y", handler: () => pi.appendEntry("key", pi.getFlag("deep")) });
				pi.registerCommand("model", {
					description: "Shows the model",
					getArgumentCompletions: prefix => ["alpha", "beta"].filter(v => v.startsWith(prefix)).map(value => ({ value, label: value })),
					async handler(args, ctx) {
						pi.appendEntry("m", [ctx.model.id, ctx.modelRegistry.find("test", args)?.name, ctx.modelRegistry.getAvailable().length, ctx.hasUI, ctx.cwd]);
						await pi.setModel(ctx.modelRegistry.find("test", args));
						pi.setThinkingLevel("high");
						await pi.sendUserMessage("next");
					},
				});`),
			handlers: { "session.setModel": () => true, "session.sendUserMessage": () => null },
		});
		const [described] = s.opened.extensions;
		expect(described.flags).toMatchObject([{ name: "deep", type: "boolean", default: false }]);
		expect(described.shortcuts).toMatchObject([{ shortcut: "ctrl+shift+y" }]);
		expect(await s.omb.request("command.complete", { session: s.id, name: "model", prefix: "b" })).toEqual([{ value: "beta", label: "beta" }]);
		await s.omb.request("command.run", { session: s.id, name: "model", args: "beta" });
		expect(entries(s)).toEqual([["alpha", "Beta", 1, false, s.project]]);
		expect(s.omb.log.find(m => m.method === "session.setModel").params.model).toMatchObject({ id: MODELS[1]!.id });
		expect(await s.omb.note("session.setThinkingLevel")).toMatchObject({ level: "high" });
		expect(s.omb.log.find(m => m.method === "session.sendUserMessage").params.content).toBe("next");
		await s.omb.request("session.setFlags", { session: s.id, flags: { deep: true } });
		await s.omb.request("shortcut.run", { session: s.id, shortcut: "ctrl+shift+y" });
		expect(entries(s).at(-1)).toBe(true);
	});

	test("the session's entries are read as they are now", async () => {
		const s = await session(extension(`pi.registerCommand("count", { handler: (args, ctx) => pi.appendEntry("n", ctx.sessionManager.getBranch().map(e => e.id)) });`));
		const count = () => s.omb.request("command.run", { session: s.id, name: "count", args: "" });
		await count();
		s.entries.push(
			{ type: "message", id: "a", parentId: null, timestamp: "2026-01-01T00:00:00.000Z", message: { role: "user", content: "x", timestamp: 0 } },
			{ type: "message", id: "b", parentId: "a", timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: "y", timestamp: 0 } },
		);
		s.touch();
		await count();
		expect(entries(s)).toEqual([[], ["a", "b"]]);
	});

	test("a provider reaches omb with its models and a stream function", async () => {
		const s = await session(
			extension(
				`pi.registerProvider("mine", {
					baseUrl: "http://127.0.0.1:9", apiKey: "KEY", api: "mine-api",
					models: [{ id: "m", name: "M", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 10, maxTokens: 5 }],
					streamSimple(model, context, options) {
						const stream = createAssistantMessageEventStream();
						const message = { role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 0 };
						queueMicrotask(() => {
							stream.push({ type: "start", partial: message });
							stream.push({ type: "done", reason: "stop", message: { ...message, content: [{ type: "text", text: context.messages[0].content }] } });
						});
						return stream;
					},
				});`,
				`import { createAssistantMessageEventStream } from "@oh-my-pi/pi-ai";`,
			),
		);
		const [provider] = s.opened.providers;
		expect(provider).toMatchObject({ name: "mine", config: { baseUrl: "http://127.0.0.1:9", models: [{ id: "m" }] } });
		const stream = Object.entries(provider.config).find(([name, value]) => /stream/i.test(name) && (value as Json)?.__rpc === "fn");
		expect(stream).toBeDefined();
	});

	test("startAsyncJob and startAgent run by omb calling back", async () => {
		const s = await session({
			...extension(
				`pi.registerCommand("go", { async handler(args, ctx) {
					ctx.startAsyncJob("count", async job => { await job.reportProgress("half"); return "done"; });
					const agent = await ctx.startAgent({ name: "helper", task: "t" }, async turn => { turn.setActivity("busy"); return "result of " + turn.cwd; });
					pi.appendEntry("agent", agent.id);
				} });`,
			),
			open: { features: { jobs: true, agents: true } },
			handlers: {
				"jobs.register": () => "job-1",
				"agents.start": () => ({ id: "Helper", jobId: "job-2" }),
				"agents.close": () => null,
			},
		});
		await s.omb.request("command.run", { session: s.id, name: "go", args: "" });
		expect(entries(s)).toEqual(["Helper"]);
		const job = s.omb.log.find(m => m.method === "jobs.register").params;
		const progress: Json[] = [];
		const ran = await s.omb.callFn(job.run, { jobId: "job-1", signal: s.omb.signal().tag, reportProgress: s.omb.fn(t => void progress.push(t)) });
		expect(ran).toBe("done");
		expect(progress[0]).toContain("half");
		const started = s.omb.log.find(m => m.method === "agents.start").params;
		const activity: Json[] = [];
		const turn = { cwd: "/w", signal: s.omb.signal().tag, setActivity: s.omb.fn(t => void activity.push(t)), append: s.omb.fn(() => {}) };
		expect(await s.omb.callFn(started.run, turn)).toBe("result of /w");
		expect(activity).toEqual(["busy"]);
	});
});
