// Records which model upstream starts with when nobody chose one, by the keys in the environment.
// `default_tests.blood` replays it. See README.md in this directory for the command.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const scratch = process.env.ORACLE_SCRATCH;
if (!scratch || !os.homedir().startsWith(scratch)) throw new Error("the home directory must be inside ORACLE_SCRATCH");

const anthropic = { ANTHROPIC_API_KEY: "test-key" };
const openai = { OPENAI_API_KEY: "test-key" };
const aws = { AWS_ACCESS_KEY_ID: "test-id", AWS_SECRET_ACCESS_KEY: "test-secret" };
const own = `${JSON.stringify({ providers: { own: { baseUrl: "https://models.example/v1", apiKey: "test-key", api: "openai-completions", models: [{ id: "first" }, { id: "second" }] } } }, null, 2)}\n`;
const keyless = `${JSON.stringify({ providers: { own: { baseUrl: "https://models.example/v1", auth: "none", api: "openai-completions", models: [{ id: "first" }] } } }, null, 2)}\n`;
const situations: { name: string; env: Record<string, string>; file?: string; settings?: Record<string, unknown> }[] = [
	{ name: "only an Anthropic key", env: anthropic },
	{ name: "only an OpenAI key", env: openai },
	{ name: "only AWS variables", env: aws },
	{ name: "only a Bedrock token", env: { AWS_BEARER_TOKEN_BEDROCK: "test-token" } },
	{ name: "a Bedrock proxy that signs", env: { AWS_BEDROCK_SKIP_AUTH: "1" } },
	{ name: "Anthropic and OpenAI", env: { ...anthropic, ...openai } },
	{ name: "Anthropic and AWS variables", env: { ...anthropic, ...aws } },
	{ name: "Anthropic and a Bedrock token", env: { ...anthropic, AWS_BEARER_TOKEN_BEDROCK: "test-token" } },
	{ name: "OpenAI and AWS variables", env: { ...openai, ...aws } },
	{ name: "OpenRouter and Gemini", env: { OPENROUTER_API_KEY: "test-key", GEMINI_API_KEY: "test-key" } },
	{ name: "five keys", env: { ...anthropic, ...openai, ...aws, OPENROUTER_API_KEY: "test-key", GROQ_API_KEY: "test-key" } },
	{ name: "one custom provider", env: {}, file: own },
	{ name: "one custom provider without a key", env: {}, file: keyless },
	{ name: "a custom provider and an Anthropic key", env: anthropic, file: own },
	{ name: "Anthropic turned off", env: anthropic, settings: { disabledProviders: ["anthropic"] } },
	{ name: "nothing", env: {} },
];
// A machine at Amazon has credentials for Bedrock that nobody chose.
const machines: Record<string, Record<string, string>> = { elsewhere: { AWS_EC2_METADATA_DISABLED: "true" }, "at Amazon": { AWS_EC2_METADATA_SERVICE_ENDPOINT: "http://metadata.example" } };

if (process.argv[2] !== "--one") {
	const lines: string[] = [];
	for (const [machine, extra] of Object.entries(machines))
		for (const [index, s] of situations.entries()) {
			// Each in a process of its own: upstream remembers what it found out about the machine.
			const { AWS_EC2_METADATA_DISABLED: _, ...inherited } = process.env; // of scripts/offline; the machine decides
			const run = Bun.spawnSync([process.execPath, "--no-install", import.meta.path, "--one", String(index)], { env: { ...inherited, ...extra, ...s.env }, stderr: "inherit" });
			if (run.exitCode !== 0) throw new Error(`${s.name} failed`);
			const file = s.file === undefined ? {} : { file: s.file };
			lines.push(JSON.stringify({ name: `${s.name}, ${machine}`, env: { ...extra, ...s.env }, ...file, settings: s.settings ?? {}, ...JSON.parse(run.stdout.toString().trim().split("\n").at(-1)!) }));
		}
	await Bun.write(process.argv[2], `${lines.join("\n")}\n`);
	process.exit(0);
}

const s = situations[Number(process.argv[3])];
const src = "@oh-my-pi/pi-coding-agent";
const { setTransports } = await import("@oh-my-pi/pi-utils/logger");
setTransports({ console: false, file: false });
const { Settings } = await import(`${src}/config/settings`);
await import(`${src}/config/all-settings`);
const { ModelRegistry } = await import(`${src}/config/model-registry`);
const { AuthStorage } = await import(`${src}/session/auth-storage`);
const { pickDefaultAvailableModel } = await import(`${src}/config/model-resolver`);
const dir = fs.mkdtempSync(path.join(scratch, "default-"));
const file = path.join(dir, "models.yml");
if (s.file !== undefined) fs.writeFileSync(file, s.file);
const auth = await AuthStorage.create(":memory:", { copilotBillingProbe: false });
const registry = new ModelRegistry(auth, file, { settings: Settings.isolated(s.settings ?? {}), fetch: () => Promise.reject(new Error("no network")) });
const models = registry.getAvailable();
const providers = [...new Set(models.map((m: any) => m.provider as string))];
const pick = pickDefaultAvailableModel(models, (p: string) => registry.hasConcreteAuth(p));
console.log(JSON.stringify({ available: providers, concrete: providers.filter(p => registry.hasConcreteAuth(p)), pick: pick ? `${pick.provider}/${pick.id}` : null }));
fs.rmSync(dir, { recursive: true });
process.exit(0);
