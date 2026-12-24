/**
 * The client ids and secrets of the services, read from upstream's sources. Fixtures have a placeholder such as
 * `{google_ai_ultra.client_secret}` in their place, and the tests put omb's own constants in before they compare.
 *
 *     cd <oh-my-pi checkout>/packages/ai; <omb>/scripts/offline HOME=<scratch>/home ORACLE_SCRATCH=<scratch> bun <omb>/packages/ai_auth/oracle/clients.ts > <omb>/packages/ai_auth/fixtures/clients.txt
 *
 * writes the SHA-256 of each, for `clients_tests.blood`.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

if (!process.env.ORACLE_SCRATCH || !homedir().startsWith(process.env.ORACLE_SCRATCH)) throw new Error("run this with a home directory inside ORACLE_SCRATCH");

/** The value of `const NAME = ..;` in a source file. */
function constant(file: string, name: string): string {
	const found = new RegExp(`^(?:export )?const ${name} = (.*);$`, "m").exec(readFileSync(`${process.cwd()}/src/${file}`, "utf8"));
	if (!found) throw new Error(`${file} has no ${name}`);
	return String(new Function(`return ${found[1]}`)());
}

/** The client id in the rules of a provider. */
function rule(provider: string): string {
	const found = /client-id "([^"]+)"/.exec(readFileSync(`${process.cwd()}/../catalog/src/compat/rules/auth/${provider}.kdl`, "utf8"));
	if (!found) throw new Error(`${provider} has no client id`);
	return found[1]!;
}

const clients: [string, string][] = [
	["antigravity.client_id", constant("providers/antigravity-cli/credentials.ts", "AGY_OAUTH_CLIENT_ID")],
	["antigravity.client_secret", constant("providers/antigravity-cli/credentials.ts", "CLIENT_SECRET")],
	["cursor.client_id", constant("registry/oauth/cursor.ts", "CURSOR_CLIENT_ID")],
	["github_copilot.cli_client_id", constant("registry/oauth/github-copilot.ts", "COPILOT_CLI_CLIENT_ID")],
	["github_copilot.opencode_client_id", constant("registry/oauth/github-copilot.ts", "OPENCODE_CLIENT_ID")],
	["gitlab_duo.client_id", rule("gitlab-duo")],
	["gitlab_duo_agent.client_id", rule("gitlab-duo-agent")],
	["google_ai_ultra.client_id", constant("registry/oauth/google-ai-ultra.ts", "CLIENT_ID")],
	["google_ai_ultra.client_secret", constant("registry/oauth/google-ai-ultra.ts", "CLIENT_SECRET")],
	["kimi_code.client_id", rule("kimi-code")],
	["muse_code.client_id", rule("muse-code")],
	["openai_codex.client_id", constant("registry/oauth/openai-codex.ts", "CLIENT_ID")],
	["snowflake.client_id", constant("registry/oauth/snowflake.ts", "SNOWFLAKE_OAUTH_CLIENT_ID")],
	["xai_oauth.client_id", rule("xai-oauth")],
	["zai_coding_plan.client_id", rule("zai-coding-plan")],
];

/** `text` with the placeholders. */
export function hideClients(text: string): string {
	let out = text;
	for (const [name, value] of clients) out = out.replaceAll(value, `{${name}}`);
	return out;
}

if (import.meta.main) for (const [name, value] of clients) console.log(`${name}\t${createHash("sha256").update(value).digest("hex")}`);
