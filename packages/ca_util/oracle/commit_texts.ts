// Records what upstream does with the texts of `omp commit` and with the choice of a tool, as lines of
// `[function, input, output]`:
//   ../../scripts/offline bun oracle/commit_texts.ts <upstream checkout> > fixtures/commit_texts.jsonl
// The model of the message generator is a function that keeps the request and gives the reply of the case.
import * as path from "node:path";
import { plugin } from "bun";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const upstream = path.resolve(process.argv[2]!);
const agent = path.join(upstream, "packages/coding-agent/src");
let request: string | undefined;
let reply: unknown[] = [];
const stubs: Record<string, object> = {
	"@oh-my-pi/pi-ai": {
		completeSimple: async (_model: unknown, context: { messages: { content: string }[] }) => {
			request = context.messages[0]!.content;
			return { stopReason: "stop", content: reply };
		},
		retryTransientCompletion: (run: () => unknown) => run(),
	},
	"@oh-my-pi/pi-catalog/compat/behavior": { roleDefaultModels: () => ({ smol: [] }) },
	"@oh-my-pi/pi-utils": { logger: { debug() {} }, prompt: { render: (text: string) => text } },
};
const local: Record<string, string> = {
	"config/auxiliary-model-policy.ts": "export const cfgOffline = { get: () => false };",
	"config/model-resolver.ts": "export const getModelMatchPreferences = () => ({}); export const resolveModelRoleValue = () => ({});",
	"session/model-usage-journal.ts": "export const journalCompletion = () => undefined;",
	"thinking/levels.ts": "export const concreteThinkingLevel = () => undefined; export const toReasoningEffort = () => undefined;",
};
plugin({
	name: "workspace",
	setup(build) {
		for (const [name, exports] of Object.entries(stubs)) build.module(name, () => ({ exports, loader: "object" }));
		build.module("@oh-my-pi/pi-ai/utils/tool-choice", async () => ({ exports: await import(path.join(upstream, "packages/ai/src/utils/tool-choice.ts")), loader: "object" }));
		build.onLoad({ filter: /\/(auxiliary-model-policy|model-resolver|model-usage-journal|levels)\.ts$/ }, ({ path: file }) => ({ contents: local[path.relative(agent, file)]!, loader: "ts" }));
	},
});
const { generateCommitMessage } = await import(path.join(agent, "utils/commit-message-generator.ts"));
const utils = await import(path.join(agent, "commit/utils.ts"));
const { buildNamedToolChoice, isToolChoiceActive } = await import(path.join(agent, "utils/tool-choice.ts"));

const out = (name: string, input: unknown, output: unknown) => console.log(JSON.stringify([name, input, output ?? null]));
const registry = { getAvailable: () => [{ provider: "p", id: "m" }], getApiKey: async () => "k", resolver: () => undefined };
const generate = async (diff: string, content: unknown[]) => {
	request = undefined;
	reply = content;
	return generateCommitMessage(diff, registry, { getModelRole: () => undefined });
};
const text = (t: string) => ({ type: "text", text: t });

const file = (name: string, body = "+x") => `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -1 +1 @@\n${body}`;
const diffs = [
	"", " \n\t", file("src/a.ts"), file("bun.lock"), file("bun.lockb"), file("package-lock.json"), file("pnpm-lock.yaml"), file("yarn-lock.yml"), file("x.locked"),
	`${file("a.ts")}\n${file("Cargo.lock", "+l1\n+l2")}\n${file("b.ts")}\n`, `${file("Cargo.lock")}\n`, "diff --git a/odd\n+kept", `${file("Cargo.lock")}\ndiff --git broken\n+kept`,
	"diff --git a/x b/y.lock b/z\n+gone", "no header\n+x", `${file("a.ts", "+ü漢")}\r\n+cr`,
	file("a.ts", `+${"x".repeat(5000)}`), file("a.ts", `+${"漢".repeat(4100)}`), "a".repeat(4000), "a".repeat(4001), `${"a".repeat(3998)}😀b`, `${file("a.lock", "y".repeat(9000))}\n${file("b.ts")}`,
	`${" ".repeat(4100)}x`,
];
for (const diff of diffs) {
	await generate(diff, [text("m")]);
	out("request", diff, request);
}
const replies = [
	"", "  \n", "Fix it", "Fix it.", " Fix it. \n", "`Fix it`", "\"Fix it.\"", "'Fix it'.", "\"Fix it", "Fix it'", "``Fix``", "Fix it..", "\"", ".", "\"\"", "\".\"", "Subject\n\nBody line.\n", "Say \"hi\"", "ü.", "\u00a0x.\ufeff",
	"feat: a `b`.", "`",
];
for (const r of replies) out("reply", [text(r)], await generate("x", [text(r)]));
for (const content of [[text("a"), { type: "thinking", thinking: "no" }, text(" b.")], [{ type: "thinking", thinking: "no" }], []]) out("reply", content, await generate("x", content));

const attempt = (run: () => unknown) => {
	try {
		return run();
	} catch {
		return "failed";
	}
};
for (const t of ["{}", " {\"a\": [1, \"}\"]}\n", "Here: {\"a\": {\"b\": 1}} done", "```json\n{\"a\": 1}\n```", "none", "", "} {", "{\"a\": 1", "{a: 1}", "x {\"a\": 1} y {\"b\": 2}", "[1]", "[{\"a\": 1}]", "{\"a\": 1} {\"b\": 2}"])
	out("json", t, attempt(() => utils.parseJsonPayload(t)));
for (const c of [[text(" a"), { type: "toolCall", id: "1", name: "n", arguments: {} }, text("b \n")], [text("  ")], []]) out("text", c, utils.extractTextContent({ content: c }));
for (const entries of [
	[], [{ path: "a.ts", added: 1, removed: 0 }], [{ path: "a.ts", added: 0, removed: 1 }, { path: "b c.ts", added: 41, removed: 40 }], [{ path: "x.png", added: null, removed: null }], [{ path: "ü", added: 100, removed: 200 }, { path: "z", added: 0, removed: 0 }],
]) out("stat", entries, utils.renderStat(entries));
for (const d of [{ text: " a ", changelog_category: "Fixed", user_visible: true }, { text: "b", changelog_category: "Added", user_visible: false }, { text: "c\n", changelog_category: "Security" }, { text: "", user_visible: true }])
	out("detail", d, utils.normalizeDetails([d])[0]);

const apis = ["anthropic-messages", "bedrock-converse-stream", "openai-codex-responses", "openai-responses", "openai-completions", "azure-openai-responses", "openrouter", "ollama-chat", "google-generative-ai", "google-vertex", "google-gemini-cli", "cursor-agent", "pi-native", ""];
const compats = [null, {}, { supportsToolChoice: true, supportsForcedToolChoice: true }, { supportsToolChoice: false }, { supportsForcedToolChoice: false }];
for (const api of apis) for (const compat of compats) out("choice", [api, compat], buildNamedToolChoice("read", { api, compat: compat ?? undefined }));
for (const choice of ["auto", "none", "any", "required", { type: "tool", name: "read" }, { type: "function", name: "read" }, { type: "function", function: { name: "bash" } }, { type: "computer" }])
	for (const names of [[], ["read"], ["bash", "computer"], ["Read"]]) out("active", [choice, names], isToolChoiceActive(choice, names.map(name => ({ name }))));
