/**
 * Writes `fixtures/env_keys.txt`: each provider that upstream reads a key from the environment for, and the variable.
 *
 *     cd <copy of oh-my-pi>/packages/ai && <omb>/scripts/offline HOME=<scratch>/home ORACLE_SCRATCH=<scratch> bun --no-install <omb>/packages/ai_auth/oracle/env_keys.ts > <omb>/packages/ai_auth/fixtures/env_keys.txt
 */
import { homedir } from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

if (!process.env.ORACLE_SCRATCH || !homedir().startsWith(`${process.env.ORACLE_SCRATCH}/`)) {
	console.error("env_keys: start with ORACLE_SCRATCH, and HOME inside it");
	process.exit(1);
}
const { getEnvApiKeyName, listProvidersWithEnvKey } = await import(`${process.cwd()}/src/env-api-key.ts`);
for (const provider of listProvidersWithEnvKey()) console.log(`${provider}\t${getEnvApiKeyName(provider) ?? ""}`);
