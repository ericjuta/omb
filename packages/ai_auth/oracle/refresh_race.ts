/**
 * The other side of `refresh_process_tests.blood`.
 *
 *   bun refresh_race.ts server <dir>
 *     A token endpoint on this machine that takes each refresh token once. It writes its port to `<dir>/port` and one
 *     line for each request to `<dir>/requests`. While `<dir>/hold` exists it answers late: the token is spent, and the
 *     new one is on its way. It ends when `<dir>/stop` exists.
 *
 *   scripts/offline HOME=$S/home XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s \
 *     XDG_CACHE_HOME=$S/home/h ORACLE_SCRATCH=$S OMP=<upstream> bun refresh_race.ts omp <dir> <name>
 *     Upstream's AuthStorage over `<dir>/agent.db`. When `<dir>/go` exists, three callers refresh the login of the
 *     provider `unit` at once. The token each got goes to `<dir>/<name>`. `OMP` is what
 *     `packages/ai_google/oracle/upstream.ts` makes of a checkout.
 *
 * All tokens are made up.
 */
import * as fs from "node:fs";
import { homedir } from "node:os";
import * as path from "node:path";

const [mode, dir, name] = process.argv.slice(2) as [string, string, string];
const at = (file: string) => path.join(dir, file);
/** Writes a file so that a reader sees all of it or nothing. */
function put(file: string, text: string): void {
	fs.writeFileSync(at(`${file}.part`), text);
	fs.renameSync(at(`${file}.part`), at(file));
}
async function until(done: () => boolean, limitMs = 60_000): Promise<void> {
	const end = Date.now() + limitMs;
	while (!done()) {
		if (Date.now() > end) process.exit(3);
		await Bun.sleep(5);
	}
}

if (mode === "server") {
	let live = "refresh-0";
	let made = 0;
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const { refresh } = (await request.json()) as { refresh: string };
			const taken = refresh === live;
			if (taken) live = `refresh-${++made}`;
			const answer = { access: `access-${made}`, refresh: live, expires: Date.now() + 3_600_000 };
			fs.appendFileSync(at("requests"), `${refresh} ${taken ? "taken" : "refused"}\n`);
			if (!taken) return Response.json({ error: "invalid_grant" }, { status: 400 });
			// Long enough for all others to find the lease taken.
			await Bun.sleep(300);
			await until(() => !fs.existsSync(at("hold")));
			return Response.json(answer);
		},
	});
	put("port", String(server.port));
	await until(() => fs.existsSync(at("stop")), 120_000);
	process.exit(0);
}

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);
const scratch = process.env.ORACLE_SCRATCH;
const omp = process.env.OMP;
if (mode !== "omp" || !scratch || !omp || !homedir().startsWith(`${scratch}/`)) {
	console.error("refresh_race: start with OMP and ORACLE_SCRATCH, and HOME and the XDG directories inside it");
	process.exit(1);
}
process.env.NODE_ENV = "test";
const { SqliteAuthCredentialStore } = await import(`${omp}/packages/ai/src/auth/sqlite-credential-store.ts`);
const { AuthStorage } = await import(`${omp}/packages/ai/src/auth-storage.ts`);
const { registerOAuthProvider } = await import(`${omp}/packages/ai/src/registry/oauth/index.ts`);
const { setTransports } = await import(`${omp}/packages/utils/src/logger.ts`);
setTransports({ console: false, file: false });

const port = fs.readFileSync(at("port"), "utf8");
registerOAuthProvider({
	id: "unit",
	name: "Unit",
	sourceId: "refresh-race",
	login: async () => "",
	async refreshToken(credentials: { refresh: string }) {
		const response = await fetch(`http://127.0.0.1:${port}/token`, { method: "POST", body: JSON.stringify({ refresh: credentials.refresh }) });
		if (!response.ok) throw new Error(`HTTP ${response.status} ${await response.text()}`);
		return { ...credentials, ...((await response.json()) as object) };
	},
	getApiKey: (credentials: { access: string }) => credentials.access,
});
const auth = new AuthStorage(await SqliteAuthCredentialStore.open(at("agent.db")));
await auth.credentials.reload();
const id = auth.credentials.list("unit")[0].id;
put(`${name}.ready`, "");
await until(() => fs.existsSync(at("go")));
const got = await Promise.all([0, 1, 2].map(async i => {
	try {
		return i === 0 ? await auth.keys.get("unit", "session") : (await auth.oauth.refresh(id)).credential.access;
	} catch (error) {
		return String(error);
	}
}));
auth.close();
put(name, got.join(" "));
process.exit(0);
