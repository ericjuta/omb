/**
 * Records the tools `checkpoint`, `rewind`, `context_notes`, `new_context`, `manage_skill` and `learn` of upstream: what the model is told of
 * them, what they answer, and the files that the last two write.
 *
 *     scripts/offline HOME=<scratch>/home ORACLE_SCRATCH=<scratch> bun --no-install <this file in scratch> <out.json>
 *
 * `<scratch>` has a `node_modules` with `@oh-my-pi/pi-coding-agent` of the version in PORTING.md.
 */
import "./scratch_only";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { SessionManager } from "@oh-my-pi/pi-coding-agent/session/session-manager";
import { CheckpointTool, RewindTool } from "@oh-my-pi/pi-coding-agent/tools/checkpoint";
import { ContextNotesTool, NewContextTool } from "@oh-my-pi/pi-coding-agent/tools/context-notes";
import { LearnTool } from "@oh-my-pi/pi-coding-agent/tools/learn";
import { ManageSkillTool } from "@oh-my-pi/pi-coding-agent/tools/manage-skill";

const out = process.argv[2] as string;
const agentDir = path.join(os.homedir(), ".omp/agent");
const cwd = path.join(os.homedir(), "project");
await fs.mkdir(cwd, { recursive: true });
await fs.mkdir(agentDir, { recursive: true });
const settings = Settings.isolated({
	"autolearn.enabled": true, "memory.backend": "local", "compaction.experimentalContextManagement": true, "checkpoint.enabled": true,
} as never);
const manager = SessionManager.create(cwd, path.join(os.homedir(), "sessions"));
let checkpoint: unknown;
let rewound: unknown;
const session = {
	cwd, settings, sessionManager: manager, getSessionId: () => manager.getSessionId(), getCheckpointState: () => checkpoint, getLastCompletedRewind: () => rewound,
} as never;

const tools = [new CheckpointTool(session), new RewindTool(session), new ContextNotesTool(session), new NewContextTool(session), new ManageSkillTool(session), new LearnTool(session)] as never as {
	name: string; label: string; summary: string; description: string; strict: boolean; loadMode: string; approval: unknown;
	parameters: { toJsonSchema(): unknown }; intent?: (args: unknown) => string; execute(id: string, params: unknown): Promise<unknown>;
}[];
const facts = tools.map(t => ({ name: t.name, label: t.label, summary: t.summary, description: t.description, strict: t.strict, loadMode: t.loadMode, schema: t.parameters.toJsonSchema() }));
/** `learn` where every project can be told something, and where not. */
const learns = ["global", "per-project-tagged", "per-project"].map(scoping => {
	const tool = new LearnTool({ cwd, settings: Settings.isolated({ "autolearn.enabled": true, "memory.backend": "mnemopi", "mnemopi.scoping": scoping } as never) } as never);
	return { scoping, description: tool.description, schema: tool.parameters.toJsonSchema() };
});

/** Paths, ids and times of this run have names, and `@@x*9@@` stands for nine times `x`. */
const encoded = `--${cwd.slice(1).replaceAll("/", "-")}--`;
const plain = (text: string): string =>
	text.replaceAll(encoded, "<project>").replaceAll(os.homedir(), "<home>").replace(/([^"\\]{1,5}?)\1{29,}/g, (all, unit: string) => `@@${unit}*${all.length / unit.length}@@`).replaceAll(manager.getSessionId(), "<session>").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>").replace(/"entryId":"[^"]*"/g, '"entryId":"<entry>"');
const calls: unknown[] = [];
const call = async (name: string, params: Record<string, unknown>): Promise<void> => {
	const tool = tools.find(t => t.name === name)!;
	const tier = typeof tool.approval === "function" ? tool.approval(params) : tool.approval;
	let result: unknown;
	try {
		result = await tool.execute("c", params);
	} catch (error) {
		result = { threw: (error as Error).message };
	}
	const state = checkpoint ? "active" : rewound ? "done" : "none";
	calls.push(JSON.parse(plain(JSON.stringify({ name, state, params, tier, intent: tool.intent?.(params), result }))));
};

await call("rewind", { report: "x" });
await call("checkpoint", { goal: "find the bug" });
checkpoint = { startedAt: "x" };
await call("checkpoint", { goal: "again" });
await call("rewind", { report: " \n " });
await call("rewind", { report: "  found it\n" });
checkpoint = undefined;
rewound = { report: "r" };
await call("rewind", { report: "x" });
await call("context_notes", {});
await call("context_notes", { text: "one" });
await call("context_notes", {});
await call("context_notes", { text: "ä".repeat(8193) });
await call("context_notes", { text: "" });
await call("context_notes", {});
await call("new_context", {});
const skill = { name: "my-skill", description: "When `x` <b>", body: "\n# Steps\n1. do\n" };
await call("manage_skill", { action: "update", ...skill });
await call("manage_skill", { action: "create", ...skill });
await call("manage_skill", { action: "create", ...skill });
await call("manage_skill", { action: "update", ...skill, body: "# New" });
for (const name of ["..", "../x", "a/b", "/etc", ".", "", "A B", "x".repeat(65)]) for (const action of ["create", "delete"]) await call("manage_skill", { action, ...skill, name });
await call("manage_skill", { action: "create", name: " Upper-1 ", description: "d", body: "b" });
await call("manage_skill", { action: "create", name: "empty", description: " ", body: "b" });
await call("manage_skill", { action: "create", name: "empty", description: "d", body: " \n" });
await call("manage_skill", { action: "delete", name: "upper-1" });
await call("manage_skill", { action: "delete", name: "upper-1" });
await call("learn", { memory: "Use <b>bun</b>   test\n\nhere", context: "seen in CI" });
await call("learn", { memory: "  ", context: "c" });
await call("learn", { memory: "Use <b>bun</b> test here", context: "seen in CI" });
await call("learn", { memory: "second lesson", skill: { action: "create", name: "from-learn", description: "d", body: "b" } });
await call("learn", { memory: "third", skill: { action: "create", name: "from-learn", description: "d", body: "b" } });
await call("learn", { memory: "fourth", skill: { action: "create", name: " ", description: "", body: "" } });
await call("learn", { memory: `key sk-ant-${"a".repeat(40)} and ghp_${"b".repeat(36)} and password=hunter22222` });
await call("learn", { memory: "long ".repeat(500), context: "why ".repeat(200) });
await call("learn", { memory: "for all", scope: "global" });

const files: Record<string, string> = {};
for (const file of (await fs.readdir(agentDir, { recursive: true, withFileTypes: true })).filter(f => f.isFile() && f.name.endsWith(".md")))
	files[plain(path.join(file.parentPath, file.name))] = plain(await Bun.file(path.join(file.parentPath, file.name)).text());
const entries = manager.getBranch().map(e => JSON.parse(plain(JSON.stringify({ ...e, id: undefined, parentId: undefined }))));
await Bun.write(out, `${JSON.stringify({ tools: facts, learns, calls, files, entries }, null, "\t")}\n`);
console.log(`${calls.length} calls, ${Object.keys(files).length} files`);
process.exit(0);
