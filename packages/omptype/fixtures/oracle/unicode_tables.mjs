// Writes packages/omptype/unicode_tables.blood from Bun's Unicode data:
//   ~/.bun/bin/bun unicode_tables.mjs ../../unicode_tables.blood
import fs from "fs";

const hex = c => c.toString(16).padStart(5, "0");
const scalars = [];
for (let c = 0; c < 0x110000; c++) if (c < 0xd800 || c > 0xdfff) scalars.push(c);

function ranges(pattern) {
	const out = [];
	for (const c of scalars) {
		if (!pattern.test(String.fromCodePoint(c))) continue;
		const last = out.at(-1);
		if (last && last[1] === c - 1) last[1] = c;
		else out.push([c, c]);
	}
	return out.map(r => r.map(hex).join("")).join("");
}

const upper = scalars
	.map(c => [c, [...String.fromCodePoint(c).toUpperCase()].map(x => x.codePointAt(0))])
	.filter(([, to]) => to.length > 1)
	.map(([c, to]) => hex(c) + [0, 1, 2].map(i => hex(to[i] ?? 0)).join(""))
	.join("");

fs.writeFileSync(
	process.argv[2],
	`/// Unicode 18 tables for casing, as fixed-width hex records, from the engine upstream runs on (Bun's
/// ICU). See \`LICENSES.md\` for the Unicode licence.
namespace omb_omptype

/// Code points with several upper-case ones: the code point and three others, 20 digits each, sorted.
const UPPER_SPECIAL: str = "${upper}"

/// First and last code point of each \`Case_Ignorable\` range: 10 digits each, sorted.
const CASE_IGNORABLE: str = "${ranges(/\p{Case_Ignorable}/u)}"

/// First and last code point of each \`Cased\` range: 10 digits each, sorted.
const CASED: str = "${ranges(/\p{Cased}/u)}"
`,
);
