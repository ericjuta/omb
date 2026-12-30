/**
 * Records what upstream's `models`, `config`, `agents` and `skill list` print, for models, settings files and skills made up here. `ROOT` stands for the
 * scratch directory. See ../PARITY.md for how to run it.
 */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import chalk from "@oh-my-pi/pi-utils/chalk";
import { setProjectDir } from "@oh-my-pi/pi-utils";
import { buildModel } from "@oh-my-pi/pi-catalog/build";
import { runAgentsCommand } from "@oh-my-pi/pi-coding-agent/cli/agents-cli";
import { runConfigCommand } from "@oh-my-pi/pi-coding-agent/cli/config-cli";
import { renderProviderModels } from "@oh-my-pi/pi-coding-agent/cli/models-cli";
import { runSkillsCommand } from "@oh-my-pi/pi-coding-agent/cli/skill-list";
import { initTheme } from "@oh-my-pi/pi-coding-agent/ui/theme/service";

chalk.level = 0;
initTheme();
const home = process.env.HOME!;
const root = path.dirname(home);
const agentDir = `${home}/.omp/agent`;

class Exit extends Error {}
let out = "";
let err = "";
const write = (into: "out" | "err") => (text: string | Uint8Array, done?: unknown) => {
	const plain = String(text).replaceAll(root, "ROOT");
	if (into === "out") out += plain;
	else err += plain;
	if (typeof done === "function") done();
	return true;
};
const [stdout, stderr, log, error, exit] = [process.stdout.write, process.stderr.write, console.log, console.error, process.exit];
async function record(run: () => unknown): Promise<{ code: number; out: string; err: string }> {
	[out, err] = ["", ""];
	let code = 0;
	process.stdout.write = write("out") as typeof process.stdout.write;
	process.stderr.write = write("err") as typeof process.stderr.write;
	console.log = (...words: unknown[]) => void write("out")(`${words.join(" ")}\n`);
	console.error = (...words: unknown[]) => void write("err")(`${words.join(" ")}\n`);
	process.exit = ((status: number) => {
		code = status;
		throw new Exit();
	}) as typeof process.exit;
	try {
		await run();
	} catch (e) {
		if (!(e instanceof Exit)) throw e;
	} finally {
		process.stdout.write = stdout;
		process.stderr.write = stderr;
		console.log = log;
		console.error = error;
		process.exit = exit;
	}
	return { code, out, err };
}

// Models
const free = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const spec = (provider: string, id: string, more: object = {}) => ({ id, name: `${id} by ${provider}`, api: "openai-completions", provider, baseUrl: "http://127.0.0.1:9/v1", reasoning: false, input: ["text"], cost: free, contextWindow: 128000, maxTokens: 8192, ...more });
const specs = [
	spec("zeta", "beta-1", { cost: { input: 1.25, output: 10, cacheRead: 0.125, cacheWrite: 0, longContext: { inputThreshold: 200000, input: 2.5, output: 15, cacheRead: 0.25, cacheWrite: 0 } }, input: ["text", "image"] }),
	spec("zeta", "Alpha-2", { contextWindow: null, maxTokens: null, pricingStatus: "free" }),
	spec("alpha", "reasoner", { reasoning: true, thinking: { mode: "effort", efforts: ["low", "medium", "high"] }, contextWindow: 1000000, maxTokens: 64000, compat: { supportsStore: false, extraBody: { api_token: "made-up-body-0001", depth: 2 } } }),
	spec("alpha", "alpha", { input: ["text", "image", "audio"], contextWindow: 1500, compat: { supportsUsageInStreaming: false } }),
	spec("openai", "名前-model", { name: "Wide 名前" }),
];
const models = specs.map(s => buildModel(structuredClone(s) as never));
const listing = [];
for (const [action, pattern, json] of [["ls", undefined, false], ["ls", undefined, true], ["ls", "alpha", false], ["ls", "ALPHA", true], ["find", "alpha", false], ["find", "OPENAI/", false], ["ls", "nothing-like-it", false], ["ls", "nothing-like-it", true]] as const)
	listing.push({ action, pattern: pattern ?? null, json, ...(await record(() => renderProviderModels({ getAvailable: () => models as never, getError: () => undefined }, action, pattern, json))) });
const none = await record(() => renderProviderModels({ getAvailable: () => [], getError: () => undefined }, "ls", undefined, false));

// Agents
const unpacked = `${root}/unpacked`;
const agents = [await record(() => runAgentsCommand({ action: "unpack", flags: { dir: unpacked } })), await record(() => runAgentsCommand({ action: "unpack", flags: { dir: unpacked, json: true } }))];
const files = Object.fromEntries(fs.readdirSync(unpacked).sort().map(f => [f, fs.readFileSync(`${unpacked}/${f}`, "utf8")]));

// Settings
fs.mkdirSync(agentDir, { recursive: true });
fs.mkdirSync(`${root}/project/.omp`, { recursive: true });
const own = 'theme:\n  dark: titanium\ntools:\n  approvalMode: write\nhindsight:\n  apiToken: made-up-made-up-2\nenabledModels:\n  - openai/*\n  - path: ROOT/project\n    models:\n      - zeta/*\n'.replaceAll("ROOT", root);
fs.writeFileSync(`${agentDir}/config.yml`, own);
fs.writeFileSync(`${root}/project/.omp/config.yml`, "tui:\n  tight: true\n");
setProjectDir(`${root}/project`);
const config = [];
type Words = [string, string?, string?, object?];
for (const [action, key, value, flags] of [
	["list", undefined, undefined, {}],
	["list", undefined, undefined, { scope: "global" }],
	["list", undefined, undefined, { scope: "global", json: true }],
	["list", undefined, undefined, { scope: "project", json: true }],
	["get", "theme.dark", undefined, { json: true }],
	["get", "enabledModels", undefined, {}],
	["get", "shellPath", undefined, {}],
	["get", "shellPath", undefined, { json: true }],
	["get", undefined, undefined, {}],
	["get", "no.such", undefined, {}],
	["set", "theme.dark", "alabaster", {}],
	["set", "theme.dark", "titanium", { json: true }],
	["set", "tui.tight", "off", {}],
	["set", "tui.tight", "no", { json: true }],
	["set", "tui.tight", "perhaps", {}],
	["set", "tools.approvalMode", "sometimes", {}],
	["set", "cycleOrder", "[\"smol\", \"slow\"]", {}],
	["set", "cycleOrder", "[smol]", {}],
	["set", "theme.dark", undefined, {}],
	["reset", "theme.dark", undefined, {}],
	["reset", "hindsight.apiToken", undefined, { json: true }],
	["reset", "shellPath", undefined, { json: true }],
	["get", "theme.dark", undefined, { scope: "global" }],
	["path", undefined, undefined, {}],
] as Words[])
	config.push({ action, key: key ?? null, value: value ?? null, flags, ...(await record(() => runConfigCommand({ action: action as never, key, value, flags: flags as never }))) });
const saved = fs.readFileSync(`${agentDir}/config.yml`, "utf8").replaceAll(root, "ROOT");

// Skills
const skill = (dir: string, name: string, about: string) => {
	fs.mkdirSync(`${dir}/${name}`, { recursive: true });
	fs.writeFileSync(`${dir}/${name}/SKILL.md`, `---\nname: ${name}\n${about}---\n\nDo it.\n`);
};
skill(`${root}/project/.omp/skills`, "of-project", "description: Of the project\n");
skill(`${agentDir}/skills`, "of-user", "description: Of the user\nhide: true\n");
const skills = JSON.parse(JSON.stringify(await runSkillsCommand({ cwd: `${root}/project`, skillsSettings: {} })).replaceAll(root, "ROOT"));

fs.writeFileSync(process.env.OUT!, `${JSON.stringify({ specs, listing, none, agents, files, own: own.replaceAll(root, "ROOT"), config, saved, skills }, null, 1)}\n`);
console.log(`${listing.length} lists of models, ${config.length} config commands, ${skills.skills.length} skills`);
process.exit(0);
