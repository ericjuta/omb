/**
 * Makes a fixture out of a long recording with one JSON call per line: hides the client ids, and keeps calls that
 * differ from each other up to a size.
 *
 *     cd <oh-my-pi checkout>/packages/ai; <omb>/scripts/offline HOME=<scratch>/home ORACLE_SCRATCH=<scratch> bun <omb>/packages/ai_auth/oracle/shorten.ts <recording> <fixture> <most kB> [<text of calls to keep in any case>]
 *
 * The sizes in use: flows-a-generated.txt 340, flows_b.jsonl 440, sign_in.jsonl 320, select_generated.jsonl 130,
 * usage-plans-generated.txt 250, usage_calls.txt 220, usage_modules.jsonl 400, usage_service.jsonl 190. The recordings of
 * upstream's own tests (flows-a-tests.txt, select_tests.jsonl, usage-plans.txt) are whole.
 *
 * Each function or provider gives one call in turn: first one for each way in which its calls end and for each run of
 * statuses that it was answered with, then further ones.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { hideClients } from "./clients.ts";

const [from, to, most, always] = process.argv.slice(2);
if (!from || !to || !Number(most)) throw new Error("usage: shorten.ts <recording> <fixture> <most kB> [<text>]");

const lines = hideClients(readFileSync(from, "utf8")).split("\n").filter(line => line !== "");

/** What was called, and what makes the call unlike others of it. */
function group(line: string): [string, string] {
	if (!line.startsWith("{")) {
		const [name, , result] = line.split("\t");
		return [name!, result!.replace(/\d+/g, "0").slice(0, 60)];
	}
	const c = JSON.parse(line);
	const failure = c.error ?? c.throws;
	const ended = failure ? `${failure.name ?? ""} ${String(failure.message ?? failure).replace(/\d+/g, "0").slice(0, 70)}` : c.result === undefined ? typeof (c.report ?? undefined) : "result";
	const statuses = [...line.matchAll(/\\?"status\\?":(\d+)/g)].map(m => m[1]).join(",");
	return [[c.hook, c.flow, c.fn, c.k, c.kind, c.op, c.provider ?? c.params?.provider, c.flow || c.fn || c.provider ? "" : c.name].join("|"), `${ended}|${statuses}`];
}

const kept = new Set<number>();
let size = 0;
const keep = (i: number) => { kept.add(i); size += Buffer.byteLength(lines[i]!) + 1; };
const called = new Map<string, Map<string, number[]>>();
for (const [i, line] of lines.entries()) {
	// Tables that calls refer to by number stay whole.
	if (line.startsWith('{"headers":') && !line.includes('"k":') || always && line.includes(always)) { keep(i); continue; }
	const [what, how] = group(line);
	const ways = called.get(what) ?? new Map<string, number[]>();
	called.set(what, ways);
	ways.set(how, [...(ways.get(how) ?? []), i]);
}
const queues = [...called.values()].map(ways => {
	const order: number[] = [];
	const longest = Math.max(...[...ways.values()].map(w => w.length));
	for (let n = 0; n < longest; n++) for (const w of ways.values()) if (w[n] !== undefined) order.push(w[n]!);
	return order;
});
for (let n = 0; queues.some(q => n < q.length); n++) {
	for (const q of queues) if (q[n] !== undefined && size + Buffer.byteLength(lines[q[n]!]!) + 1 <= Number(most) * 1000) keep(q[n]!);
}
writeFileSync(to, `${[...kept].sort((a, b) => a - b).map(i => lines[i]).join("\n")}\n`);
console.error(`${to}: ${kept.size} of ${lines.length} lines, ${called.size} functions or providers, ${size} bytes`);
