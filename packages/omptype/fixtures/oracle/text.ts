// Prints JavaScript's own answers for text, numbers and dates:
//   ~/.bun/bin/bun packages/omptype/fixtures/oracle/text.ts > packages/omptype/fixtures/oracle/text.json
// `sweep` hashes a result over every code point in blocks of 4096, so a table error names its block.
const forms: [string, (s: string) => string][] = [
	["nfc", s => s.normalize("NFC")],
	["nfd", s => s.normalize("NFD")],
	["nfkc", s => s.normalize("NFKC")],
	["nfkd", s => s.normalize("NFKD")],
	["upper", s => s.toUpperCase()],
	["lower", s => s.toLowerCase()],
	["trim", s => s.trim()],
];
const hash = (h: number, s: string) => {
	for (const c of s) h = (Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0) as number;
	return Math.imul(h ^ 0x110000, 16777619) >>> 0;
};
const sweep: Record<string, number[]> = {};
for (const [name, f] of forms) {
	const blocks: number[] = [];
	for (let base = 0; base < 0x110000; base += 4096) {
		let h = 2166136261;
		for (let c = base; c < base + 4096; c++) {
			if (c >= 0xd800 && c < 0xe000) continue;
			h = hash(h, f(String.fromCodePoint(c)));
		}
		blocks.push(h);
	}
	sweep[name] = blocks;
}
const samples = [
	"", "abc", "e\u0301", "\u00e9", "a\u0315\u0300\u05ae\u0062", "\u1100\u1161\u11a8", "\uac01", "\ufb01 \u2460", "q\u0323\u0307", "q\u0307\u0323",
	"\u0344", "\u0958", "\u2126", "A\u030a\u0327", "stra\u00dfe", "\u0130I", "\u039f\u0394\u039f\u03a3 \u03a3 \u0391\u03a3\u0391", "\u01c5", "\ufeff\u3000 x\u00a0\n", "\u200bx",
	"\ud834\udd5e", "\u1e9b\u0323", "\u0c46\u0c56", "\u{11099}\u{110ba}",
].map(s => ({ in: s, out: Object.fromEntries(forms.map(([n, f]) => [n, f(s)])) }));
const numbers = [
	0, -0, 1, -1, 0.1, 1.5, 1e21, 1e20, 123456789012345680000, 1e-6, 1e-7, 1.7976931348623157e308, 5e-324, 2 ** 53, 0.000001234, 100, 1e100, 123.456, 4.35, 1 / 3, NaN, Infinity, -Infinity,
].map(n => [Object.is(n, -0) ? "-0" : String(n), String(n)]);
const dates = [
	"2020-01-01", "2020-01-01T00:00:00Z", "2020-01-01T00:00:00.123Z", "2020-01-01T10:00:00+05:30", "2020-02-30", "2020-13-01", "2020", "2020-06", "+012020-01-01T00:00:00Z", "-000001-01-01T00:00:00Z",
	"-000000-01-01T00:00:00Z", "2020-01-01T24:00:00Z", "2020-01-01T25:00:00Z", "2020-01-01T00:60:00Z", "", "nope", "1/2/2020", "Jan 2, 2020", "January 2, 2020 10:00 UTC", "2 Jan 2020 10:00:00 GMT",
	"Thu, 01 Jan 1970 00:00:00 GMT", "2020-1-1", "12/31/1999 23:59:59", "Tue Mar 01 2022 10:00:00 GMT+0200", "2020-01-01 10:00", "2020-01-01T10:00", "99", "49", "100", "5", "0", "13", "12345", "2020-04-31", "2020-02-32", "2021-02-29", "2020-02-00", "2/30/2020", "Feb 30 2020", "13/13/2020", "2020-01-01T00:00:00.123456Z",
].map(s => { const ms = Date.parse(s); return { in: s, ms: Number.isNaN(ms) ? null : ms, iso: Number.isNaN(ms) ? null : new Date(ms).toISOString() }; });
console.log(JSON.stringify({ sweep, samples, numbers, dates }));
