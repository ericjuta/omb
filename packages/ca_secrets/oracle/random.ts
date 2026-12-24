/**
 * Records upstream's answers for made-up secrets in made-up texts, in the form of record_tests.ts.
 *
 * Prepare the scratch directory as record_tests.ts says, then: bun --no-install random.ts <cases> <seed> random.jsonl
 */
import "./scratch_only";
import { instrument } from "./instrument";
import { flush, save } from "./recorder";

const [count, seed, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]!];
instrument(process.env.ORACLE_SCRATCH!);
const { SecretObfuscator } = await import("@oh-my-pi/pi-coding-agent/secrets/obfuscator");
const transform = await import("@oh-my-pi/pi-coding-agent/secrets/message-transform");
const { obfuscateProviderStream } = await import("@oh-my-pi/pi-coding-agent/secrets/provider-stream");
const { CREDENTIAL_PATTERNS } = await import("@oh-my-pi/pi-coding-agent/secrets/patterns");
const { AssistantMessageEventStream } = await import("@oh-my-pi/pi-ai/utils/event-stream");
const { parseStreamingJson } = await import("@oh-my-pi/pi-utils/json-parse");
const { setStreamingPartialJson } = await import("@oh-my-pi/pi-ai/utils/block-symbols");

let state = seed >>> 0;
function random(): number {
	state = (state + 0x6d2b79f5) >>> 0;
	let t = state;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const below = (n: number): number => Math.floor(random() * n);
const pick = <T>(list: readonly T[]): T => list[below(list.length)]!;
const maybe = (chance: number): boolean => random() < chance;

const AWS = "AKIA" + "TESTTESTTESTTEST";
const PLAIN = [
	"hunter2hunter2", "HUNTER2HUNTER2", "Hunter2Hunter2", "hunter2", "open sesame now", "secret", "secretsecret", "topsecretvalue", "SUPER_SECRET_TOKEN_12345", "tok_abc123", "TOKABC123", "a$b$c$d$", "$$ABCD$$",
	"p\u00e4ssw\u00f6rt-lang", "schl\u00fcssel\u{1f511}\u{1f511}", "line one\nline two", 'with "quotes" and \\ too', "12345678", "aaaaaaaa", "aaaaaaaaaaaa", "xyz", "abc", "  spaced  out  ", "MixedCaseValue9",
];
const PATTERNS: [string, string?][] = [
	["tok_[a-z0-9]{6}"], ["(?<=sealed:)[A-Z]{8}(?=!)"], ["password=\\S+"], ["[0-9]{6,}"], ["id-[a-f0-9]{4,8}", "i"], ["begin[\\s\\S]*?end"], ["key:\\s*\\w+", "i"], ["\\bSECRET_\\w+\\b"], ["\u{1f511}+", "u"], ["(foo|foobar)baz"],
	["^line \\w+$", "m"], ["x{3,}"], ["stra\u00dfe\\d", "iu"],
];
const PATTERN_HITS = [
	"tok_abc123", "tok_zz99zz", "sealed:ABCDEFGH!", "sealed:abcdefgh!", "password=letmein", "1234567", "ID-00ffAA", "id-beef", "begin with it\nand end", "key: value1", "KEY:other", "SECRET_THING", "\u{1f511}\u{1f511}", "foobarbaz", "foobaz",
	"line three", "xxxxx", "STRASSE1", "stra\u00dfe7", AWS, `ghp_${"a1".repeat(18)}`, "Bearer abcdefghijklmnopqrstuvwx",
];
const WORDS = ["The", "quick", "brown", "fox", "and", "a", "I", "tool", "says", "caf\u00e9", "\u{1f600}", "\u4f60\u597d", "x", "9", "{", "}", "[1, 2]", "=", "path/to/file.ts", "$", "$$", "$$$$", "$$NOTOURS12345:L$$", "$$FOO_$$", "#XRRS#", "ZZabcdef"];
const SPACES = ["", "", " ", " ", " ", "\n", "  ", "\t", "\n\n", "\u00a0"];
const NAMES = ["Deploy key", "tok_abc123", "TOKABC", "hunter2hunter2", "My-API", "aws", "\u00e4\u00f6", "12", "A".repeat(40)];

type Entry = Record<string, unknown>;
function entries(): Entry[] {
	const list: Entry[] = [];
	for (let i = 1 + below(4); i > 0; i--) {
		const entry: Entry = maybe(0.6) ? { type: "plain", content: pick(PLAIN) } : (([content, flags]) => ({ type: "regex", content, ...(flags ? { flags } : {}) }))(pick(PATTERNS));
		if (maybe(0.25)) entry.mode = "replace";
		if (entry.mode === "replace" && maybe(0.5)) entry.replacement = pick(["[gone]", "", "***", "hunter2hunter2", "$$X$$"]);
		if (maybe(0.3)) entry.friendlyName = pick(NAMES);
		list.push(entry);
	}
	if (maybe(0.3))
		for (const p of CREDENTIAL_PATTERNS) list.push({ type: "regex", content: p.source, flags: p.flags, mode: "obfuscate", friendlyName: p.name, literalPrefixes: p.literalPrefixes });
	return list;
}

function text(o: any, size: number): string {
	let made = "";
	for (let i = 1 + below(size); i > 0; i--) {
		const kind = random();
		let piece: string;
		if (kind < 0.45) piece = pick(WORDS);
		else if (kind < 0.7) piece = pick(PLAIN);
		else if (kind < 0.88) piece = pick(PATTERN_HITS);
		else if (kind < 0.94) {
			const whole = [...pick(maybe(0.5) ? PLAIN : PATTERN_HITS)];
			piece = whole.slice(0, below(whole.length + 1)).join("");
		} else piece = o.obfuscate(pick(PLAIN));
		made += piece + pick(SPACES);
	}
	return made;
}
/** Pieces that never cut a character in two: a Blood text cannot hold half of one. */
function pieces(whole: string, most: number): string[] {
	const chars = [...whole];
	const list: string[] = [];
	for (let at = 0; at < chars.length;) {
		const n = 1 + below(most);
		list.push(chars.slice(at, at + n).join(""));
		at += n;
	}
	return list;
}
const cutAt = (whole: string, at: number): number => (at > 0 && at < whole.length && /[\ud800-\udbff]/.test(whole[at - 1]!) && /[\udc00-\udfff]/.test(whole[at]!) ? at + 1 : at);

function json(o: any, deep: number): unknown {
	const kind = deep > 0 ? random() : 0;
	if (kind < 0.55) return text(o, 4);
	if (kind < 0.6) return pick([1, true, null, 2.5]);
	if (kind < 0.75) return Array.from({ length: below(3) }, () => json(o, deep - 1));
	return Object.fromEntries(Array.from({ length: 1 + below(3) }, (_, i) => [maybe(0.2) ? `${i}${pick(PLAIN)}` : pick(["command", "path", "i", "content", "url"]), json(o, deep - 1)]));
}
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const reply = (content: unknown[]): any => ({ role: "assistant", content, api: "anthropic-messages", provider: "anthropic", model: "test-model", usage, stopReason: "stop", timestamp: 1 });
function messages(o: any): any[] {
	const list: any[] = [];
	for (let i = 1 + below(4); i > 0; i--) {
		const kind = below(4);
		if (kind === 0) list.push({ role: "user", content: text(o, 6), timestamp: i });
		else if (kind === 1) list.push({ role: "user", content: [{ type: "text", text: text(o, 5) }, { type: "text", text: text(o, 3) }], timestamp: i });
		else if (kind === 2) list.push({ role: "toolResult", toolCallId: `call-${i}`, toolName: "bash", content: [{ type: "text", text: text(o, 6) }], isError: false, timestamp: i });
		else list.push(reply([{ type: "thinking", thinking: text(o, 4) }, { type: "text", text: text(o, 5) }, { type: "toolCall", id: `call-${i}`, name: "bash", arguments: { command: text(o, 4), more: json(o, 2) } }]));
	}
	return list;
}

async function stream(o: any): Promise<void> {
	const inner = new AssistantMessageEventStream();
	const outer = obfuscateProviderStream(o, inner);
	const drained = (async () => {
		for await (const _ of outer);
	})();
	const raw = reply([]);
	const snap = () => ({ ...raw, content: raw.content.map((b: any) => ({ ...b })) });
	inner.push({ type: "start", partial: snap() });
	for (let n = 1 + below(3); n > 0; n--) {
		const at = raw.content.length;
		const size = pick([1, 3, 8, 40]);
		if (maybe(0.3)) {
			const whole = { command: text(o, 5), n: 1, path: text(o, 2) };
			const block: any = { type: "toolCall", id: `call-${at}`, name: "bash", arguments: {} };
			raw.content.push(block);
			inner.push({ type: "toolcall_start", contentIndex: at, partial: snap() });
			let got = "";
			for (const delta of pieces(JSON.stringify(whole), size)) {
				got += delta;
				const next = { ...block, arguments: parseStreamingJson(got) };
				setStreamingPartialJson(next, got);
				raw.content[at] = next;
				inner.push({ type: "toolcall_delta", contentIndex: at, delta, partial: { ...raw, content: raw.content.slice() } });
			}
			raw.content[at] = { ...block, arguments: whole };
			inner.push({ type: "toolcall_end", contentIndex: at, toolCall: raw.content[at], partial: snap() });
			continue;
		}
		const key = maybe(0.4) ? "thinking" : "text";
		raw.content.push({ type: key, [key]: "" });
		inner.push({ type: `${key}_start`, contentIndex: at, partial: snap() } as any);
		for (const delta of pieces(text(o, 8), size)) {
			raw.content[at] = { type: key, [key]: raw.content[at][key] + delta };
			inner.push({ type: `${key}_delta`, contentIndex: at, delta, partial: snap() } as any);
		}
		inner.push({ type: `${key}_end`, contentIndex: at, content: raw.content[at][key], partial: snap() } as any);
	}
	inner.push({ type: "done", reason: "stop", message: snap() });
	await drained;
}

for (let n = 0; n < count; n++) {
	const o = new SecretObfuscator(entries() as any, "Q".repeat(43)) as any;
	const kind = n % 6;
	if (kind === 0 || kind === 1) {
		for (let i = 0; i < 3; i++) {
			const given = text(o, 12);
			const once = o.obfuscate(given);
			o.obfuscate(once);
			o.deobfuscate(once);
			o.deobfuscate(given);
			const shared = o.collectRegexSecretValuesForObfuscation(given);
			const other = text(o, 5);
			o.obfuscate(other, new Set(shared));
			o.redactionPrefixEnd(given, cutAt(given, below(given.length + 1)));
		}
	} else if (kind === 2) {
		const given = text(o, 8);
		let have = "";
		let from = 0;
		for (const piece of pieces(given, pick([1, 4, 12]))) {
			have += piece;
			from = o.streamPrefixEnd(have, from);
		}
	} else if (kind === 3) {
		for (let i = 0; i < 4; i++) {
			const id = pick(["door-pin", "alpha", "tok_abc123", "e-a1b2c3"]);
			const ephemeral = maybe(0.3);
			if (maybe(0.75)) o.registerNamedSecret(id, pick(PLAIN), ephemeral ? { ephemeral } : undefined);
			else o.removeNamedSecret(id);
			const safe = o.obfuscate(text(o, 6));
			o.deobfuscate(safe);
			o.placeholderForNamedSecret(id);
			o.describeNamedSecret(id);
			for (const token of safe.match(/\$\$[A-Z0-9_]+(?::[ULCM])?\$\$/g) ?? []) o.describePlaceholder(token);
		}
		o.getNamedSecrets();
		o.obfuscate(pick(PLAIN));
	} else if (kind === 4) {
		const list = messages(o);
		const safe = transform.obfuscateMessages(o, list);
		transform.obfuscateMessages(o, safe);
		const args = { command: text(o, 5), more: json(o, 3) };
		transform.deobfuscateToolArguments(o, transform.obfuscateToolArguments(o, args as any) as any);
	} else await stream(o);
	flush(`random ${n}`);
}
console.log(`${save(out)} cases`);
process.exit(0);
