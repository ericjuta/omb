/** Records what upstream makes of patches and worktrees in commands, of rules about tool calls, of shell traces and of the daemon's units. */
import "../../ca_contract_data/oracle/scratch_only";
import * as path from "node:path";
import chalk from "@oh-my-pi/pi-utils/chalk";
import * as ps from "@oh-my-pi/pi-coding-agent/cli/ps-model";
import { applyPatchShellInput } from "@oh-my-pi/pi-coding-agent/tools/bash-apply-patch";
import { rewriteGitWorktreeAdd } from "@oh-my-pi/pi-coding-agent/tools/bash-worktree-rewrite";
import { toolWireSchema } from "@oh-my-pi/pi-ai/utils/schema/wire";
import { validateToolArguments } from "@oh-my-pi/pi-ai/utils/validation";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { BashTool } from "@oh-my-pi/pi-coding-agent/tools/bash";
import * as shell from "@oh-my-pi/pi-coding-agent/tools/shell-commands";
import { DEFAULT_TOOL_INTERCEPTOR_RULES } from "@oh-my-pi/pi-coding-agent/tools/settings";
import { persistedShellTrace } from "@oh-my-pi/pi-coding-agent/tools/shell-viz";
import * as gate from "@oh-my-pi/pi-coding-agent/tools/tool-interceptor";
import { Dice } from "../../ca_contract_data/oracle/calls";

chalk.level = 1;
const NOW = 1_700_000_000_000;
Date.now = () => NOW;
const dice = new Dice(211);
const lines: string[] = [];
const say = (name: string, args: unknown[], result: unknown) => lines.push(`${name}\t${JSON.stringify(args)}\t${JSON.stringify(result) ?? "null"}`);
const maybe = (name: string, value: () => unknown) => (dice.below(3) === 0 ? { [name]: value() } : {});
const often = (name: string, value: () => unknown) => (dice.below(4) > 0 ? { [name]: value() } : {});

// ---- commands
const patch = ["*** Begin Patch", "\n", "\n", "+a", "'", '"', "\\", "\\\n", "$x", "`", "EOF", "\nEOF", " ", "\t", "é", "\\é", "PATCH", "apply_patch"];
const forms: ((t: string) => string)[] = [
	t => `apply_patch <<'EOF'\n${t}\nEOF`, t => `apply_patch <<EOF\n${t}\nEOF\n`, t => ` apply_patch <<-"EOF" \n${t}\n\t EOF  \n\n`, t => `apply_patch << 'EOF"\n${t}\nEOF`, t => `apply_patch <<E-F_1\n${t}\nE-F_1`,
	t => `apply_patch <<EOF\n${t}EOF`, t => `apply_patch <<EOF\n${t}\nEOF; ls`, t => `apply_patch <<EOF && ls\n${t}\nEOF`, t => `apply_patch <<1F\n${t}\n1F`, t => `apply_patch<<EOF\n${t}\nEOF`, t => `apply_patch <<EOF\nEOF${t}`,
	t => `apply_patch '${t}'`, t => `apply_patch "${t}"`, t => `apply_patch\n'${t}' \n`, t => `apply_patch "${t}`, t => `apply_patch ${t}`, t => `apply_patch${t}`, t => `x apply_patch '${t}'`, t => `apply_patch <<${t}`, t => `apply_patch '${t}' x`,
];
for (let i = 0; i < 900; i++) {
	const command = forms[i % forms.length]!(dice.text(patch, 7));
	say("patch", [command], applyPatchShellInput(command) ?? (applyPatchShellInput(command) === null ? 0 : false));
}
const words = ["git", "git", "worktree", "worktree", "add", "add", "../x", "x y", "'x y'", '"a b"', "-b", "-B", "feat", "--detach", "-d", "-q", "--quiet", "--", "-C", "/w", "''", "main", "-f", "$X", "*.ts", "a\\ b", "it\\'s", "é", "> out", "#"];
const joins = [" && ", "; ", " || ", " | ", "\n", " & ", " ; cd /w && "];
for (let i = 0; i < 1500; i++) {
	const parts = Array.from({ length: 1 + dice.below(3) }, () =>
		dice.below(5) === 0 ? Array.from({ length: dice.below(5) }, () => dice.pick(words)).join(" ") : `git ${dice.pick(["", "", "-C /w ", "-C 'a b' "])}worktree add ${Array.from({ length: 1 + dice.below(4) }, () => dice.pick(words.slice(6))).join(" ")}`,
	);
	const command = parts.join(dice.pick(joins));
	say("worktree", [command], rewriteGitWorktreeAdd(command, ["/opt/a b/omb", "--x"]));
}

// ---- rules about calls
const tools = ["eval", "bash", "read", "write", "mcp__db_query", "apply_patch", ""];
const judgeModule = async (call: { tool: string; args: unknown; aliases: string[]; policy?: "allow" | "prompt"; available: string[] }, rules: unknown[], scores: number[] | null | "bad") => {
	const asked: unknown[] = [];
	const judge = {
		label: "oracle",
		judge: async (request: { state: unknown; questions: Record<string, { instructions: string }> }) => {
			asked.push([request.state, Object.values(request.questions).map(q => q.instructions)]);
			if (scores === "bad") throw new Error("no");
			return { answers: Object.fromEntries(Object.keys(request.questions).map((id, i) => [id, { noul: scores![i % scores!.length] }])) };
		},
	};
	const options = { availableTools: call.available, toolAliases: call.aliases, policy: call.policy, rules: rules as never, judge: (scores === null ? () => undefined : judge) as never, warnScope: {} };
	const found = await gate.checkToolInterception(call.tool, call.args, options);
	return [found.block ? { message: found.message, suggestedTool: found.suggestedTool } : null, asked, gate.hasApplicableToolInterceptorRules([call.tool, ...call.aliases], { ...options }), found.block ? gate.formatInterceptionDenyReason(found) ?? null : null];
};
for (let i = 0; i < 900; i++) {
	const rules = Array.from({ length: 1 + dice.below(4) }, () => ({
		...often("tools", () => dice.pick(["eval", ["eval", " bash "], "*", [], ["mcp__*"], "mcp__*_query", " ", ["apply_patch"], "*a*"])),
		...often("pattern", () => dice.pick(["rm", "^\\s*ls$", "\"path\":", "(", "RM", "", "drop", "intent"])),
		...maybe("flags", () => dice.pick(["i", "g", "gi", "y", "zz"])),
		...often("question", () => dice.pick(["Is it bad?", "  Is it?  ", "", " "])),
		...maybe("threshold", () => dice.pick([0, 0.5, 0.95])),
		...often("message", () => dice.pick(["Do not.", "Use read.", "Use the `read` tool", "bread", "", "pre-read", "  "])),
		...maybe("suggestedTool", () => dice.pick(["read", " read ", "nothing", ""])),
		...maybe("whenPolicy", () => dice.pick(["allow", "prompt", "deny"])),
	}));
	const tool = dice.pick(tools);
	const args = dice.pick<unknown>([
		{ code: "rm x\n", language: "py", title: "ls" }, { command: " ls ", i: "intent" }, { path: "xd://a", content: "drop table" }, "rm", { i: "intent rm" }, { query: "ls", n: 1.5, deep: { a: [1, "é"] } }, null, { code: 3, path: "ls" }, {},
	]);
	const call = { tool, args, aliases: dice.below(3) ? [] : [dice.pick(tools)], ...(dice.below(2) ? { policy: dice.pick(["allow", "prompt"] as const) } : {}), available: dice.below(4) ? ["read", "bash"] : [] };
	const scores = dice.pick<number[] | null | "bad">([[0.9], [0.1, 0.8], [0.6, 0.6, 0.99], [0], null, "bad"]);
	say("intercept", [call, rules, scores], await judgeModule(call, rules, scores));
}
// The rules that come with the program.
const cells = [
	"print(sum(x * x for x in range(100)))", 'const parsed = JSON.parse("{}"); console.log(parsed.ok);', 'await fetch("http://127.0.0.1:8080/health", { method: "POST" })', 'return await tool.read({ path: "package.json" });', 'import json, re\nart = output("0")\ndata = json.loads(art)',
	"import csv, json\nwith open('meta.json') as f:\n    meta = json.load(f)", "import subprocess\nsubprocess.run(['ls'])", "await Bun.$`ls`", "for r, d, f in os.walk('.'): print(r)", "write('a.txt', 'x')", "open('a', mode='w')", "p.read_text()", "new Bun.Glob('*')",
];
for (const code of cells) for (const score of [0.95, 0.1]) for (const available of [["read", "write", "edit", "grep", "glob", "bash"], ["eval"]]) {
	const call = { tool: "eval", args: { language: "py", code }, aliases: [], available };
	const rules = DEFAULT_TOOL_INTERCEPTOR_RULES as unknown[];
	say("intercept", [call, rules, [score]], await judgeModule(call, rules, [score]));
}

// ---- traces
const kinds = ["simple", "simple", "simple", "simple", "pipeline", "word", "word", "and_or", "assign"];
const S = 1e9;
const script = "cd /w && /usr/bin/env λλ x='a b' | head -30\n./run.sh \"$f\"; ls\t-l";
const bytes = Buffer.byteLength(script);
const span = () => { const lo = dice.below(bytes); return { lo, hi: lo + dice.below(bytes - lo + 3) }; };
const value = () => dice.pick<unknown>(["v", "é", [255, 1]]);
const redirs = () => [{ fd: 1, op: ">", target: value() }];
const node = (n: number) => ({
	k: dice.pick(kinds), ...span(), ...often("p", () => dice.below(n + 1)), state: dice.pick(["ok", "fail", "running", "pending"]), ...maybe("runs", () => dice.below(4)), ...maybe("live", () => dice.below(3)), ...often("ns", () => dice.below(20) * S),
	...often("at", () => dice.below(30) * S), ...often("res", () => dice.pick(["external", "native", "function", "intrinsic", "none", "not_found", "tool"])), ...maybe("argv", () => [value()]), ...maybe("argc", () => 3), ...maybe("env", () => [["A", value()]]), ...maybe("redirs", redirs),
	...often("end_seq", () => dice.below(50)), ...maybe("end_ns", () => dice.below(60) * S),
});
const event = () => ({
	seq: dice.below(99), t_ns: dice.below(60) * S, kind: dice.pick(["CmdEnd", "CmdEnd", "CmdEnd", "Assign", "CmdExpanded", "Spawn", "FuncEnter", "IterStart", "Output"]), ...often("u", () => dice.below(3)), ...often("n", () => dice.below(7)), ...often("dur_ns", () => dice.below(25) * S), ...often("status", () => dice.below(2)),
	...maybe("argv", () => [value()]), ...maybe("assigns", () => [["A", value()]]), ...maybe("redirs", redirs), ...maybe("name", value), ...maybe("value", value), ...maybe("text", () => "x".repeat(dice.pick([3, 90_000, 200_000]) * (dice.below(12) ? 0 : 1))),
});
const long = (r: unknown) => { const text = JSON.stringify(r) ?? "null"; return text.length > 3000 ? { length: Buffer.byteLength(text) } : r ?? null; };
for (let i = 0; i < 300; i++) {
	const trace = {
		v: 1, seq: 9, ...maybe("status", () => dice.below(2)), t_ns: dice.below(40) * S, script,
		units: Array.from({ length: 1 + dice.below(3) }, () => ({
			...often("at", () => dice.below(12)), line: 1, ...maybe("source", () => (dice.below(2) ? "echo é $x" : [104, 105, 255, 32])), ...(dice.below(8) ? {} : { callout: true }), ...(dice.below(12) ? {} : { runner: { unit: 0, node: 1 } }), nodes: Array.from({ length: 1 + dice.below(7) }, (_, n) => node(n)),
		})),
		...often("history", () => Array.from({ length: dice.below(8) }, event)),
	} as never;
	const commands = shell.traceCommands(trace, 1000.25);
	// The long texts are written by their lengths.
	say("trace", [JSON.parse(JSON.stringify(trace).replace(/"x{1000,}"/g, x => `"@${x.length - 2}@"`))], [shell.shellStep(trace) ?? null, commands, shell.tapeHighlight(commands, 1000 + 40_000) ?? null, long(persistedShellTrace(trace))]);
}

// ---- units
const states = ["starting", "running", "ready", "restarting", "stopping", "exited", "failed"];
const scopes = [{ kind: "global" }, { kind: "project", dir: "/w/b" }, { kind: "project", dir: "/w/A" }, { kind: "session", id: "s1" }];
const unit = () => ({
	id: "u", kind: dice.pick(["proc", "lsp", "Infer"]), scope: dice.pick(scopes), key: dice.pick(["api", "web", "Zed", "é"]), label: dice.pick(["", "Web", "db", "api"]), generation: "g", state: dice.pick(states), pids: dice.pick([[], [100], [7, 8]]), createdAt: 0, startedAt: NOW - dice.pick([0, 65_000, 9e8]),
	...maybe("exitCode", () => dice.pick([0, 143])), restartCount: dice.below(3), outputBytes: 0, leases: dice.below(3), ...often("idleAt", () => NOW + dice.pick([-5, 30_000])), policy: { hold: dice.pick(["leases", "persist", "detached"]), idleMs: 0, onIdle: "stop", restart: "no", survive: "exec" },
	...often("command", () => dice.pick(["run\n\t x  y ", "", "bun\u00a0dev"])), supervised: dice.below(3) > 0,
});
for (let i = 0; i < 300; i++) {
	const units = Array.from({ length: dice.below(8) }, unit) as never[];
	const groups = ps.groupUnits(units);
	say("units", [units], [units.map(u => [ps.unitLabel(u), ps.tableCells(u)]), groups.map(g => [ps.scopeId(g.scope), ps.scopeTitle(g.scope), ps.scopeHeader(g.scope), g.units.map(u => ps.unitLabel(u))])]);
}
for (const daemon of [undefined, { pid: 42, build: "19 (x)", startedAt: 1 }]) say("daemon", [daemon ?? null], ps.daemonHeader(daemon));

// ---- the arguments of bash, in a session without services and terminals
const bash = new BashTool({ cwd: "/", hasUI: false, settings: Settings.isolated({ "launch.enabled": false }) } as never);
const wire = { name: "bash", description: "d", parameters: bash.parameters } as never;
say("schema", [], toolWireSchema(wire));
for (const args of [{}, { command: 5 }, { command: ["ls"] }, { command: null }, { command: "ls", timeout: "soon" }, { command: "ls", timeout: "5" }, { command: "ls", timeout: null }, { command: "ls", notify: 3 }, { timeout: 5 }, { command: "ls", other: 1 }, { command: "ls", timeout: 0.5, notify: "" }]) {
	let result: unknown;
	try { result = { value: validateToolArguments(wire, { type: "toolCall", id: "1", name: "bash", arguments: args } as never) }; } catch (error) { result = { error: (error as Error).message }; }
	say("arguments", [args], result);
}

await Bun.write(path.join(process.argv[2]!, "rewrites.txt"), `${lines.join("\n")}\n`);
console.log(`rewrites.txt: ${lines.length} calls`);
process.exit(0);
