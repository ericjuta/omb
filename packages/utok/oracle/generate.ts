// Records what upstream answers.
//
//   ln -s <oh-my-pi checkout> upstream
//   cargo build --release && cp target/release/libutok_oracle.so utok.node
//   S=$(mktemp -d)
//   scripts/offline HOME=$S XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/h \
//     UTOK_SCRATCH=$S bun --no-install generate.ts          writes ../fixtures; `bench` after it times upstream instead
//
// `real_files` of the checkout is what the tests compare when `OMP_UPSTREAM` names one.
import * as os from "node:os";
import { Rng, randomText } from "./strings";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

// Upstream's code must never see the home directory of whoever runs this.
if (!process.env.UTOK_SCRATCH || os.homedir() !== process.env.UTOK_SCRATCH) {
	console.error("start this with a scratch directory as HOME, as described above");
	process.exit(1);
}

const native = require("./utok.node");
const upstream = new URL("upstream/", import.meta.url).pathname;
const fixtures = new URL("../fixtures/", import.meta.url).pathname;
export const ENCODINGS = [
	"O200kBase", "Cl100kBase", "ClaudeV3", "ClaudeV47", "ClaudeV5", "ClaudeV5Sonnet", "Qwen3", "DeepSeekV3", "KimiK2", "Glm5",
	"Qwen2", "MiniMax", "Llama4", "Gemma3", "Gemma4", "Gemini4", "Jev",
];
const BATCHES = 400;
const BATCH = 256;

const add = (hash: number, value: number) => Math.imul(hash ^ value, 0x01000193);
const hex = (hash: number) => (hash >>> 0).toString(16).padStart(8, "0");

/** One hash of the counts, and of the ids where there are some. */
function answers(texts: string[], encoding: number): number {
	let hash = 0x811c9dc5 | 0;
	for (const text of texts) {
		const count = native.count(text, encoding);
		// The exported function has to agree with the bare one.
		if (native.countTokens(text, ENCODINGS[encoding]) !== count) throw new Error("countTokens");
		hash = add(hash, count);
		const ids: number[] | null = native.encode(text, encoding);
		if (ids) {
			if (ids.length !== count) throw new Error(`${ENCODINGS[encoding]}: ${ids.length} ids, ${count} tokens`);
			for (const id of ids) hash = add(hash, id);
		}
	}
	return hash;
}

/** One hash of where Jev cuts the texts, alone and three together, at several budgets. */
function cuts(texts: string[], rng: Rng): number {
	let hash = 0x811c9dc5 | 0;
	for (let i = 0; i < texts.length; i++) {
		const text = i % 4 === 0 ? texts[i] + texts[(i + 1) % texts.length] + texts[(i + 2) % texts.length] : texts[i];
		const count = native.count(text, 16);
		for (const most of [rng.below(count + 2), rng.below(count + 2), count > 0 ? count - 1 : 0]) hash = add(hash, native.truncateToTokens(text, most));
	}
	return hash;
}

async function random() {
	const lines: string[] = [];
	for (let batch = 0; batch < BATCHES; batch++) {
		const rng = new Rng(batch * 7919 + 1);
		const texts = Array.from({ length: BATCH }, () => randomText(rng));
		lines.push([...ENCODINGS.map((_, encoding) => hex(answers(texts, encoding))), hex(cuts(texts, rng))].join(" "));
	}
	await Bun.write(`${fixtures}random.txt`, `${lines.join("\n")}\n`);
	console.log("random", BATCHES * BATCH);
}

/** Source files and documents of the checkout, and its fixtures in many languages. */
export function realFiles(): string[] {
	const out: string[] = [];
	for (const pattern of ["*.md", "docs/**/*.md", "packages/*/README.md", "packages/coding-agent/src/**/*.{ts,tsx,md}", "crates/natives/src/**/*.rs", "crates/natives/fixtures/*.json", "crates/*/src/lib.rs", "**/*.py"]) {
		out.push(...Array.from(new Bun.Glob(pattern).scanSync({ cwd: upstream })).filter(path => !path.includes("node_modules")));
	}
	return [...new Set(out)].sort();
}

async function real() {
	const lines: string[] = [];
	const files = realFiles();
	// Each eighth one; the others say nothing new.
	for (let i = 0; i < files.length; i += 8) {
		const text = await Bun.file(upstream + files[i]).text();
		const most = native.count(text, 16) >> 1;
		lines.push([files[i], ...ENCODINGS.map((_, encoding) => native.count(text, encoding)), ...ENCODINGS.map((_, encoding) => hex(answers([text], encoding))), native.truncateToTokens(text, most)].join(" "));
	}
	await Bun.write(`${fixtures}real_files.txt`, `${lines.join("\n")}\n`);
	console.log("real files", lines.length);
}

// ── Messages ────────────────────────────────────────────────────────────

const HOOKS = {
	image: (image: any) => (image && typeof image === "object" && typeof image.data === "string" ? image.data.length + 0.5 : 7),
	frame: (data: string) => data.length * 2,
	demote: (text: string) => (text.trim() ? `Thought: ${text}` : undefined),
	keepsThinking: (signature: string | undefined) => signature !== undefined && signature.length % 2 === 1,
	json: (value: unknown) => JSON.stringify(value) ?? "null",
};

function randomJson(rng: Rng, depth: number): unknown {
	const kind = rng.below(depth > 3 ? 6 : 9);
	if (kind === 0) return null;
	if (kind === 1) return rng.below(2) === 0;
	if (kind === 2) return rng.below(100000) - 50000;
	if (kind === 3) return [0.1, 1e21, 1.5e-7, -0, 123456789012345680000, 5e-324, 1.7976931348623157e308, 3.0][rng.below(8)];
	if (kind < 6) return randomText(rng);
	if (kind === 6) return Array.from({ length: rng.below(4) }, () => randomJson(rng, depth + 1));
	const out: Record<string, unknown> = {};
	for (let n = rng.below(5); n > 0; n--) out[rng.below(4) === 0 ? String(rng.below(20)) : randomText(rng).slice(0, 12).toWellFormed()] = randomJson(rng, depth + 1);
	return out;
}

function randomMessage(rng: Rng): any {
	const text = () => (rng.below(12) === 0 ? "" : rng.below(20) === 0 ? 5 : randomText(rng));
	const signature = () => [undefined, "", "c2lnbmF0dXJl", "c2ln", "c2lnbmF".repeat(60)][rng.below(5)];
	const image = () => [{ type: "image", data: "aGVsbG8=", mimeType: "image/png" }, { type: "image" }, null, 3, "x"][rng.below(5)];
	const some = <T>(make: () => T, most = 5): T[] => Array.from({ length: rng.below(most) }, make);
	const block = () => {
		const kind = rng.below(6);
		return kind < 3 ? { type: "text", text: text() } : kind === 3 ? image() : kind === 4 ? { type: "other", text: "no" } : null;
	};
	switch (rng.below(12)) {
		case 0:
		case 1:
			return { role: ["user", "developer", "custom", "hookMessage", "toolResult"][rng.below(5)], content: rng.below(3) === 0 ? text() : some(block) };
		case 2:
			return { role: "branchSummary", summary: text() };
		case 3:
			return {
				role: "compactionSummary",
				summary: text(),
				...(rng.below(2) ? { retainedPrompts: some(() => ({ text: text() })) } : {}),
				...(rng.below(2) ? { blocks: some(() => (rng.below(2) ? { type: "text", text: text() } : { type: "image", data: "ZnJhbWU=" })) } : {}),
				images: some(() => ({ type: "image", data: "bGVnYWN5" })),
			};
		case 4:
			return {
				role: rng.below(2) ? "bashExecution" : "pythonExecution",
				...(rng.below(2) ? { command: text() } : { code: text() }),
				output: text(),
				...(rng.below(3) === 0 ? { excludeFromContext: [true, false, 0, 1, "", "yes", null][rng.below(7)] } : {}),
				images: some(image),
			};
		case 5:
			return { role: "fileMention", files: some(() => [{ path: "src/a.ts", content: text() }, { path: "a.png", image: { type: "image", data: "aW1n" } }, { path: "b.png", image: null }, [], 4][rng.below(5)]) };
		case 6:
			return { role: ["system", "", 5, undefined][rng.below(4)], content: "no request has this" };
		default:
			return {
				role: "assistant",
				stopReason: ["stop", "toolUse", "aborted", "error", "length"][rng.below(5)],
				content: some(() => {
					switch (rng.below(7)) {
						case 0:
							return { type: "text", text: text() };
						case 1:
						case 2:
							return { type: "thinking", thinking: text(), thinkingSignature: signature() };
						case 3:
							return { type: "redactedThinking", data: "cmVkYWN0ZWQ=" };
						case 4:
							return { type: "anthropicServerTool", block: randomJson(rng, 0) };
						case 5:
							return { type: "toolCall", id: "1", name: ["read", "bash", ""][rng.below(3)], arguments: rng.below(8) === 0 ? undefined : { path: "a", value: randomJson(rng, 0) } };
						default:
							return [null, { type: "image", data: "eA==" }, 1][rng.below(3)];
					}
				}, 7),
			};
	}
}

const KINDS = ["Native", "Text", "Dropped", "Demoted", "SignatureGated"];

async function messages() {
	const metrics = ["O200kBase", "ClaudeV3", "Gemini4", null].map(encoding =>
		new native.MessageCounter({ encoding: encoding ?? undefined, estimate: encoding === null, ...HOOKS }),
	);
	const lines: string[] = [];
	const rng = new Rng(77);
	let characters = 0;
	for (let i = 0; i < 1500; i++) {
		const message = randomMessage(rng);
		const thinking = rng.below(5);
		const flags = rng.below(32);
		const plan = {
			thinking,
			signatures: (flags & 1) !== 0,
			redacted: (flags & 2) !== 0,
			serverTools: (flags & 4) !== 0,
			reasoningTokens: (flags & 8) !== 0 ? 12.5 : 0,
			outputFloor: rng.below(2) === 0 ? rng.below(400) : undefined,
			keepsAbandonedSignatures: (flags & 16) !== 0,
		};
		const counts = metrics.map(metric => metric.count(message, plan));
		const line = JSON.stringify([message, KINDS[thinking], flags, plan.outputFloor ?? null, ...counts]);
		// A few texts of many characters are enough.
		if (line.length > 2000 && rng.below(10) !== 0) continue;
		characters += line.length;
		lines.push(line);
	}
	await Bun.write(`${fixtures}messages.jsonl`, `${lines.join("\n")}\n`);
	console.log("messages", lines.length, characters);
}

async function bench() {
	const texts: string[] = [];
	const recorded = (await Bun.file(`${fixtures}real_files.txt`).text()).trimEnd().split("\n");
	for (const line of recorded) texts.push(await Bun.file(upstream + line.split(" ")[0]).text());
	const bytes = texts.reduce((sum, text) => sum + Buffer.byteLength(text), 0);
	console.log(`${texts.length} files, ${bytes} bytes`);
	for (let encoding = 0; encoding < ENCODINGS.length; encoding++) {
		const before = process.memoryUsage.rss();
		const start = Bun.nanoseconds();
		native.count("a", encoding);
		const load = (Bun.nanoseconds() - start) / 1e6;
		const memory = (process.memoryUsage.rss() - before) / 1048576;
		let best = Infinity;
		for (let round = 0; round < 3; round++) {
			const from = Bun.nanoseconds();
			for (const text of texts) native.count(text, encoding);
			best = Math.min(best, Bun.nanoseconds() - from);
		}
		console.log(`${ENCODINGS[encoding].padEnd(16)} load ${load.toFixed(0).padStart(5)} ms ${memory.toFixed(0).padStart(4)} MB  ${((bytes / best) * 1e3).toFixed(1).padStart(6)} MB/s`);
	}
}

if (process.argv[2] === "bench") await bench();
else {
	await random();
	await real();
	await messages();
}
