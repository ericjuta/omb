/**
 * Records how upstream goes on from an earlier compaction, above all from snapcompact's archives of pictures.
 *
 *   bun --no-install packages/compaction/oracle/earlier.ts packages/compaction/fixtures/earlier.txt
 *
 * Run it like `counter.ts`. A line has the model, the earlier summary and data, the messages, and then the prompts
 * that `compact` sends, or the input of OpenAI's own compaction, and the data it keeps.
 */
import "./scratch_home.ts";
import * as fs from "node:fs";
import { compact, DEFAULT_COMPACTION_SETTINGS } from "@oh-my-pi/pi-agent-core/compaction";
import { getBundledModel } from "@oh-my-pi/pi-catalog/models";
import * as snapcompact from "@oh-my-pi/snapcompact";

let state = 31;
const random = (n: number) => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return Math.floor((state / 2147483648) * n); };
const pick = <T>(list: T[]): T => list[random(list.length)]!;
const maybe = (o: object, times = 2) => (random(times) ? {} : o);

const models: Record<string, any> = { gpt: getBundledModel("openai", "gpt-5.4"), claude: getBundledModel("anthropic", "claude-opus-4-8") ?? getBundledModel("anthropic", "claude-opus-4-1"), sonnet: getBundledModel("anthropic", "claude-sonnet-4-5") };
// Claude's own compaction is not ported.
for (const name of ["claude", "sonnet"]) models[name] = { ...models[name], remoteCompaction: { enabled: false } };
const line = () => pick(["¶user:fix the test", "¶think:maybe the clock is off", "¶ai:done █ and more", "¶call:read(path=\"a.ts\")", "¶out:one\u000etwo\u000f", "¶think:añb 🩸 {{x}}", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAoAAAAHgCAYAAAA10dzkAAAA", "  spaced  "]);
const text = () => Array.from({ length: 1 + random(6) }, line).join(pick(["\n", "█", "\n\n"]));
const frame = () => ({ data: "aGk=", mimeType: "image/png", cols: 80, rows: 20, chars: 900 });
const archive = (inner = true): any => ({
	frames: Array.from({ length: random(3) }, frame), totalChars: 1800, truncatedChars: random(2) * 40, ...maybe({ text: text() }), ...maybe({ textHead: text() }), ...maybe({ textTail: text() }),
	...(inner && !random(4) ? { withoutThinking: { summary: "a plain view", archive: archive(false) } } : {}),
});
const summary = () => pick<any>([undefined, "", "said before", `Resume. ¶think: marks reasoning.\n${text()}`, "¶think:only that"]);

const lines: string[] = [];
const seen: Record<string, number> = {};
for (let i = 0; i < 300; i++) {
	const name = pick(Object.keys(models));
	const data = pick<any>([undefined, { other: 1 }, { snapcompact: archive(), ...maybe({ other: 1 }) }, { snapcompact: archive(), ...maybe({ other: 1 }) }, { snapcompact: archive() }]);
	const previousSummary = summary();
	const prefix = random(3) ? [] : [{ role: "user", content: "second", timestamp: 3 }];
	const given = JSON.parse(JSON.stringify({ previousSummary, previousPreserveData: data, prefix, covered: random(4) ? [{ role: "user", content: "first", timestamp: 2 }] : [] }));
	const prompts: string[] = [];
	let input: unknown;
	const r = await compact({
		firstKeptEntryId: "kept", messagesToSummarize: given.covered, turnPrefixMessages: given.prefix, recentMessages: [{ role: "user", content: "third", timestamp: 4 }], isSplitTurn: prefix.length > 0, tokensBefore: 100,
		previousSummary, previousPreserveData: data, fileOps: snapcompact.createFileOps(), settings: DEFAULT_COMPACTION_SETTINGS,
	} as any, models[name], "test-key", undefined, undefined, {
		completeImpl: async (_model: any, context: any) => {
			prompts.push(context.messages[0].content[0].text);
			return { role: "assistant", content: [{ type: "text", text: "in words" }], usage: { input: 0, output: 0 }, stopReason: "stop" };
		},
		fetch: async (_url: unknown, init: any) => { input = JSON.parse(init.body).input; return Response.json({ output: [{ type: "compaction", encrypted_content: "sealed" }] }); },
	} as any);
	const how = `${name}${data?.snapcompact ? " archive" : ""}`;
	seen[how] = (seen[how] ?? 0) + 1;
	const { openaiRemoteCompaction: _native, ...kept } = (r.preserveData ?? {}) as any;
	lines.push(JSON.stringify({ model: name, ...given, prompts: prompts.sort(), input, summary: input ? undefined : r.summary, kept }));
}
fs.writeFileSync(process.argv[2]!, `${lines.join("\n")}\n`);
console.log(`${lines.length} lines, ${new Set(lines).size} distinct`, seen, Object.values(models).map(m => m?.id));
