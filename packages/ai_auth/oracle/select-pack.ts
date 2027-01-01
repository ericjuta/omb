/**
 * Prepares recordings for the repository.
 *
 *     bun select-pack.ts rename <upstream>/packages/ai/test
 *         Writes copies `renamed-*.test.ts` in which `kimi-code` stands in for `anthropic`. omb does not
 *         use the logins of a Claude subscription, and the rules these tests check hold for any provider.
 *         Some assertions fail then; what upstream does is recorded all the same.
 *     bun select-pack.ts <fixture> <recording>..
 *         Leaves out calls that cannot be made again: with a ranking strategy of the test's own, with
 *         Claude logins, during another call, or on a store that is a stand-in.
 *     bun select-pack.ts own <fixture>
 *         Only puts the answers in again that omb means to give otherwise (`OWN`). Packing does that too.
 *
 * `fixtures/select_generated.jsonl` is a recording of `select-generate.ts 1500`, packed and then cut by
 * `shorten.ts <packed> <fixture> 130 "generated 1431"`. That call showed that plans do not rank API keys. All of
 * them replay without a difference (`OMB_SELECT_CALLS=<packed>`).
 */
import * as fs from "node:fs";
import * as path from "node:path";

const RENAMED = [
	"account-reclaim", "block-persistence", "config-override", "force-refresh-rotate", "model-usage-health", "service-tier", "session-restriction", "transient-refresh",
	"oauth-refresh-race", "credential-disabled-event", "claude-fable-fallback", "usage-cache",
];

/** Tests whose calls depend on what the recorder does not see. */
const LEFT_OUT: [RegExp, string][] = [
	[/re-pinning an account while a selection|a pin made while a/, "the user pins during the call"],
	[/preflight retries a peer-rotated credential|does not overwrite a peer rotation|after preceding row removal|concurrent preflight reorders the pool/, "another process changes the store during the call"],
	[/aborted during target resolution|cancels the caller without cancelling/, "the caller leaves during the call"],
	[/refreshes expired oauth candidates in parallel|falls back to a sibling after a definitive failure disables/, "a stand-in for getOAuthApiKey refuses accounts"],
	[/a session whose vault was locked at startup/, "the keyring opens and another process changes the store during the test"],
	[/honors persisted scoped blocks without probing/, "the store is a stand-in that cannot list its blocks"],
];

/**
 * Calls that omb means to answer otherwise. In place of a login that is there, omb takes no key that the provider may bill
 * differently, unless the user gives it with `--api-key` or in `models.yml`. `key` is the one that upstream takes.
 */
const OWN: { test: RegExp; key: string; why: string; answer: (call: any) => object }[] = [
	{
		test: /a refused key steps aside until the tier is re-armed/,
		key: "sk-ant-api-console",
		why: "the login does not offer the tier, so the request goes without it, and not to a key",
		answer: call => ({
			result: { apiKey: call.rows[0].credential.access, credentialId: call.rows[0].id, serviceTierUnavailable: true },
			after: { ...call.after, pin: { type: "oauth", index: 0, id: call.rows[0].id, lastUsedAtMs: call.now, explicit: false } },
		}),
	},
	{
		test: /still falls back to a stored API key when OAuth refresh fails transiently/,
		key: "sk-fallback",
		why: "a login that cannot be renewed for the moment is tried again, and no key pays meanwhile",
		answer: call => ({
			error: {
				name: "OAuthRefreshUnavailableError",
				message:
					`OAuth token refresh failed for provider ${call.provider}: ${call.refreshes[0].error.message}. If that stays so, sign in again with \`/login ${call.provider}\`, or take the login away with \`/logout ${call.provider}\`.` +
					` omb has another key for ${call.provider}, which may be billed differently, so it does not use it by itself: pass it with --api-key, or put it in models.yml.`,
			},
			after: { ...call.after, pin: null },
		}),
	},
];
function markOwn(call: any): any {
	const own = OWN.find(x => x.test.test(call.test) && call.result?.apiKey === x.key);
	return own ? { ...call, omb: { why: own.why, op: call.op, ...own.answer(call) } } : call;
}

const [first, ...rest] = process.argv.slice(2);
if (first === "own") {
	const lines = fs.readFileSync(rest[0]!, "utf8").split("\n").filter(line => line !== "");
	fs.writeFileSync(rest[0]!, `${lines.map(line => JSON.stringify(markOwn(JSON.parse(line)))).join("\n")}\n`);
} else if (first === "rename") {
	for (const name of RENAMED) {
		let text = fs.readFileSync(path.join(rest[0]!, `auth-storage-${name}.test.ts`), "utf8");
		text = text.replaceAll('"anthropic', '"kimi-code').replaceAll("anthropic:", "kimi-code:");
		if (name === "model-usage-health") {
			// Kimi's own strategy knows its windows by these names.
			text = text.replace(/= \(\) => strategy,/, "= undefined,").replace(/rankingStrategyResolver: \(\) => strategy,/, "");
			for (const [from, to] of [["short", "5h"], ["5-hour", "5h"], ["7-day", "7d"]]) text = text.replaceAll(`"${from}"`, `"${to}"`);
		}
		fs.writeFileSync(path.join(rest[0]!, `renamed-${name}.test.ts`), text);
	}
} else {
	const seen = new Set<string>();
	const lines: string[] = [];
	for (const file of rest) {
		for (const line of fs.readFileSync(file, "utf8").split("\n")) {
			if (!line) continue;
			const { skip, ...call } = JSON.parse(line);
			if (skip.length > 0) continue;
			if (LEFT_OUT.some(([name]) => name.test(call.test))) continue;
			const after = call.after;
			const bearer = call.args.apiKey;
			if (bearer && call.rows.every((row: any) => row.credential.type === "oauth" && row.credential.access !== bearer) && call.result?.switched) continue; // Knows an older token from before.
			if (call.refreshes.some((refresh: any) => /no longer exists/.test(refresh.error?.message))) continue; // Another call removed the row.
			// Some tests stand in for the registry and make `api-<account>` of the token `access-<account>`.
			const real = (key: string): string => {
				const account = /^(?:api|oauth)-(.+)$/.exec(key)?.[1];
				const tokens = after.rows.map((row: any) => row.token).filter((token: string) => account && token !== key && token.endsWith(`-${account}`));
				return tokens.length === 1 && !after.rows.some((row: any) => row.token === key) ? tokens[0] : key;
			};
			if (typeof call.result === "string" && call.op === "get") call.result = real(call.result);
			if (call.result?.apiKey) call.result.apiKey = real(call.result.apiKey);
			for (const [key, value] of Object.entries(call)) {
				const empty = value === null || value === false || (typeof value === "object" && Object.keys(value as object).length === 0);
				// Null is no limit; an empty one leaves the session no account.
				if (empty && !(key === "restricted" && value !== null)) delete call[key];
			}
			const { test: _test, ...shape } = call;
			const text = JSON.stringify(shape);
			if (seen.has(text)) continue;
			seen.add(text);
			lines.push(JSON.stringify(markOwn(call)));
		}
	}
	fs.writeFileSync(first!, `${lines.join("\n")}\n`);
	console.log(lines.length, "calls");
}
