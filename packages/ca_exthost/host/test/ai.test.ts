/** Model requests: what extensions ask of a model is sent by omb; what they serve themselves runs here. */
import { afterEach, describe, expect, test } from "bun:test";
import { AnswerError, type FakeOmb, type Json } from "./fake-omb";
import { openSession, type SessionOptions, type TestSession } from "./session";

const open: TestSession[] = [];
afterEach(async () => {
	for (const started of open.splice(0)) await started.omb.stop();
});

/** A session whose command `go` runs `body` with pi-ai's functions in scope as `ai`. */
async function session(body: string, handlers: SessionOptions["handlers"] = {}): Promise<TestSession> {
	const started = await openSession({
		files: {
			"ext.ts": `import * as ai from "@oh-my-pi/pi-ai";
				import { streamAnthropic, wrapFetchForCch } from "@oh-my-pi/pi-ai/providers/anthropic";
				const context = { systemPrompt: ["s"], messages: [{ role: "user", content: "hi", timestamp: 1 }] };
				export default pi => pi.registerCommand("go", { handler: async (args, ctx) => {
					const model = ctx.model; const say = data => pi.appendEntry("e", data);
					${body}
				} });`,
		},
		extensions: ["ext.ts"],
		handlers,
	});
	open.push(started);
	expect(started.opened.errors).toEqual([]);
	return started;
}
const go = (s: TestSession) => s.omb.request("command.run", { session: s.id, name: "go", args: "" });
const said = (s: TestSession) => s.omb.notes.filter(n => n.method === "session.appendEntry").map(n => n.params.data);

const usage = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 3, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const message = (content: Json[], more: Json = {}) => ({
	role: "assistant", content, api: "openai-completions", provider: "test", model: "alpha", usage, stopReason: "stop", timestamp: 2, ...more,
});
/** Sends events in order, each after the host took the one before. */
async function send(omb: FakeOmb, onEvent: Json, events: Json[]): Promise<void> {
	for (const event of events) await omb.callFn(onEvent, event);
}

const EVENTS = [
	{ type: "start", message: message([]) },
	{ type: "thinking_start", contentIndex: 0, block: { type: "thinking", thinking: "" } },
	{ type: "thinking_delta", contentIndex: 0, delta: "hm" },
	{ type: "thinking_end", contentIndex: 0, block: { type: "thinking", thinking: "hm", thinkingSignature: "sig" } },
	{ type: "text_start", contentIndex: 1, block: { type: "text", text: "" } },
	{ type: "text_delta", contentIndex: 1, delta: "Hel" },
	{ type: "text_delta", contentIndex: 1, delta: "lo" },
	{ type: "text_end", contentIndex: 1, block: { type: "text", text: "Hello" } },
	{ type: "toolcall_start", contentIndex: 2, block: { type: "toolCall", id: "c", name: "read", arguments: {} } },
	{ type: "toolcall_delta", contentIndex: 2, delta: '{"path":"a"}' },
	{ type: "toolcall_end", contentIndex: 2, block: { type: "toolCall", id: "c", name: "read", arguments: { path: "a" } } },
];

describe("requests", () => {
	test("a streamed answer arrives event by event, with the message so far rebuilt", async () => {
		const final = message(EVENTS.filter(e => e.type.endsWith("_end")).map(e => (e as Json).block), { stopReason: "toolUse" });
		const s = await session(
			`const stream = ai.streamSimple(model, context, { reasoning: "low", apiKey: "k" });
			for await (const e of stream) say([e.type, e.delta ?? e.content ?? e.toolCall?.name ?? null, e.partial?.content.map(b => b.text ?? b.thinking ?? JSON.stringify(b.arguments)).join("|") ?? null]);
			say(await stream.result());`,
			{
				"ai.stream": async ({ onEvent }, omb) => {
					await send(omb, onEvent, [...EVENTS, { type: "done", reason: "toolUse", message: final }]);
					return final;
				},
			},
		);
		await go(s);
		const events = said(s);
		expect(events.pop()).toMatchObject({ stopReason: "toolUse", content: [{ thinking: "hm" }, { text: "Hello" }, { arguments: { path: "a" } }] });
		expect(events).toEqual([
			["start", null, ""],
			["thinking_start", null, ""],
			["thinking_delta", "hm", "hm"],
			["thinking_end", "hm", "hm"],
			["text_start", null, "hm|"],
			["text_delta", "Hel", "hm|Hel"],
			["text_delta", "lo", "hm|Hello"],
			["text_end", "Hello", "hm|Hello"],
			["toolcall_start", null, "hm|Hello|{}"],
			["toolcall_delta", '{"path":"a"}', 'hm|Hello|{"path":"a"}'],
			["toolcall_end", "read", 'hm|Hello|{"path":"a"}'],
			["done", null, null],
		]);
		const { params } = s.omb.log.find(m => m.method === "ai.stream");
		expect(params).toMatchObject({ function: "streamSimple", model: { id: "alpha" }, context: { messages: [{ content: "hi" }] }, options: { reasoning: "low", apiKey: "k" } });
		expect(params.api).toBeUndefined();
	});

	test("an error event in the middle ends the stream with that message", async () => {
		const failed = message([{ type: "text", text: "Hel" }], { stopReason: "error", errorMessage: "overloaded" });
		const s = await session(`const m = await ai.completeSimple(model, context); say([m.stopReason, m.errorMessage, m.content[0].text]);`, {
			"ai.stream": async ({ onEvent }, omb) => {
				await send(omb, onEvent, [EVENTS[0], EVENTS[1], { type: "error", reason: "error", message: failed }]);
				return failed;
			},
		});
		await go(s);
		expect(said(s)).toEqual([["error", "overloaded", "Hel"]]);
	});

	test("an error answer in the middle is thrown where the stream is read", async () => {
		const s = await session(
			`const seen = []; try { for await (const e of ai.stream(model, context, {})) seen.push(e.type); } catch (error) { say([seen, error.name, error.message, error.status]); }`,
			{
				"ai.stream": async ({ onEvent }, omb) => {
					await send(omb, onEvent, EVENTS.slice(0, 2));
					throw new AnswerError({ code: -32000, message: "refused", data: { __rpc: "err", name: "ProviderHttpError", message: "refused", props: { status: 403 } } });
				},
			},
		);
		await go(s);
		expect(said(s)).toEqual([[["start", "thinking_start"], "ProviderHttpError", "refused", 403]]);
	});

	test("the extension's abort reaches omb, and omb's answer ends the stream", async () => {
		const s = await session(
			`const c = new AbortController(); const stream = ai.streamSimple(model, context, { signal: c.signal });
			for await (const e of stream) { if (e.type === "text_delta") c.abort(new Error("enough")); }
			say([(await stream.result()).stopReason]);`,
			{
				"ai.stream": async ({ onEvent, options }, omb) => {
					await send(omb, onEvent, [EVENTS[0], EVENTS[4]!].map(e => ({ ...e!, ...("contentIndex" in e! ? { contentIndex: 0 } : {}) })));
					await omb.callFn(onEvent, { type: "text_delta", contentIndex: 0, delta: "x" });
					const abort = await omb.until(() => omb.log.find(m => m.method === "$/abort" && m.params.id === options.signal.id));
					expect(abort.params.reason).toMatchObject({ message: "enough" });
					const aborted = message([], { stopReason: "aborted" });
					await omb.callFn(onEvent, { type: "error", reason: "aborted", message: aborted });
					return aborted;
				},
			},
		);
		await go(s);
		expect(said(s)).toEqual([["aborted"]]);
	});

	test("two requests at once keep their events apart", async () => {
		const both = Promise.withResolvers<void>();
		let running = 0;
		const s = await session(
			`const ask = async content => (await ai.complete(model, { messages: [{ role: "user", content, timestamp: 1 }] })).content[0].text;
			say(await Promise.all([ask("one"), ask("two")]));`,
			{
				"ai.stream": async ({ onEvent, context }, omb) => {
					if (++running === 2) both.resolve();
					await both.promise;
					const text = `re ${context.messages[0].content}`;
					await omb.callFn(onEvent, { type: "start", message: message([]) });
					await omb.callFn(onEvent, { type: "text_start", contentIndex: 0, block: { type: "text", text: "" } });
					for (const delta of text) await omb.callFn(onEvent, { type: "text_delta", contentIndex: 0, delta });
					const final = message([{ type: "text", text }]);
					await omb.callFn(onEvent, { type: "done", reason: "stop", message: final });
					return final;
				},
			},
		);
		await go(s);
		expect(said(s)).toEqual([["re one", "re two"]]);
	});

	test("a function for one API names it, whatever the model says", async () => {
		const s = await session(`say((await streamAnthropic({ ...model, api: "my-api" }, context, { thinkingEnabled: true }).result()).content);`, {
			"ai.stream": async ({ api, function: name, model, options }) => message([{ type: "text", text: [name, api, model.api, options.thinkingEnabled].join() }]),
		});
		await go(s);
		expect(said(s)[0][0].text).toBe("stream,anthropic-messages,my-api,true");
	});

	test("images and embeddings are one request with one answer, through the caller's fetch if it gave one", async () => {
		const s = await session(
			`const image = await ai.generateImage(model, { prompt: "a cat" }, { apiKey: "k", fetch: async (url, init) => new Response("from " + url + " " + init.method) });
			const { embeddings } = await ai.embed(model, { input: "x", encodingFormat: "float" }, { apiKey: "k" });
			say([image.text, embeddings[0].embedding]);`,
			{
				"ai.call": async ({ function: name, request, options }, omb) => {
					if (name === "embed") return { embeddings: [{ index: 0, embedding: [0.5] }], model: "m", usage };
					const head = await omb.callFn(options.fetchOnWorker, { url: "http://x/", method: "POST", headers: [], redirect: "follow" });
					const chunk = await omb.callFn(head.body.read);
					return { images: [], text: `${name} ${request.prompt} ${Buffer.from(chunk.v, "base64")}`, usage };
				},
			},
		);
		await go(s);
		expect(said(s)).toEqual([["generateImage a cat from http://x/ POST", [0.5]]]);
	});

	test("what belongs to a provider's implementation or passes for its client refuses by name", async () => {
		const s = await session(
			`const { setBedrockProviderModule } = await import("@oh-my-pi/pi-ai/providers/register-builtins");
			for (const use of [() => wrapFetchForCch(fetch), () => setBedrockProviderModule({})]) try { use(); } catch (error) { say([error.name, error.message]); }`,
		);
		await go(s);
		const [disguise, provider] = said(s);
		expect(disguise).toEqual(["DisguiseExportError", expect.stringContaining('"wrapFetchForCch"')]);
		expect(disguise[1]).toContain("on purpose");
		expect(provider).toEqual(["ProviderExportError", expect.stringContaining('"setBedrockProviderModule"')]);
	});

	test("client identities other than Claude Code's are upstream's", async () => {
		const s = await session(
			`const { cursorClientHeaders } = await import("@oh-my-pi/pi-catalog/wire/cursor");
			const { COPILOT_API_HEADERS } = await import("@oh-my-pi/pi-catalog/wire/github-copilot");
			const { clinePassClientHeaders } = await import("@oh-my-pi/pi-catalog/wire/cline-pass");
			const { getClaudeCodeUserAgent } = await import("@oh-my-pi/pi-ai/providers/claude-code-fingerprint");
			say([cursorClientHeaders("k"), COPILOT_API_HEADERS, clinePassClientHeaders()["User-Agent"]]);
			try { getClaudeCodeUserAgent(); } catch (error) { say(error.name); }`,
		);
		await go(s);
		expect(said(s)).toEqual([
			[
				{ "content-type": "application/proto", authorization: "Bearer k", "x-cursor-client-type": "cli", "x-cursor-client-version": "cli-2026.09.02-c22c1a3", "x-ghost-mode": "true" },
				{ "User-Agent": "copilot/1.0.82", "Editor-Version": "copilot/1.0.82", "Copilot-Integration-Id": "copilot-developer-cli", "Copilot-Harness-Id": "copilot-sdk", "Openai-Intent": "conversation-agent", "X-GitHub-Api-Version": "2026-08-01" },
				"Cline/3.0.58",
			],
			"DisguiseExportError",
		]);
	});

	test("a built-in provider's login is omb's", async () => {
		const s = await session(`const { getProviderDefinition } = ai; try { await getProviderDefinition("anthropic").login({}); } catch (error) { say(error.message); }`);
		await go(s);
		expect(said(s)[0]).toContain("runs in omb");
	});
});

describe("providers of extensions", () => {
	const PROVIDER = `streamSimple(model, context, options) {
		const stream = ai.createAssistantMessageEventStream();
		const partial = { role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id, usage: ${JSON.stringify(usage)}, stopReason: "stop", timestamp: 0 };
		(async () => {
			stream.push({ type: "start", partial });
			partial.content.push({ type: "text", text: "" });
			stream.push({ type: "text_start", contentIndex: 0, partial });
			for (const delta of ["a", "b"]) { partial.content[0].text += delta; stream.push({ type: "text_delta", contentIndex: 0, delta, partial }); }
			if (context.messages[0].content === "wait") {
				await new Promise(r => options.signal.addEventListener("abort", r, { once: true }));
				partial.stopReason = "aborted"; partial.errorMessage = options.signal.reason.message;
				return stream.push({ type: "error", reason: "aborted", error: partial });
			}
			stream.push({ type: "text_end", contentIndex: 0, content: "ab", partial });
			stream.push({ type: "done", reason: "stop", message: partial });
		})();
		return stream;
	}`;
	async function provider(): Promise<{ s: TestSession; run(content: string, options?: Json): { events: Json[]; answer: Promise<Json> } }> {
		const s = await openSession({
			files: {
				"ext.ts": `import * as ai from "@oh-my-pi/pi-ai";
					export default pi => pi.registerProvider("mine", { baseUrl: "http://127.0.0.1:9", apiKey: "KEY", api: "mine-api",
						models: [{ id: "m", name: "M", reasoning: false, input: ["text"], cost: ${JSON.stringify(usage.cost)}, contextWindow: 10, maxTokens: 5 }], ${PROVIDER} });`,
			},
			extensions: ["ext.ts"],
		});
		open.push(s);
		const { streamOnMain } = s.opened.providers[0].config;
		return {
			s,
			run(content, options = {}) {
				const events: Json[] = [];
				const context = { messages: [{ role: "user", content, timestamp: 0 }] };
				const answer = s.omb.callFn(streamOnMain, { id: "m", provider: "mine", api: "mine-api" }, context, options, s.omb.fn(event => void events.push(event)));
				return { events, answer };
			},
		};
	}

	test("stream to omb, each event with only what is new", async () => {
		const { run } = await provider();
		const { events, answer } = run("hi");
		expect((await answer).content).toEqual([{ type: "text", text: "ab" }]);
		expect(events.map(e => [e.type, e.delta ?? e.block?.text ?? null, "partial" in e])).toEqual([
			["start", null, false],
			// Its events name one message that it goes on filling, so this may be ahead. omb takes what begins as empty (`write_event`).
			["text_start", expect.any(String), false],
			["text_delta", "a", false],
			["text_delta", "b", false],
			["text_end", "ab", false],
			["done", null, false],
		]);
	});

	test("stop when omb aborts", async () => {
		const { s, run } = await provider();
		const signal = s.omb.signal();
		const { events, answer } = run("wait", { signal: signal.tag });
		await s.omb.until(() => events.length === 4);
		signal.abort({ __rpc: "err", name: "AbortError", message: "user left" });
		expect(await answer).toMatchObject({ stopReason: "aborted", errorMessage: "user left" });
		expect(events.at(-1)).toMatchObject({ type: "error", reason: "aborted" });
	});

	test("an API registered for this process answers here", async () => {
		const s = await openSession({
			files: {
				"ext.ts": `import * as ai from "@oh-my-pi/pi-ai";
					ai.registerCustomApi("local-api", { ${PROVIDER} }.streamSimple, "ext");
					export default pi => pi.registerCommand("go", { async handler(args, ctx) {
						const key = async () => "resolved";
						pi.appendEntry("e", (await ai.completeSimple({ ...ctx.model, api: "local-api", identity: { class: "unknown" } }, { messages: [{ role: "user", content: "hi", timestamp: 0 }] }, { apiKey: key })).content[0].text);
					} });`,
			},
			extensions: ["ext.ts"],
		});
		open.push(s);
		await go(s);
		expect(said(s)).toEqual(["ab"]);
		expect(s.omb.log.some(m => m.method === "ai.stream")).toBe(false);
	});
});
