/**
 * Turns what `record-preload.ts` wrote into a fixture: a line for each model and a line for each call.
 * Calls that depend on real time are left out and counted on stderr.
 *
 *     bun oracle/calls.ts <recorded> [<most lines>]
 */
const [source, most = "1000000"] = process.argv.slice(2);
const models = new Map<string, number>();
const left: Record<string, number> = {};
const lines: string[] = [];
const seen = new Set<string>();

const why = (x: any): string | undefined => {
	if (x.hooked) return "a hook that fails";
	if (x.signalled || x.aborted || x.message.stopReason === "aborted") return "aborted";
	if (/timed out|stalled/.test(x.message.errorMessage ?? "")) return "a time limit";
	if (x.exchanges.some((e: any) => e.text && !e.ended && x.message.stopReason !== "error")) return "an answer without an end";
	return undefined;
};

/** Text with stand-ins for what differs from run to run. */
const steady = (text: string) => text.replace(/ retry-after-ms=\d+(\.\d+)?/g, " retry-after-ms=N").replace(/\\nraw-http-request=[^"\s]+/g, "").replace(/_1\d{12}_\d+(?=")/g, "_T_N").replace(/call_[0-9a-f]{24}/g, "call_R");

for (const raw of (await Bun.file(source!).text()).split("\n")) {
	if (!raw) continue;
	const x = JSON.parse(raw);
	const reason = why(x);
	if (reason) {
		left[reason] = (left[reason] ?? 0) + 1;
		continue;
	}
	// A token that an earlier test left in memory is given by the environment instead.
	const first = x.exchanges[0];
	const token = x.model.api === "google-vertex" && first && !/oauth2|sts\.|metadata/.test(first.url) ? /^Bearer (.*)$/.exec(first.headers.authorization ?? first.headers.Authorization ?? "")?.[1] : undefined;
	if (token && !x.env?.GOOGLE_CLOUD_ACCESS_TOKEN) x.env = { ...x.env, CLOUDSDK_AUTH_ACCESS_TOKEN: token };
	const model = JSON.stringify(x.model);
	let at = models.get(model);
	if (at === undefined) {
		models.set(model, (at = models.size));
		lines.push(JSON.stringify({ model: x.model }));
	}
	const m = x.message;
	for (const field of ["timestamp", "duration", "ttft"]) delete m[field];
	for (const block of m.content) delete block.duration;
	const call = {
		test: x.test, model: at, context: x.context, options: x.options, env: x.env, now: x.now, payloads: x.payloads.some((p: any) => p) ? x.payloads : undefined,
		exchanges: x.exchanges.map((e: any) => ({ ...e, ended: undefined })), retries: x.retries, events: JSON.parse(steady(JSON.stringify(x.events))), message: JSON.parse(steady(JSON.stringify(m))),
	};
	const same = JSON.stringify({ ...call, now: 0, test: "" });
	if (seen.has(same)) continue;
	seen.add(same);
	if (lines.length < Number(most)) lines.push(JSON.stringify(call));
}
console.error(left, `${models.size} models, ${lines.length - models.size} calls`);
process.stdout.write(`${lines.join("\n")}\n`);
