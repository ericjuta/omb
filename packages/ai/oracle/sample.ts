/**
 * Cuts a recording down to a fixture: `bun sample.ts <recording> <fixture> <bytes> [longest line]`. Each function gets the same share of
 * the bytes; what a function does not need goes to the others. Within a share, calls are taken at even distances.
 */
import { readFileSync, writeFileSync } from "node:fs";

const [from, to, bytes, longest = "60000"] = process.argv.slice(2) as [string, string, string, string?];
const models = new Map<string, string>();
const calls = new Map<string, string[]>();
for (const line of readFileSync(from, "utf8").split("\n").filter(Boolean)) {
	const name = line.slice(0, line.indexOf("\t"));
	if (name === "$model") {
		models.set(line.split("\t")[1]!, line);
		continue;
	}
	if (line.length > Number(longest)) continue;
	const lines = calls.get(name);
	if (lines) lines.push(line);
	else calls.set(name, [line]);
}
const size = (lines: string[]): number => lines.reduce((sum, line) => sum + line.length + 1, 0);
const kept: string[] = [];
let left = Number(bytes);
const names = [...calls.keys()].sort((a, b) => size(calls.get(a)!) - size(calls.get(b)!));
for (const [at, name] of names.entries()) {
	const lines = calls.get(name)!;
	const share = left / (names.length - at);
	const step = Math.max(1, size(lines) / share);
	const chosen = Array.from({ length: Math.floor(lines.length / step) }, (_, i) => lines[Math.floor(i * step)]!);
	kept.push(...chosen);
	left -= size(chosen);
}
const written = new Set<string>();
const out: string[] = [];
for (const line of kept) {
	for (const [, number] of line.matchAll(/\{"\$model":(\d+)\}/g)) {
		if (written.has(number!)) continue;
		written.add(number!);
		out.push(models.get(number!)!);
	}
	out.push(line);
}
// Upstream's tests have a home directory in them; its name says nothing here.
writeFileSync(to, `${out.join("\n")}\n`.replace(/\/Users\/\w{3}\b/g, "/Users/joe"));
