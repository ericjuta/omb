/**
 * Turns what `record-preload.ts` wrote into a fixture: a line for each model, and a line for each call of
 * `api`. Calls that depend on real time are left out and counted on stderr.
 *
 *     bun oracle/calls.ts <recorded> <api> [<most lines>]
 */
const [source, api, most = "1000000"] = process.argv.slice(2);
const models = new Map<string, number>();
const left: Record<string, number> = {};
const lines: string[] = [];
const seen = new Set<string>();

const why = (x: any): string | undefined => {
	if (x.defaults) return "another default of the process";
	if (x.exchanges.some((e: any) => Object.keys(e.headers ?? {}).some(name => name.toLowerCase() === "content-encoding"))) return "a compressed request";
	if (x.session && sockets.has(`${x.test} ${x.session}`)) return "a WebSocket";
	if (x.sockets && (x.options.preferWebsockets ?? x.model.preferWebsockets)) return "a WebSocket";
	// These tests call other functions between the requests.
	if (/turn_started|direct-pre-turn-compaction/.test(x.options.sessionId ?? "")) return "more than calls";
	if (x.exchanges.length === 0 && x.message.stopReason !== "error") return "a WebSocket";
	if (x.hooked) return "a hook that fails";
	if (x.signalled || x.aborted || x.message.stopReason === "aborted") return "aborted";
	if (/timed out|stalled/.test(x.message.errorMessage ?? "")) return "a time limit";
	if (x.exchanges.length === 0 && (api === "openai-codex-responses" || x.options.preferWebsockets) && !/not supported/.test(x.message.errorMessage ?? "")) return "a WebSocket";
	if (x.exchanges.some((e: any) => e.status === undefined && !e.error)) return "an answer that never came";
	// Upstream stops reading at the last event; an answer that is open without one waits for time.
	if (x.exchanges.some((e: any) => e.text !== undefined && !e.ended && !/finish_reason":\s*"|\[DONE\]|response\.(completed|incomplete|failed|cancelled)|"error"/.test(e.text) && x.message.stopReason !== "error")) return "an answer without an end";
	return undefined;
};

/** Text with stand-ins for what differs from run to run. */
const steady = (text: string | undefined) => text?.replace(/ retry-after-ms=\d+(\.\d+)?/g, " retry-after-ms=N").replace(/\nraw-http-request=\S+/g, "");

/** Sessions with a call that used a WebSocket: what comes after depends on it. */
const sockets = new Set<string>();
for (const raw of (await Bun.file(source!).text()).split("\n")) {
	if (!raw) continue;
	const x = JSON.parse(raw);
	if (x.model.api !== api && !(api === "openai-responses" && x.model.api === "openrouter")) continue;
	// The recorder's own, after upstream had stopped reading.
	for (const e of x.exchanges) if (/already closed/.test(e.broke?.message ?? "")) delete e.broke;
	const reason = why(x);
	if (reason === "a WebSocket" && x.session) sockets.add(`${x.test} ${x.session}`);
	if (reason) {
		left[reason] = (left[reason] ?? 0) + 1;
		continue;
	}
	const m = x.message;
	for (const field of ["timestamp", "duration", "ttft"]) delete m[field];
	if (m.errorMessage) m.errorMessage = steady(m.errorMessage);
	for (const block of m.content) delete block.duration;
	for (const event of x.events) if (event.toolCall) delete event.toolCall.duration;
	const model = JSON.stringify(x.model);
	let at = models.get(model);
	if (at === undefined) {
		models.set(model, (at = models.size));
		lines.push(JSON.stringify({ model: x.model }));
	}
	const call = {
		test: x.test, model: at, context: x.context, options: x.options, session: x.session, fresh: x.fresh, env: x.env, now: x.now, payloads: x.payloads.some((p: any) => p) ? x.payloads : undefined,
		exchanges: x.exchanges.map((e: any) => ({ ...e, ended: undefined })), latches: x.latches, retries: x.retries, events: x.events, message: m,
	};
	const line = JSON.stringify(call);
	const same = JSON.stringify({ ...call, now: 0, test: "" });
	if (seen.has(same) && !call.session) continue;
	seen.add(same);
	if (lines.length < Number(most)) lines.push(line);
}
console.error(left, `${models.size} models, ${lines.length - models.size} calls`);
process.stdout.write(`${lines.join("\n")}\n`);
