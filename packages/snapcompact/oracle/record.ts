/**
 * Records what upstream's `packages/snapcompact` answers, one JSON object on a line: `{op, in, out}`.
 *
 *   <omb>/scripts/offline .. bun --no-install packages/snapcompact/oracle/record.ts <fixture> [seed] [rounds]
 *
 * Run it in a copy of upstream as `packages/agent/oracle/scratch_home.ts` says, with that file beside this one.
 * The renderer is replaced by one whose pictures hold their width and a hash of the text and the options, so that equal
 * pictures prove equal pages; `packages/natives_media/oracle/frames` compares the pixels. Three made-up faces decide
 * which characters can be drawn.
 */
import "./scratch_home.ts";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import { plugin } from "bun";

const FACES: ((c: number) => boolean)[] = [
	c => c <= 0x17f || (c >= 0x2000 && c <= 0x21ff),
	c => c <= 0xff || (c >= 0x2000 && c <= 0x26ff) || (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xff00 && c <= 0xffef),
	c => c <= 0x7f || (c >= 0x370 && c <= 0x377) || (c >= 0x37a && c <= 0x52f),
];
const natives = {
	resolveSnapcompactFont: async (chars: string) => {
		const at = FACES.findIndex(has => [...chars].every(ch => has(ch.codePointAt(0)!)));
		return at < 0 ? null : at;
	},
	renderSnapcompactPng: async (text: string, o: any) => {
		const head = Buffer.alloc(24);
		head.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
		head.writeUInt32BE(o.size, 16);
		const said = JSON.stringify([text, o.size, o.fontId, o.cellWidth, o.cellHeight, o.wideCells !== false, o.variant, o.lineRepeat, o.columns ?? 1]);
		return head.toString("base64") + crypto.createHash("sha256").update(said).digest("hex");
	},
};
// Other modules import more names; none of them is called.
const unused: Record<string, unknown> = {};
for (const [, name] of fs.readFileSync("packages/natives/native/index.d.ts", "utf8").matchAll(/^export (?:declare )?(?:const enum|enum|class|function|const) (\w+)/gm)) unused[name!] = class {};
plugin({ name: "natives", setup: build => build.module("@oh-my-pi/pi-natives", () => ({ exports: { ...unused, ...natives }, loader: "object" })) });

const s = await import("@oh-my-pi/snapcompact");
const { getBundledModels, getBundledProviders } = await import("@oh-my-pi/pi-catalog/models");

const [out, seedText, roundsText] = process.argv.slice(2);
const rounds = Number(roundsText ?? 40);
let state = Number(seedText ?? 1);
const random = () => {
	state = (state + 0x6d2b79f5) | 0;
	let t = Math.imul(state ^ (state >>> 15), 1 | state);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const below = (n: number) => Math.floor(random() * n);
const pick = <T>(list: readonly T[]): T => list[below(list.length)];
const maybe = <T>(p: number, value: () => T): T | undefined => (random() < p ? value() : undefined);

const lines: string[] = [];
let parted = 0;
/** Leaves out answers with half a character in them, which upstream makes when it cuts text. */
const put = (op: string, input: unknown, output: unknown) => {
	const line = JSON.stringify({ op, in: input, out: output ?? null });
	if (/\\ud[89ab][0-9a-f]{2}|\\ud[c-f][0-9a-f]{2}/.test(line)) parted++;
	else lines.push(line);
};

// Characters by how a frame treats them.
const COMMON = [..."abcdefghij klmnop qrstu vwxyz THE the of and .,;:!?()[]{}<>/\\'\"`#0123456789 \n\n\t "];
const MARKS = ["\u000e", "\u000f", "\u2588", "\r\n", "\u2028", "\u200b", "\ufeff", "\u00a0", "\u3000", "\u00ad", "\u0000", "\u0085", "\u007f", "\u001b[31m", "\u001b[0m", "\u001b"];
const SIGNS = [..."→←↑↓↔⇐⇒⇔“”‘’‹›–—−…⋯•·▪■●✓✔✗✘✅☑❌❎✖⚠ℹ⏳⌛│┃─━┌╬™©®①Ⅻ⅓ﬁ⁵₂ＨＥｱ°µ×÷ßñéÿÅÅ"];
const LETTERS = [..."жЖпривет αβγΩ ăğşıİŐ 你好世界言語日本こんにちはカタカナ안녕하세요한국어 אבגد ไทย "];
const ODD = ["\u0301", "e\u0301", "\u0378", "\u0378", "\u20dd", "\u0903", "\ue000", "\uf0349", "\uffff", "\ufdd0"];
const ASTRAL = ["😄", "🚨", "🐛", "💥", "🔥", "🔒", "🔓", "📁", "📂", "📄", "📝", "🧪", "🚀", "𝐇", "𠀀", "\u{f0349}", "\u{10ffff}", "👨\u200d👩", "🇬🇧"];
const HEADS = ["¶user:", "¶think:", "¶ai:", "¶call:", "\n¶think:", "\u2588¶ai:", "\n¶user:", "`¶user:`, `¶think:`, `¶ai:`, `¶call:`: user, assistant reasoning, assistant reply"];
const URLS = () => {
	const mime = pick(["image/png", "IMAGE/GIF", "image/svg+xml;charset=utf-8", "text/plain;a=b;c=d", "x/", "a b/c"]);
	const payload = pick(["", "Q", "QUFB", "QUFB".repeat(9), "QUFB".repeat(9) + "QUL", "QUFB".repeat(12), "QUFB".repeat(12) + "QQ==", "=QUFB"]);
	const cut = pick(["", "", "", " […12ch elided…] ", "[...900ch elided...]", "\n[…7CH ELIDED…]Q", " [1ch elided]"]);
	const url = `${pick(["data:", "DATA:", "data:data:"])}${mime};${pick(["base64", "BASE64"])},${payload}${cut}${pick(["", "QUFB", "QQ=="])}`;
	return pick([url, `![a](${url})`, `[a [b]( ${url} )`, `](${url}`, `[x\ny](${url})`, `[![a](${url})](${url})`, `"${url}"`]);
};

function text(length: number, kinds: readonly (readonly string[])[], rare = 0.05): string {
	let made = "";
	const lang = random() < 0.2 ? LETTERS : COMMON;
	while (made.length < length) {
		if (random() < 0.15) made += pick(["the ", "with ", "Theory ", "a. ", "line " + below(9999) + "\n", "x".repeat(below(30)), " ".repeat(below(5))]);
		else made += random() < rare ? pick(pick(kinds)) : pick(lang);
	}
	return made;
}
const wild = [MARKS, SIGNS, LETTERS, ODD, ASTRAL, HEADS];
/** Without characters of two units, whose halves upstream can part. */
const tame = [MARKS, SIGNS, LETTERS, ODD, HEADS];
const withUrls = (t: string) => (random() < 0.4 ? t + URLS() + pick([" ", "\n", ""]) + URLS() + t.slice(0, 40) : t);

for (let i = 0; i < rounds * 3; i++) {
	const t = text(below(160), wild, 0.4);
	put("normalize", t, s.normalize(t));
	put("scan", t, await s.scanRenderability(t));
	put("dim", t, s.dimStopwords(t));
	const width = 1 + below(24);
	const wide = random() < 0.5;
	put("wrap", [t, width, wide], s.wrap(t, width, wide));
	const h = Array.from({ length: below(8) }, () => pick(HEADS) + text(below(20), [MARKS, HEADS], 0.3)).join(pick(["\n", "\u2588", " "]));
	put("strip", h, s.textWithoutThinking(h));
}

const TARGETS = [
	{}, { api: "anthropic-messages" }, { api: "openai-responses", id: "gpt-5.5" }, { api: "google-generative-ai", id: "gemini-3.5-flash" }, { api: "anthropic-messages", id: "claude-opus-4-8" },
	{ api: "cursor-agent", provider: "cursor", id: "claude-opus-5-high" }, { api: "openai-completions", id: "z-ai/glm-4.6v" }, { api: "openai-completions", id: "google/gemini-4-neon", provider: "openrouter" },
	{ api: "anthropic-messages", id: "claude-opus-4-8", snapcompactShape: { variant: "8on22-bw", frameSize: 640 } }, { api: "mock", snapcompactShape: { variant: "nope" } },
	{ api: "mock", id: "x", snapcompactShape: { variant: "6x12-dim", frameSize: 63.5 } }, { api: "bedrock-converse-stream", provider: "amazon-bedrock", id: "global.zai.glm-5.3" },
];
for (const target of TARGETS) {
	for (const variant of [undefined, "auto", ...s.SHAPE_VARIANT_NAMES] as const) {
		const shape = s.resolveShape(target, variant as any);
		put("shape", [target, variant ?? null], {
			shape, planned: s.plannedFrameTokens(shape), low: s.denseCompanion(shape, target), size: s.geometry(shape), small: s.geometry(shape, 200),
			frames: s.maxFramesForDataBudget(shape, 3_000_000), tokens: s.frameTokens(s.frameBilling(target), { width: 900, height: 333 }),
		});
	}
}
// A line for each model would be long, so each provider's are together.
for (const provider of getBundledProviders()) {
	const rows = getBundledModels(provider as any).map((m: any) => {
		const shape = s.resolveShape(m);
		return [
			m.id, shape.cellWidth, shape.cellHeight, shape.frameSize, shape.frameTokenEstimate, shape.frameTokensVerified ?? false, shape.imageDetail ?? "", s.denseCompanion(shape, m).cellHeight,
			s.frameDataBytesBudget(m), s.providerImageBudget(m), s.providerFrameBudget(m), s.readerImagesReadResults(m), s.readerTakesArchiveText(m), s.readerIncludesThinking(m),
		];
	});
	put("models", provider, rows);
}

const PATHS = ["src/a.ts", "src/b/c.ts", "src/b/d.ts", "README.md", "conflict://3", "src/login.ts:conflict://3", "/abs/x", "../up.ts", "a b/ü.md", "\u{1f600}.ts", "\uff21.ts", "C:/w/x.ts"];
const some = (list: readonly string[], n: number) => [...new Set(Array.from({ length: below(n) }, () => pick(list)))];
const many = Array.from({ length: 40 }, (_, i) => `dir${i % 3}/f${i}.ts`);
const fileOps = () => ({ read: new Set(some([...PATHS, ...many], 14)), written: new Set(some(PATHS, 5)), edited: new Set(some([...PATHS, ...many], 14)) });
const plainOps = (f: any) => ({ read: [...f.read], written: [...f.written], edited: [...f.edited] });
for (let i = 0; i < rounds; i++) {
	const f = fileOps();
	const lists = s.computeFileLists(f);
	const summary = pick(["", "Did it.\n", "One\n<files>\nold\n</files>\n\nTwo <read-files>x</read-files> <modified-files>y\n</modified-files>\n"]);
	put("files", [summary, plainOps(f)], [lists, s.upsertFileOperations(summary, lists.readFiles, lists.modifiedFiles, f.read), s.upsertFileOperations(summary, lists.readFiles, lists.modifiedFiles)]);
}

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const say = (t: string) => ({ type: "text", text: t });
function conversation(size: number, kinds: readonly (readonly string[])[]): any[] {
	const list: any[] = [];
	for (let n = 1 + below(5); n > 0; n--) {
		const kind = below(4);
		const body = () => text(below(size), kinds);
		if (kind === 0) list.push({ role: "user", content: random() < 0.5 ? withUrls(body()) : [say(body()), { type: "image", data: "AAAA", mimeType: "image/png" }, say(body())], timestamp: 0 });
		if (kind === 1) list.push({ role: "developer", content: body(), timestamp: 0 });
		if (kind < 2) continue;
		const content: any[] = [];
		const results: any[] = [];
		for (let k = below(5); k > 0; k--) {
			const part = below(4);
			if (part === 0) content.push(say(random() < 0.2 ? " \n" : body()));
			if (part === 1) content.push({ type: "thinking", thinking: random() < 0.2 ? " " : body() });
			if (part < 2) continue;
			const id = `c${below(6)}`;
			const args: any = { path: `src/${below(9)}.ts` };
			if (random() < 0.5) args.i = pick(["why  it\nis", " ", 7]);
			if (random() < 0.5) args.content = withUrls(text(below(900), [SIGNS, MARKS]));
			if (random() < 0.3) args.more = [1.5, null, { b: true, 2: "x", 1: "y" }];
			content.push({ type: "toolCall", id, name: pick(["read", "edit"]), arguments: args, ...(random() < 0.3 && { intent: "Given\n intent" }) });
			if (random() < 0.8) {
				const useless = maybe(0.2, () => true);
				results.push({
					role: "toolResult", toolCallId: random() < 0.9 ? id : "lost", toolName: "read", content: random() < 0.1 ? [] : [say(withUrls(text(below(size * 2), [MARKS, SIGNS, LETTERS])))],
					isError: random() < 0.2, ...(useless && { useless }), timestamp: 0,
				});
			}
		}
		list.push({ role: "assistant", content, api: "mock", provider: "mock", model: "mock", usage, stopReason: "stop", timestamp: 0 }, ...results);
	}
	return list;
}
const serializing = () => ({
	...(random() < 0.5 && { toolResultMaxChars: below(400) }), ...(random() < 0.3 && { toolArgMaxChars: below(90) }), ...(random() < 0.3 && { toolCallMaxChars: below(200) }),
	...(random() < 0.3 && { truncateHeadRatio: pick([-1, 0, 0.35, 1, 3]) }), ...(random() < 0.3 && { dimToolResults: false }), ...(random() < 0.4 && { includeThinking: false }),
});
for (let i = 0; i < rounds; i++) {
	const messages = conversation(600, tame);
	const options = serializing();
	put("serialize", [messages, options], s.serializeConversation(messages, options));
}

const views = (summary: string, archive: any, lists: any) => {
	const readers = [{}, { includeThinking: false }, { maxChars: below(400) }, { includeThinking: false, maxChars: below(3000) }];
	const budget = below(500);
	return {
		readers, budget,
		without: s.viewWithoutThinking(summary, archive, lists), plain: s.viewWithoutThinking(summary, archive), text: readers.map(r => s.viewWithoutFrames(summary, archive, r)),
		blocks: s.historyBlocks(archive), fitted: s.historyBlocks(archive, { maxFrameDataBytes: budget }), capped: s.capFrameDataBytes(s.historyBlocks(archive) as any, budget),
		source: s.archiveSourceText(archive) ?? null,
	};
};
for (let i = 0; i < rounds; i++) {
	let previousPreserveData: any = maybe(0.3, () => ({
		app: "kept", openaiRemoteCompaction: {},
		snapcompact: {
			frames: maybe(0.7, () => [{ data: "blob:sha256:ab", mimeType: "image/png", cols: 9, rows: 8, chars: 72, font: "5x8" }, { data: "", cols: 1 }, "x"]) ?? [],
			totalChars: 100, truncatedChars: below(9),
			...(random() < 0.4 && { text: withUrls(text(500, tame, 0.2)) }), textHead: withUrls(text(below(300), tame, 0.2)), textTail: withUrls(text(below(300), tame, 0.2)),
			...(random() < 0.3 && { withoutThinking: { summary: "other view", archive: { frames: [], text: "¶ai: hi" } } }),
		},
	}));
	let previousSummary: string | undefined = maybe(0.6, () => pick(["", "Earlier: `¶user:`, `¶think:`, `¶ai:`, and `¶call:` open user, assistant reasoning, x.\n¶think: no\n¶ai: yes", "An older summary.\nHISTORY\n===================\n"]));
	for (let step = 0; step < 3; step++) {
		const target: any = pick(TARGETS);
		const f = fileOps();
		const messages = random() < 0.15 ? [] : conversation(pick([200, 2000, 9000]), step === 0 ? wild.slice(0, 5) : tame);
		const variant = maybe(0.4, () => pick(s.SHAPE_VARIANT_NAMES));
		const options = {
			...serializing(), model: target, frameSize: pick([64, 100, 160, 320, undefined]), maxFrames: pick([undefined, 0, 1, 2, 5, 7, 12, 200]),
			...(variant && { shape: s.resolveShape(target, variant) }),
		};
		const preparation: any = { firstKeptEntryId: "kept", messagesToSummarize: messages, turnPrefixMessages: [], tokensBefore: 9, previousSummary, previousPreserveData, fileOps: f };
		const result = await s.compact(preparation, options as any);
		const archive = s.getPreservedArchive(result.preserveData)!;
		put("compact", [{ messages, previousSummary, previousPreserveData, fileOps: plainOps(f) }, options], {
			result, inShape: archive ? s.archiveInShape(archive, options.shape ?? s.resolveShape(target), target) : null, seen: archive ? views(result.summary, archive, result.details) : null,
			odd: archive ? s.viewWithoutThinking("By an extension.\n¶think: x\n¶ai: y", archive) : null,
		});
		previousPreserveData = result.preserveData;
		previousSummary = result.summary;
		if (random() < 0.3) {
			// As archives were kept before they had their text.
			previousPreserveData = structuredClone(previousPreserveData);
			delete previousPreserveData.snapcompact?.text;
			if (previousPreserveData.snapcompact?.frames.length === 0 && !previousPreserveData.snapcompact.textHead) previousPreserveData = undefined;
		}
	}
}
for (let i = 0; i < rounds; i++) {
	const t = text(below(4000), wild, 0.1);
	const shape = s.resolveShape(pick(TARGETS) as any, pick(s.SHAPE_VARIANT_NAMES));
	const options = { shape, frameSize: pick([64, 160, 320]), maxFrames: maybe(0.3, () => below(4)) };
	put("render", [t, options], { pages: (await s.renderMany(t, options)).map((p: any) => [p.data, p.detail ?? ""]), count: await s.frames(t, options) });
}
fs.writeFileSync(out!, lines.join("\n") + "\n");
console.log(`${lines.length} lines, ${parted} left out for half a character`);
