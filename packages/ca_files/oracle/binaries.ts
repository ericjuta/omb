/** Records what upstream says of the headers of small made-up executables, whole and damaged. See ../PARITY.md for how to run it. */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { readBinaryMetadata } from "@oh-my-pi/pi-coding-agent/disasm/metadata";
import { BINARIES } from "./binary_files";

const file = path.join(process.env.HOME!, "sample.bin");
type Case = { base: string; cut?: number; set: [number, number][]; arch?: string; text?: string; error?: string };
const cases: Case[] = [];
async function record(c: Case): Promise<void> {
	const bytes = Buffer.from(BINARIES[c.base]!).subarray(0, c.cut);
	for (const [at, value] of c.set) if (at < bytes.length) bytes[at] = value;
	fs.writeFileSync(file, bytes);
	try {
		c.text = (await readBinaryMetadata(file, c.arch)).text;
	} catch (error) {
		c.error = (error as Error).message;
	}
	cases.push(c);
}
/** Always the same numbers. */
let seed = 20261224;
function below(n: number): number {
	seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
	return Math.floor((seed / 2 ** 32) * n);
}
const VALUES = [0, 1, 2, 4, 5, 7, 8, 12, 0x19, 0x20, 0x40, 0x7f, 0x80, 0xc3, 0xfe, 0xff];
for (const [base, bytes] of Object.entries(BINARIES)) {
	await record({ base, set: [] });
	for (const arch of ["x86_64", "arm64", "nope"]) await record({ base, set: [], arch });
	for (const cut of [0, 3, 4, 7, 8, 16, 27, 31, 40, 48, 60, 63, 64, 100, 150, 200, 300, 400, 511]) if (cut < bytes.length) await record({ base, set: [], cut });
	// The headers are in front, so most damage goes there.
	const headers = Math.min(bytes.length, 330);
	for (let i = 0; i < 150; i++) {
		const set: [number, number][] = [];
		for (let k = below(3); k >= 0; k--) {
			const at = below(headers);
			// Now and then a whole number becomes the largest there is.
			if (below(5) === 0) for (let j = 0; j < 8; j++) set.push([(at & ~7) + j, 0xff]);
			else set.push([at, VALUES[below(VALUES.length)]!]);
		}
		await record({ base, set });
	}
}
const files = Object.fromEntries(Object.entries(BINARIES).map(([name, bytes]) => [name, bytes.toString("base64")]));
fs.writeFileSync(process.argv[2]!, `${JSON.stringify({ files, cases })}\n`);
console.log(`${cases.length} cases, ${cases.filter(c => c.text !== undefined).length} with an answer`);
process.exit(0);
