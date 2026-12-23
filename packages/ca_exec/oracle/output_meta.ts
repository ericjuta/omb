/** Records what upstream notes about cut outputs, the notices it writes, and what it moves to a file. */
import "../../ca_contract_data/oracle/scratch_only";
import * as path from "node:path";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import * as m from "@oh-my-pi/pi-coding-agent/tools/output-meta";
import { formatOutputNotice } from "@oh-my-pi/pi-coding-agent/tools/output-meta-format";
import { toolResult } from "@oh-my-pi/pi-coding-agent/tools/tool-result";
import { Dice } from "../../ca_contract_data/oracle/calls";

const dice = new Dice(41);
const lines: string[] = [];
const say = (name: string, args: unknown[], result: unknown) => lines.push(`${name}\t${JSON.stringify(args)}\t${JSON.stringify(result) ?? "null"}`);
/** `{}`, or an object with the value. */
const maybe = (name: string, value: () => unknown) => (dice.below(3) === 0 ? { [name]: value() } : {});
const n = (most: number) => () => dice.below(most);
const directions = ["head", "tail", "middle"] as const;

for (let i = 0; i < 1200; i++) {
	const result = {
		content: "", truncated: dice.below(8) > 0, totalLines: dice.below(200), totalBytes: dice.below(9000), ...maybe("truncatedBy", () => dice.pick(["lines", "bytes", "middle"])),
		...maybe("outputLines", n(150)), ...maybe("outputBytes", n(8000)), ...maybe("elidedLines", n(90)), ...maybe("elidedBytes", n(900)), ...maybe("headLines", n(20)), ...maybe("tailLines", n(20)),
		...(dice.below(9) === 0 ? { partialByteWindows: true } : {}), ...(dice.below(9) === 0 ? { firstLineExceedsLimit: true } : {}),
	};
	const options = {
		direction: dice.pick(directions), ...maybe("startLine", () => 1 + dice.below(50)), ...maybe("totalFileLines", n(400)), ...maybe("artifactId", () => String(dice.below(9))), ...maybe("maxBytes", n(60000)),
		...maybe("nextOffset", () => (dice.below(2) ? null : dice.below(300))),
	};
	const limits: m.LimitsInput = {
		...maybe("matchLimit", n(9)), ...maybe("resultLimit", () => ({ reached: dice.below(9), ...(dice.below(3) ? { suggestion: dice.below(2) ? null : dice.below(90) } : {}), ...maybe("requested", n(900)) })),
		...maybe("headLimit", n(9)), ...maybe("columnMax", n(700)), ...maybe("columnUnit", () => "bytes"), ...maybe("columnLines", () => ({ first: 1 + dice.below(5), last: 5 + dice.below(5) })),
		...maybe("columnSelectorBase", () => "a.txt"), ...maybe("columnRawByteCap", n(60000)),
	};
	const meta = m.outputMeta().truncation(result as never, options).limits(limits).get();
	say("result", [result, options, limits], [meta ?? null, meta ? formatOutputNotice(meta) : ""]);
}
for (let i = 0; i < 1200; i++) {
	const marker = dice.below(2) ? "\n[…12ln elided…]\n" : dice.below(2) ? "\n[…5B elided…]\n" : "\n[…x elided…]\n";
	const summary = {
		output: dice.below(2) ? "" : `${dice.text(["a\n", "\n", "b"], 6)}${marker}${dice.text(["c\n", "\n", "d"], 6)}`, truncated: dice.below(6) > 0, totalLines: dice.below(200), totalBytes: dice.below(9000),
		outputLines: dice.below(200), outputBytes: dice.below(9000), ...maybe("elidedBytes", n(3)), ...maybe("elidedLines", n(90)), ...maybe("columnTruncatedLines", n(3)), ...maybe("columnMax", n(3)),
		...maybe("columnTruncatedRange", () => ({ first: 1 + dice.below(5), last: 5 + dice.below(5) })), ...maybe("artifactId", () => String(dice.below(9))), ...maybe("artifactElidedBytes", n(3)),
		...(dice.below(9) === 0 ? { artifactError: dice.pick(["open", "write", "flush", "end"]) } : {}),
	};
	const options = { direction: dice.pick(directions), ...maybe("startLine", () => 1 + dice.below(50)), ...maybe("totalFileLines", n(400)) };
	const meta = m.outputMeta().truncationFromSummary(summary as never, options).get();
	say("summary", [summary, options], [meta ?? null, meta ? formatOutputNotice(meta) : ""]);
}

for (let i = 0; i < 60; i++) {
	const error = dice.below(2) === 0;
	const useless = dice.below(2) === 0;
	const details = dice.pick([undefined, {}, { a: 1 }, { meta: 1, b: 2 }]);
	const b = toolResult(structuredClone(details) as never).text("t").error(error).useless(useless);
	const path = dice.below(2) === 0;
	if (path) b.sourcePath("/x");
	const messages = dice.pick([[], ["one", "two"]]);
	b.diagnostics("sum", messages);
	say("built", [details ?? null, error, useless, path, messages], b.done());
}

// ---- the last step of a call

const settings = [
	{}, { "tools.artifactSpillThreshold": 1, "tools.artifactHeadBytes": 0.25, "tools.artifactTailBytes": 0.375, "tools.artifactTailLines": 8 },
	{ "tools.artifactSpillThreshold": 1, "tools.artifactHeadBytes": 0, "tools.artifactTailBytes": 0.5, "tools.artifactTailLines": 12 },
];
for (let i = 0; i < settings.length; i++) {
	const s = Settings.isolated(settings[i] as never);
	say("settings", [settings[i]], [m.resolveOutputSinkWindows(s), m.resolveArtifactSpillThreshold(s), m.resolveInlineByteCapBudget(s), m.resolveOutputMaxColumns(s), m.resolveOutputSinkArtifactMaxBytes(s)]);
}
for (let i = 0; i < 250; i++) {
	const which = 1 + dice.below(2);
	const text = () => dice.text(["one line\n", "a much longer line that says nothing at all, for sixty bytes\n", "\u00e9\u{1f600}", "\n", "word ", "x".repeat(300)], 40);
	const content = Array.from({ length: dice.below(4) }, () => (dice.below(4) === 0 ? { type: "image", data: "AAAA", mimeType: "image/png" } : { type: "text", text: text() }));
	const meta = {
		...(dice.below(6) === 0 ? { truncation: { direction: "head", truncatedBy: "lines", totalLines: 9, totalBytes: 90, outputLines: 5, outputBytes: 50, shownRange: { start: 1, end: 5 }, nextOffset: 6, ...maybe("artifactId", () => "7") } } : {}),
		...(dice.below(9) === 0 ? { pagedSource: true } : {}), ...(dice.below(9) === 0 ? { artifactError: "write" } : {}), ...maybe("limits", () => ({ headLimit: { reached: 3, suggestion: 6 } })),
	};
	const raw = [
		{ type: "text", text: "t" }, { type: "image", data: "AAAA", mimeType: "image/png" }, { type: "resource", resource: { uri: "a:b", text: "long", mimeType: "x" } }, { type: "resource", resource: { uri: "a:b", blob: "AA" } }, { type: "audio", data: "A" },
	].filter(() => dice.below(2) === 0);
	const mcp = dice.below(4) === 0 ? { serverName: "s", mcpToolName: "t", rawContent: raw } : {};
	const details = dice.below(4) === 0 ? undefined : { a: 1, ...mcp, ...(Object.keys(meta).length ? { meta } : {}) };
	const input = { content, ...(details ? { details } : {}), ...(dice.below(5) === 0 ? { isError: true } : {}) };
	const mode = dice.pick(["saves", "saves", "none", "fails"]);
	const saved: string[] = [];
	const texts = content.flatMap(c => ("text" in c && c.text ? [c.text] : [])).join("\n");
	const context = {
		settings: Settings.isolated(settings[which] as never),
		sessionManager: {
			saveArtifact: async (t: string) => {
				if (mode === "fails") throw new Error("no room");
				if (mode === "none") return undefined;
				if (t !== texts) throw new Error("something else was saved");
				saved.push(t);
				return "1";
			},
		},
	};
	const out = await m.postProcessToolResult(structuredClone(input) as never, "probe", context as never);
	say("post", [which, input, mode], [out, saved.length]);
}
await Bun.write(path.join(process.argv[2]!, "output_meta.txt"), `${lines.join("\n")}\n`);
console.log(`output_meta.txt: ${lines.length} calls`);
process.exit(0);
