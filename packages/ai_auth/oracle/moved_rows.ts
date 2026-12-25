/**
 * Shows what upstream's `AuthStorage` does when a row goes while it waits: it remembers the place of a row in the list,
 * so it may take the neighbour. The cases are those of `moved_rows_tests.blood`. Made-up logins, a new database, no network.
 *
 *     S=<scratch>; bun --no-install <omb>/packages/ai_google/oracle/upstream.ts <oh-my-pi checkout> $S; cd $S/upstream/packages/ai
 *     <omb>/scripts/offline TZ=UTC HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s XDG_CACHE_HOME=$S/home/h ORACLE_SCRATCH=$S \
 *         bun --no-install <omb>/packages/ai_auth/oracle/moved_rows.ts
 *
 * Prints one line per case: what was asked for and what came.
 */
import { mkdtempSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);
const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !homedir().startsWith(`${scratch}/`)) {
	console.error("moved_rows: HOME must be inside ORACLE_SCRATCH");
	process.exit(2);
}

const load = (file: string) => import(join(process.cwd(), "src", file));
const { AuthStorage, SqliteAuthCredentialStore } = await load("auth-storage.ts");
const { registerOAuthProvider } = await load("registry/oauth/index.ts");

interface Row { id: number; credential: { access?: string; key?: string } }
interface Resolution { ok: boolean; credentialId: number; accessToken?: string }

const PROVIDER = "unit-moved-rows";
const login = (name: string, expires = Date.now() + 3_600_000) => ({
	type: "oauth", access: `access-${name}`, refresh: `refresh-${name}`, expires, accountId: `acc-${name}`, email: `${name}@example.com`,
});

/** Stops whoever calls `stop`, until `open`. */
function gate() {
	const reached = Promise.withResolvers<void>();
	const opened = Promise.withResolvers<void>();
	return { reached: reached.promise, open: opened.resolve, stop: () => { reached.resolve(); return opened.promise; } };
}

let refresh: () => Promise<never>;
registerOAuthProvider({
	id: PROVIDER, name: "Unit", sourceId: "moved-rows",
	login: async () => { throw new Error("no login here"); },
	refreshToken: () => refresh(),
	getApiKey: (c: { access: string }) => c.access,
});

async function storageWith(accounts: unknown[], options = {}) {
	const store = await SqliteAuthCredentialStore.open(join(mkdtempSync(join(scratch!, "moved-")), "agent.db"));
	const auth = new AuthStorage(store, options);
	await auth.credentials.set(PROVIDER, accounts);
	const rows = (): Row[] => store.listAuthCredentials(PROVIDER);
	return { auth, rows, ids: rows().map(r => r.id) };
}

/** A session may use a and b. The refresh of a fails for the moment, and the first row goes meanwhile. */
{
	const at = gate();
	refresh = async () => { await at.stop(); throw new Error("fetch failed"); };
	const { auth, ids } = await storageWith([login("first"), login("a", 1), login("b"), login("other"), login("another")]);
	auth.sessions.restrict(PROVIDER, "session", ["account:acc-a", "account:acc-b"]);
	const pending = auth.oauth.access(PROVIDER, "session").catch(String);
	await at.reached;
	await auth.credentials.removeById(PROVIDER, ids[0]);
	at.open();
	const got = await pending;
	console.log(`restricted session: may use acc-a and acc-b, got ${got?.accountId ?? got} ${got?.accessToken ?? ""}`);
	auth.close();
}

/** The provider says that the token of b is dead. The first row goes while its key is looked up. */
{
	const at = gate();
	const { auth, ids, rows } = await storageWith([{ type: "api_key", key: "key-1" }, login("b"), login("c")], {
		configValueResolver: async (text: string) => { await at.stop(); return text; },
	});
	const pending = auth.limits.rotate(PROVIDER, "session", { error: new Error("Encountered invalidated oauth token for user, failing request"), apiKey: "access-b" });
	await at.reached;
	await auth.credentials.removeById(PROVIDER, ids[0]);
	at.open();
	await pending;
	console.log(`dead token: access-b was refused, left are ${rows().map(r => r.credential.access ?? r.credential.key).join(", ")}`);
	auth.close();
}

/** Every login by itself, while the grant of the first one turns out to be dead. */
{
	refresh = async () => { throw new Error('HTTP 400 invalid_grant {"error":"invalid_grant"}'); };
	const { auth } = await storageWith([login("1", 1), login("2"), login("3"), login("4")]);
	const all: Resolution[] = await auth.oauth.accessAll(PROVIDER);
	console.log(`every login: ${all.map(x => `#${x.credentialId} ${x.ok ? x.accessToken : "none"}`).join(", ")}`);
	auth.close();
}
