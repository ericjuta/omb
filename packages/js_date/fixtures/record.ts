// Records what Bun's Date does into the files the tests read. Run it again after a Bun upgrade:
//   bun packages/js_date/fixtures/record.ts
// `record.ts <folder> <factor> <seed>` writes more random cases elsewhere, for a longer comparison.
const folder = process.argv[2] ?? import.meta.dir;
const factor = Number(process.argv[3] ?? 1);
let state = Number(process.argv[4] ?? 1);

// mulberry32
function random(): number {
	state = (state + 0x6d2b79f5) | 0;
	let t = Math.imul(state ^ (state >>> 15), 1 | state);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const below = (n: number) => Math.floor(random() * n);
const pick = <T>(list: readonly T[]): T => list[below(list.length)]!;
const digits = (n: number, width: number) => String(below(n)).padStart(width, "0");

const DAY = 86400000;
const MAX = 8.64e15;
// The times a 64-bit count of nanoseconds holds.
const CLOCK_START = -9223372036000;
const CLOCK_END = 9223372036000;
const ZONES = ["UTC", "America/New_York", "Australia/Lord_Howe", "Europe/Dublin", "Pacific/Apia", "Africa/Monrovia"];

const files: Record<string, string[]> = { zones: [], parse: [], fields: [], set: [], build: [], text: [] };
const row = (file: string, ...cells: unknown[]) => files[file]!.push(cells.join("\t"));

/** Seconds east of UTC. `getTimezoneOffset()` drops the seconds that old zones have. */
function offsetAt(ms: number): number {
	const d = new Date(ms);
	const shown = new Date(0);
	shown.setUTCFullYear(d.getFullYear(), d.getMonth(), d.getDate());
	shown.setUTCHours(d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
	return (shown.getTime() - ms) / 1000;
}

function recordZone(zone: string): number[] {
	const changes: number[] = [];
	let from = CLOCK_START;
	let offset = offsetAt(from);
	row("zones", zone, from, offset);
	while (from < CLOCK_END) {
		const to = Math.min(from + DAY, CLOCK_END);
		if (offsetAt(to) !== offset) {
			let [low, high] = [from, to];
			while (high - low > 1) {
				const middle = Math.floor((low + high) / 2);
				if (offsetAt(middle) === offset) low = middle;
				else high = middle;
			}
			offset = offsetAt(high);
			changes.push(high);
			row("zones", zone, high, offset);
		}
		from = to;
	}
	return changes;
}

const DATES = [
	"", "abc", "Infinity", "2099", "99", "5", "12", "2099-09", "2099-02-30", "2099-02-30T00:00:00Z", "2099-9-1",
	"2099-9-1 10:00", " 2099-09-01", "99-11-06", "1234567890", "+002099-09-01", "-000001-01-01", "-000000-01-01",
	"+275760-09-13", "+275760-09-14", "+275760-09-13T00:00", "-271821-04-20", "-271821-04-20T00:00",
	"2099-09-01T09:44:51", "2099-09-01 09:44:51", "2099-09-01t09:44:51z", "2099-09-01T9:44:51", "2099-09-01T09Z",
	"2099-09-01T09:44Z", "2099-09-01T09:44:51Z ", "2099-09-01T09:44:60Z", "2099-09-01T24:00:00Z",
	"2099-09-01T24:00:00.1Z", "2099-09-01T09:44:51+0800", "2099-09-01T09:44:51+08", "2099-09-01T09:44:51-00:00",
	"2099-09-01T09:44:51+24:00", "2099-09-01T09:44:51+23:60", "2099-09-01T09:44:51,5Z", "2099-09-01T09:44:51.1239Z",
	"2099-09-01 09:44:51.123456789Z", "Sun, 06 Nov 2099 08:49:37 GMT", "Sunday, 06-Nov-99 08:49:37 GMT",
	"Sunday, 06-Nov-9 08:49:37 GMT", "Sunday, 06-Nov-199 08:49:37 GMT", "Sun Nov  6 08:49:37 2099",
	"06 Nov 2099 08:49:60 GMT", "06 Nov 2099 24:49:00 GMT", "Nov 6 2099 08:49:37.5", "Nov 6 2099 08:49:37.123 GMT",
	"6 Nov 2099 PST", "6 Nov 2099 8:49 pm EST", "Nov 6 2099 12:30 AM", "Nov 6 2099 13:00 pm", "Nov 6 2099 1::5",
	"1/2/2099", "2099/1/2", "2099/1/2 10:00", "32 Nov 2099", "31 Feb 2099", "6 Nov", "6 Nov 10:00", "Nov 2099",
	"Nov 6 10:00 2099", "Nov 6 10:00 GMT 2099", "6 Nov 2099 10:00 GMT+5", "6 Nov 2099 10:00 +05:30",
	"6 Nov 2099 10:00 -0530", "6 Nov 2099 10:00 -123456789:", "6 Nov 2099 10:00 -1000000:", "6 Nov 2099 10:00:00 Z", "6 Nov 2099 (hi) 10:00", "(a (b) c) 6 Nov 2099", "6 Nov 2099)",
	"6 novembre 2099", "6Nov2099", "Nov6 2099", "foo 6 Nov 2099", "foo6 Nov 2099", "6 Nov 2099 foo", "65novemberT",
	"6\u00a0Nov\u00a02099", "6\u0085Nov 2099", "6\ufeffNov 2099", "6\u3000Nov\u20282099", "6\0Nov 2099",
	"Tue Nov 06 2099 08:49:37 GMT+0100 (CET)", "2026-03-08T02:30", "2026-11-01T01:30", "2026-10-04T02:15", "2026-04-05T01:45",
];
const PIECES = [
	"Sun", "Sunday", " ", " ", " ", " ", ",", ",", ", ", "-", "-", "/", "+", ":", ":", ":", ".", "(", "x)", ")", "Nov",
	"november", "Jan", "feb", "T", "t", "Z", "z", "GMT", "UTC", "EST", "pdt", "am", "PM", "foo", "é", "a", "😀", "6", "06",
	"31", "32", "0", "00", "60", "59", "24", "99", "1999", "2099", "02099", "002099", "123", "1234567890", "123456789:", "000", "5", "12",
	"08:49:37", "08:49", "2099-09-01", "T09:44:51", "2099-02-30", ".5", ".1234", "+05:30", "-0800", "+8", "\u00a0", "_",
	"[", "\n",
];

function randomDate(): string {
	const weekday = pick(["Sun", "Mon", "Wed", "Sunday", "Xyz"]);
	const month = pick(["Jan", "Feb", "Nov", "Sept", "Foo"]);
	const kind = random();
	let s = "";
	if (kind < 0.35) for (let i = 1 + below(9); i > 0; i--) s += pick(PIECES);
	else if (kind < 0.55) {
		const fraction = `.${digits(10000, pick([1, 2, 3, 5]))}`;
		const seconds = pick(["", `:${digits(62, 2)}`, `:${digits(62, 2)}${fraction}`]);
		s = `${digits(3000, 4)}-${digits(14, 2)}-${digits(33, 2)}${pick(["T", " ", "t", "", "  "])}${digits(26, 2)}:${digits(62, 2)}${seconds}`;
		s += pick(["", "Z", "z", "+08:00", "-0530", "+08", " GMT", " "]);
	} else if (kind < 0.75) {
		s = `${weekday}${pick([", ", " ", ","])}${digits(33, pick([1, 2]))}${pick([" ", "-", "  "])}${month}${pick([" ", "-"])}`;
		s += `${digits(pick([100, 3000]), pick([1, 2, 4]))} ${digits(25, pick([1, 2]))}:${digits(61, 2)}${pick([`:${digits(61, 2)}`, ""])}`;
		s += pick([" GMT", " +0100", " EST", "", " pm", " GMT+2", "Z", " GMT+01:30 (CET)"]);
	} else if (kind < 0.85) {
		s = `${weekday} ${month} ${digits(33, pick([1, 2]))} ${digits(25, 2)}:${digits(61, 2)}:${digits(61, 2)} ${digits(3000, 4)}${pick(["", " GMT"])}`;
	} else {
		const between = () => pick(["/", "-", ".", " "]);
		s = `${digits(3000, pick([1, 2, 4]))}${between()}${digits(33, pick([1, 2]))}${between()}${digits(2200, pick([1, 2, 4]))}${pick(["", " 10:00", " 10:00 PM"])}`;
	}
	if (random() < 0.12) {
		const at = below(s.length + 1);
		s = s.slice(0, at) + pick(PIECES) + s.slice(at + below(2));
	}
	return s.toWellFormed();
}

/** A time near a clock change, near the ends of what a Date holds, or anywhere. */
function randomTime(changes: number[]): number {
	const kind = random();
	if (kind < 0.35 && changes.length > 0) return pick(changes) + pick([-DAY, -3600000, -1800000, -1, 0, 1, 1800000, 3600000, DAY]) + below(3) - 1;
	if (kind < 0.7) return Date.UTC(1850 + below(500), below(12), below(31), below(24), below(60), below(60), below(1000));
	if (kind < 0.8) return pick([-1, 1]) * (MAX - below(3 * DAY)) + pick([0, 0.5]);
	return Math.floor((random() * 2 - 1) * pick([MAX, MAX / 20, MAX / 100]));
}

const getters = (d: Date) => [
	d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds(), d.getDay(),
];
const utcGetters = (d: Date) => [
	d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(),
	d.getUTCMilliseconds(), d.getUTCDay(),
];

type Arguments = [number, number, number, number, number, number, number];

function randomArguments(changes: number[]): Arguments {
	const kind = random();
	if (kind < 0.4 && changes.length > 0) {
		// What clocks show around a change, whether or not they do show it.
		const at = pick(changes);
		const d = new Date(at + pick([offsetAt(at - 1), offsetAt(at)]) * 1000 + pick([-1, 0, 1, 900000, -900000, 1799999, 3599999, -3600000]));
		return utcGetters(d).slice(0, 7) as Arguments;
	}
	const wide = random() < 0.4;
	const field = (low: number, high: number) => (wide ? below(4 * high) - 2 * high : low + below(high - low));
	const year = pick([() => 1850 + below(500), () => below(120) - 10, () => below(560000) - 280000])();
	const ms = random() < 0.02 ? pick([1e16, -1e16, 9007199254740991]) : field(0, 1000);
	return [year, field(0, 12), field(1, 32), field(0, 24), field(0, 60), field(0, 60), ms];
}

const LOCALE_DATES: Intl.DateTimeFormatOptions[] = [
	{ year: "numeric", month: "numeric", day: "numeric" },
	{ year: "numeric", month: "2-digit", day: "2-digit" },
	{ month: "short", day: "numeric" },
	{ month: "short", day: "numeric", year: "numeric" },
	{ weekday: "short", month: "short", day: "numeric", year: "numeric" },
	{ weekday: "short" },
];
const LOCALE_TIMES: Intl.DateTimeFormatOptions[] = [
	{ hour: "numeric", minute: "2-digit", second: "2-digit" },
	{ hour: "2-digit", minute: "2-digit", second: "2-digit" },
	{ hour: "numeric", minute: "2-digit" },
	{ hour: "2-digit", minute: "2-digit" },
];
const formats: Intl.DateTimeFormatOptions[] = [...LOCALE_DATES];
for (const hour12 of [true, false]) {
	for (const time of LOCALE_TIMES) for (const date of [{}, ...LOCALE_DATES]) formats.push({ ...date, ...time, hour12 });
}

for (const zone of ZONES) {
	process.env.TZ = zone;
	if (Intl.DateTimeFormat().resolvedOptions().timeZone !== zone) throw new Error(`cannot use the zone ${zone}`);
	const changes = recordZone(zone);
	for (const text of DATES) row("parse", zone, JSON.stringify(text), Date.parse(text));
	for (let i = 0; i < 300 * factor; i++) {
		const text = randomDate();
		row("parse", zone, JSON.stringify(text), Date.parse(text));
	}
	const times = [NaN, Infinity, 0, -0.5, 1.9, -1.9, MAX, MAX + 1, -MAX, -MAX - 1];
	for (let i = 0; i < 200 * factor; i++) times.push(randomTime(changes));
	for (const ms of times) {
		const d = new Date(ms);
		row("fields", zone, ms, d.getTime(), ...utcGetters(d), ...getters(d), d.getTimezoneOffset());
		// On the last day of the range V8 takes the offset of another year. See PARITY.md.
		if (Math.abs(ms) > MAX - 41 * DAY) continue;
		const [by, hour, minute] = [below(80) - 40, below(24), below(60)];
		row(
			"set", zone, ms, by, hour, minute,
			new Date(ms).setDate(d.getDate() + by), new Date(ms).setHours(hour, minute, 0, 0),
			new Date(ms).setFullYear(d.getFullYear(), d.getMonth() + by, 1), new Date(ms).setUTCDate(d.getUTCDate() + by),
			new Date(ms).setUTCMonth(d.getUTCMonth() + by), new Date(ms).setUTCFullYear(d.getUTCFullYear() + by),
		);
	}
	for (let i = 0; i < 300 * factor; i++) {
		const [year, month, day, ...clock] = randomArguments(changes);
		row(
			"build", zone, year, month, day, ...clock,
			Date.UTC(year, month, day, ...clock), new Date(year, month, day, ...clock).getTime(),
		);
	}
	const shown = [NaN, 0, Date.UTC(2026, 0, 31, 9, 5), Date.UTC(2026, 11, 3, 0, 4, 5, 7), Date.UTC(-1, 5, 3, 13, 0, 9), Date.UTC(12026, 0, 9, 12), MAX, -MAX];
	for (let i = 0; i < 20 * factor; i++) shown.push(Math.trunc(randomTime(changes)));
	for (const ms of shown) {
		const d = new Date(ms);
		let iso: string;
		try {
			iso = d.toISOString();
		} catch (error) {
			iso = (error as Error).message;
		}
		row("text", zone, ms, iso, d.toUTCString(), d.toDateString(), ...formats.map(format => d.toLocaleString([], format)));
	}
}

for (const name in files) await Bun.write(`${folder}/${name}.tsv`, `${files[name]!.join("\n")}\n`);
