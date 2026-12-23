/**
 * Turns what `record-preload.ts` wrote into a fixture: a line for each model, session by session a line
 * for each call. Calls that omb refuses or that depend on real time are left out and counted on stderr.
 *
 *     bun oracle/calls.ts <recorded> [<most lines>]
 */
const [source, most = "1000000"] = process.argv.slice(2);
const models = new Map<string, number>();
const left: Record<string, number> = {};
const lines: string[] = [];
const seen = new Set<string>();

const why = (x: any): string | undefined => {
	const key = String(x.options.apiKey ?? x.env.ANTHROPIC_API_KEY ?? x.env.ANTHROPIC_OAUTH_TOKEN ?? "");
	if (key.includes("sk-ant-oat") || x.options.isOAuth === true) return "subscription";
	if (x.options.isOAuth === false && x.model.isOAuth) return "subscription";
	if (x.slow) return "slow mode";
	if (x.hooked) return "a hook that fails";
	if (x.injected && x.exchanges.some((e: any) => e.error || e.status === undefined)) return "a client of its own that fails";
	if (x.injected && x.session) return "a client of its own with a session";
	if (x.signalled || x.aborted || x.message.stopReason === "aborted") return "aborted";
	if (/timed out|stalled/.test(x.message.errorMessage ?? "")) return "a time limit";
	if (x.exchanges.some((e: any) => e.text !== undefined && !e.ended && !/event: (message_stop|error)/.test(e.text) && !/"stop_reason":"/.test(e.text) && x.message.stopReason !== "error")) return "an answer without an end";
	if (typeof x.options.metadata === "object" && x.options.fallbackCreditRedemption && x.options.fallbackCreditRedemption.expiresAt < 1e12) return "another clock";
	return undefined;
};

/** Text with stand-ins for what differs from run to run. */
const steady = (text: string | undefined) => text?.replace(/ retry-after-ms=\d+(\.\d+)?/g, " retry-after-ms=N").replace(/\nraw-http-request=\S+/g, "");

for (const raw of (await Bun.file(source!).text()).split("\n")) {
	if (!raw) continue;
	const x = JSON.parse(raw);
	if (x.over) {
		if (x.aborted || /timed out|stalled/.test(x.message.errorMessage ?? "")) { left["over, by time"] = (left["over, by time"] ?? 0) + 1; continue; }
		for (const field of ["timestamp", "duration", "ttft"]) delete x.message[field];
		if (x.message.errorMessage) x.message.errorMessage = steady(x.message.errorMessage);
		for (const block of x.message.content) delete block.duration;
		const same = JSON.stringify({ ...x, now: 0 });
		if (seen.has(same)) continue;
		seen.add(same);
		lines.push(JSON.stringify(x));
		continue;
	}
	const reason = why(x);
	if (reason) {
		left[reason] = (left[reason] ?? 0) + 1;
		if (reason !== "subscription") continue;
		x.refused = true;
	}
	const model = JSON.stringify(x.model);
	let at = models.get(model);
	if (at === undefined) {
		models.set(model, (at = models.size));
		lines.push(JSON.stringify({ model: x.model }));
	}
	const m = x.message;
	for (const field of ["timestamp", "duration", "ttft", "refusalTimeline"]) delete m[field];
	if (m.errorMessage) m.errorMessage = steady(m.errorMessage);
	if (m.fallbackCreditHandle) delete m.fallbackCreditHandle.expiresAt;
	if (x.injected && m.fallbackCreditHandle) for (const key of ["betas", "betaHeader"]) delete m.fallbackCreditHandle[key];
	for (const block of [...m.content, ...(m.fallbackCreditHandle?.refusedContent ?? [])]) delete block.duration;
	for (const event of x.events) for (const key of Object.keys(event)) if (key === "toolCall") delete event.toolCall.duration;
	const call = {
		test: x.test, model: at, context: x.context, options: x.options, perCall: x.perCall.length ? x.perCall : undefined, session: x.session, fresh: x.fresh, env: x.env, now: x.now, injected: x.injected,
		refused: x.refused, payloads: x.payloads.some((p: any) => p) ? x.payloads : undefined, exchanges: x.refused ? undefined : x.exchanges.map((e: any) => ({ ...e, ended: undefined })),
		latches: x.latches, retries: x.retries, events: x.refused ? undefined : x.events, message: x.refused ? undefined : m,
	};
	const line = JSON.stringify(call);
	const same = JSON.stringify({ ...call, now: 0, test: "", session: call.session ? line.length : 0 });
	if (seen.has(same) && !call.session) continue;
	seen.add(same);
	if (lines.length < Number(most)) lines.push(line);
}
console.error(left, `${models.size} models, ${lines.length - models.size} calls`);
process.stdout.write(`${lines.join("\n")}\n`);
