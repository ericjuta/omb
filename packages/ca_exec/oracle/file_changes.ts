/** Records the cards upstream makes for files that a command changed. */
import "../../ca_contract_data/oracle/scratch_only";
import * as path from "node:path";
import { FileChanges } from "@oh-my-pi/pi-coding-agent/tools/file-changes";
import { Dice } from "../../ca_contract_data/oracle/calls";

const dice = new Dice(307);
const lines: string[] = [];
type Text = [text: string, times: number] | null;
const pieces = ["one\n", "two\n", "three {\n", "}\n", "\n", "\r\n", "\r", "\ufeff", "é", "🌎", "end", "  indent\n", "(\n", ")\n"];
const full = (t: Text) => t && t[0].repeat(t[1]);
/** Long results are kept by length, with their beginning. */
const short = (value: unknown): unknown =>
	typeof value === "string" && value.length > 3000 ? [value.length, value.slice(0, 40)]
	: Array.isArray(value) ? value.map(short)
	: value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, short(v)]))
	: value;
const text = (): Text => (dice.below(4) === 0 ? null : [dice.text(pieces, 9), 1]);
async function say(changes: [string, Text, Text][]): Promise<void> {
	const files = new FileChanges();
	for (const [file, before, after] of changes) files.add({ path: file, before: full(before), after: full(after) });
	lines.push(`changes\t${JSON.stringify(changes)}\t${JSON.stringify(short(await files.details()))}`);
}

const names = ["/w/a.txt", "/w/b.txt", "/w/x/a.txt", "/w/x/b.txt", "/w/c.txt", "/w/x/d.txt"];
for (let i = 0; i < 900; i++) await say(Array.from({ length: dice.below(7) }, () => [dice.pick(names), text(), text()]));
// Moves: few contents, so that many are alike.
const few: Text[] = [["", 1], ["same\n", 1], ["other\n", 1]];
for (let i = 0; i < 600; i++) await say(Array.from({ length: 2 + dice.below(6) }, () => (dice.below(2) ? [dice.pick(names), dice.pick(few), null] : [dice.pick(names), null, dice.pick(few)])));
// The limits.
for (const n of [31, 32, 33, 40]) await say(Array.from({ length: n }, (_, i) => [`/w/${i}.txt`, i % 3 ? ["x\n", 1] : null, ["y\n", 1]]));
for (const n of [13_107, 13_108, 30_000]) await say([["/w/big.txt", null, ["line\n", n]], ["/w/next.txt", null, ["n\n", 1]]]);
for (const t of [["x", 65_536], ["x", 65_537], ["xé", 40_000], ["\n", 70_000]] as Text[]) await say([["/w/big.txt", null, t]]);
for (const n of [255, 256, 257]) await say([["/w/e.txt", ["old\n", 1], ["l\n", n]], ["/w/f.txt", ["l\n", n], null]]);
await say([["/w/e.txt", ["l\n", 65_536], ["l\n", 65_536]], ["/w/f.txt", ["l\n", 65_537], ["l\n", 65_535]], ["/w/g.txt", ["l\n", 65_537], ["l\n", 65_536]]]);
await say([...Array.from({ length: 6 }, (_, i): [string, Text, Text] => [`/w/${i}.txt`, null, ["line\n", 12_000]]), ["/w/a.txt", ["m\n", 1], null], ["/w/b.txt", null, ["m\n", 1]]]);

await Bun.write(path.join(process.argv[2]!, "file_changes.txt"), `${lines.join("\n")}\n`);
console.log(`file_changes.txt: ${lines.length} calls`);
process.exit(0);
