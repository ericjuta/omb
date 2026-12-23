/**
 * Turns what `record-preload.ts` wrote to `PURE=<file>` into a fixture: a line for each different call.
 *
 *     bun oracle/functions.ts <recorded>
 */
const seen = new Set<string>();
for (const raw of (await Bun.file(process.argv[2]!).text()).split("\n")) {
	if (!raw) continue;
	const x = JSON.parse(raw);
	// A signal is not JSON.
	if (x.result?.config) delete x.result.config.abortSignal;
	const line = JSON.stringify(x).replace(/_1\d{12}_\d+(?=")/g, "_T_N");
	if (seen.has(line)) continue;
	seen.add(line);
	console.log(line);
}
