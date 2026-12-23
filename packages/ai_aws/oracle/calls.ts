/**
 * Sorts what `record-preload.ts` wrote into fixtures: `<name>.txt` for each of bedrock, kiro, credentials
 * and functions. In the first two a line is a model or a call of one. What depends on real time or on
 * programs is left out and counted on stderr. `{dir}` stands for the test's own directory.
 *
 *     bun oracle/calls.ts <recorded> <directory> [<prefix of the names>]
 */
const [source, directory, prefix = ""] = process.argv.slice(2);
const left: Record<string, number> = {};
const few: Record<string, number> = {};
const seen = new Set<string>();
const files: Record<string, string[]> = { bedrock: [], kiro: [], credentials: [], functions: [] };
const models: Record<string, Map<string, number>> = { bedrock: new Map(), kiro: new Map() };

const TIME = /timed out|stalled|TimeoutError/;

const why = (x: any): string | undefined => {
	if (x.kind === "bedrock" || x.kind === "kiro") {
		if (x.exchanges.some((e: any) => e.error)) return "an answer that never came";
		if (TIME.test(x.message.errorMessage ?? "")) return "a time limit";
		if (x.hooked) return "a hook that fails";
		if (typeof x.context.systemPrompt === "string") return "a system prompt that is no list";
		if (x.aborted && x.exchanges.length) return "aborted while it runs";
		if (x.exchanges.some((e: any) => !e.ended && e.bytes && x.message.stopReason !== "error")) return "an answer without an end";
	}
	if (x.kind === "credentials") {
		if (/credential_process/.test(x.files.AWS_CONFIG_FILE ?? "") || /credential_process/.test(x.files.AWS_SHARED_CREDENTIALS_FILE ?? "")) return "a program";
		if (x.exchanges.some((e: any) => e.error)) return "an answer that never came";
		if (x.signalled) return "aborted";
	}
	return undefined;
};

for (let raw of (await Bun.file(source!).text()).split("\n")) {
	if (!raw) continue;
	const first = JSON.parse(raw);
	if (first.files) {
		const paths = [...Object.keys(first.files).filter(k => first.env[k]).map(k => [first.env[k], `{dir}/${k}`]), ...Object.keys(first.files).filter(k => k.startsWith("/")).map((k, i) => [k, `{dir}/token${i}`])];
		for (const [from, to] of paths) raw = raw.replaceAll(from!, to!);
	}
	const x = JSON.parse(raw);
	const reason = why(x);
	if (x.kind === "function") {
		delete x.env;
		if (x.args.includes("win32") || /\/bin\/bun/.test(String(x.args[0]))) continue;
		// The requests that calls sign are in the calls already.
		if (x.call === "signRequest" && !x.args[0].date) continue;
		// Signing calls these with nothing new; a few are enough.
		if (/^(formatAmzDate|getSigningKey)$/.test(x.call) && (few[x.call] = (few[x.call] ?? 0) + 1) > 12) continue;
	}
	if (reason) {
		left[`${x.kind}: ${reason}`] = (left[`${x.kind}: ${reason}`] ?? 0) + 1;
		continue;
	}
	if (x.env) delete x.env.AWS_EC2_METADATA_DISABLED;
	if (x.kind === "credentials" && first.env.AWS_EC2_METADATA_DISABLED) x.env.AWS_EC2_METADATA_DISABLED = first.env.AWS_EC2_METADATA_DISABLED;
	if (x.files && !Object.keys(x.files).length) delete x.files;
	if (x.after && JSON.stringify(x.after) === JSON.stringify(x.files ?? {})) delete x.after;
	const out = files[x.kind === "function" ? "functions" : x.kind]!;
	const known = models[x.kind];
	if (known) {
		const model = JSON.stringify(x.model);
		if (!known.has(model)) {
			known.set(model, known.size);
			out.push(JSON.stringify({ model: x.model }));
		}
		x.model = known.get(model);
		for (const field of ["timestamp", "duration", "ttft"]) delete x.message[field];
		x.message.errorMessage = x.message.errorMessage?.replace(/\nraw-http-request=\S+/g, "");
		for (const block of x.message.content) delete block.duration;
		if (!x.payloads.some((p: any) => p)) delete x.payloads;
		if (x.exchanges.length) delete x.asked;
		delete x.responses;
	}
	// Compaction through the Messages API, which omb refuses for now.
	if (x.kind === "bedrock" && x.exchanges.some((e: any) => e.url.includes("/invoke"))) {
		x.refused = true;
		for (const field of ["exchanges", "events", "message", "asked", "payloads", "retries"]) delete x[field];
	}
	for (const e of x.exchanges ?? []) {
		delete e.ended;
		// A second may have passed before it was signed.
		const signed = Object.entries(e.headers).find(([k]) => k === "x-amz-date")?.[1] as string | undefined;
		if (signed?.length === 16) x.now = Math.max(x.now, Date.parse(signed.replace(/^(....)(..)(..T..)(..)(..Z)$/, "$1-$2-$3:$4:$5")));
	}
	const { kind: _k, n: _n, ...kept } = x;
	const same = JSON.stringify({ ...kept, now: 0, test: "", pid: 0, kind: x.kind });
	if (seen.has(same)) continue;
	seen.add(same);
	// Long runs of one letter are written as `{run:x:N}`.
	const line = JSON.stringify(kept).replace(/([a-zA-Z.])\1{499,}/g, (run, letter) => `{run:${letter}:${run.length}}`);
	if (line.length < 60_000 || known) out.push(line);
	else left["a long line"] = (left["a long line"] ?? 0) + 1;
}
for (const [name, lines] of Object.entries(files)) if (lines.length) await Bun.write(`${directory}/${prefix}${name}.txt`, `${lines.join("\n")}\n`);
console.error(left, Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.length])));
