/**
 * Plays random keys on random texts with upstream's own Vim editor and records what each step leaves.
 *
 *   <omb>/scripts/offline .. bun oracle/record.ts <oh-my-pi checkout> <seed> <cases> > fixtures/random.jsonl
 *   <omb>/scripts/offline .. bun oracle/record.ts <oh-my-pi checkout> --show <fixture> <case>     what a recorded case leaves, step by step
 *
 * The checkout needs its dependencies and the pi-natives addon. The editor runs from its source. One method is added to it as it loads, to read its
 * private registers. A case ends early where upstream splits a surrogate pair or its
 * selection starts past the end of a changed line; see PARITY.md.
 */
import { plugin } from "bun";
import * as os from "node:os";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

// Upstream opens files under the home directory as it loads. Bun keeps the HOME it started with, so it must be set outside.
const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || path.relative(path.resolve(scratch), os.homedir()).startsWith("..")) {
	console.error("start this with `scripts/offline`, and with ORACLE_SCRATCH, HOME and the XDG directories in a scratch directory");
	process.exit(2);
}

const [checkout, ...args] = process.argv.slice(2);
const root = path.resolve(checkout!, "packages");
plugin({
	name: "registers",
	setup(build) {
		build.onLoad({ filter: /composer\/vim-editor\.ts$/ }, async file => ({
			contents: (await Bun.file(file.path).text()).replace(
				"\t#modeNow(): VimMode {",
				"\tdump() { return { named: this.#registers, unnamed: this.#unnamed, anchor: this.#vim.anchor }; }\n\t#modeNow(): VimMode {",
			),
			loader: "ts",
		}));
	},
});
const { VimEditor, UndoHistory } = await import(`${root}/coding-agent/src/ui/composer/vim-editor.ts`);
const { AtomDocument } = await import(`${root}/coding-agent/src/ui/composer/atom-doc.ts`);
const { formatAtomChip } = await import(`${root}/coding-agent/src/atoms/index.ts`);
const { layoutText } = await import(`${root}/tui/src/term/painters/editor.ts`);
const { segmentGraphemes } = await import(`${root}/utils/src/graphemes.ts`);

type Op = [kind: string, a?: string | number | null, b?: string | number | null, rows?: number[]];
interface Case {
	text: string;
	atoms: [number, number, string][] | null;
	normal: boolean;
	undo: boolean;
	slash: boolean;
	clipboard: boolean;
	width: number;
	ops: Op[];
	hashes?: string;
}

const high = (c: number) => c >= 0xd800 && c < 0xdc00;
const low = (c: number) => c >= 0xdc00 && c < 0xe000;
const inPair = (text: string, at: number) => at > 0 && high(text.charCodeAt(at - 1)) && low(text.charCodeAt(at));

/** Whether comparing the texts unit by unit stops inside a pair, which upstream's sessions do. */
function splitsPair(before: string, after: string): boolean {
	const max = Math.min(before.length, after.length);
	let p = 0;
	while (p < max && before.charCodeAt(p) === after.charCodeAt(p)) p++;
	let q = 0;
	while (q < max - p && before.charCodeAt(before.length - 1 - q) === after.charCodeAt(after.length - 1 - q)) q++;
	return inPair(before, p) || inPair(after, p) || inPair(before, before.length - q) || inPair(after, after.length - q);
}

function hash(text: string): string {
	let h = 0x811c9dc5;
	for (const b of new TextEncoder().encode(text)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
	return ((h ^ (h >>> 16)) & 0xffff).toString(16).padStart(4, "0");
}

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

/** Runs a case; `states` holds what each step left, up to the first that splits a pair. */
async function play(c: Case): Promise<string[]> {
	const secrets = (c.atoms ?? []).map(([from, to, id], i) => ({ id: -1 - i, from, to, label: c.text.slice(from, to), data: { type: "secret", id } }));
	let doc = new AtomDocument(c.text, secrets);
	let cursor = 0;
	let split = false;
	const history = new UndoHistory();
	let yanks: string[] = [];
	let requests: string[] = [];
	let rows: number[] | undefined;
	let reads = 0;
	const waiting = new Map<number, (text: string) => void>();
	const put = (next: typeof doc, at: number) => {
		cursor = next.clampCursor(at, cursor);
		doc = next;
	};
	const snapshot = () => ({ text: doc.text, cursor, document: c.atoms ? doc : undefined });
	const slice = (d: typeof doc, from: number, to: number) => {
		({ from, to } = d.snapRange(from, to));
		return new AtomDocument(
			d.text.slice(from, to),
			d.atoms.filter((a: any) => a.from >= from && a.to <= to).map((a: any) => ({ ...a, from: a.from - from, to: a.to - from })),
		);
	};
	/** An edit of the field's own. */
	const edit = (from: number, to: number, text: string) => {
		const before = snapshot();
		const next = doc.applyEdit(from, to, text, from + text.length);
		if (splitsPair(doc.text, next.document.text)) split = true;
		put(next.document, next.cursor);
		if (c.undo) history.push(before);
		vim.edited(before);
	};
	const vim = new VimEditor({
		text: () => doc.text,
		cursor: () => cursor,
		set: (text: string, at: number) => put(text === doc.text ? doc : new AtomDocument(text), at),
		history,
		recordsUndo: c.undo,
		startMode: () => (c.normal ? "normal" : "insert"),
		...(c.width > 0
			? {
					layout: () => {
						const laid = layoutText(doc.text, c.width);
						rows = laid.flatMap((r: any) => [r.start, r.textEnd, r.end, r.last ? 1 : 0]);
						return laid;
					},
				}
			: {}),
		...(c.atoms
			? {
					document: () => doc,
					setDocument: put,
					clipboardDocument: (p: any) => AtomDocument.fromRichText(p.richText, undefined, p.images),
					clipboardSlice: (d: any, from: number, to: number) => ({ richText: d.sliceRichText(from, to), images: [] }),
				}
			: {}),
		historyStep: (older: boolean, count: number) => {
			requests.push(`step ${older} ${count}`);
			const text = older ? `older ${count}\n  prompt (two)` : "newer";
			put(new AtomDocument(text), older ? text.length : 0);
		},
		historySearch: () => requests.push("search"),
		...(c.slash
			? {
					commandLine: () => {
						requests.push("slash");
						edit(cursor, cursor, "/");
					},
				}
			: {}),
		onYank: (text: string, register: string | undefined, payload: any) =>
			yanks.push(`${register ?? ""}=${payload ? AtomDocument.fromRichText(payload.richText).text : text}`),
		...(c.clipboard
			? {
					readClipboard: () =>
						new Promise<string>(resolve => {
							waiting.set(++reads, resolve);
						}),
				}
			: {}),
	});
	const states: string[] = [];
	vim.begin();
	for (const op of c.ops) {
		const [kind, a, b] = op;
		yanks = [];
		requests = [];
		rows = undefined;
		const asked = reads;
		const was = doc.text;
		if (kind === "key") vim.handle({ id: a as string, text: b as string, kind: "press", raw: "" });
		else if (kind === "type") edit(cursor, cursor, a as string);
		else if (kind === "cut") edit(Math.min(a as number, doc.text.length), Math.min(b as number, doc.text.length), "");
		else if (kind === "move") {
			const before = snapshot();
			cursor = doc.clampCursor(a as number, cursor);
			vim.edited(before);
		} else if (kind === "undo") vim.undo();
		else if (kind === "redo") vim.redo();
		else if (kind === "begin") vim.begin();
		else if (kind === "answer") {
			waiting.get(a as number)?.(b as string);
			waiting.delete(a as number);
		}
		await tick();
		if (rows) op[3] = rows;
		else op.length = Math.min(op.length, 3);
		const selection = vim.selection();
		const { named, unnamed, anchor } = vim.dump();
		const lost = anchor !== null && !(anchor.col <= (doc.text.split("\n")[anchor.line]?.length ?? -1));
		const registers = [...named].map(([name, r]: any) => `${name}${r.linewise ? "|" : ":"}${r.text}`).sort((x, y) => x.charCodeAt(0) - y.charCodeAt(0));
		const state = [
			doc.text,
			cursor,
			doc.atoms.map((x: any) => `${x.from}-${x.to}`).join(","),
			vim.mode(),
			vim.pendingText(),
			vim.consumesEscape(),
			selection ? `${selection.from}-${selection.to}` : "",
			vim.anchorOffset() ?? "",
			vim.selectedLines(),
			registers.join("\x1e"),
			unnamed ? `${unnamed.linewise ? "|" : ":"}${unnamed.text}` : "",
			yanks.join("\x1e"),
			requests.join("\x1e"),
			reads - asked,
		].join("\x1f");
		if (split || lost || !state.isWellFormed() || inPair(doc.text, cursor) || (vim.anchorOffset() !== null && inPair(doc.text, vim.anchorOffset())) || splitsPair(was, doc.text)) break;
		states.push(state);
	}
	return states;
}

// ─── Random cases ───────────────────────────────────────────────────────────

let seed = 0;
function random(): number {
	seed = (seed + 0x6d2b79f5) | 0;
	let t = seed;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const below = (n: number) => Math.floor(random() * n);
const pick = <T>(list: readonly T[]): T => list[below(list.length)]!;
const chance = (p: number) => random() < p;

const PLAIN = ["foo", "bar", "a", "b", "x", "one two", "foo-bar", "baz.qux", "  ", " ", " ", " ", "\t", "(", ")", "(a (b) c)", "[x]", "{", "}", "<t>", '"', '"hi"', "'q'", '\\"', "`c`", "_id9", "end.", "why?", ",", "ABC", "Mixed", "42"];
const RICH = ["é", "e\u0301", "naïve", "ß", "İ", "Straße", "ΟΔΟΣ", "ǆ", "ŉ", "漢字", "かな", "，", "—", "…", "😀", "👨‍👩‍👧", "👍🏽", "❤️", "🇫🇷", "𝐀", "\u00a0", "\u200b", "क्षि", "각", "©", "\u0301", "ı", "𐐨", "\ufeff", "\u{10940}", "\u{16ea0}", "\u1acf", "\ua7ce"];
const LETTERS = [..."abcoxfB()[]{}\"'` .,-_1é漢😀"];
const word = () => (chance(0.22) ? pick(RICH) : pick(PLAIN));

function randomText(): string {
	let out = "";
	const lines = below(7);
	for (let i = 0; i <= lines; i++) {
		if (i > 0) out += "\n";
		if (chance(0.18)) continue;
		if (chance(0.2)) out += pick(["  ", " ", "\t", "    "]);
		for (let n = below(7); n >= 0; n--) out += word() + (chance(0.5) ? " " : "");
	}
	return out;
}

const NAMED = ["up", "down", "left", "right", "home", "end", "backspace", "delete", "space", "enter", "tab", "ctrl+r", "ctrl+r", "ctrl+w", "shift+backspace", "ctrl+["];
const KEYS = [..."hjklwbeWBE0^$-+_%{}G;,xXDCSsYdycpPuUrRvVoOiaIAJ~./?:q"];
const MOTIONS = ["w", "b", "e", "W", "B", "E", "$", "0", "^", "j", "k", "h", "l", "G", "gg", "ge", "gE", "}", "{", "%", "_", "+", "-", ";", ",", "gj", "gk"];
const OPERATORS = ["d", "d", "y", "y", "c", ">", "<", "g~", "gu", "gU"];
const OBJECTS = [..."wW\"'`()b[]{}B<>p"];

/** One command, as the texts of its keys. */
function command(): string[] {
	const out: string[] = [];
	if (chance(0.12)) out.push('"', pick([..."abAB_+*-0123\"zft"]));
	if (chance(0.15)) out.push(String(1 + below(4)));
	const motion = () => (chance(0.25) ? [pick([..."fFtT"]), pick(LETTERS)] : [...pick(MOTIONS)]);
	const roll = random();
	if (roll < 0.3) out.push(...motion());
	else if (roll < 0.52) {
		out.push(...pick(OPERATORS));
		if (chance(0.1)) out.push(String(1 + below(3)));
		if (chance(0.35)) out.push(pick(["i", "a"]), pick(OBJECTS));
		else if (chance(0.25)) out.push(out[out.length - 1]!);
		else out.push(...motion());
	} else if (roll < 0.57) out.push("g", pick([..."JviipPgjkeuU~x"]));
	else if (roll < 0.62) out.push("r", pick(LETTERS));
	else if (roll < 0.68) out.push(".");
	else if (roll < 0.74) out.push(pick(["p", "P", "u", "u", "\x12"]));
	else out.push(pick(KEYS));
	return out;
}

const keyOp = (text: string): Op => {
	if (text === "\x12") return ["key", "ctrl+r", ""];
	if (text === " ") return ["key", "space", " "];
	return ["key", text, text];
};

async function generate(): Promise<Case> {
	const c: Case = { text: randomText(), atoms: null, normal: chance(0.75), undo: chance(0.4), slash: chance(0.4), clipboard: chance(0.3), width: chance(0.5) ? 4 + below(16) : 0, ops: [] };
	if (chance(0.3)) {
		c.atoms = [];
		let text = "";
		for (const line of c.text.split(/(?<=[\n ])/)) {
			text += line;
			if (!chance(0.25)) continue;
			const id = pick(["key", "Deploy", "Straße"]);
			const { label } = formatAtomChip({ type: "secret", id });
			c.atoms.push([text.length, text.length + label.length, id]);
			text += label;
			if (chance(0.5)) text += " ";
		}
		c.text = text;
	}
	if (chance(0.05)) c.text = c.atoms ? c.text : "";
	let reads = 0;
	const goal = 12 + below(40);
	while (c.ops.length < goal) {
		const roll = random();
		if (roll < 0.62) {
			const keys = command();
			if (keys.length > 1 && chance(0.12)) c.ops.push(["key", keys.join(""), keys.join("").replaceAll("\x12", "")]);
			else for (const k of keys) for (const { segment } of segmentGraphemes(k)) c.ops.push(keyOp(segment));
			if (chance(0.01)) {
				// More copies than the undo stack has steps.
				for (const k of `${pick(["", "3", "80"])}${pick(["i", "o", "A"])}`) c.ops.push(keyOp(k));
				c.ops.push(["type", word()], ["key", "escape", ""]);
				for (const k of pick(["uuuu", "250.uuuu", "150.\x12uuuu"])) c.ops.push(keyOp(k));
			}
			if (chance(0.3)) c.ops.push(["type", word()]);
			if (chance(0.15)) c.ops.push(["type", word()], ["key", "escape", ""], keyOp("."));
		} else if (roll < 0.72) c.ops.push(["key", "escape", ""]);
		else if (roll < 0.8) c.ops.push(["key", pick(NAMED), ""]);
		else if (roll < 0.88) c.ops.push(["type", chance(0.2) ? "\n" : word()]);
		else if (roll < 0.92) c.ops.push(["cut", -1, 0]);
		else if (roll < 0.94) c.ops.push(["move", -1]);
		else if (roll < 0.96) c.ops.push([pick(["undo", "redo"])]);
		else if (roll < 0.965) c.ops.push(["begin"]);
		else if (c.clipboard) c.ops.push(["answer", ++reads, pick(["clip", "two\nlines", "whole\n", "", "漢 é\n"])]);
	}
	return c;
}

/** Offsets in the field are picked while the case plays, where its text is known. */
async function settle(c: Case): Promise<string[]> {
	for (let i = 0; i < c.ops.length; i++) {
		const op = c.ops[i]!;
		if (op[1] !== -1) continue;
		const states = await play({ ...c, ops: c.ops.slice(0, i) });
		if (states.length < i) break;
		const [text, at] = i === 0 ? [c.text, 0] : [states[i - 1]!.split("\x1f")[0]!, Number(states[i - 1]!.split("\x1f")[1])];
		const bounds = [0, ...[...segmentGraphemes(text)].map(s => s.index + s.segment.length)];
		if (op[0] === "move") op[1] = pick(bounds);
		else {
			const here = bounds.findLastIndex(b => b <= at);
			const forward = chance(0.3);
			op[1] = bounds[Math.max(0, forward ? here : here - 1)]!;
			op[2] = Math.max(op[1], bounds[Math.min(bounds.length - 1, forward ? here + 1 : here)]!);
			if (op[1] === op[2]) c.ops[i] = ["begin"];
		}
	}
	return play(c);
}

if (args[0] === "--show") {
	const line = (await Bun.file(args[1]!).text()).split("\n")[Number(args[2])]!;
	const c = JSON.parse(line) as Case;
	console.log(JSON.stringify({ ...c, ops: undefined, hashes: undefined }));
	(await play(c)).forEach((state, i) => console.log(i, JSON.stringify(c.ops[i]!.slice(0, 3)), JSON.stringify(state.split("\x1f"))));
} else {
	seed = Number(args[0]);
	for (let n = Number(args[1]); n > 0; n--) {
		const c = await generate();
		const states = await settle(c);
		c.ops.length = states.length;
		c.hashes = states.map(hash).join("");
		console.log(JSON.stringify(c));
	}
}
