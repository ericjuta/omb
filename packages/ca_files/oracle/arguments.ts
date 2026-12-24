/** Records the schemas of upstream's file tools, and what the check of a call says. See ../PARITY.md for how to run it. */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Tool, ToolCall } from "@oh-my-pi/pi-ai";
import { toolWireSchema } from "@oh-my-pi/pi-ai/utils/schema/wire";
import { validateToolArguments } from "@oh-my-pi/pi-ai/utils/validation";
import { resetSettingsForTest, Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { EditTool } from "@oh-my-pi/pi-coding-agent/edit";
import { AstEditTool } from "@oh-my-pi/pi-coding-agent/tools/ast-edit";
import { AstGrepTool } from "@oh-my-pi/pi-coding-agent/tools/ast-grep";
import { GlobTool } from "@oh-my-pi/pi-coding-agent/tools/glob";
import { GrepTool } from "@oh-my-pi/pi-coding-agent/tools/grep";
import { ReadTool } from "@oh-my-pi/pi-coding-agent/tools/read";
import { WriteTool } from "@oh-my-pi/pi-coding-agent/tools/write";
import type { ToolSession } from "@oh-my-pi/pi-coding-agent/tools";

const cwd = path.join(process.env.HOME!, "w");
fs.mkdirSync(cwd, { recursive: true });
resetSettingsForTest();
await Settings.init({ inMemory: true, cwd });
const session = { cwd, hasUI: false, enableLsp: false, getSessionFile: () => null, getSessionSpawns: () => "*", settings: Settings.isolated({}) } as unknown as ToolSession;
const tools: Record<string, unknown> = { read: new ReadTool(session), write: new WriteTool(session), grep: new GrepTool(session), glob: new GlobTool(session), ast_grep: new AstGrepTool(session), ast_edit: new AstEditTool(session) };
for (const mode of ["replace", "patch", "apply_patch", "hashline", "sloppy"] as const) tools[`edit ${mode}`] = new EditTool(session, mode);

/** Values for every argument, besides none at all. */
const VALUES: unknown[] = ["a", "", 1, 1.5, -1, "3", true, "true", null, "null", [], ["a"], {}, [{}], [{ pat: "a", out: "b" }], [{ op: "create", diff: "x" }], [{ op: "copy" }], [{ rename: 1 }], '["a"]', '[{"pat":"a","out":"b"}]'];
const lines: string[] = [];
for (const [name, tool] of Object.entries(tools) as [string, Tool][]) {
	const schema = toolWireSchema(tool) as { properties: Record<string, { type?: string; items?: { type?: string } }>; required?: string[] };
	const right = (key: string): unknown => {
		const p = schema.properties[key]!;
		return p.type === "array" ? (key === "paths" ? ["src"] : key === "ops" ? [{ pat: "a", out: "b" }] : [{ op: "create", diff: "x" }]) : p.type === "string" ? "text" : p.type === "boolean" ? true : 2;
	};
	const full = Object.fromEntries((schema.required ?? []).map(key => [key, right(key)]));
	const calls: Record<string, unknown>[] = [{}, full, { ...full, other: 1 }];
	for (const key of Object.keys(schema.properties)) {
		const { [key]: _left, ...without } = full;
		calls.push(without);
		for (const value of VALUES) calls.push({ ...full, [key]: value });
	}
	const cases = calls.map(args => {
		try {
			return { args, out: validateToolArguments(tool, { type: "toolCall", id: "c", name: tool.name, arguments: structuredClone(args) } as ToolCall) };
		} catch (error) {
			return { args, error: (error as Error).message };
		}
	});
	lines.push(JSON.stringify({ name, schema, cases }));
}
fs.writeFileSync(process.argv[2]!, `${lines.join("\n")}\n`);
console.log(`${lines.length} tools`);
process.exit(0);
