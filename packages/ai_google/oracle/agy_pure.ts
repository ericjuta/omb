/**
 * Records what upstream's functions around the Antigravity CLI give for made-up values, one case per line.
 *
 *     bun <omb>/packages/ai_google/oracle/upstream.ts <oh-my-pi checkout> <scratch>
 *     cd <scratch>/upstream/packages/ai
 *     <omb>/scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s XDG_CACHE_HOME=<scratch>/h SCRATCH=<scratch> bun <omb>/packages/ai_google/oracle/agy_pure.ts > <omb>/packages/ai_google/fixtures/agy_pure.txt
 *
 * Nothing is started and no request is made. The functions that upstream does not export are read out of the
 * scratch copy of its `host.ts`.
 */
import { homedir } from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

if (!process.env.SCRATCH || homedir() !== process.env.SCRATCH) {
	console.error("Refusing to run: HOME and SCRATCH must both be the scratch directory.");
	process.exit(2);
}

const dir = `${process.cwd()}/src/providers/antigravity-cli`;
const hidden = `${dir}/host-exposed.ts`;
await Bun.write(hidden, `${await Bun.file(`${dir}/host.ts`).text()}\nexport { mayBecomeRetryNotice, RETRY_NOTICE, TRAILING_WARNING };\n`);
const reconcile = await import(`${dir}/reconcile.ts`);
const credentials = await import(`${dir}/credentials.ts`);
const acp = await import(`${dir}/acp.ts`);
const host = await import(hidden);
interface Block { type: string; text?: string; [key: string]: unknown }
interface Entry { role: string; content: string | Block[]; providerPayload?: unknown; [key: string]: unknown }

const { validateJsonSchemaValue } = await import(`${process.cwd()}/src/utils/schema/json-schema-validator.ts`);

let seed = 7;
const random = (n: number) => {
	seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
	return Math.floor((seed / 0x80000000) * n);
};
const pick = <T,>(all: T[]): T => all[random(all.length)]!;

function emit(kind: string, input: unknown, run: () => unknown): void {
	const kept = JSON.stringify(input);
	let want: unknown;
	let error: string | undefined;
	try {
		want = run();
	} catch (e) {
		error = String((e as Error).message);
	}
	console.log(`{"kind":${JSON.stringify(kind)},"input":${kept},${error === undefined ? `"want":${JSON.stringify(want ?? null)}` : `"error":${JSON.stringify(error)}`}}`);
}

const TEXTS = ["", "hi", "café\n表", "a \"quoted\" <tag> & {{ braces }}", "```ts\nconst x = 1;\n```\nKeep this", "[shaken ~10 tokens]", "😀 \u2028 \\ \t end", "[1 image omitted: provider image limit]", "[2 images omitted: provider image limit]", "[image omitted: provider image limit]"];
/** Around the limit of what an MCP reply may hold, in bytes. */
const LONG = ["x".repeat(8192), "x".repeat(8193), "表".repeat(2731)];
const text = (): Block => ({ type: "text", text: pick(TEXTS) });
const image = (): Block => ({ type: "image", data: pick(["YQ==", "Yg==", "SHOT"]), mimeType: pick(["image/png", "image/jpeg"]) });
const audio = (): Block => ({ type: "audio", data: "AAAA", mimeType: "audio/wav" });
const ARGS = [{}, { path: "foo" }, { b: 1, a: [true, null, { z: 1.5, y: "é" }] }, { n: 1e21, m: -0.1, "10": 1, "9": 2 }];
const blocks = (): Block[] => Array.from({ length: random(4) }, () => pick([text, text, image, audio])());
const times = () => pick([{}, {}, {}, { prunedAt: 1 }, { compactedAt: 2 }]);

function message(): Entry {
	switch (random(5)) {
		case 0: return { role: "user", content: pick(TEXTS), timestamp: 0 };
		case 1: return { role: "user", content: blocks(), timestamp: 0 };
		case 2: return { role: "developer", content: random(2) ? pick(TEXTS) : blocks(), timestamp: 0 };
		case 3: return { role: "toolResult", toolCallId: pick(["agy_1", "a\"b"]), toolName: pick(["read", "bash"]), content: blocks(), isError: random(3) === 0, timestamp: 0, ...times() };
		default: return assistant();
	}
}
function assistant(): Entry {
	const content: Block[] = [];
	for (let i = random(4); i > 0; i--) content.push(pick<() => Block>([text, () => ({ type: "thinking", thinking: pick(TEXTS) }), image, () => ({ type: "toolCall", id: pick(["agy_1", "agy_2"]), name: "read", arguments: pick(ARGS) }), () => ({ type: "redactedThinking", data: "x" })])());
	return { role: "assistant", content, api: "anthropic-messages", provider: "anthropic", model: "m", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: "stop", timestamp: 0 };
}
/** A transcript whose replies may have a recorded turn end. */
function transcript(): Entry[] {
	const out: Entry[] = [];
	for (let i = 1 + random(7); i > 0; i--) {
		const m = message();
		out.push(m);
		if (m.role === "assistant" && random(2)) {
			m.providerPayload = { type: "antigravityCli", conversationId: `c${out.length}`, digest: reconcile.transcriptDigest(out), ...(random(3) ? { checkpoint: { steps: out.length, generations: 1, executions: 2 } } : {}) };
		}
	}
	return out;
}
/** What omp does to old messages, and what it must not do. */
function altered(messages: Entry[]): Entry[] {
	return messages.map(m => {
		if (random(3)) return m;
		const c = structuredClone(m);
		if (Array.isArray(c.content)) {
			switch (random(5)) {
				case 0: c.content = c.content.filter(b => b.type !== "thinking"); break;
				case 1: c.content = c.content.map(b => (b.type === "image" ? { type: "text", text: "[1 image omitted: provider image limit]" } : b)); break;
				case 2: { const n = c.content.filter(b => b.type === "image").length; c.content = c.content.filter(b => b.type !== "image"); if (n) c.content.push({ type: "text", text: pick([`[${n} image${n === 1 ? "" : "s"} omitted: provider image limit]`, "[image omitted: provider image limit]"]) }); break; }
				case 3: c.content = c.content.map(b => (b.type === "text" ? { ...b, text: (b.text ?? "").replace(/```[^]*```/, "[shaken ~10 tokens]") } : b)); break;
				default: if (c.role === "toolResult") Object.assign(c, times(), { content: [{ type: "text", text: "short" }] });
			}
		} else if (random(2)) c.content = "edited";
		return c;
	});
}
/** `replay` and `input` become places in the messages. */
function planned(messages: Entry[], ledger: unknown): unknown {
	const plan = reconcile.planTurn(messages, ledger);
	if (plan.kind === "resume") return { kind: "resume", toolResult: plan.toolResult ? messages.indexOf(plan.toolResult) : null, inputFrom: messages.length - plan.input.length };
	if (plan.kind === "restore") return { kind: "restore", conversationId: plan.conversationId, digest: plan.digest, checkpoint: plan.checkpoint, replayFrom: messages.length - plan.replay.length };
	return { kind: "fresh" };
}

for (let i = 0; i < 200; i++) {
	const messages = transcript();
	emit("digest", messages, () => reconcile.transcriptDigest(messages));
	emit("entries", messages, () => reconcile.ledgerEntries(messages));
	emit("replay", messages, () => reconcile.replayPrompt(messages));
	emit("latest", messages, () => reconcile.latestConversationId(messages) ?? null);
	const pending = random(3) === 0 ? "agy_1" : undefined;
	const ledger = { entries: reconcile.ledgerEntries(messages), ...(pending ? { pendingToolCallId: pending } : {}) };
	const next = altered(messages);
	if (pending) next.push({ role: "toolResult", toolCallId: pick(["agy_1", "agy_1", "agy_9"]), toolName: "read", content: [text()], isError: false, timestamp: 0 });
	for (let n = random(3); n > 0; n--) next.push({ role: "user", content: "next", timestamp: 0 });
	emit("plan", { held: messages, pending: pending ?? null, messages: next }, () => planned(next, ledger));
	emit("restore", next, () => planned(next, undefined));
}
emit("replay", [{ role: "user", content: "é".repeat(75_001), timestamp: 0 }], () => reconcile.replayPrompt([{ role: "user", content: "é".repeat(75_001), timestamp: 0 }]));
for (let i = 0; i < 100; i++) {
	const result = { role: "toolResult", toolCallId: pick(["agy_1", "a\"b<"]), toolName: pick(["read", "mcp_x"]), content: i % 8 ? blocks() : [...blocks(), { type: "text", text: pick(LONG) }], isError: random(2) === 0, timestamp: 0 };
	emit("delivery", result, () => reconcile.toolResultDelivery(result));
	emit("late", result, () => reconcile.lateToolResultPrompt(result));
	const input = { role: "user", content: random(2) ? pick(TEXTS) : blocks(), timestamp: 0 };
	emit("input", input, () => reconcile.inputBlocks(input));
}

const SCHEMAS = [
	{ type: "object", properties: { path: { type: "string" } }, required: ["path"] },
	{ type: "object", properties: { n: { type: "integer", minimum: 1 }, list: { type: "array", items: { type: "object", properties: { deep: { enum: ["a", "b"] } }, required: ["deep"], additionalProperties: false } } }, additionalProperties: false },
	{ type: "object", properties: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`field_${i}_${"é".repeat(70)}`, { type: "string", description: "d".repeat(i * 150) }])), required: [] },
];
const VALUES: unknown[] = [{}, { path: 1 }, { path: "x" }, { n: 0, extra: true }, { n: 1.5, list: [{ deep: "c" }, { other: 1 }, 5] }, { list: "no" }, "text", null, [1], 7, Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`field_${i}_${"é".repeat(70)}`, i]))];
for (const inputSchema of SCHEMAS) for (const value of VALUES) for (const name of ["read", "n".repeat(200)]) {
	const tool = { name, description: "d", inputSchema };
	const validation = validateJsonSchemaValue(inputSchema, value);
	if (validation.success && value !== null && typeof value === "object" && !Array.isArray(value)) continue;
	emit("arguments", { name, schema: inputSchema, value }, () => (validation.success ? host.describeToolArguments(tool, value) : host.describeToolArguments(tool, value, validation)));
}

for (const s of ["⚠ API error (attempt 7): RESOURCE_EXHAUSTED (code 429): Resource", "\nAPI error (attempt 1): code 429\nmore", "x API error (attempt 1): code 429", "⚠ Individual quota reached. Resets in 124h22m23s.", "⚠️ quota reached \n", "⚠ something else", "text\n⚠ quota reached", "API error (attempt 1): other", "\n\n ⚠\tQuota reached  \n", "API error (attempt x): code 429"]) {
	emit("final-notice", s, () => acp.quotaNotice(acp.FINAL_NOTICE, s) ?? null);
	emit("retry-notice", s, () => acp.quotaNotice(host.RETRY_NOTICE, s) ?? null);
}
for (const s of ["", "A", "API error (attempt ", "API error (attempt 12", "API error (attempt 12)", "API error (attempt 12): x", "API error (attempt 12) x", "⚠", "⚠️ API err", "  API", "Apple", "done\nAPI e", "done\n⚠ warn", "done\n⚠ warn\n", "⚠ warn\nmore", "a\n\n", "é\nAPI error (attempt 1): y"]) {
	emit("shown", s, () => {
		// As `#emitText` splits it.
		const line = s.lastIndexOf("\n") + 1;
		const retry = host.mayBecomeRetryNotice(s.slice(line)) ? line : s.length;
		const warning = host.TRAILING_WARNING.exec(s)?.index ?? s.length;
		return s.slice(0, Math.min(retry, warning));
	});
}

const jwt = (claims: unknown) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
const token = { access_token: "test-access", refresh_token: "test-refresh", token_type: "Bearer", expiry: "2030-01-02T03:04:05.678Z" };
for (const v of [
	{ auth_method: "consumer", token }, { auth_method: "consumer", token, id_token_email: "a@example.com" }, { auth_method: "consumer", token, id_token: jwt({ email: "b@example.com", sub: "123" }), id_token_email: "a@example.com" },
	{ auth_method: "consumer", token, id_token: "x.%%%.y" }, { auth_method: "consumer", token, id_token: "one" }, { auth_method: "consumer", token, id_token: jwt({ email: " ", sub: 5 }) }, { auth_method: "enterprise", token }, {}, null, "x", [],
	{ auth_method: "consumer" }, { auth_method: "consumer", token: { ...token, expiry: "never" } }, { auth_method: "consumer", token: { ...token, expiry: 5 } }, { auth_method: "consumer", token: { ...token, expiry: "2030-01-02T03:04:05.678901234+02:00" } },
	{ auth_method: "consumer", token: { ...token, access_token: " " } }, { auth_method: "consumer", token: { ...token, refresh_token: "__remote__" } }, { auth_method: "consumer", token: { ...token, refresh_token: undefined } }, { auth_method: "consumer", token: { ...token, expiry: "1960-01-01T00:00:00Z" } },
]) emit("stored-login", v, () => credentials.parseAgyStoredCredentials(v));
const login = { token: "test-access", refreshToken: "test-refresh", expiresAt: 1900000000000, email: "Me@Example.com ", accountId: "123" };
for (const v of [JSON.stringify(login), JSON.stringify({ ...login, email: undefined }), JSON.stringify({ ...login, email: undefined, accountId: undefined }), JSON.stringify({ ...login, refreshToken: "__remote__" }), JSON.stringify({ ...login, refreshToken: "" }), JSON.stringify({ ...login, expiresAt: "x" }), JSON.stringify({ ...login, expiresAt: 1e300 }), JSON.stringify({ ...login, expiresAt: -1 }), "test-key", "[]", "null", JSON.stringify({ ...login, email: "ÉCOLE@Example.com" })]) {
	emit("api-key", v, () => credentials.parseAgyApiKey(v));
	emit("credential-key", v, () => credentials.agyCredentialKey(v));
	emit("credential-version", v, () => credentials.agyCredentialVersion(v));
}
