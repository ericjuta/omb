/**
 * Records the functions of `tools/details/*`, `utils/render-utils.ts`, `utils/text-width.ts` and `plan-mode/plan-toc.ts`.
 *
 * <omb>/scripts/offline .. bun details.ts <omb>/packages/ca_contract_data/fixtures
 */
import "./scratch_only";
import * as os from "node:os";
import { sanitizeDisplayField, sanitizeDisplayLine, sanitizeDisplaySingleLine } from "@oh-my-pi/pi-coding-agent/extensibility/inventory/display-text";
import { stripInlineMarkdown } from "@oh-my-pi/pi-coding-agent/plan-mode/plan-toc";
import * as bash from "@oh-my-pi/pi-coding-agent/tools/details/bash";
import * as debug from "@oh-my-pi/pi-coding-agent/tools/details/debug";
import * as edit from "@oh-my-pi/pi-coding-agent/tools/details/edit";
import * as evalDetails from "@oh-my-pi/pi-coding-agent/tools/details/eval";
import * as fetchDetails from "@oh-my-pi/pi-coding-agent/tools/details/fetch";
import * as github from "@oh-my-pi/pi-coding-agent/tools/details/github";
import { globSearchPath } from "@oh-my-pi/pi-coding-agent/tools/details/glob";
import { latestJobWidget } from "@oh-my-pi/pi-coding-agent/tools/details/job-widget";
import { formatMCPProgress, parseMCPToolName } from "@oh-my-pi/pi-coding-agent/tools/details/mcp";
import * as read from "@oh-my-pi/pi-coding-agent/tools/details/read";
import * as spotlight from "@oh-my-pi/pi-coding-agent/tools/details/spotlight";
import * as todo from "@oh-my-pi/pi-coding-agent/tools/details/todo";
import { isOpenWaitDetails, isWaitingPollDetails } from "@oh-my-pi/pi-coding-agent/tools/details/wait";
import { parseMCPProgress } from "@oh-my-pi/pi-coding-agent/tools/mcp-progress";
import * as render from "@oh-my-pi/pi-coding-agent/utils/render-utils";
import { replaceTabs, truncateToWidth } from "@oh-my-pi/pi-coding-agent/utils/text-width";
import { type InternalUrlSelectorSpec, splitInternalUrlSel, splitPathAndSel } from "@oh-my-pi/pi-utils";
import { Calls, Dice } from "./calls";

const calls = new Calls();
const dice = new Dice(11);
const home = os.homedir();

calls.call("formatBackgroundNotice", bash.formatBackgroundNotice, "j1", 30, "");
calls.call("formatBackgroundNotice", bash.formatBackgroundNotice, "j1", undefined, "incoming message");
for (const n of [0, 1, 1.5, 999, 1000, 1005, 1234.5, 61000, 3600000]) {
	calls.call("formatWallTimeNotice", bash.formatWallTimeNotice, n);
	calls.call("formatTimeoutNotice", bash.formatTimeoutNotice, n);
	calls.call("formatOutputIncompleteNotice", bash.formatOutputIncompleteNotice, n);
	calls.call("formatTimeoutClampNotice", bash.formatTimeoutClampNotice, n, 3600);
	calls.call("formatChangesOmitted", bash.formatChangesOmitted, Math.trunc(n));
	calls.call("formatToolCommandsOmitted", bash.formatToolCommandsOmitted, Math.trunc(n));
	calls.call("formatExitCodeNotice", bash.formatExitCodeNotice, -n || 0);
	calls.call("formatEmptyOutputNotice", bash.formatEmptyOutputNotice, n);
}
calls.call("formatTimeoutNotice", bash.formatTimeoutNotice, undefined);
calls.call("formatOutputIncompleteNotice", bash.formatOutputIncompleteNotice, undefined);

const session = { id: "1", adapter: "a", status: "s", cwd: "/w", needsConfigurationDone: false };
for (const more of [{}, { program: "p", stopReason: "r", frameName: "f", instructionPointerReference: "0x1", source: { path: "a.c" }, line: 0, column: 2, needsConfigurationDone: true, exitCode: 0 }, { source: { path: "a.c" }, line: 3 }, { source: {}, line: 3, program: "" }, { line: 3 }])
	calls.call("formatSessionSnapshot", debug.formatSessionSnapshot, { ...session, ...more });

for (const diff of ["", "+a\n-b\n c\n+", "--- x\n+++ y", "\n"]) calls.call("diffStats", edit.diffStats, diff);
for (const input of [
	"[a.ts#12AB]\nPUT 1\nx\n[b.ts]\nREM\n[c.ts#12ab]\r\nMV d.ts\r\n",
	"\uFEFF[ \"a b.ts\"#0000 ]\nMV 'x y'",
	"no header\n[a",
	"[]\n[#ABCD]\n['q]\n  REM",
	"[a#ABCDE]\nMV \nMV a#ABCDE\n MV b#FFFF ",
])
	calls.call("getEditInputPaths", edit.getEditInputPaths, input, "hashline");

for (const url of ["https:/x.test", "http:/x", "HTTPS:/X", "https://x", "https:x", "http:/", "ftp:/x", "https:///x"]) calls.call("repairCollapsedScheme", fetchDetails.repairCollapsedScheme, url);
for (const url of ["https://x.test:raw", "https://x.test/a:5-10", "https://x.test:8080", "https://x.test:8080:raw:5", "www.x.test/a:-5", "www.x.test:-0", "x.test:5", "https://x.test/a:5,:9-10,:20", "https://x.test/a:5-,:9", "https://x.test/a:raw:5,:6:7", "https://", "https://x.test/a:b", "https:/x.test/a:RAW", "https://x y:5", "https://x.test/a:0", "https://x.test/a:9-5"])
	calls.call("tryExtractEmbeddedUrlSelector", fetchDetails.tryExtractEmbeddedUrlSelector, url);

const step = (number: number, conclusion?: string) => ({ number, name: `s\t${number}\n`, conclusion });
const jobs = [
	{ id: 1, name: "j", status: "queued" },
	{ id: 2, name: "k", conclusion: "failure", startedAt: "a", completedAt: "", url: "u", steps: [step(1, "success"), step(2), step(3, "timed_out"), step(4, "failure")] },
	{ id: 3, name: "l" },
];
const run = { id: 5, workflowName: "w", displayTitle: "d", status: "s", conclusion: "c", branch: "b", headSha: "0123456789abcdef", createdAt: "x", updatedAt: "y", url: "u", jobs };
calls.call("renderRunSection", github.renderRunSection, run);
calls.call("renderRunSection", github.renderRunSection, { id: 5, jobs: [] });
const logs = [
	{ run, job: jobs[1]!, full: "F", tail: "T", available: true, truncated: true },
	{ run: { id: 6, jobs: [] }, job: jobs[2]!, full: "F", tail: "T", available: true },
	{ run, job: jobs[0]!, available: false, unavailableReason: "gone" },
	{ run, job: jobs[0]!, available: true, tail: "" },
];
calls.call("renderFailedJobLogs", github.renderFailedJobLogs, logs, { mode: "tail", tail: 5 });
calls.call("renderFailedJobLogs", github.renderFailedJobLogs, logs, { mode: "full" });
calls.call("renderFailedJobLogs", github.renderFailedJobLogs, [], { mode: "full" });

for (const args of [{}, { path: "a" }, { path: "a;b//", pattern: "*.ts; /x ;~y;a://b;*.ts" }, { pattern: " x ; " }, { path: " ; ", pattern: "x;y" }, { path: "a", pattern: " ;" }, { pattern: "" }, { path: 5, pattern: "p" }, { path: "/", pattern: "p" }])
	calls.add("globSearchPath", [args], globSearchPath(args) ?? null);

const widget = (state: string, updatedAt: number) => ({ id: `${state}${updatedAt}`, type: "bash", view: { title: "t", blocks: [], state, updatedAt } }) as never;
calls.add("latestJobWidget", [[widget("live", 1), widget("live", 3), widget("fallback", 9), widget("live", 3)]], latestJobWidget([widget("live", 1), widget("live", 3), widget("fallback", 9), widget("live", 3)] as { id: string; type: "bash"; view: never }[])!.id);
for (const name of ["mcp__a_b", "mcp__a_b_c", "mcp__ab", "a_b", "mcp___x", "mcp__"]) calls.call("parseMCPToolName", parseMCPToolName, name);
for (const value of [{ progress: 1 }, { progress: 1, total: 2.5, message: `a\n${home}/x\tb` }, { progress: "1" }, { progress: 1, total: "2", message: 5 }, 5, null, { progress: 3, message: "long ".repeat(20) }, { progress: 3, total: 4, message: "long ".repeat(20) }]) {
	const progress = parseMCPProgress(value);
	calls.add("parseMCPProgress", [value], progress ?? null);
	if (progress) for (const width of [8, 30, 200]) calls.call("formatMCPProgress", formatMCPProgress, progress, width);
}

// Selectors: every way to put the pieces together, and a few by hand.
const specOf = (scheme: string): InternalUrlSelectorSpec | undefined =>
	({ local: { selectors: "lines" as const }, ssh: { selectors: "lines" as const, portAuthority: true }, omp: { selectors: "none" as const } })[scheme];
const TAILS = [":5", ":5-10", ":L5", ":-20", ":raw", ":RAW", ":5,", ":9", ",20", ":conflicts", ":img", ":5+3", ":7..9", ":x", ":", "-3", ":5:raw,9:raw", ":0", "/a"];
const paths = new Set<string>(["", ":5", "a", "a:b", "C:\\x:5", "a:1:2:3", "a:5,:7,:9-10", "a:5,6:7", "a:raw:5:raw", "a:5:raw:raw"]);
for (let i = 0; i < 500; i++) paths.add(dice.pick(["a.ts", "a:b", "x", "/"]) + dice.text(TAILS, 4));
for (const path of paths) {
	calls.call("splitPathAndSel", splitPathAndSel, path);
	calls.call("splitPathAndSel", splitPathAndSel, path, { foldListColons: false });
	const url = `${dice.pick(["local://", "ssh://h:22", "omp://", "zz://"])}${path}`;
	calls.add("splitInternalUrlSel", [url], splitInternalUrlSel(url, specOf));
}
for (const sel of ["5", "raw", "0", "9,3", "", "x"]) calls.add("readSelectorRangeStart", [sel], read.readSelectorRangeStart(sel) ?? null);
for (const url of ["http:/x", "https://x", "WWW.x", "x", "http:x"]) calls.call("isReadableUrlPath", read.isReadableUrlPath, url);
const LINES = ["if (x) {", "}", "a", "", "f(", ");", "[ ", "],}", "{", "} else {", "\t)  "];
for (let i = 0; i < 60; i++) {
	let line = 1;
	const segments = Array.from({ length: dice.below(6) }, () => {
		const startLine = line;
		if (dice.below(2)) {
			line += 1 + dice.below(4);
			return { kind: "elided", startLine, endLine: line - 1 };
		}
		const text = Array.from({ length: 1 + dice.below(3) }, () => dice.pick(LINES)).join("\n");
		line += text.split("\n").length;
		return { kind: "kept", startLine, endLine: line - 1, text };
	});
	for (const [hashLines, lineNumbers] of [[true, true], [false, true], [false, false]] as const)
		calls.call("formatReadSummary", read.formatReadSummary as (...args: unknown[]) => unknown, { hashLines, lineNumbers }, { segments });
}

for (let i = 0; i < 60; i++) {
	const scores = Array.from({ length: dice.below(12) }, () => (dice.below(3) ? dice.below(5) / 4 : null));
	calls.call("heatRanks", spotlight.heatRanks, scores);
	calls.call("encodeHeat", spotlight.encodeHeat, scores, dice.below(12));
	const values = scores.map(score => (score ?? -1) * 1.5);
	const encoded = spotlight.encodeRankPart(values, 1.2);
	calls.add("encodeRankPart", [values, 1.2], encoded);
	calls.call("rankPartAt", spotlight.rankPartAt, encoded, dice.below(12), 1.2);
	calls.call("keptRanges", spotlight.keptRanges, scores.map(score => score !== null));
}
calls.call("rankPartAt", spotlight.rankPartAt, "zz-", 1, 1);

const NAMES = ["Build the parser", "test", "Write docs, tests", "'quoted'", "a;b", "Fix ÄÖ bug", "ab cd"];
for (let i = 0; i < 80; i++) {
	const names = NAMES.filter(() => dice.below(2));
	const task = dice.pick([
		names.join(dice.pick([", ", "; ", "\n", " ", ",\n"])),
		`${dice.pick(NAMES)}, ${dice.pick(["other", '"test"', "`a;b`"])}`,
		dice.pick(NAMES),
		names,
	]);
	const phases = [{ tasks: names.map(content => ({ content })) }, { tasks: [{ content: dice.pick(NAMES) }] }];
	calls.add("todoTaskTargets", [phases, typeof task === "string" ? [task] : task], todo.todoTaskTargets(phases, task));
	calls.call("todoMatchesAnyDescription", todo.todoMatchesAnyDescription, dice.pick([...NAMES, "", "the parser", "fix äö BUG now", "tes"]), [...names, "- build THE parser!", "--"].slice(dice.below(4)));
	const tasks = Array.from({ length: dice.below(9) }, (_, n) => ({ content: `${n}`, status: dice.pick(["pending", "in_progress", "completed", "abandoned", "pending"] as const) }));
	const cap = dice.below(5);
	const matched = tasks.filter(() => dice.below(4) === 0).map(item => item.content);
	const picked = todo.selectCollapsedTodos(tasks, item => matched.includes(item.content), cap);
	calls.add("selectCollapsedTodos", [tasks, matched, cap], { items: picked.items.map(item => Number(item.content)), summary: picked.summary });
}
calls.call("formatPhaseDisplayName", todo.formatPhaseDisplayName, "a\tb\x1b[1m", 14);

const running = { id: "j", type: "bash", status: "running", label: "l", durationMs: 1 };
for (const details of [{ op: "wait" }, { op: "wait", jobs: [] }, { op: "wait", jobs: [running] }, { op: "wait", jobs: [running, { ...running, status: "completed" }] }, { op: "wait", jobs: [running], hasNewOutput: true }, { op: "wait", jobs: [running], cancelled: [{ id: "x", status: "cancelled" }] }, { op: "wait", jobs: [running], cancelled: [] }, { op: "wait", interrupted: true }, { op: "wait", expired: true }, { op: "wait", expired: false }]) {
	calls.call("isWaitingPollDetails", isWaitingPollDetails, details);
	calls.call("isOpenWaitDetails", isOpenWaitDetails, details);
}

// Status events: which ones stay once there are too many.
{
	const log: evalDetails.StatusEventLog = {};
	const events = Array.from({ length: 230 }, (_, n) => (n === 3 ? { op: "todo", committed: true, n } : n % 50 === 7 ? { op: "agent", id: `a${n % 3}`, n } : { op: dice.pick(["read", "mcp_progress"]), n, ...(n % 9 === 0 && { id: "p" }) }));
	for (const event of events) evalDetails.recordStatusEvent(log, event);
	calls.add("recordStatusEvent", [events], log);
}

// Text for the terminal.
const RAW = ["a", "b c", "\t", "\r", "\r\n", "\n", "\x1b[31m", "é", "中", "\u{1f600}", "\x07", "**x**", "_y_", "a_b_c", "`z`", "[l](u)", "![i](u)", "~~s~~", "<t>", "# ", "- ", "> ", "```", "---", "1. ", "[ ] ", "__w__", "*e*", "[r][1]", ".", home, "~/q", "(", ")", "\"", "/x"];
for (let i = 0; i < 250; i++) {
	const text = dice.text(RAW, 9);
	calls.call("sanitizeCarriageReturns", render.sanitizeCarriageReturns, text);
	calls.call("sanitizeDisplayLines", render.sanitizeDisplayLines, text);
	calls.call("sanitizeDisplayWarning", render.sanitizeDisplayWarning, text);
	calls.call("sanitizeDisplaySingleLine", sanitizeDisplaySingleLine, text);
	calls.call("sanitizeDisplayLine", sanitizeDisplayLine, text);
	calls.add("sanitizeDisplayField", [text], sanitizeDisplayField(text) ?? null);
	calls.call("stripInlineMarkdown", (value: string) => stripInlineMarkdown(value), text);
	calls.add("stripInlineMarkdownWords", [text], stripInlineMarkdown(text, { keepIntrawordUnderscores: true }));
	const lines = [text, dice.text(RAW, 6), dice.text(RAW, 6)];
	calls.call("plainLine", render.plainLine, lines);
	calls.call("reportLine", render.reportLine, lines);
	const width = dice.below(20);
	calls.call("previewLine", (value: string, max: number) => render.previewLine(value, max), text, width);
	calls.call("cardLine", render.cardLine, text, width);
	calls.call("truncateToWidth", (value: string, max: number) => truncateToWidth(value, max), text, width);
	calls.call("replaceTabs", replaceTabs, text);
	const fence = render.openingFence(text);
	calls.add("openingFence", [text], fence ?? null);
	calls.call("shortenEmbeddedPaths", (value: string) => render.shortenEmbeddedPaths(value), text);
	calls.call("shortenEmbeddedPathsKeeping", (value: string) => render.shortenEmbeddedPaths(value, undefined, true), text);
	calls.call("shortenPath", (value: string) => render.shortenPath(value), dice.pick([text, home + text]));
}
const FENCES = ["```", "  ````  ", "~~~", "~~~ x", "    ```", "```ts", "```a`b", "~~~a~b", "```` "];
for (const line of FENCES) {
	calls.add("openingFence", [line], render.openingFence(line) ?? null);
	for (const char of ["`", "~"]) calls.call("closesFence", render.closesFence, line, char, 3);
	calls.call("closesFence", render.closesFence, line, "`", 4);
}
for (const [text, key] of [[`${home}/a`, "path"], [`${home}/a`, "x"], [`cat ${home}/a`, undefined], [`file://${home}/a%20b`, "url"], ["file://host/a", "url"], ["https://x", "url"], ["file:///C:/x", "url"], ["file:///%zz", "url"], [`${home}/a`, "url"]] as const)
	calls.call("shortenToolArgumentPaths", render.shortenToolArgumentPaths, text, key);
calls.call("disambiguateDisplayLabels", render.disambiguateDisplayLabels, ["a", "a", "a (2)", "b", "a\r\nb", "a\nb"], ["b"]);
calls.call("sanitizeDisplayWarnings", render.sanitizeDisplayWarnings, Array.from({ length: 11 }, (_, n) => `w${n} ${"x".repeat(n * 12)}`));
calls.call("sanitizeDisplayWarnings", render.sanitizeDisplayWarnings, ["a", "b"]);
const errors = Array.from({ length: 30 }, (_, n) => `e${n % 25}`);
for (const given of [[], ["a", "a"], errors]) {
	calls.call("formatParseErrors", render.formatParseErrors, given);
	calls.call("formatParseErrors", render.formatParseErrors, given, 40);
	calls.call("capParseErrors", render.capParseErrors, given);
}
for (const input of ["a", '["a","b"]', ' ["a"] ', '["a",5]', "[a]", "[]", ""]) calls.call("toPathList", render.toPathList, input);
for (let i = 0; i < 60; i++) {
	const text = dice.text(["a", ",", ";", " ", "{", "}", "\\", "é", "\u00a0"], 12);
	for (const mode of ["comma", "semicolon", "whitespace", "mixed"] as const) calls.call("splitTopLevelDelimitedPath", render.splitTopLevelDelimitedPath, text, mode);
}
for (const [marker, line, width] of [["*", 5, 3], [" ", 12, 1], ["", "", 2], ["+", "", 2], ["-", " 7 ", 0]] as const) calls.call("formatCodeFrameLine", render.formatCodeFrameLine, marker, line, "x", width);
calls.call("formatMoreItems", render.formatMoreItems, 1, "todo");
calls.call("formatMoreItems", render.formatMoreItems, 2, "entry");
await calls.write(`${process.argv[2]}/details.txt`);
