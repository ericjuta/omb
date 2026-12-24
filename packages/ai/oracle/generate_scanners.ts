/** Calls of its own for the recordings `scanners` and `streams`: markup, code marks and prose in random order and random pieces. */
import "./offline_only";
import { test } from "bun:test";
import { DeepSeekInbandScanner } from "../src/dialect/deepseek";
import { createInbandScanner } from "../src/dialect/factory";
import { KimiInbandScanner } from "../src/dialect/kimi";
import { MarkupHealingScanner } from "../src/utils/stream-markup-healing";
import { wrapInbandToolStream } from "../src/dialect/owned-stream";
import type { AssistantMessage, AssistantMessageEvent } from "../src/types";
import { AssistantMessageEventStream } from "../src/utils/event-stream";
import { wrapLeakedThinkingStream } from "../src/utils/leaked-thinking-stream";
import { one, pick } from "./random";

const PROSE = ["Hello ", "a < b", "\n", "\n\n", "  ", "`", "``", "```", "```ts\n", "é𝄞 ", "word", "<br/>", "<", ">", "x\u00a0y", "｜", "Use `", "` here", "\r\n", "<thinking>", "</thinking>", "\u3000"];
const JSON_TEXT = ['{"path":"a.ts"}', "{}", '{"a":"<｜tool_call_end｜>"}', '{"a":[1,2', "}", '"b"}', '{"n":1,"s":"x"} ', "", "not json", '{"text":"a\nb"}'];

const DEEPSEEK = [
	"<｜tool▁calls▁begin｜>", "<｜tool▁calls▁end｜>", "<｜tool▁call▁begin｜>", "<｜tool▁call▁end｜>", "<｜tool▁sep｜>", "<｜tool_calls_begin｜>", "<tool_call_begin｜>", "<｜tool_call_end>", "<｜tool_sep｜>", "<｜tool▁call_end｜>",
	"<｜tool_calls_end｜>", "<tool_call_begin>", "<think>", "</think>", "<｜Assistant｜>", "<｜User>", "<｜end▁of▁sentence｜>", "<|EOT|>", "<｜▁pad▁｜>", "<｜unknown｜>", "<｜constructor｜>", "function", "read", "```json\n", "\n```",
	"<｜DSML｜tool_calls>", "</｜DSML｜tool_calls>", "<|DSML|tool_calls>", "</|DSML|tool_calls>", '<｜DSML｜invoke name="read">', "</｜DSML｜invoke>", '<|DSML|invoke name="grep" x="1">', "</|DSML|invoke>", "<｜DSML｜invoke>",
	'<｜DSML｜parameter name="path" string="true">', "</｜DSML｜parameter>", '<｜DSML｜parameter name="limit" string="false">', '<|DSML|parameter name="q">', "</|DSML|parameter>", "12", "a.ts",
];
const KIMI = ["<|tool_calls_section_begin|>", "<|tool_calls_section_end|>", "<|tool_call_begin|>", "<|tool_call_end|>", "<|tool_call_argument_begin|>", "functions.read:0", "grep:1", "<think>", "</think>", " junk "];
const QWEN = [
	"<tool_calls>", "</tool_calls>", "<tool_call>", "</tool_call>", "<function=read>", "</function>", "</function=read>", "<parameter=path>", "</parameter>", "<parameter=limit>", '<read path="a.ts" limit=\'3\'/>', "<grep />", "12", "a.ts", "\n",
	'{"name":"read","arguments":{"path":"a"}}', '{"name": "read", "arguments": "{\\"limit\\": 1}"}', '{"name":""}',
];
/** Whole calls, so that not everything is broken. */
const WHOLE = {
	dsml: [
		'<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>read<｜tool▁sep｜>{"path":"a"}<｜tool▁call▁end｜><｜tool▁calls▁end｜>',
		'<｜tool▁call▁begin｜>function<｜tool▁sep｜>read\n```json\n{"path":"a"}\n```<｜tool▁call▁end｜>',
		'<｜DSML｜tool_calls>\n<｜DSML｜invoke name="read">\n<｜DSML｜parameter name="path" string="true">a</｜DSML｜parameter>\n<｜DSML｜parameter name="n" string="false">[1]</｜DSML｜parameter>\n</｜DSML｜invoke>\n</｜DSML｜tool_calls>',
		'\n<｜DSML｜invoke name="read">\n<｜DSML｜parameter name="path">a</｜DSML｜parameter>\n</｜DSML｜invoke>\n</｜DSML｜tool_calls>',
		'read\n<｜DSML｜parameter name="path">a</｜DSML｜parameter>\n</｜DSML｜invoke>\n</｜DSML｜tool_calls>',
	],
	kimi: ['<|tool_calls_section_begin|><|tool_call_begin|>functions.read:0<|tool_call_argument_begin|>{"path":"a"}<|tool_call_end|><|tool_calls_section_end|>'],
	qwen: ["<tool_call>\n<function=read>\n<parameter=path>\n12\n</parameter>\n<parameter=limit>\n12\n</parameter>\n</function>\n</tool_call>", '<tool_calls>\n<read path="a"/>\n</tool_calls>'],
};
/** Written in two parts for the readers to whom the whole means something. */
const NS = `${"ant"}ml:`;
/** Marks of the other dialects, whole calls among them. */
const OTHERS: Record<string, string[]> = {
	anthropic: [
		"<function_calls>", "</function_calls>", "<tool_calls>", '<invoke name="read">', "</invoke>", '<parameter name="path">', "</parameter>", '<parameter name="limit" string="false">', '<parameter name="limit">', "<INVOKE name='grep'>", '<parameter name=path/>',
		`<${NS}invoke name="read">`, `</${NS}invoke>`, `<${NS}parameter name="path">`, `</${NS}parameter>`, `<${NS}function_calls>`, `</${NS}function_calls>`, "<thinking>", "</thinking>", "<think>", "</think>", "<scratchpad>", "12", "a.ts", "< invoke", "<x:thinking>", "</x:thinking>",
		'<function_calls>\n<invoke name="read">\n<parameter name="path">a</parameter>\n<parameter name="limit">[1]</parameter>\n</invoke>\n</function_calls>', "<function_results>", "<tool_call>", "</tool_call>", "<minimax:tool_call>", "</minimax:tool_call>",
	],
	hermes: ["<tool_call>", "</tool_call>", "<think>", "</think>", '{"name": "read", "arguments": {"path": "a"}}', '{"name":"read","arguments":"{\\"limit\\":2}"}', '{"name":""}', '<tool_call>\n{"name": "grep", "arguments": {}}\n</tool_call>'],
	gemini: [
		"```tool_code", "```", "```tool_code\n", "\n```", "```thinking\n", "print(", "default_api.read(", "read(", 'path="a.ts"', "limit=3", ", ", ")", "[", "]", "'x\\n\\x41\\u00e9'", 'r"\\d"', '"""a\nb"""', "# note\n", "True", "None", "{'a': 1, \"b\": [2, 3.5]}", "k=",
		'```tool_code\ndefault_api.read(path="a", limit=-1.5e3)\n```', "```tool_code\n[read(path='b'), grep(q={'x': None})]\n```",
	],
	gemma: [
		"<|tool_call>", "<tool_call|>", "call:read{", "}", 'path:<|"|>a.ts<|"|>', "limit:3", ",", '<|"|>', "[1,2,{x:true}]", "<|channel>thought\n", "<channel|>", "x:", '<|tool_call>call:read{path:<|"|>a}<tool_call|><|"|>,limit:null}<tool_call|>', "<|tool_call>call: grep {}<tool_call|>",
	],
	glm: [
		"<tool_call>", "</tool_call>", "read", "read\n", "<arg_key>", "</arg_key>", "<arg_value>", "</arg_value>", "path", "limit", "12", "a.ts", "<think>", "</think>", "<tool_response>", "</tool_response>", '"q"',
		"<tool_call>read\n<arg_key>path</arg_key>\n<arg_value>12</arg_value>\n<arg_key>limit</arg_key>\n<arg_value>12</arg_value>\n</tool_call>", "<tool_call>read<arg_key>path</arg_key><arg_value>a</tool_call>",
	],
	harmony: [
		"<|start|>", "<|end|>", "<|message|>", "<|channel|>", "<|constrain|>", "<|return|>", "<|call|>", "assistant", "commentary to=functions.read", "analysis", "final", " json", '{"path":"a"}', "to=read ",
		'<|start|>assistant<|channel|>commentary to=functions.read<|constrain|>json<|message|>{"path":"a"}<|call|>', "<|channel|>analysis<|message|>hm<|end|>",
	],
};
const FAMILY: Record<string, string> = { minimax: "anthropic", xml: "anthropic", qwen3: "hermes" };
const TOOLS = [{ name: "read", description: "", parameters: { type: "object", properties: { path: { type: "string" }, limit: { type: "number" } } } }];

/** Cuts a text at random places between characters. */
function pieces(text: string): string[] {
	const chars = [...text];
	const size = one([1, 3, 8, 40]);
	const out: string[] = [];
	for (let at = 0; at < chars.length;) {
		const n = 1 + pick(size);
		out.push(chars.slice(at, at + n).join(""));
		at += n;
	}
	return out;
}

function reply(pattern: "dsml" | "kimi" | "qwen" | undefined): string {
	const marks = pattern === "dsml" ? DEEPSEEK : pattern === "kimi" ? KIMI : pattern === "qwen" ? QWEN : ["<think>", "</think>"];
	return Array.from({ length: 1 + pick(12) }, () => (pick(4) === 0 ? one(PROSE) : pattern && pick(4) === 0 ? one(WHOLE[pattern]) : pick(6) === 0 ? one(JSON_TEXT) : one(marks))).join("");
}

function run(scanner: { feed(text: string): unknown; flush(): unknown }, text: string): void {
	for (const piece of pieces(text)) scanner.feed(piece);
	scanner.flush();
}

test("scanners", () => {
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 4000); i++) {
		const pattern = one(["dsml", "dsml", "kimi", "qwen", undefined] as const);
		const text = reply(pattern);
		if (pattern === "dsml") run(new DeepSeekInbandScanner({ parseThinking: pick(3) !== 0 }), text);
		if (pattern === "kimi") run(new KimiInbandScanner({ parseThinking: pick(3) !== 0 }), text);
		const dialect = one(["anthropic", "anthropic", "minimax", "xml", "hermes", "qwen3", "gemini", "gemma", "glm", "harmony", "deepseek", "kimi"]);
		const marks = OTHERS[FAMILY[dialect] ?? dialect] ?? (dialect === "kimi" ? KIMI : DEEPSEEK);
		const written = Array.from({ length: 1 + pick(14) }, () => (pick(5) === 0 ? one(PROSE) : pick(8) === 0 ? one(JSON_TEXT) : one(marks))).join("");
		run(createInbandScanner(dialect as never, { tools: TOOLS as never, ...one([{}, { parseThinking: true }, { parseThinking: true }, { parseThinking: false }]) }), written);
		run(new MarkupHealingScanner({ toolCallPattern: pattern, context: { tools: TOOLS as never }, impliedOpen: pick(4) === 0, reasoning: pick(4) !== 0, callsRun: pick(6) !== 0 }), text);
	}
}, 600_000);

/** A reply whose text and reasoning have such markup in them, sometimes with a real call beside it. */
function play(inner: AssistantMessageEventStream, written: () => string): void {
	const partial = {
		role: "assistant", content: [] as Record<string, unknown>[], api: "a", provider: "p", model: "m", stopReason: "stop", timestamp: 1,
		usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	} as unknown as AssistantMessage;
	const send = (event: object) => inner.push({ ...event, partial } as unknown as AssistantMessageEvent);
	const blocks = partial.content as unknown as Record<string, unknown>[];
	send({ type: "start" });
	for (let index = 0; index < 1 + pick(3); index++) {
		const kind = one(["text", "text", "text", "thinking", "toolcall"]);
		if (kind === "toolcall") {
			const call = { type: "toolCall", id: `c${index}`, name: one(["read", "grep", ""]), arguments: {} as Record<string, unknown> };
			blocks.push(call);
			send({ type: "toolcall_start", contentIndex: index });
			send({ type: "toolcall_delta", contentIndex: index, delta: '{"path":"a"}' });
			call.arguments = { path: "a" };
			send({ type: "toolcall_end", contentIndex: index, toolCall: call });
			partial.stopReason = "toolUse";
			continue;
		}
		const block: Record<string, unknown> = { type: kind, [kind]: "" };
		blocks.push(block);
		send({ type: `${kind}_start`, contentIndex: index });
		for (const delta of pieces(written())) {
			block[kind] += delta;
			send({ type: `${kind}_delta`, contentIndex: index, delta });
		}
		send({ type: `${kind}_end`, contentIndex: index, content: block[kind] });
	}
	if (pick(12) === 0) inner.push({ type: "error", reason: "error", error: { ...partial, stopReason: "error", errorMessage: "cut" } } as unknown as AssistantMessageEvent);
	else inner.push({ type: "done", reason: partial.stopReason, message: partial } as unknown as AssistantMessageEvent);
}

test("streams", async () => {
	for (let i = 0; i < Number(process.env.RECORD_COUNT ?? 4000); i++) {
		const dialect = one(["anthropic", "minimax", "xml", "hermes", "qwen3", "gemini", "gemma", "glm", "harmony", "deepseek", "kimi"]);
		const marks = OTHERS[FAMILY[dialect] ?? dialect] ?? (dialect === "kimi" ? KIMI : DEEPSEEK);
		const written = () => Array.from({ length: 1 + pick(8) }, () => (pick(3) === 0 ? one(PROSE) : one(marks))).join("");
		const inner = new AssistantMessageEventStream();
		const pattern = one(["dsml", "kimi", "qwen", undefined] as const);
		const outer = pick(2) === 0 ? wrapInbandToolStream(inner, TOOLS as never, dialect as never, undefined, pick(2) === 0) : wrapLeakedThinkingStream(inner, { ...(pattern ? { toolCallPattern: pattern } : {}), context: { messages: [], tools: TOOLS as never } });
		play(inner, pattern && pick(2) === 0 ? () => reply(pattern) : written);
		for await (const _ of outer) { /* read to the end */ }
	}
}, 600_000);
