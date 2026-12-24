/**
 * Records truncation, output notices and the output sink.
 *
 * <omb>/scripts/offline .. bun output.ts <omb>/packages/ca_contract_data/fixtures
 */
import "./scratch_only";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { formatFileMatches } from "@oh-my-pi/pi-coding-agent/tools/grouped-file-output";
import { parseLineRanges, selectorLineRanges } from "@oh-my-pi/pi-coding-agent/tools/line-ranges";
import * as meta from "@oh-my-pi/pi-coding-agent/tools/output-meta-format";
import * as out from "@oh-my-pi/pi-coding-agent/tools/streaming-output";
import { splitUrlScheme } from "@oh-my-pi/pi-coding-agent/internal-urls/url-scheme";
import { Calls, Dice } from "./calls";

const calls = new Calls();
const dice = new Dice(7);
const PIECES = ["a", "bc", "d e", "\n", "\n", "é", "中", "\u{1f600}", "xxxxxxxxxx", "\n\n", "…"];

for (let i = 0; i < 150; i++) {
	const text = dice.text(PIECES, 25);
	const max = dice.below(30);
	calls.call("truncateHeadBytes", out.truncateHeadBytes, text, max);
	calls.call("truncateTailBytes", out.truncateTailBytes, text, max);
	calls.call("truncateLineBytes", out.truncateLineBytes, text, max);
	calls.add("truncateLine", [text, max], { ...out.truncateLine(text, max), text: out.truncateLine(text, max).text.toWellFormed() });
	const options = { maxLines: dice.below(8), maxBytes: dice.below(50) };
	calls.call("truncateHead", out.truncateHead, text, options);
	calls.call("truncateTail", out.truncateTail, text, options);
	calls.call("truncateMiddle", out.truncateMiddle, text, options);
	calls.call("truncateMiddle", out.truncateMiddle, text, { ...options, maxHeadBytes: dice.below(options.maxBytes + 1), maxHeadLines: dice.below(options.maxLines + 1) });
	const tail = out.truncateTail(text, options);
	const more = dice.pick([{}, { fullOutputPath: "/x" }, { originalContent: text, suffix: ". S" }]);
	calls.call("formatTailTruncationNotice", out.formatTailTruncationNotice, tail, more);
	calls.call("formatHeadTruncationNotice", out.formatHeadTruncationNotice, out.truncateHead(text, options), dice.pick([{}, { startLine: 5 }, { startLine: 2, totalFileLines: 99 }]));
}
for (let i = 0; i < 120; i++) {
	const lines = Array.from({ length: 1 + dice.below(5) }, () => dice.text(["ab", "c", "d", "\u{1f600}"], 30));
	const max = 8 + dice.below(60);
	const shown = lines.map(line => out.truncateLineBytes(line, max).text).join("\n");
	const from = dice.below(lines.length);
	const text = lines.slice(from, from + 1 + dice.below(3)).join("\n");
	const at = out.findColumnCapped(shown, text);
	const bytes = (end: number) => Buffer.byteLength(shown.slice(0, end));
	calls.add("findColumnCapped", [shown, text], at ? [bytes(at.start), bytes(at.end)] : null);
}

// Sinks: options, pushes and what comes of them.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sink-"));
const CHUNKS = [...PIECES, "\r", "\r\n", "\x1b[31mred\x1b[0m", "\x07", "yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy", "zzzz\n"];
interface Step {
	push?: string;
	inline?: string;
	replace?: string;
}
async function sink(options: Omit<out.OutputSinkOptions, "allocateArtifact" | "sanitizeOutput" | "onChunk"> & { save?: boolean; redact?: boolean }, steps: Step[], notice?: string): Promise<void> {
	const { save, redact, ...rest } = options;
	const file = path.join(dir, `${calls.lines.length}.log`);
	let shown = "";
	const made = new out.OutputSink({
		...rest,
		onChunk: chunk => {
			shown += chunk;
		},
		...(save && { allocateArtifact: async () => ({ id: "7", path: file }) }),
		...(redact && { sanitizeOutput: (text: string) => text.replaceAll("bcd", "#") }),
	});
	for (const step of steps) {
		if (step.replace !== undefined) made.replace(step.replace);
		else made.push(step.push!, step.inline === undefined ? undefined : { inline: step.inline });
	}
	const preview = made.preview();
	const summary = await made.dump(notice);
	calls.add("OutputSink", [options, steps, notice ?? null], { preview, summary, shown, file: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null });
}
for (let i = 0; i < 400; i++) {
	const threshold = 1 + dice.below(80);
	const options = {
		spillThreshold: threshold,
		...(dice.below(2) && { headBytes: dice.below(50) }),
		...(dice.below(3) === 0 && { tailBytes: dice.below(30) }),
		...(dice.below(3) === 0 && { tailLines: dice.below(5) }),
		...(dice.below(2) && { maxColumns: dice.below(20) }),
		...(dice.below(2) && { save: true }),
		...(dice.below(4) === 0 && { redact: true }),
		...(dice.below(2) && { artifactMaxBytes: dice.below(60) }),
		...(dice.below(3) === 0 && { artifactHeadBytes: dice.below(40) }),
	};
	const steps: Step[] = Array.from({ length: dice.below(12) }, () => {
		const push = dice.text(CHUNKS, 8);
		if (dice.below(20) === 0) return { replace: dice.text(PIECES, 8) };
		return dice.below(10) === 0 ? { push, inline: dice.text(CHUNKS, 3) } : { push };
	});
	await sink(options, steps, dice.pick([undefined, undefined, "note"]));
}
await sink({ save: true, artifactMaxBytes: 1000 }, [{ push: "x".repeat(60 * 1024) }, { push: "\nend" }]);
for (let i = 0; i < 40; i++) {
	const text = dice.text(PIECES, 40);
	const maxBytes = dice.below(60);
	const save = dice.below(2) === 0;
	calls.add("enforceInlineByteCap", [text, maxBytes, save], await out.enforceInlineByteCap(text, { maxBytes, ...(save && { saveArtifact: () => "7" }) }));
}

// Notices.
const some = <T>(value: T): T | undefined => (dice.below(2) ? value : undefined);
const range = () => ({ start: 1 + dice.below(9), end: 5 + dice.below(3000) });
const notices: string[] = [];
for (let i = 0; i < 300; i++) {
	const totalLines = 1 + dice.below(5000);
	const totalBytes = dice.below(3000000);
	const value: meta.OutputMeta = {
		truncation: some({
			direction: dice.pick(["head", "tail", "middle"] as const),
			truncatedBy: dice.pick(["lines", "bytes", "middle"] as const),
			totalLines,
			totalBytes,
			outputLines: dice.below(totalLines),
			outputBytes: dice.below(totalBytes + 1),
			maxBytes: some(51200),
			shownRange: some(range()),
			headRange: some(range()),
			tailRange: some(range()),
			elidedBytes: some(dice.below(5000)),
			elidedLines: some(dice.below(3000)),
			artifactId: some("7"),
			artifactElidedBytes: some(dice.below(5000)),
			nextOffset: some(dice.below(100)),
			partialLine: some(true),
		}),
		artifactError: dice.below(5) ? undefined : dice.pick(["open", "write", "flush", "end"] as const),
		source: some({ type: dice.pick(["path", "report"] as const), value: "V" }),
		limits: some({
			matchLimit: some({ reached: 5, suggestion: 10 }),
			resultLimit: some({ reached: 5, suggestion: some(10), requested: some(100) }),
			headLimit: some({ reached: 5, suggestion: 10 }),
			columnTruncated: some({
				maxColumn: 512,
				unit: some(dice.pick(["bytes", "chars"] as const)),
				artifactId: some("8"),
				artifactElidedBytes: some(dice.below(2) * 9),
				lines: some({ first: 3, last: 3 + dice.below(3) }),
				selectorBase: some("a.ts"),
				rawByteCap: some(51200),
			}),
		}),
		diagnostics: dice.below(4) ? undefined : { summary: "2 errors", messages: ["a/b.ts:1:2 bad", "a/c.ts:3:4 worse", "loose", "a/b.ts:5:6 more", "x\\y.ts:1:1 back"].slice(dice.below(4)) },
	};
	const notice = meta.formatOutputNotice(value);
	calls.add("formatOutputNotice", [value], notice);
	const text = dice.pick(["out", "out\n", "", "a\nb  \n"]) + dice.pick([notice, `${notice}\n`, "", `${notice}x`]);
	calls.add("stripOutputNotice", [text, value], meta.stripOutputNotice(text, value));
	notices.push(notice);
}
for (const text of [...new Set(notices)].slice(0, 120).flatMap(notice => [`out${notice}`, `out\n${notice}\n\n`]).concat("[x]", "a\n[Showing x]", "[Showing x]", "[", "a\n[5 results limit reached]", "a\n[5 results limit reached.]", "a\n[5 results limit reachedx]"))
	calls.call("stripGeneratedOutputNotice", meta.stripGeneratedOutputNotice, text);
for (const line of ["[Some lines truncated to 5 chars]", " [Some lines truncated to 1.5 bytes. x] ", "[a. Some lines truncated to 5 chars]", "[Some lines truncated to 5 rows]", "Some lines truncated to 5 chars"]) {
	calls.call("isColumnTruncationNotice", meta.isColumnTruncationNotice, line);
	calls.call("hasColumnTruncationClause", meta.hasColumnTruncationClause, line);
}
const files = ["src/a/x.ts", "src/a/y.ts", "src/b.ts", "README.md", "/abs/z", "src/a/x.ts", "empty"];
for (const grouped of [true, false])
	for (const tag of [undefined, "AB12"]) {
		const made = formatFileMatches(files, grouped, file => ({ model: file === "empty" ? [] : [`1:${file}`, "2:m"], display: [`d ${file}`], tag }));
		calls.add("formatFileMatches", [files, grouped, tag ?? null], { model: made.model, display: made.display, ends: Object.fromEntries(made.modelEnds) });
	}
for (const sel of ["5", "L5-L10", "5-", "5..10", "5+3", "5+", "5+0", "0", "10-5", "1-3,2-9,20", "9,1-", "1-,5", "4-5,6", "4-5,7", "x", "", "5,", "raw", "raw:5-6", "conflicts:x:3", "RAW:l7", "9007199254740991"]) {
	calls.call("parseLineRanges", parseLineRanges, sel);
	calls.call("selectorLineRanges", selectorLineRanges, sel);
}
for (const url of ["a://b", "HTTP://x/y", "://x", "a:b", "1a://x", "a+b.c-d://", "a b://x", "x"]) calls.call("splitUrlScheme", splitUrlScheme, url);
await calls.write(`${process.argv[2]}/output.txt`);
fs.rmSync(dir, { recursive: true });
