// Records what upstream reads about logins from the main settings file. `auth_settings_tests.blood`
// replays it. See README.md in this directory for the command.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("the home directory must be inside ORACLE_SCRATCH");
const { loadAuthAccountPolicyConfig, readPersistedAuthSettings, resolveAuthBrokerConfig } = await import("@oh-my-pi/pi-ai/auth-broker/discover");

const [out, rounds = "600", seedText = "1"] = process.argv.slice(2);
let state = Number(seedText) >>> 0;
function below(n: number): number {
	state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
	return Math.floor((state / 4294967296) * n);
}
const pick = <T>(all: readonly T[]): T => all[below(all.length)] as T;

const odd = [null, true, "", "x", " x", 0, -1, 100, 101, 17.5, [], {}, "high"] as const;
function policy(): unknown {
	if (below(15) === 0) return pick(odd);
	const p: Record<string, unknown> = { provider: "openai-codex", account: { email: "a@example.com" } };
	const change = below(9);
	if (change === 0) p.provider = pick(odd);
	if (change === 1) p.account = pick(odd);
	if (change === 2) (p.account as Record<string, unknown>)[pick(["email", "accountId", "projectId", "orgId", "tenantId", "b"])] = pick(odd);
	if (change === 3) p.account = { [pick(["accountId", "projectId", "orgId"])]: "one" };
	if (change === 4) p[pick(["reservePercent", "x"])] = 1;
	if (change === 5) p[pick(["priority", "reservePct", "reclaimAbovePct"])] = pick(odd);
	if (change > 5) for (const name of ["priority", "reservePct", "reclaimAbovePct"]) if (below(2)) p[name] = below(101);
	return p;
}
function settings(): unknown {
	const auth: Record<string, unknown> = {};
	const root: Record<string, unknown> = {};
	const put = (nested: Record<string, unknown>, name: string, key: string, value: unknown) => {
		const how = below(4);
		if (how !== 1) nested[key] = value;
		if (how === 1 || how === 2) root[name] = how === 2 ? pick(odd) : value;
	};
	if (below(5)) put(auth, "auth.accountPolicies", "accountPolicies", below(12) ? Array.from({ length: below(4) }, policy) : pick(odd));
	if (below(2)) put(auth, "auth.encrypt", "encrypt", below(3) ? below(2) === 0 : pick(odd));
	if (below(3) === 0) {
		const broker: Record<string, unknown> = {};
		put(broker, "auth.broker.url", "url", below(4) ? "http://broker.example" : pick(odd));
		put(broker, "auth.broker.token", "token", "test-token");
		if (below(8)) auth.broker = broker;
	}
	if (below(12)) root.auth = auth;
	else if (below(2)) root.auth = pick(odd);
	if (below(2)) put(((root.retry = {}) as Record<string, unknown>), "retry.usageReservePct", "usageReservePct", below(3) ? below(101) : pick(odd));
	return root;
}

const agentDir = path.join(scratch, "auth-agent");
// omb has no broker, so only its address is compared: a token that is missing is no case of its own.
fs.mkdirSync(path.join(os.homedir(), ".omp"), { recursive: true });
fs.writeFileSync(path.join(os.homedir(), ".omp", "auth-broker.token"), "test-token");
const fixed = ["", "# nothing configured yet\n", "auth: [", "[]\n", "text\n", "retry:\n  usageReservePct: .inf\n", "auth: {}\n"];
const lines = new Set<string>();
for (let round = 0; round < Number(rounds); round++) {
	const text = fixed[round] ?? JSON.stringify(settings());
	fs.rmSync(agentDir, { recursive: true, force: true });
	fs.mkdirSync(agentDir, { recursive: true });
	fs.writeFileSync(path.join(agentDir, round % 2 ? "config.yml" : "config.yaml"), text);
	const seen = async (run: () => Promise<unknown>): Promise<unknown> => {
		try {
			return { value: (await run()) ?? null };
		} catch (error) {
			return { error: String((error as Error).message).replaceAll(agentDir, "DIR") };
		}
	};
	const policies = await seen(() => loadAuthAccountPolicyConfig({ agentDir }));
	const broker = await seen(async () => (await resolveAuthBrokerConfig({ agentDir, configValueResolver: async value => (value === "x" ? undefined : value) }))?.url);
	let encrypt: unknown = null;
	try {
		encrypt = readPersistedAuthSettings((Bun.YAML.parse(text) ?? {}) as Record<string, unknown>).encrypt ?? null;
	} catch {}
	lines.add(JSON.stringify({ file: round % 2 ? "config.yml" : "config.yaml", text, policies, broker, encrypt }));
}
fs.rmSync(agentDir, { recursive: true, force: true });
fs.writeFileSync(out as string, `${[...lines].join("\n")}\n`);
console.log(`${lines.size} different cases`);
