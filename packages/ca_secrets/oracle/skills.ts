/** Writes fixtures/semver.tsv: what Bun says about versions and ranges. `bun skills.ts semver.tsv` */
import * as fs from "node:fs";

const versions = ["0.0.1", "0.0.2", "0.1.0", "0.1.5", "0.2.0", "1.0.0", "1.0.1", "1.2.0", "1.2.3", "1.2.4", "1.3.0", "1.10.0", "2.0.0", "2.1.0", "3.0.0", "1.2.3-alpha", "1.2.3-alpha.1", "1.2.3-beta.2", "1.2.3-beta.11", "2.0.0-0", "2.0.0-rc.1", "0.0.1-a", "1.2.3+build", "1.2.4-1"];
const ranges = [
	"*", "", "x", "1", "1.x", "1.2", "1.2.x", "1.2.*", "0", "0.1", "0.0", "=1.2.3", "v1.2.3", "^1", "^1.2", "^1.2.3", "^0", "^0.1", "^0.1.0", "^0.0.1", "^0.0", "^1.2.3-beta.2", "^2.0.0-rc.1", "~1", "~1.2", "~1.2.3", "~0.1.0", "~1.2.3-beta.2",
	">1.2.3", ">=1.2.3", "<1.2.3", "<=1.2.3", ">1", ">=1", "<1", "<=1", ">1.2", ">=1.2", "<1.2", "<=1.2", ">=1.2.0 <2.0.0", ">=1.2.0 <2.0.0-0", ">1.2.3-alpha <1.2.4", "1.2.3 - 2.0.0", "1.2 - 2", "1 - 2.1", "^1.0.0 || ^3.0.0", "1.2.3 || 0.0.2", ">= 1.2.3", "^ 1.2.3", "<0.0.0", ">=0.0.0-0",
	"1.2.3-alpha", "<1.2.3-beta.2", ">=1.2.3-alpha.1 <2",
];
const lines: string[] = [];
for (const v of versions) for (const r of ranges) lines.push(`satisfies\t${v}\t${r}\t${Bun.semver.satisfies(v, r)}`);
for (const a of versions) for (const b of versions) lines.push(`order\t${a}\t${b}\t${Bun.semver.order(a, b)}`);
fs.writeFileSync(process.argv[2]!, `${lines.join("\n")}\n`);
