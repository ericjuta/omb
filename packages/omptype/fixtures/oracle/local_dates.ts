// Prints `Date.parse` of dates without a zone, and two controls with one, in two host zones:
//   ~/.bun/bin/bun packages/omptype/fixtures/oracle/local_dates.ts > packages/omptype/fixtures/oracle/local_dates.json
const texts = [
	"2020-01-01T10:00", "2020-07-01T10:00", "2020-07-01 10:00:30.5", "5/21/1993", "Jan 2, 2020", "2 July 2020 23:30", "2020-1-1",
	// Clocks skip 2:30 on the first day in New York, and show 1:30 twice on the second.
	"2020-03-08T02:30", "2020-11-01T01:30",
	"2020-07-01", "2020-07-01T10:00:00Z",
];
const out: Record<string, Record<string, string>> = {};
for (const zone of ["UTC", "America/New_York"]) {
	process.env.TZ = zone;
	out[zone] = Object.fromEntries(texts.map(t => [t, new Date(t).toISOString()]));
}
console.log(JSON.stringify(out, null, "\t"));
