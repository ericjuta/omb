/**
 * Databases that upstream's credential store writes, for `sqlite_compat_tests.blood`, and the check of what omb wrote.
 *
 *   scripts/offline HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s \
 *     XDG_CACHE_HOME=$S/home/h ORACLE_SCRATCH=$S OMP=<upstream> bun auth_db.ts make <directory>
 *   .. bun auth_db.ts verify <directory> <auth_db.json>
 *
 * `auth_db.sh` sets this up. `OMP` is what `packages/ai_google/oracle/upstream.ts` makes of a checkout.
 *
 * `make` writes `auth_db.json`: a store of every schema version as SQL with what upstream makes of it when it opens it,
 * and random operations with what each changed. `verify` opens the databases that the Blood tests leave in a directory
 * (`OMB_AUTH_DB_OUT`) with upstream's store and compares them with that file.
 * All tokens are made up. The real `~/.omp` and the real keyring are never touched.
 */
import { Database } from "bun:sqlite";
import * as fs from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
const omp = process.env.OMP;
if (!scratch || !omp || !homedir().startsWith(`${scratch}/`)) {
	console.error("auth_db: start with OMP and ORACLE_SCRATCH, and HOME and the XDG directories inside it");
	process.exit(1);
}
process.env.NODE_ENV = "test";
const { SqliteAuthCredentialStore } = await import(`${omp}/packages/ai/src/auth/sqlite-credential-store.ts`);
const { CredentialCipher } = await import(`${omp}/packages/ai/src/auth/credential-cipher.ts`);
const { setTransports } = await import(`${omp}/packages/utils/src/logger.ts`);
setTransports({ console: false, file: false });

const KEY = new Uint8Array(32).fill(7);
const NOW = "CAST(strftime('%s','now') AS INTEGER)";
const [mode, dir] = process.argv.slice(2) as [string, string];
const out = path.join(dir, "auth_db.json");

type Cell = string | number | null;
interface State {
	schema: string[][];
	rows: Record<string, Cell[][]>;
}

/** Everything in a database: `sqlite_master` and all rows, both in their order. */
function stateOf(db: Database): State {
	const schema = db.query("SELECT type, name, tbl_name, COALESCE(sql, '') FROM sqlite_master ORDER BY name").values() as string[][];
	const rows: Record<string, Cell[][]> = {};
	for (const [type, name] of schema) if (type === "table") rows[name] = db.query(`SELECT * FROM "${name}" ORDER BY ${name === "auth_credential_blocks" ? "1, 2, 3" : "1"}`).values() as Cell[][];
	return { schema, rows };
}

/** A database as SQL that makes it again. */
function dump(db: Database): string[] {
	const parts = db.query("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid").all() as { type: string; name: string; sql: string }[];
	const lines = parts.filter(p => p.type === "table" && p.name !== "sqlite_sequence").map(p => p.sql);
	for (const p of parts.filter(p => p.type === "table")) {
		if (p.name === "sqlite_sequence") lines.push("DELETE FROM sqlite_sequence");
		const columns = (db.query(`PRAGMA table_info("${p.name}")`).all() as { name: string }[]).map(c => c.name);
		const quoted = columns.map(c => `quote("${c}")`).join(" || ', ' || ");
		for (const [values] of db.query(`SELECT ${quoted} FROM "${p.name}" ORDER BY 1`).values()) lines.push(`INSERT INTO "${p.name}" VALUES (${values})`);
	}
	return [...lines, ...parts.filter(p => p.type !== "table").map(p => p.sql)];
}

const claims = (email: string, account: string): string => {
	const part = (x: unknown) => Buffer.from(JSON.stringify(x)).toString("base64url");
	return `${part({ alg: "none" })}.${part({ "https://api.openai.com/auth": { chatgpt_account_id: account }, "https://api.openai.com/profile": { email } })}.sig`;
};

/** Rows as versions before the present one held them. The spacing and the unknown members must survive. */
const OLD_ROWS: [string, string, string][] = [
	["anthropic", "oauth", '{ "access": "test-access-a", "refresh":"test-refresh-a",  "expires": 1790000000000, "email":"Ann@Example.com", "accountId": "acc-1", "future": {"b":1, "a":[1.50]} }'],
	["anthropic", "oauth", '{"refresh":"test-refresh-b","access":"test-access-b","expires":1.79e12,"email":"ann@example.com","orgId":"org-2","orgName":"T\\u00e9am"}'],
	["openai-codex", "oauth", JSON.stringify({ type: "oauth", access: claims("cody@example.com", "ws-1"), refresh: "test-refresh-c", expires: 1790000000000 })],
	["openai-codex", "oauth", JSON.stringify({ email: "no-tokens@example.com", accountId: "ws-2" })],
	["github-copilot", "oauth", '{"refresh":"test-refresh-d","access":"test-access-d","expires":0}'],
	["openai", "api_key", '{"key":"test-key-openai"}'],
	["singularityapi", "api_key", '{"key":"sk-sapi-test","source":"login"}'],
	["singularityapi", "api_key", '{"key": "sk-lane-test"}'],
	["singularityapi", "api_key", "not json"],
	["broken", "oauth", "[1]"],
];

/** The credential table as releases of `version` made it; upstream's own `createLegacyCredentialSchema`. */
function oldTable(db: Database, version: number | null, salt: boolean): void {
	if (version !== null) {
		db.run("CREATE TABLE auth_schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)");
		db.run(`INSERT INTO auth_schema_version (id, version) VALUES (1, ${version})`);
	}
	const at = version !== null && version >= 4 ? NOW : "unixepoch()";
	db.run(`CREATE TABLE auth_credentials (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			provider TEXT NOT NULL,
			credential_type TEXT NOT NULL,
			data TEXT NOT NULL,
			${version === null ? "disabled INTEGER NOT NULL DEFAULT 0" : "disabled_cause TEXT DEFAULT NULL"},
			${version === 2 ? "account_id TEXT,\n email TEXT," : ""}
			${version !== null && version >= 3 ? "identity_key TEXT DEFAULT NULL," : ""}
			${salt ? "salt TEXT DEFAULT NULL," : ""}
			created_at INTEGER NOT NULL DEFAULT (${at}),
			updated_at INTEGER NOT NULL DEFAULT (${at})
		);`);
	db.run("CREATE INDEX idx_auth_provider ON auth_credentials(provider)");
	for (const [i, [provider, type, data]] of OLD_ROWS.entries())
		db.run("INSERT INTO auth_credentials (id, provider, credential_type, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", [i * 3 + 1, provider, type, data, 1700000000 + i, 1700000100 + i]);
	db.run(version === null ? "UPDATE auth_credentials SET disabled = 1 WHERE id IN (4, 16)" : "UPDATE auth_credentials SET disabled_cause = 'oauth refresh failed' WHERE id IN (4, 16)");
	if (version !== null && version >= 3) db.run("UPDATE auth_credentials SET identity_key = 'email:ann@example.com' WHERE id = 1");
}

function oldBlocks(db: Database): void {
	db.run("CREATE TABLE auth_credential_blocks (credential_id INTEGER NOT NULL, provider_key TEXT NOT NULL, block_scope TEXT NOT NULL DEFAULT '', blocked_until_ms INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (credential_id, provider_key, block_scope))");
	const rows: [number, string, string, number, number][] = [
		[7, "openai-codex:oauth", "shared", 1900000060000, 1700000000], [7, "openai-codex:oauth", "chat", 1900000120000, 1699999900], [7, "openai-codex:oauth", "spark", 1900000000000, 1700000100],
		[10, "openai-codex:oauth", "shared", 1900000000000, 1700000000], [1, "anthropic:oauth", "shared", 1900000000000, 1700000000], [19, "singularityapi:api_key", "", 1900000000000, 1700000000],
	];
	for (const row of rows) db.run("INSERT INTO auth_credential_blocks VALUES (?, ?, ?, ?, ?)", row);
}

async function seededNow(db: Database): Promise<void> {
	const store = new SqliteAuthCredentialStore(db, { cipher: new CredentialCipher(KEY), encrypt: true, borrowConnection: true });
	await store.upsertAuthCredential("anthropic", { type: "oauth", refresh: "test-refresh-sealed", access: "test-access-sealed", expires: 1790000000000, email: "sealed@example.com", orgId: "org-9" });
	await store.upsertAuthCredential("openai", { type: "api_key", key: "test-key-sealed \u00e9\u{1f511}", source: "login" });
	db.run("UPDATE auth_credentials SET identity_key = NULL, created_at = 1700000000, updated_at = 1700000000");
	db.run("INSERT INTO auth_credentials (provider, credential_type, data, created_at, updated_at) VALUES ('zai', 'api_key', '{\"key\": \"test-key-plain\"}', 1700000000, 1700000000)");
	store.setCache("k", "v", 1900000000);
	store.markBrokerLocalProvider("devin");
	db.run("UPDATE auth_broker_local_providers SET created_at = 1700000000");
	store.recordUsageSnapshots([{ recordedAt: 1700000000000, provider: "anthropic", accountKey: "a", limitId: "5h", label: "5 Hour", usedFraction: 0.25 }]);
	store.close();
}

const MAKERS: Record<string, (db: Database) => void | Promise<void>> = {
	v0: db => oldTable(db, null, false),
	v1: db => oldTable(db, 1, false),
	v1_unrecorded: db => (oldTable(db, 1, false), void db.run("DROP TABLE auth_schema_version")),
	v2: db => oldTable(db, 2, false),
	v3: db => oldTable(db, 3, false),
	v4: db => oldTable(db, 4, false),
	v5: db => (oldTable(db, 5, false), oldBlocks(db)),
	v6: db => {
		oldTable(db, 6, false);
		oldBlocks(db);
		db.run("CREATE TABLE auth_credential_refresh_leases (credential_id INTEGER PRIMARY KEY, owner TEXT NOT NULL, expires_at_ms INTEGER NOT NULL, updated_at INTEGER NOT NULL)");
		db.run("INSERT INTO auth_credential_refresh_leases VALUES (1, 'other', 1900000000000, 1700000000)");
	},
	v7: db => (oldTable(db, 7, false), oldBlocks(db)),
	v8: db => oldTable(db, 8, false),
	v9_without_salt: db => oldTable(db, 9, false),
	v9: seededNow,
	v10: db => oldTable(db, 10, true),
	empty: () => {},
};

// ── Random operations ─────────────────────────────────────────────────────────

let seed = 0x1234567;
function rnd(n: number): number {
	seed ^= seed << 13;
	seed ^= seed >>> 17;
	seed ^= seed << 5;
	return (seed >>> 0) % n;
}
const pick = <T>(xs: readonly T[]): T => xs[rnd(xs.length)] as T;

const PROVIDERS = ["anthropic", "openai-codex", "github-copilot", "mcp_oauth:x", "alibaba-token-plan", "openai"];
let minted = 0;

/** Members in the order in which omb writes them. */
function randomCredential(provider: string): Record<string, unknown> & { type: "api_key" | "oauth" } {
	minted++;
	if (provider === "openai" || provider === "alibaba-token-plan" || rnd(6) === 0) {
		const key = provider === "alibaba-token-plan" ? pick(["test-ali-1", '{"token":"test-ali-1","region":"cn"}', '{"token":"test-ali-2"}', "test-ali-2"]) : `test-key-${rnd(3)}`;
		return { type: "api_key", key, ...(rnd(2) ? { source: "login" } : {}) };
	}
	const email = pick([undefined, "ann@example.com", " Ann@Example.com", "bob@example.com"]);
	const org = pick([undefined, "org-1", "org-2"]);
	const account = pick([undefined, "acc-1", "org-1", "acc-2"]);
	const access = rnd(5) === 0 ? claims("cody@example.com", pick(["acc-1", "acc-3"])) : `test-access-${minted}`;
	const all = { refresh: `test-refresh-${minted}`, access, expires: 1790000000000 + minted, projectId: pick([undefined, undefined, "p-1"]), email, accountId: account, orgId: org };
	return { type: "oauth", ...Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) };
}

/** The rows that a caller sees, without the times. */
function rowsAfter(db: Database): Cell[][] {
	return db.query("SELECT id, provider, credential_type, data, disabled_cause, identity_key FROM auth_credentials ORDER BY id").values() as Cell[][];
}
const blocksAfter = (db: Database) => db.query("SELECT credential_id, provider_key, block_scope, blocked_until_ms FROM auth_credential_blocks ORDER BY 1, 2, 3").values() as Cell[][];
const dataOf = ({ type: _, ...rest }: { type: string }) => JSON.stringify(rest);

async function randomSteps(count: number): Promise<unknown[]> {
	const db = new Database(":memory:");
	const store = new SqliteAuthCredentialStore(db, { borrowConnection: true });
	const steps: unknown[] = [];
	let rows: Cell[][] = [];
	let blocks = "[]";
	for (let i = 0; i < count; i++) {
		const provider = pick(PROVIDERS);
		const known = store.listAllAuthCredentials() as { id: number; provider: string; credential: { type: "oauth" | "api_key" } }[];
		const row = known.length > 0 ? pick(known) : undefined;
		const id = row?.id ?? 99;
		const op = pick(["upsert", "upsert", "upsert", "upsert", "replace", "disable", "disable", "disable_all", "update", "update_if", "disable_if", "block", "block", "unblock", "unblock_all"]);
		const cred = randomCredential(row && op.startsWith("update") ? row.provider : provider);
		const expected = row && rnd(4) > 0 ? dataOf(row.credential) : '{"key":"stale"}';
		const step: Record<string, unknown> = { op, provider, id };
		const kind = pick(["openai-codex:oauth", "anthropic:oauth"]);
		const scope = pick(["shared", "chat", "spark", ""]);
		let result: unknown = null;
		const ids = (rows: { id: number }[]) => rows.map(r => r.id);
		if (op === "upsert") {
			step.credentials = [cred];
			result = ids(await store.upsertAuthCredential(provider, cred));
		} else if (op === "replace") {
			const list = Array.from({ length: rnd(4) }, () => randomCredential(provider));
			step.credentials = list;
			result = ids(await store.replaceAuthCredentials(provider, list));
		} else if (op === "disable") {
			step.cause = pick([" by test ", "", "x"]);
			result = await store.deleteAuthCredential(id, step.cause);
		} else if (op === "disable_all") {
			step.cause = "all";
			await store.deleteAuthCredentials(provider, "all");
		} else if (op === "update") {
			step.credentials = [cred];
			store.updateAuthCredential(id, cred);
		} else if (op === "update_if") {
			Object.assign(step, { credentials: [cred], expected });
			result = store.tryUpdateAuthCredentialIfMatches(id, expected, cred);
		} else if (op === "disable_if") {
			Object.assign(step, { cause: "if", expected });
			result = store.tryDisableAuthCredentialIfMatches(id, expected, "if");
		} else if (op === "block") {
			Object.assign(step, { kind, scope, until: 1900000000000 + rnd(5) * 1000 });
			store.upsertCredentialBlock({ credentialId: id, providerKey: kind, blockScope: scope, blockedUntilMs: step.until });
			result = [store.getCredentialBlock(id, kind, scope) ?? null, [...store.getCredentialBlockScopes(id, kind)]];
		} else if (op === "unblock") {
			Object.assign(step, { kind, scope });
			store.deleteCredentialBlock(id, kind, scope);
		} else store.deleteCredentialBlocks(id);
		// Only what changed: rows that are new or different, and the ids that are left.
		const now = rowsAfter(db);
		const same = new Set(rows.map(r => JSON.stringify(r)));
		const left = blocksAfter(db);
		steps.push({ ...step, result, ids: now.map(r => r[0]), changed: now.filter(r => !same.has(JSON.stringify(r))), ...(JSON.stringify(left) === blocks ? {} : { blocks: left }) });
		rows = now;
		blocks = JSON.stringify(left);
	}
	store.close();
	return steps;
}

// ── Modes ─────────────────────────────────────────────────────────────────────

async function make(): Promise<void> {
	const stores: unknown[] = [];
	for (const [name, maker] of Object.entries(MAKERS)) {
		const db = new Database(":memory:");
		await maker(db);
		const sql = dump(db);
		new SqliteAuthCredentialStore(db, { cipher: new CredentialCipher(KEY), borrowConnection: true }).close();
		stores.push({ name, sql, after: stateOf(db) });
		db.close();
	}
	const text = `{"stores":[\n${stores.map(s => JSON.stringify(s)).join(",\n")}\n],"steps":[\n${(await randomSteps(150)).map(s => JSON.stringify(s)).join(",\n")}\n]}\n`;
	fs.writeFileSync(out, text);
}

/** What a run of the Blood tests left: `<name>.db` for each store above, and `sealed.db`. */
async function verify(): Promise<void> {
	const recorded = JSON.parse(fs.readFileSync(process.argv[4] as string, "utf8")) as { stores: { name: string; after: State }[] };
	let bad = 0;
	const check = (what: string, got: unknown, want: unknown) => {
		if (Bun.deepEquals(got, want, true)) return;
		bad++;
		console.error(`${what} differs\n got ${JSON.stringify(got)}\nwant ${JSON.stringify(want)}`);
	};
	for (const { name, after } of recorded.stores) {
		const file = path.join(dir, `${name}.db`);
		const db = new Database(file);
		check(`${name}: what omb left`, stateOf(db), after);
		const store = new SqliteAuthCredentialStore(db, { cipher: new CredentialCipher(KEY), borrowConnection: true });
		check(`${name}: after upstream opened it`, stateOf(db), after);
		const listed = store.listAllAuthCredentials().length;
		store.close();
		console.log(`${name}: ${after.schema.length} objects, ${listed} credentials`);
		db.close();
	}
	// Sealed by omb, opened by upstream.
	const db = new Database(path.join(dir, "sealed.db"));
	const store = new SqliteAuthCredentialStore(db, { cipher: new CredentialCipher(KEY) });
	const raw = db.query("SELECT data, salt FROM auth_credentials").all() as { data: string; salt: string | null }[];
	check("sealed: salts", raw.map(r => r.salt !== null && !r.data.includes("test-")), [true, true]);
	check("sealed: credentials", store.listAuthCredentials().map((r: { credential: unknown }) => r.credential), [
		{ type: "oauth", refresh: "test-refresh-omb", access: "test-access-omb", expires: 1790000000000, email: "omb@example.com" },
		{ type: "api_key", key: "test-key-omb \u00e9\u{1f511}", source: "login" },
	]);
	store.close();
	console.log(bad === 0 ? "verify: all equal" : `verify: ${bad} differences`);
	process.exit(bad === 0 ? 0 : 1);
}

if (mode === "make") await make();
else await verify();
process.exit(0);
