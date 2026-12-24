/**
 * Runs upstream's transcript parser over made-up transcripts and writes what it finds.
 *
 *   scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s \
 *     XDG_CACHE_HOME=<scratch>/h TZ=UTC OMP=<oh-my-pi> bun oracle/parser.ts <scratch> <seed> <transcripts> <texts> > cases.jsonl
 *
 * Each line is one case: a transcript with a few parses of it, or a user message with its signals. The same seed
 * gives the same lines.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { prepareUpstream } from "./upstream";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const [scratch, seedText, transcripts, texts] = process.argv.slice(2);
// Upstream's code must never see the user's own directories.
if (!scratch || !path.isAbsolute(scratch) || os.homedir() !== scratch || scratch === os.userInfo().homedir)
	throw new Error("start this with scripts/offline and HOME set to the scratch directory");
for (const key in process.env) if (/^(PI_|OMP_)/.test(key) || (key.startsWith("XDG_") && !process.env[key]?.startsWith(`${scratch}/`))) throw new Error(`unset ${key}`);
const root = fs.existsSync(path.join(scratch, "upstream")) ? path.join(scratch, "upstream") : await prepareUpstream(scratch);
const parser = await import(path.join(root, "packages/stats/src/parser.ts"));
const metrics = await import(path.join(root, "packages/stats/src/user-metrics.ts"));
const { getSessionsDir, getStatsDbPath, getAgentDbPath } = await import(path.join(root, "packages/utils/src/index.ts"));
const SESSIONS: string = getSessionsDir();
for (const used of [SESSIONS, getStatsDbPath(), getAgentDbPath()]) if (!used.startsWith(`${scratch}/`)) throw new Error(`outside the scratch directory: ${used}`);
// A session with a relative directory is resolved from the current one.
process.chdir("/");
/** The sessions directory in the recording. */
const SHOWN = "/home/user/.omp/agent/sessions";

let state = Number(seedText) >>> 0;
/** mulberry32 */
function random(): number {
	state = (state + 0x6d2b79f5) >>> 0;
	let t = state;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (n: number) => Math.floor(random() * n);
const chance = (p: number) => random() < p;
const pick = <T>(list: readonly T[]): T => list[int(list.length)];
const some = <T>(most: number, make: () => T): T[] => Array.from({ length: int(most + 1) }, make);

/** Turned into `1e999` and `-1e999` in the text. */
const HUGE = "<<1e999>>";
let damage = 0;
const MISSING = Symbol("missing");
/** `value`, or now and then something that does not belong there. */
function field(value: unknown): unknown {
	if (!chance(damage)) return value;
	return pick([MISSING, MISSING, null, 0, -1, 1.5, "", "5", "abc", true, false, HUGE, [], {}, ["a"], -0, 1e21, "2026-01-02", 2026, ["2026-02-03"]]);
}
function entry(fields: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const key in fields) {
		const value = field(fields[key]);
		if (value !== MISSING && value !== undefined) out[key] = value;
	}
	return out;
}

const WORDS =
	"no nope nah wrong nvm why did you would u broke missed forgot keep still not doesnt doesn't isn’t the same failing i meant said told you asked like as already STOP stop touching doing that NOW WHAT THE HELL CMOOON JSON fuck damn bullshit classes ugh ughh argh grrr nooo whyyy dude omggg yesss !!! ??? !?1 !!!111 :( ;-(( ... thats that’s not right what it makes zero sense wait, please fix file.ts AGENTS.md src/a.ts @src/b.ts https://x.test/a?b=1 `code NOW` <b>LOUD</b> <br/> [Image #1] é ÀÉÎ Ω привет ПРИВЕТ 😀 ǅ ß ı ſtill K \u00a0 \ufeff \u001b[31m".split(
		" ",
	);
const PHRASES = [
	"like i said", "as i told you", "i meant", "i already did", "i asked you", "i asked them", "still doesn't", "still  the same", "still works", "you didn’t", "you did not", "you keep", "why would u", "why did you",
	". stop doing", "\nstop fixing", "thats not right", "that's not what i wanted", "makes no sense", "makes zero sense", "no wait", "no-op", "no - not", "Nope,", "you\nbroke",
];
function prose(): string {
	const parts: string[] = [];
	for (let n = 1 + int(14); n > 0; n--) {
		parts.push(chance(0.2) ? pick(PHRASES) : pick(WORDS));
		parts.push(pick([" ", " ", " ", " ", " ", ". ", ", ", "\n", "\n\n", "! ", "? ", "  ", "\t", "", "-", "…", "\r\n", "\u2028"]));
	}
	if (chance(0.1)) parts.push("\n```ts\nNO WAY!!!\n```\n");
	if (chance(0.1)) parts.push("\n> WHY ARE YOU LIKE THIS\n");
	if (chance(0.05)) parts.push("<task name=\"a\">\nSTOP IT NOW\n</task>");
	if (chance(0.03)) parts.push("x😀".repeat(1500 + int(1000)));
	return parts.join("");
}

const FILES = ["a.ts", "src/b.ts", "/repo/a.ts", "./src/../a.ts", "local://0.log", "artifact://3", "my dir/c.md", "/repo/src/d[1].ts", "src/{b,d}.ts"];
const LINES = ["alpha", "beta  ", "  gamma", "delta(id)", "id = id2;", "", "}", "alpha beta", "-minus", " space", "$id", "αid", "… rest"];
const selector = () =>
	pick(["", "", ":1-5", ":3+4", ":-3", ":2", ":5-", ":2-4,8", ":raw", ":raw:2-9", ":conflicts", ":IMG", ":4+0", ":x", ":7-3", ":-2-5", ":1,", ":1-4:2-3", ":+3", "::2"]);
const readPath = () => pick(["", "", "", " "]) + pick(FILES) + selector();

function sloppyPatch(): string {
	const out: string[] = [];
	for (let n = 1 + int(3); n > 0; n--) {
		if (chance(0.8)) out.push(`@@${":"}open ${pick([pick(FILES), JSON.stringify(` ${pick(FILES)} `), "all", `${pick(FILES)} all`, "", "\"broken"])}`);
		for (let k = int(3); k >= 0; k--) {
			out.push(pick([`@@${":"}find`, `@@${":"}find`, `@@${":"}find`, `@@${":"}find `, `@@${":"}Find`]));
			for (const line of some(4, () => pick([...LINES, "…", `\\@@${":"}find`, `\\\\@@${":"}open x`, `\\@@${":"}repnn`, "\\***  End  Patch ", "\\*** end patch x", "*** Edit File: ghost.ts", "@at"]))) out.push(line);
			out.push(pick(["rep", "rep", "repn", "before", "after", "end", "rep "]).replace(/^/, `@@${":"}`));
			for (const line of some(2, () => pick(LINES))) out.push(line);
		}
	}
	return out.join(pick(["\n", "\n", "\n", "\r\n"]));
}
function starredPatch(): string {
	const out: string[] = chance(0.3) ? ["*** Begin Patch"] : [];
	for (let n = 1 + int(3); n > 0; n--) {
		out.push(`*** ${pick(["Edit", "Edit", "Edit", "Update", "Add", "Delete"])} File: ${pick([pick(FILES), `"${pick(FILES)}"`, `${pick(FILES)} all`, " "])}${pick(["", "", " ", "\t"])}`);
		if (chance(0.1)) out.push(`*** Move to: ${pick(FILES)}`);
		for (let k = int(3); k >= 0; k--) {
			out.push(pick(["*** Find", "*** Find", "*** Find all", "*** Replace", "*** ReplaceN", "*** Insert Before", "*** Delete Block: x", "*** Cut", "*** Find "]));
			for (const line of some(4, () => pick([...LINES, "…", "-alpha", " beta", "+new", "*** Update File: ghost.ts", ""]))) out.push(line);
			if (chance(0.8)) out.push(pick(["*** Replace", "*** ReplaceN", "*** End Patch"]));
			for (const line of some(2, () => pick([...LINES, "-alpha", " id"]))) out.push(line);
		}
	}
	return out.join(pick(["\n", "\n", "\n", "\r\n", "\n\n"]));
}

function callArguments(tool: string): unknown {
	switch (tool.trim()) {
		case "read":
			return entry({ i: "look", path: readPath() });
		case "edit":
			return entry({ input: pick([sloppyPatch, sloppyPatch, starredPatch, prose])(), path: chance(0.3) ? pick(FILES) : undefined });
		case "write":
			return entry({ path: pick([...FILES, "proc://1/kill"]), content: "x" });
		case "ast_edit":
			return entry({ paths: chance(0.8) ? some(3, () => pick([...FILES, "**/*.ts", "src/?.ts", "/repo/[ab].ts"])) : undefined, path: "a.ts" });
		case "bash":
			return entry({ i: "run", command: prose() });
		case "grep":
			return entry({ pattern: prose(), path: chance(0.5) ? pick(FILES) : undefined, 7: "seven", limit: int(9) / 2 });
		case "eval":
			return entry({ code: prose(), language: "py" });
		default:
			return field({ query: chance(0.5) ? prose() : 3, "10": [prose(), { nested: true, file_path: "a b", urls: ["x y", "z"] }], "2": null, i: "note", o: { i: "kept words" }, big: chance(0.1) ? some(400, () => `w${int(1000)}`).join(" ") : 1e21 });
	}
}

const TOOLS = ["read", "read", "read", "edit", "edit", "write", "ast_edit", "bash", "grep", "eval", "find", " read ", "bash command=\"ls\"", "é", ""];
const range = (): unknown => (chance(0.05) ? pick([[1], ["1", 2], null, [3, HUGE]]) : ((a: number) => [a, a + int(6)])(1 + int(20)));
const original = () =>
	field(
		entry({
			url: pick(["local://0.log", "local://1.log", "artifact://3", "local://007.log", "artifact://9", null]),
			lines: 5 + int(30),
			start: pick([1, 1, 1, 0, 4]),
			path: pick(["a.ts", "src/b.ts", "/repo/a.ts", undefined]),
			heat: chance(0.3) ? "0123-" : undefined,
			kept: some(4, range),
			windows: chance(0.3)
				? some(3, () => field(entry({ at: int(12), lines: int(12), start: 1 + int(5), path: pick(["a.ts", "src/b.ts", "x.ts"]), wholeFile: chance(0.3) ? true : undefined })))
				: undefined,
		}),
	);
const shapeFields = () => ({
	tool: pick(["read", "read", "read", "bash"]),
	steps: ["window", 3, "dump"].slice(0, int(4)),
	inChars: int(9000), outChars: int(900), inTokens: int(3000), outTokens: int(300),
	plainChars: chance(0.5) ? int(4000) : undefined, plainTokens: chance(0.5) ? int(1000) : undefined, cappedTokens: chance(0.1) ? int(1000) : undefined,
	holdout: chance(0.2) ? true : undefined, gated: chance(0.1) ? true : undefined, scoreFree: chance(0.1) ? true : undefined,
});

const callIds: string[] = [];
let entryIds: string[] = [];
let nextId = 0;
const stamp = () => pick([new Date(1767225600000 + int(1e9)).toISOString(), new Date(1767225600000 + int(1e9)).toISOString(), "2026-03-04", "yesterday", "1969-12-31T23:59:59.500Z", "Mar 3, 2026 10:00"]);
function id(): string {
	nextId++;
	const made = chance(0.03) && entryIds.length > 0 ? pick(entryIds) : pick([`e${nextId}`, `e${nextId}`, `e${nextId}`, String(100 - nextId), `a${nextId}`]);
	entryIds.push(made);
	return made;
}
const parent = () => (entryIds.length === 0 ? null : chance(0.75) ? entryIds.at(-1) : pick(entryIds));
const usage = () =>
	field(
		entry({
			input: int(1000), output: int(100), cacheRead: int(5000), cacheWrite: int(500), totalTokens: chance(0.8) ? int(9000) : undefined,
			premiumRequests: chance(0.2) ? pick([0, 1, 0.33, 2]) : undefined,
			orchestration: chance(0.1) ? entry({ input: int(50), output: int(50), cacheRead: int(50) }) : undefined,
			cttl: chance(0.2) ? entry({ ephemeral5m: int(50), ephemeral1h: int(50) }) : undefined,
			aiu: chance(0.1) ? entry({ nano: int(1e9) }) : undefined,
			cost: chance(0.7) ? entry({ input: 0.5, output: 0.25, cacheRead: chance(0.8) ? 0.125 : undefined, cacheWrite: 0, total: chance(0.8) ? 0.875 : undefined }) : undefined,
		}),
	);
const model = () =>
	pick([
		{ api: "anthropic-messages", provider: "anthropic", model: "claude-opus-4-5" },
		{ api: "openai-responses", provider: "openai", model: "gpt-5.4" },
		{ api: "openai-codex-responses", provider: "openai-codex", model: "gpt-5.4-codex" },
		{ api: "openai-completions", provider: "openrouter", model: "openai/gpt-5.4" },
		{ api: "google-generative-ai", provider: "google", model: "gemini-3-pro" },
		{ api: "devin-agent", provider: "devin", model: "swe-2" },
		{ api: "openai-completions", provider: "deepseek", model: "deepseek-v4-flash" },
		{ api: "openai-completions", provider: "stencil", model: "gpt-5.4" },
	]);
const TIERS = ["auto", "default", "flex", "scale", "priority", "ultrafast", "fast", "odd"];

function message(): Record<string, unknown> {
	const role = pick(["user", "assistant", "assistant", "assistant", "toolResult", "toolResult", "bashExecution"]);
	if (role === "user") {
		return entry({
			role, synthetic: chance(0.05) ? true : undefined, attribution: chance(0.1) ? pick(["agent", "user"]) : undefined,
			content: chance(0.4) ? prose() : some(3, () => field(entry({ type: pick(["text", "text", "image"]), text: prose() }))),
		});
	}
	if (role === "assistant") {
		const content = some(3, () => {
			if (chance(0.3)) return field(entry({ type: "text", text: "ok" }));
			const name = pick(TOOLS);
			const call = chance(0.05) && callIds.length > 0 ? pick(callIds) : `c${nextId}_${int(1e6)}`;
			callIds.push(call);
			return field(entry({ type: "toolCall", id: call, name, arguments: callArguments(name) }));
		});
		return entry({
			role, content, ...model(), usage: usage(), stopReason: chance(0.8) ? "stop" : undefined, errorMessage: chance(0.1) ? pick(["boom", ""]) : undefined,
			timestamp: chance(0.8) ? 1767225600000 + int(1e9) + pick([0, 0, 0.5]) : 0, duration: chance(0.8) ? int(9000) : undefined, ttft: chance(0.5) ? int(900) : undefined,
			serviceTier: chance(0.3) ? pick(TIERS) : undefined,
		});
	}
	const text = pick(["ok", "… [3-9] (read local://4.log:3-9)", "see artifact://12 and artifact://12, LOCAL://9.log local://2.log.", prose()]);
	return entry({
		role, toolCallId: callIds.length > 0 && chance(0.9) ? pick(callIds.slice(-4)) : `r${nextId}`, toolName: "read", isError: chance(0.2),
		content: some(2, () => field(entry({ type: "text", text }))), timestamp: 1767225600000 + int(1e9),
		details: chance(0.6)
			? field(entry({ spotlight: field(entry({ ...shapeFields(), original: chance(0.8) ? original() : undefined })), __synthetic: chance(0.2) ? true : undefined, executed: chance(0.2) ? false : undefined }))
			: undefined,
	});
}

function transcriptEntry(): Record<string, unknown> {
	const kind = pick(["message", "message", "message", "message", "message", "message", "message", "custom", "custom", "custom", "model_usage", "tier", "title", "compaction", "custom_message", "reset_boundary", "session", "model_change"]);
	const head = (type: string) => ({ type, parentId: parent(), id: id(), timestamp: stamp() });
	switch (kind) {
		case "message":
			return entry({ ...head(kind), message: message() });
		case "custom": {
			const customType = pick(["spotlight:session", "spotlight:assignment", "spotlight:shape", "spotlight:shape", "tool_approval_requested", "tool_approval_requested", "tool_approval_resolved", "tool_approval_resolved", "committed-head", "tan-fork-boundary"]);
			const call = callIds.length > 0 ? pick(callIds.slice(-4)) : "c";
			let data: Record<string, unknown> = {};
			if (customType === "spotlight:assignment") data = { arm: pick(["vylv5", "plain"]) };
			else if (customType === "spotlight:shape")
				data = { toolCallId: call, ...shapeFields(), ms: int(500), spotlight: entry({ calls: int(3), failures: int(2), ms: int(400), costUsd: random(), failureCauses: chance(0.4) ? entry({ timeout: 1, "12": 2, bad_reply: 0, "3": 1 }) : undefined }) };
			else if (customType.startsWith("tool_approval"))
				data = { toolCallId: pick([call, ` ${call} `]), toolName: pick(TOOLS), parentToolCallId: chance(0.3) ? "outer" : undefined, approvalMode: "write", reason: chance(0.5) ? "why" : undefined, requestedAt: stamp(), resolvedAt: chance(0.8) ? stamp() : undefined, approved: chance(0.5) };
			return entry({ ...head(kind), customType, data: entry(data) });
		}
		case "model_usage":
			return entry({ ...head(kind), purpose: pick(["title", "judge", "", "cache-warm:x"]), ...model(), usage: usage(), stopReason: chance(0.5) ? "stop" : undefined, errorMessage: chance(0.1) ? "bad" : undefined, duration: int(900), ttft: chance(0.5) ? int(90) : undefined, serviceTier: "priority" });
		case "tier":
			return entry({ ...head("service_tier_change"), serviceTier: pick([null, pick(TIERS), "openai-only", "claude-only", entry({ openai: pick(TIERS), google: pick(TIERS), anthropic: pick(TIERS), devin: pick(TIERS) })]) });
		case "title":
			return entry({ ...head(pick(["title", "title_change"])), title: "A title" });
		case "compaction":
			return entry({ ...head(kind), method: pick(["snapcompact", "snapcompact", "llm"]), tokensBefore: int(99999), tokensAfter: chance(0.8) ? int(9999) : undefined });
		case "custom_message":
			return entry({ ...head(kind), customType: pick(["skill-prompt", "collab-prompt", "btw-inject", "notice"]), attribution: chance(0.6) ? "user" : "agent" });
		case "session":
			return entry({ type: kind, id: "s", timestamp: stamp(), cwd: pick(["/repo", "/repo", "/"]), title: chance(0.2) ? "Named" : undefined, inheritedThroughEntryId: chance(0.3) ? (entryIds.at(-1) ?? "e3") : undefined });
		default:
			return entry(head(kind));
	}
}

/** Lines of a file, mostly different ones, so that a Find can have one place. */
const fileLines = () => Array.from({ length: 6 + int(14) }, (_, i) => pick([`line ${i}`, `line ${i}`, `line ${i}  `, `\tfoo(id${i}, id)`, `const $id = id${int(3)};`, "", "}", "-minus", "*** Update File: x.ts"]));

/** A Find for some of these lines: as they are, with gaps, or with white space around them. */
function findIn(lines: string[]): string[] {
	const from = int(lines.length);
	let find = lines.slice(from, from + 1 + int(4));
	if (chance(0.2) && find.length > 2) find.splice(1, 1, "…");
	if (chance(0.2)) find = find.map(line => (chance(0.4) && line.length > 3 ? `${line.slice(0, 1 + int(line.length))}…` : line));
	if (chance(0.1)) find = find.map(line => (chance(0.4) ? `…${line.slice(int(line.length))}` : line));
	if (chance(0.15)) find = ["", ...find, "  "];
	if (chance(0.1)) find = ["…", ...find];
	if (chance(0.15)) find = find.map(line => `${line} `);
	if (chance(0.15)) find = [pick(["id", "$id", "line", "id1", " foo "])];
	return find;
}

/** An edit in one of the dialects of `file`, with Finds in these lines. */
function editOf(file: string, lines: string[]): string {
	const all = chance(0.3);
	const dialect = int(3);
	const out = [dialect === 0 ? `@@${":"}open ${file}` : `*** Edit File: ${file}${chance(0.2) ? " all" : ""}`];
	for (let n = 1 + int(3); n > 0; n--) {
		const find = findIn(lines);
		if (dialect === 0) out.push(`@@${":"}find`, ...find.map(line => (/^\\*@@:/.test(line) ? `\\${line}` : line)), `@@${":"}${all ? "repn" : "rep"}`, "new");
		else if (dialect === 1) out.push(chance(0.2) ? "*** Find all" : "*** Find", ...find, all ? "*** ReplaceN" : "*** Replace", "-new", " new");
		else out.push(all ? "*** ReplaceN" : "*** Replace", ...find.map(line => pick(["-", "-", " "]) + line), "+new");
	}
	return out.join("\n");
}

/** A session where shortened reads are followed by reads and edits of the same files. */
function readsAndEdits(saved: string[][]): Buffer {
	const out: unknown[] = [
		{ type: "session", id: "s1", cwd: "/repo" },
		{ type: "custom", id: "m0", customType: "spotlight:session", data: {} },
	];
	const files = ["a.ts", "src/b.ts", "/repo/c.ts"];
	const kept = (lines: number): [number, number][] => some(3, () => 1 + int(lines)).map(from => [from, from + int(4)]);
	let calls = 0;
	const step = (name: string, args: unknown, details?: unknown) => {
		calls++;
		out.push({ type: "message", id: `r${calls}`, message: { role: "assistant", content: [{ type: "toolCall", id: `c${calls}`, name, arguments: args }] } });
		out.push({ type: "message", id: `t${calls}`, message: { role: "toolResult", toolCallId: `c${calls}`, content: [], details } });
	};
	for (let n = 4 + int(10); n > 0; n--) {
		const at = int(files.length);
		const file = files[at];
		const lines = saved[at];
		switch (int(4)) {
			case 0: {
				if (chance(0.3)) {
					const other = (at + 1) % files.length;
					// Both files in one original.
					const windows = [
						{ at: 0, lines: lines.length, start: 1, path: file },
						{ at: lines.length, lines: saved[other].length, start: chance(0.7) ? 1 : 5, path: files[other], wholeFile: true },
					];
					const total = lines.length + saved[other].length;
					step("read", { path: `${file};${files[other]}` }, { spotlight: { tool: "read", original: { url: `local://${at}${other}.log`, lines: total, kept: kept(total), windows } } });
				} else {
					step("read", { path: file }, { spotlight: { tool: "read", holdout: chance(0.2), original: { url: `local://${at}.log`, lines: lines.length, start: chance(0.8) ? 1 : 3, path: file, kept: kept(lines.length) } } });
				}
				break;
			}
			case 1:
				step("read", { path: `${file}:${1 + int(12)}${pick(["", "-", `-${4 + int(12)}`, `+${int(5)}`, ",2-3", ":-2"])}` });
				break;
			case 2:
				step("edit", { input: editOf(chance(0.7) ? file : `/repo/${file.replace("/repo/", "")}`, lines) });
				break;
			default:
				step(...pick<[string, unknown]>([["bash", { command: "ls" }], ["read", { path: file }], ["ast_edit", { paths: ["src/*.ts"] }], ["write", { path: file }], ["read", { path: `${file}:-3` }]]));
		}
	}
	return Buffer.from(out.map(entry => `${JSON.stringify(entry)}\n`).join(""));
}

function transcript(): Buffer {
	const lines: Buffer[] = [];
	if (chance(0.3)) lines.push(Buffer.from('{"type":"title","v":1,"title":"First"}'));
	const through = chance(0.15) ? `e${1 + int(12)}` : undefined;
	lines.push(Buffer.from(JSON.stringify({ type: "session", id: "s1", cwd: "/repo", parentSession: through ? "p" : undefined, inheritedThroughEntryId: through })));
	if (chance(0.7)) lines.push(Buffer.from(JSON.stringify({ type: "custom", id: "m0", customType: "spotlight:session", data: {} })));
	for (let n = int(30); n >= 0; n--) {
		let text = JSON.stringify(transcriptEntry()).replaceAll(`"${HUGE}"`, () => pick(["1e999", "-1e999", "1E400"]));
		if (chance(damage / 4)) text = text.replace('"id"', '"id":"twice","id"');
		let line = Buffer.from(text);
		if (chance(damage / 4)) line = line.subarray(0, int(line.length));
		if (chance(damage / 4) && line.length > 0) line[int(line.length)] = int(256);
		if (chance(damage / 4)) line = Buffer.concat([line, Buffer.from("\r\r")]);
		if (chance(damage / 8)) line = Buffer.concat([Buffer.from("\ufeff"), line]);
		lines.push(line);
		if (chance(damage / 4)) lines.push(Buffer.from(pick(["", "null", "0", "false", '""', "[]", "[1]", "{}", "{", "  ", "\r", "nonsense"])));
		if (chance(damage / 60)) lines.push(Buffer.from(pick(["5", "true", '"x"', "1.50"])));
	}
	const end = chance(0.85) ? "\n" : "";
	return Buffer.concat(lines.flatMap((line, i) => [line, Buffer.from(i + 1 < lines.length ? "\n" : end)]));
}

// What the rows look like in the recording.

const num = (value: unknown) => (typeof value === "number" && !Number.isFinite(value) ? String(value) : (value ?? null));
/** What a number column of SQLite makes of a value. */
function column(value: unknown): unknown {
	if (typeof value === "boolean") return value ? 1 : 0;
	if (typeof value === "string") return /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(value) ? Number(value) : null;
	return typeof value === "number" ? num(value) : null;
}
/** What a text column makes of it. */
function text(value: unknown): string | null {
	if (typeof value === "boolean") return value ? "1" : "0";
	return typeof value === "string" || typeof value === "number" ? String(value) : null;
}
const counter = (value: unknown) => (typeof value === "number" ? num(value) : null);
const ranges = (list: [number, number][]) => list.map(r => r.map(num));
type Row = Record<string, any>;

function shown(result: Row, stamps: { mtime: number }): Row & { state: string | null } {
	const state = result.parserState && { ...result.parserState, ino: 1, birthtimeMs: 2, mtimeMs: stamps.mtime };
	return {
		stats: result.stats.map((s: Row) => {
			const u = s.usage;
			const c = u.cost;
			const part = (from: any, key: string) => (from ? counter(from[key]) : null);
			return [
				s.sessionFile, s.entryId, s.folder, s.model, s.provider, s.api, num(s.timestamp), column(s.duration), column(s.ttft),
				text(s.stopReason) ?? (s.purpose !== undefined ? "stop" : s.errorMessage ? "error" : "aborted"), text(s.errorMessage), s.agentType, s.purpose ?? null, s.serviceTier,
				[u.input, u.output, u.cacheRead, u.cacheWrite, u.totalTokens, column(u.premiumRequests), part(u.aiu, "nano")],
				u.orchestration && typeof u.orchestration === "object" && !Array.isArray(u.orchestration) ? ["input", "output", "cacheRead"].map(k => part(u.orchestration, k)) : null,
				[part(u.cttl, "ephemeral5m"), part(u.cttl, "ephemeral1h")],
				c ? ["input", "output", "cacheRead", "cacheWrite", "total"].map(k => column(c[k])) : null,
			];
		}),
		userStats: result.userStats.map((s: Row) => [s.sessionFile, s.entryId, s.folder, s.timestamp, s.model, s.provider, s.chars, s.words, s.yelling, s.profanity, s.anguish, s.negation, s.repetition, s.blame, s.prose.toWellFormed(), s.proseHash]),
		userLinks: result.userLinks.map((s: Row) => [s.sessionFile, s.entryId, text(s.model), text(s.provider)]).filter((s: unknown[]) => s[2] !== null && s[3] !== null),
		toolCalls: result.toolCalls.map((s: Row) => [s.sessionFile, s.entryId, s.toolCallId, s.folder, s.toolName, s.model, s.provider, s.timestamp, s.agentType, s.callsInTurn, s.argsChars, s.resultChars ?? null, s.isError ?? null]),
		toolResults: result.toolResults.map((s: Row) => [s.sessionFile, s.toolCallId, s.resultChars, s.isError]),
		toolApprovals: result.toolApprovals.map((s: Row) => [s.sessionFile, s.toolCallId, s.parentToolCallId ?? null, s.folder, s.toolName, s.approvalMode ?? null, s.requestedAt ?? null, s.requestReason ?? null, s.approved ?? null, s.resolvedAt ?? null, s.resolveReason ?? null]),
		compactions: result.snapcompactCompactions.map((s: Row) => [s.sessionFile, s.entryId, s.folder, s.timestamp, s.tokensBefore, s.tokensAfter]),
		sessions: result.spotlight.sessions.map((s: Row) => [s.sessionFile, s.folder, s.markedAt, s.cwd, s.title]),
		titles: result.spotlight.titles.map((s: Row) => [s.sessionFile, s.title]),
		shapes: result.spotlight.shapes.map((s: Row) => [
			s.sessionFile, s.toolCallId, s.timestamp, s.tool, s.inChars, s.outChars, s.inTokens, s.outTokens, s.plainChars, s.plainTokens, s.cappedTokens, s.scoreFree, s.steps, s.hasDetails, s.holdout, s.gated,
			s.original && [
				s.original.url, s.original.path, s.original.start, s.original.lines, ranges(s.original.hidden), num(s.original.hiddenLines), s.original.heat, ranges(s.original.kept),
				s.original.windows.map((w: Row) => [w.path, w.start, w.lines, w.at, ranges(w.hidden), w.wholeFile]),
			],
			s.artifacts, s.spotlight && [s.spotlight.calls, s.spotlight.failures, s.spotlight.failureCauses && Object.entries(s.spotlight.failureCauses), s.spotlight.ms, s.spotlight.costUsd], s.shapeMs,
		]),
		calls: result.spotlight.calls.map((s: Row) => [s.sessionFile, s.toolCallId, s.entryId, s.timestamp, s.seq, s.toolName, s.callsInTurn, s.target.toWellFormed(), s.edits, s.argTokens?.map((t: string) => t.toWellFormed()) ?? null]),
		callResults: result.spotlight.callResults.map((s: Row) => [s.sessionFile, s.toolCallId, s.resultChars, s.artifacts]),
		requests: result.spotlight.requests.map((s: Row) => [s.sessionFile, s.entryId, s.timestamp]),
		needs: result.spotlight.needs.map((s: Row) => [s.sessionFile, s.toolCallId, s.file, s.open, ranges(s.reread), ranges(s.edit)]),
		newOffset: result.newOffset,
		reset: result.reset ?? false,
		state: state ? JSON.stringify(state) : null,
	};
}

const PATHS = ["--work--pi--/s1.jsonl", "--work--pi--/s1/Sub.jsonl", "--work--pi--/s1/__advisor.jsonl", "-odd---name/s1/Sub/Deep.jsonl"];
const emit = (value: unknown) => process.stdout.write(`${JSON.stringify(value).replaceAll(SESSIONS, SHOWN)}\n`);

for (let n = 0; n < Number(transcripts); n++) {
	damage = pick([0, 0, 0.02, 0.08]);
	callIds.length = 0;
	entryIds = [];
	nextId = 0;
	const files = chance(0.35) ? [fileLines(), fileLines(), fileLines()] : undefined;
	const content = files ? readsAndEdits(files) : transcript();
	const relative = pick(PATHS);
	const file = path.join(SESSIONS, relative);
	fs.rmSync(SESSIONS, { recursive: true, force: true });
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const extra: Record<string, string> = {};
	const own = relative.replace(/\.jsonl$/, "");
	const saved = () => (chance(0.1) ? "\ufeff" : "") + Array.from({ length: 8 + int(30) }, () => pick(LINES)).join("\n");
	if (files) {
		for (const a of [0, 1, 2]) {
			extra[path.join(own, `local/${a}.log`)] = files[a].join("\n");
			const b = (a + 1) % 3;
			extra[path.join(own, `local/${a}${b}.log`)] = [...files[a], ...files[b]].join("\n");
		}
	} else for (const name of ["local/0.log", "local/1.log", "3.read.log", "9.bash.log"]) if (chance(0.7)) extra[path.join(chance(0.8) ? own : path.dirname(relative), name)] = saved();
	for (const name in extra) {
		fs.mkdirSync(path.dirname(path.join(SESSIONS, name)), { recursive: true });
		fs.writeFileSync(path.join(SESSIONS, name), extra[name]);
	}
	let bytes: Buffer = Buffer.alloc(0);
	let mtime = 1000;
	const write = (next: Buffer) => {
		if (next.equals(bytes) && fs.existsSync(file)) return;
		bytes = next;
		mtime++;
		// In place, so that the file keeps its number and the time it was made.
		const handle = fs.openSync(file, fs.existsSync(file) ? "r+" : "w+");
		fs.ftruncateSync(handle, 0);
		fs.writeSync(handle, bytes, 0, bytes.length, 0);
		fs.closeSync(handle);
		fs.utimesSync(file, mtime, mtime);
	};
	const parses: unknown[] = [];
	let lastState: string | null = null;
	const parse = async (offset: number, state: Row | undefined, replay: boolean): Promise<Row | undefined> => {
		const given = state && JSON.stringify({ ...state, ino: 1, birthtimeMs: 2, mtimeMs: state.mtimeMs / 1000 });
		// The length when the file has the start of the content, and "last" for the state of the parse before.
		const step = {
			bytes: content.subarray(0, bytes.length).equals(bytes) ? bytes.length : bytes.toString("base64"),
			mtime, offset, state: given === undefined ? null : given === lastState ? "last" : given, replay,
		};
		try {
			const result: Row = await parser.parseSessionFile(file, offset, state, replay);
			const row = shown(result, { mtime });
			lastState = row.state;
			parses.push({ ...step, result: row });
			return result;
		} catch (err) {
			parses.push({ ...step, error: (err as Error).message });
			return undefined;
		}
	};
	const cut = int(content.length + 1);
	write(content.subarray(0, cut));
	const first = await parse(0, undefined, false);
	write(content);
	if (first) {
		const saved: Row = JSON.parse(JSON.stringify(first.parserState));
		await parse(first.newOffset, saved, false);
		switch (int(8)) {
			case 0:
				await parse(first.newOffset, undefined, false);
				break;
			case 1:
				await parse(first.newOffset, { ...saved, pendingReplies: undefined }, false);
				break;
			case 2:
				await parse(first.newOffset, { ...saved, spotlight: { ...saved.spotlight, open: saved.spotlight.open.map((r: Row) => ({ ...r, at: undefined })) } }, false);
				break;
			case 3: {
				const changed = Buffer.from(content);
				if (changed.length > 0) changed[int(changed.length)] = 0x20;
				write(changed);
				await parse(first.newOffset, saved, false);
				break;
			}
			case 4:
				write(content.subarray(0, int(content.length + 1)));
				await parse(first.newOffset, saved, false);
				break;
			case 5:
				await parse(first.newOffset, saved, true);
				break;
			case 6:
				await parse(content.length + 5, undefined, false);
				break;
			default:
				await parse(int(content.length + 1), undefined, false);
		}
	}
	emit({ path: path.join(SHOWN, relative), files: Object.fromEntries(Object.entries(extra).map(([k, v]) => [path.join(SHOWN, k), v])), content: content.toString("base64"), parses, header: await parser.readResetFork(file) });
}

for (let n = 0; n < Number(texts); n++) {
	const given = prose();
	const m = metrics.computeUserMessageMetrics(given);
	const judged = metrics.judgeProse(given).toWellFormed();
	emit({ text: given, metrics: [m.chars, m.words, m.yelling, m.profanity, m.anguish, m.negation, m.repetition, m.blame], prose: judged });
}
