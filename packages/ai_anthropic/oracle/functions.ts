/**
 * Turns what `record-preload.ts` wrote to `PURE=<file>` into a fixture: a line for each call of a
 * function by upstream's tests, without those for subscriptions.
 *
 *     bun oracle/functions.ts <recorded>
 */
const seen = new Set<string>();
for (const raw of (await Bun.file(process.argv[2]!).text()).split("\n")) {
	if (!raw) continue;
	const { call, args, env, result, error } = JSON.parse(raw);
	const text = JSON.stringify(args);
	// Client certificates need another HTTP layer.
	if (/sk-ant-oat|"isOAuth":true/.test(text) || error || call === "convertAnthropicMessages") continue;
	if (call === "buildAnthropicClientOptions") for (const key of ["fetchOptions", "maxRetries", "isOAuthToken", "authToken"]) delete result[key];
	if (call === "resolveAnthropicBaseUrl") args.length = 1;
	const line = JSON.stringify({ call, args, env, result });
	if (seen.has(line)) continue;
	seen.add(line);
	console.log(line);
}
