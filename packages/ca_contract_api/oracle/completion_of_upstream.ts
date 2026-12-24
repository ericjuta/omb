/**
 * Records completion in the composer, and the small functions that several tools share.
 *
 * <omb>/scripts/offline .. bun completion_of_upstream.ts <omb>/packages/ca_contract_api/fixtures
 */
import "./scratch_only";
import * as fs from "node:fs";
import * as os from "node:os";
import { type AutocompleteItem, CombinedAutocompleteProvider, scoreCommandTextMatch, subsequenceScore } from "@oh-my-pi/pi-coding-agent/autocomplete/autocomplete";
import * as completion from "@oh-my-pi/pi-coding-agent/internal-urls/completion";
import { parseCfgUrl } from "@oh-my-pi/pi-coding-agent/internal-urls/cfg-url";
import { resolveLocalUrlToPath } from "@oh-my-pi/pi-coding-agent/internal-urls/local-protocol";
import { InternalUrlRouter } from "@oh-my-pi/pi-coding-agent/internal-urls/router";
import { splitUrlScheme } from "@oh-my-pi/pi-coding-agent/internal-urls/url-scheme";
import { ToolChoiceQueue } from "@oh-my-pi/pi-coding-agent/session/tool-choice-queue";
import { cursorAppearance } from "@oh-my-pi/pi-coding-agent/tools/cursor-appearance";
import { parseHelpUrl } from "@oh-my-pi/pi-coding-agent/tools/doc-topics";
import { fileOrder, fileWriteOrder } from "@oh-my-pi/pi-coding-agent/tools/earlier-calls";
import { HASHLINE_TAG_SUFFIX_RE, splitAddressableFileLines } from "@oh-my-pi/pi-coding-agent/tools/hashline-format";
import { applyListLimit } from "@oh-my-pi/pi-coding-agent/tools/list-limit";
import { parseMCPProgress } from "@oh-my-pi/pi-coding-agent/tools/mcp-progress";
import * as steps from "@oh-my-pi/pi-coding-agent/tools/shell-steps";
import { TokenRateMeter, TokenRateMirror } from "@oh-my-pi/pi-coding-agent/utils/token-rate";
import { setCurrentTheme } from "@oh-my-pi/pi-tui/theme/runtime";
import { Calls, Dice } from "./calls";

const out = process.argv[2]!;
/** Fixtures keep a small part of the calls. `ORACLE_TIMES=8` records about as many as were compared once. */
const times = Number(process.env.ORACLE_TIMES ?? 1);
const list = <T>(dice: Dice, most: number, make: () => T): T[] => Array.from({ length: dice.below(most + 1) }, make);
const maybe = <T>(dice: Dice, make: () => T): T | null => (dice.below(2) === 0 ? make() : null);
const show = (i: AutocompleteItem) => [i.value, i.label, i.description ?? null, i.icon ?? null, i.iconName ?? null, i.nativeDetail || null, i.state || null, i.hint ?? null, i.descriptionMatch === true, i.inlineAction?.accept ?? null];
const shown = (s: { items: AutocompleteItem[]; prefix: string } | null) => s && [s.prefix, s.items.map(show)];

// ---- the composer -------------------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(11);
	const home = os.homedir();
	const base = `${home}/w`;
	const tree = ["w/src/main.ts", "w/src/Model.ts", "w/src/model view.ts", "w/src/a/deep.md", "w/README.md", "w/model.txt", "w/Zeta/x", "w/alpha/x", "w/.git/HEAD", "w/.hidden", "w/my dir/file one.txt", "w/Thumbs.db", "w/._x", "w/item10", "w/item2", "other/mod.rs", "other/two words/x", "notes.md"];
	for (const path of tree) {
		fs.mkdirSync(`${home}/${path}`.replace(/\/[^/]*$/, ""), { recursive: true });
		fs.writeFileSync(`${home}/${path}`, "");
	}
	const words = ["model", "Model", "mode", "modern", "skill:model-check", "skill:pr-review", "skill:Review", "review", "advisor", "compact", "mcp", "", "m", "sk", "é-x", "skill:"];
	const texts = ["Choose the model", "review code", "", "Mode: on", ": x", "Skill thing", "a: b: c", "Ünder"];
	const typed = ["/", "/", "/mod", "/Mo", "/skill:", "/s", "/re", "/advisor ", "/model ", "/m ", " ", " ", "\t", "see", "sta", "status", "mod", "m", "@", "@src/", "@\"", "@../", "@~/", "@my", "~/", "./", "../", "src/", "src/m", "a/", "\"", "my dir/", "it", "é", "😀", "(", "=", ":", "x y"];
	const rows = () => list(dice, 3, () => dice.pick(["status", "settings", "off", "x"]));
	let dropped = 0;
	for (let i = 0; i < 330 * times; i++) {
		const free = [...words];
		const table = Array.from({ length: 1 + dice.below(7) }, () => ({
			name: free.splice(dice.below(free.length), 1)[0]!, aliases: list(dice, 2, () => dice.pick(words)), description: maybe(dice, () => dice.pick(texts)), icon: dice.below(5) === 0 ? "I" : null, iconName: dice.below(5) === 0 ? "gear" : null,
			argumentHint: dice.below(4) === 0 ? "<x>" : null, allowArgs: dice.pick([null, null, true, false]), allowFileArgs: dice.pick([null, null, null, true, false]), live: maybe(dice, () => dice.pick(texts)),
			args: dice.below(3) === 0 ? rows() : null, inlineArgs: dice.below(3) === 0 ? rows() : null, inlineHint: dice.below(4) === 0 ? "more" : null, runs: dice.below(2) === 0, usage: dice.below(3),
		}));
		const usage = new Map(table.map(c => [c.name, c.usage]));
		const items = (all: string[], accept?: "pick") => all.map(value => ({ value, label: value.toUpperCase(), ...(accept ? { inlineAction: { accept, run: () => {} } } : {}) }));
		const commands = table.map(c => JSON.parse(JSON.stringify(c), (_, v) => v ?? undefined) as typeof c).map((c, n) => ({
			...c, runInline: c.runs ? () => {} : undefined, getAutocompleteDescription: () => table[n]!.live ?? undefined,
			getArgumentCompletions: table[n]!.args ? () => items(table[n]!.args!) : undefined, getInlineArgumentCompletions: table[n]!.inlineArgs ? () => items(table[n]!.inlineArgs!, "pick") : undefined,
			getInlineHint: table[n]!.inlineHint ? (text: string) => `${table[n]!.inlineHint} ${text}` : undefined,
		}));
		const provider = new CombinedAutocompleteProvider(commands as never, base, { commandUsage: name => usage.get(name) ?? 0 });
		const given: unknown[] = [];
		const got: unknown[] = [];
		let leaves = false;
		for (let s = 0; s < 4; s++) {
			const lines = Array.from({ length: 1 + dice.below(3) }, () => dice.text(typed, 4));
			const line = dice.below(lines.length);
			const text = lines[line]!;
			const chars = [...text];
			const before = chars.slice(0, dice.below(2) === 0 ? chars.length : dice.below(chars.length + 1)).join("");
			const column = before.length;
			const kind = dice.pick(["names", "mid", "suggest", "suggest", "suggest", "tab", "tab", "hint"]);
			let result: { items: AutocompleteItem[]; prefix: string } | null = null;
			if (kind === "names") result = provider.trySyncSlashCompletion(before);
			else if (kind === "mid") result = provider.trySyncMidPromptSlashCompletion(lines, line, column);
			else if (kind === "tab") result = await provider.getForceFileSuggestions(lines, line, column);
			else if (kind === "suggest") {
				result = await provider.getSuggestions(lines, line, column);
				// The search for files inside the project is not this package's.
				if (result?.items.some(x => /^"?@/.test(x.value) && x.description !== undefined)) leaves = true;
			}
			// Upstream itself keeps a directory there, and the home directory of this run has another name.
			if (result?.items.some(x => /\.omp|~\/\.\.|home\//.test(x.value) && !x.value.includes(home))) leaves = true;
			if (result?.items.some(x => /^@?"?\//.test(x.value) && !x.value.includes(home))) leaves = true;
			let applied: unknown = null;
			const pick = result ? dice.below(result.items.length) : 0;
			if (result) {
				const a = provider.applyCompletion(lines, line, column, result.items[pick]!, result.prefix);
				applied = [a.lines, a.cursorLine, Buffer.byteLength(a.lines[a.cursorLine]!.slice(0, a.cursorCol))];
			}
			given.push([kind, lines, line, Buffer.byteLength(before), pick]);
			got.push([shown(result), applied, kind === "hint" ? (provider.getInlineHint(lines, line, column) ?? null) : null, kind === "tab" ? provider.shouldTriggerFileCompletion(lines, line, column) : null]);
		}
		if (leaves) dropped++;
		else calls.add("complete", [table, given], got);
	}
	console.log(`left out ${dropped} that searched or listed other files`);
	const pieces = ["m", "o", "d", "mod", "-", ":", "skill", "e", "l", "r", " "];
	for (let i = 0; i < 200 * times; i++) {
		calls.call("scoreCommandTextMatch", scoreCommandTextMatch, dice.text(pieces, 4), dice.text(pieces, 8));
		calls.call("subsequenceScore", subsequenceScore, dice.text(pieces, 3), dice.text(pieces, 8));
	}
	const router = InternalUrlRouter.instance() as unknown as { completionSchemes: () => string[]; complete: () => Promise<unknown> };
	let found: { value: string; label?: string; description?: string }[] = [];
	router.completionSchemes = () => ["skill", "ssh"];
	router.complete = async () => found;
	const values = ["my-skill", "alice%40prod", "a/b.md", "%zz", "Review", "", "é", "model", "mod"];
	for (let i = 0; i < 200 * times; i++) {
		found = JSON.parse(JSON.stringify(list(dice, 5, () => ({ value: dice.pick(values) + dice.text(["x", "-", "y"], 2), label: dice.below(3) === 0 ? "L" : undefined, description: dice.pick([undefined, "", "d"]) }))));
		if (dice.below(60) === 0) found = Array.from({ length: 40 }, (_, n) => ({ value: `my-${n % 7}` }));
		const text = dice.pick(["", "see ", "(", "x", "`", "="]) + dice.pick(["skill:", "SKILL:", "ssh:", "local:", "skill", ":"]) + dice.pick(["//", "/", "", "///"]) + dice.text(["m", "a@p", "my", "/", "é", "%", " ", "(", "R"], 3);
		const r = await completion.getInternalUrlSuggestions(text);
		const lines = [`${text} after`];
		const applied = r && completion.applyInternalUrlCompletion(lines, 0, text.length, r.items[0]!, r.prefix);
		calls.add("getInternalUrlSuggestions", [text, found], [shown(r), applied && [applied.lines, applied.cursorLine, Buffer.byteLength(applied.lines[0]!.slice(0, applied.cursorCol))]]);
	}
	await calls.write(`${out}/completion.txt`);
}

// ---- small tools --------------------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(12);
	const parts = ["help://", "HELP://", "cfg://", "Cfg://", "read", "edit", "/", "/", ".", "save", "a", "?x", "#y", " ", "\n", "é", ":", "x+y-1.z", "://", "[p", "#ABCD", "#abcd", "#12F", "]"];
	for (let i = 0; i < 500 * times; i++) {
		const text = dice.pick(["", "", "help://", "cfg://", " x://"]) + dice.text(parts, 5);
		calls.call("parseHelpUrl", parseHelpUrl, text);
		calls.call("parseCfgUrl", parseCfgUrl, text);
		calls.call("splitUrlScheme", (t: string) => { const r = splitUrlScheme(t); return r ? [r.scheme, r.rest] : null; }, text);
		calls.call("stripTag", (t: string) => t.replace(HASHLINE_TAG_SUFFIX_RE, ""), text);
		calls.call("splitAddressableFileLines", splitAddressableFileLines, text);
	}
	for (let i = 0; i < 130 * times; i++) {
		calls.call("applyListLimit", (n: number, limit: number, headLimit: number, m: boolean) => {
			const r = applyListLimit(Array.from({ length: n }, (_, k) => k), { limit, headLimit, limitType: m ? "match" : "result" });
			return [r.items.length, r.limitReached ?? null, r.meta.matchLimit?.reached ?? null, r.meta.resultLimit?.reached ?? null, r.meta.headLimit?.reached ?? null];
		}, dice.below(12), dice.below(10), dice.below(10), dice.below(2) === 0);
		const member = () => dice.pick<unknown>([undefined, null, 1, 0.5, "7", "text", true, [], -3]);
		calls.call("parseMCPProgress", (v: unknown) => parseMCPProgress(v) ?? null, dice.pick<unknown>([JSON.parse(JSON.stringify({ progress: member(), total: member(), message: member(), more: 1 })), { progress: 1 }, [1], "x"]));
		const files = () => maybe(dice, () => list(dice, 3, () => dice.pick(["/a", "/a/", "/a/b", "/ab", "/a.zip:x", "/a.zip:y/z", "/a.zip", "local://x", "local://x/y", "local://x:1", "C:\\a", "C:\\a\\b", "/"])));
		const effect = dice.pick(["read", "write"] as const);
		const earlier = { name: dice.pick(["edit", "write", "read", "bash"]), effect: dice.pick(["read", "write", "exec"]) };
		calls.call("fileOrder", (e: "read" | "write", ours: string[] | null, call: typeof earlier, theirs: string[] | null) => fileOrder(e, ours ?? undefined)({ ...call, args: {}, tool: { touchedFiles: () => theirs ?? undefined } } as never), effect, files(), earlier, files());
		calls.call("fileWriteOrder", (flush: boolean, ours: string[] | null, call: typeof earlier, theirs: string[] | null) =>
			fileWriteOrder(ours ?? undefined, { index: flush ? 1 : 0, batchId: "b", toolCalls: [{ name: "edit" }, { name: "write" }] } as never)({ ...call, args: {}, tool: { touchedFiles: () => theirs ?? undefined } } as never), dice.below(2) === 0, files(), earlier, files());
		const time = () => dice.pick([1000, 2000, 2500, 3999, 4000, 5000]);
		const own = { text: dice.pick(["", "x"]), modified: maybe(dice, time), open: dice.below(2) === 0 };
		const streams = list(dice, 4, () => ({ id: dice.below(9), kind: dice.pick(["pipe", "file", "output"]), producer: "p1", consumer: dice.pick(["tail", "/f"]), total: dice.below(3), open: dice.below(2) === 0, modified: dice.pick([0, time(), time()]), node: maybe(dice, () => "unit:0:n") }));
		calls.call("outputSources", (o: typeof own, all: typeof streams, now: number) => {
			const infos = all.map(s => ({ ...s, node: s.node ?? undefined }));
			const sources = steps.outputSources({ ...o, modified: o.modified ?? undefined }, steps.nativeShellStreams({ list: () => infos, read: () => null } as never));
			return [sources.map(s => [s.id, s.label, s.detail ?? null, s.empty, s.open, s.modified ?? null, s.node ?? null]), sources.indexOf(steps.liveSource(sources, now))];
		}, own, streams, time());
		const bytes = [...Buffer.from(dice.text(["line\n", "\n", "é", "x", "long text "], 6)), ...list(dice, 1, () => dice.pick([0, 0xff, 0xc3]))];
		calls.call("streamTail", (data: number[], start: number) => {
			const [s] = steps.nativeShellStreams({ list: () => [{ id: 1, kind: "pipe", producer: "", consumer: "", total: 1, open: true, modified: 0 }], read: () => ({ start, data: Uint8Array.from(data) }) } as never);
			return s!.tail() ?? null;
		}, bytes, dice.below(2) * 7);
	}
	const hex = () => `#${Array.from({ length: 3 }, () => dice.below(256).toString(16).padStart(2, "0")).join("")}`;
	for (let i = 0; i < 40 * times; i++) {
		const keys = Array.from({ length: 6 }, hex);
		const near = dice.pick([keys, keys.map(() => keys[0]!), ["#808080", "#828282", ...keys.slice(2)]]);
		let key = 0;
		const order = new Map<string, string>();
		// The palette asks for the subagents' colours by their keys, in order.
		const theme = { dark: true, has: () => true, hex: (name: string) => {
			if (!/subagent/i.test(name)) return "#101010";
			if (!order.has(name)) order.set(name, near[key++ % 6]!);
			return order.get(name)!;
		} };
		setCurrentTheme(theme as never);
		const palettes = Array.from({ length: 6 }, (_, slot) => cursorAppearance(slot, true).palette);
		if (key !== 6) throw new Error(`the theme has ${key} colours for subagents`);
		calls.add("cursorAppearance", [near], palettes);
	}
	const urls = ["local://", "a", "b.md", "/", "/", "..", ".", "%20", "%2e%2e", "%2F", "%5C", "\\", "%zz", "é", "?q", "#f", ":", "@", "X", "%25", " "];
	for (let i = 0; i < 400 * times; i++) {
		const text = dice.pick(["local://", "local://", "local:///", "LOCAL://", "local:/", ""]) + dice.text(urls, 5);
		// Bun loses characters of a path that begins with a dot, or with `@`, after `scheme:/` or `scheme:`.
		if (/^[^/]*:(\/(?!\/))?(\.|%2e|@)/i.test(text)) continue;
		calls.call("resolveLocalUrlToPath", (t: string) => resolveLocalUrlToPath(t, { getArtifactsDir: () => "/s/a", getSessionId: () => "i" } as never), text);
	}
	await calls.write(`${out}/small_tools.txt`);
}

// ---- what a session keeps -----------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(13);
	const count = (text: string) => Buffer.byteLength(text);
	for (let i = 0; i < 60 * times; i++) {
		const meter = new TokenRateMeter(count);
		const mirror = new TokenRateMirror(count);
		let revision = -1;
		let now = 1000;
		const given: unknown[] = [];
		const got: unknown[] = [];
		for (let s = 0; s < 30; s++) {
			now += dice.pick([0, 10, 90, 250, 700, 4000]);
			const kind = dice.pick(["push", "push", "push", "push", "push", "begin", "end", "end", "seed", "reset"]);
			if ((kind === "seed" || kind === "reset") && dice.below(4) !== 0) continue;
			let step: unknown[] = [kind, now];
			if (kind === "push") {
				const text = dice.text(["word ", "wo", "\n", "é", "longer text here ", "x".repeat(40)], 8);
				const delta = dice.pick(["text_delta", "thinking_delta", "toolcall_delta"] as const);
				step = [kind, now, text, delta];
				meter.push(text, delta, now);
				if (meter.revision === revision) mirror.append(text);
			} else if (kind === "begin") meter.begin(now);
			else if (kind === "end") { step.push(dice.pick([null, 0, 50, 900, 4000])); meter.end((step[2] as number | null) ?? undefined, now); }
			else if (kind === "seed") { step.push(dice.pick([0, 20, 900]), dice.pick([0, 100, 9000])); meter.seed(step[2] as number, step[3] as number); }
			else meter.reset();
			if (meter.revision !== revision) { mirror.apply(meter.snapshot()); revision = meter.revision; }
			const later = now + dice.pick([0, 5, 1000]);
			step.unshift(later);
			given.push(step);
			got.push([meter.rate(later), mirror.rate(later)]);
		}
		calls.add("rate", [given], got);
	}
	for (let i = 0; i < 200 * times; i++) {
		const queue = new ToolChoiceQueue();
		const given: unknown[] = [];
		const got: unknown[] = [];
		let ended: unknown = null;
		for (let s = 0; s < 12; s++) {
			const kind = dice.pick(["push", "push", "push", "next", "next", "next", "resolve", "resolve", "reject", "reject", "invoke", "remove", "clear", "label"]);
			if (kind === "clear" && dice.below(4) !== 0) continue;
			const step: unknown[] = [kind];
			let r: unknown = null;
			ended = null;
			if (kind === "push") {
				const o = { label: dice.pick(["a", "b", "a-requeued"]), now: dice.below(3) === 0, rejected: dice.pick(["drop", "requeue", "drop_sequence"] as const), unavailable: dice.pick(["drop", "requeue", "drop_sequence"] as const), invoked: dice.below(3) === 0 };
				const choices = Array.from({ length: dice.below(4) }, () => `t${dice.below(5)}`);
				step.push(choices, o);
				queue.pushSequence(choices.map(name => ({ type: "tool", name })) as never, {
					label: o.label, now: o.now, onResolved: x => { ended = [(x.choice as { name: string }).name, null]; },
					onRejected: x => { ended = [(x.choice as { name: string }).name, x.reason]; return x.reason === "unavailable" ? o.unavailable : o.rejected; },
					...(o.invoked ? { onInvoked: () => 1 } : {}),
				});
			} else if (kind === "next") r = (queue.nextToolChoice() as { name: string } | undefined)?.name ?? null;
			else if (kind === "resolve") queue.resolve();
			else if (kind === "reject") { step.push(dice.pick(["aborted", "error", "unavailable"])); queue.reject(step[1] as never); }
			else if (kind === "invoke") queue.peekInFlightInvoker()?.(0);
			else if (kind === "remove") { step.push(dice.pick(["a", "b", "a-requeued"])); queue.removeByLabel(step[1] as string); }
			else if (kind === "clear") queue.clear();
			else r = queue.consumeLastServedLabel() ?? null;
			given.push(step);
			got.push([r, ended, queue.hasInFlight, queue.inspect()]);
		}
		calls.add("toolChoiceQueue", [given], got);
	}
	await calls.write(`${out}/session_parts.txt`);
}
process.exit(0);
