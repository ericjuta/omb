/**
 * Records what upstream decides about commands and tool calls. `commands.json` has the commands of upstream's
 * own tests (and other texts of them, which do no harm).
 */
import "../../ca_contract_data/oracle/scratch_only";
import * as path from "node:path";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { DEFAULT_BASH_INTERCEPTOR_RULES } from "@oh-my-pi/pi-coding-agent/exec/settings";
import * as a from "@oh-my-pi/pi-coding-agent/tools/approval";
import { approvalFolderListing, approvalTargetKey, isApprovalPublicUrl } from "@oh-my-pi/pi-coding-agent/tools/approval-targets";
import { BashTool } from "@oh-my-pi/pi-coding-agent/tools/bash";
import { hasReinterpretableExecutionArg } from "@oh-my-pi/pi-coding-agent/tools/bash-approval-policy";
import { checkBashInterception } from "@oh-my-pi/pi-coding-agent/tools/bash-interceptor";
import * as t from "@oh-my-pi/pi-coding-agent/tools/shell-tokenize";
import { Dice } from "../../ca_contract_data/oracle/calls";
import COMMANDS from "./commands.json";
import { makeTree } from "./tree";

const out = process.argv[2]!;
const cwd = path.join(process.env.HOME!, "ws");
makeTree(cwd);

let lines: string[] = [];
async function call(name: string, args: unknown[], f: () => unknown): Promise<void> {
	let result: unknown;
	try {
		result = await f();
	} catch (error) {
		result = { error: (error as Error).message };
	}
	lines.push(`${name}\t${JSON.stringify(args)}\t${JSON.stringify(result) ?? "null"}`);
}
async function save(file: string): Promise<void> {
	const root = path.dirname(process.env.HOME!);
	const text = lines.join("\n").replaceAll(cwd, "@WS@").replaceAll(process.env.HOME!, "/home/user").replaceAll(root, "@ROOT@");
	await Bun.write(path.join(out, file), `${text}\n`);
	console.log(`${file}: ${lines.length} calls`);
	lines = [];
}

const dice = new Dice(23);

// ---- the scanner

const SHELL = [
	"git", "status", "-c", "rm", "-rf", "/", "a", "=", "FOO=1", "X+=2", "A[0]=1", "cd", " ", " ", "\t", "\n", "&&", "||", "|", "|&", "&", ";", ";;", "(", ")", "{", "}", "'", "\"", "\\", "$",
	"`", "$(", "${x}", "#", "<<", ">", ">|", ">&", "<&", "&>", "2>&1", "~", "~/x", "*", "[x]", "\u00e9", "\u{1f600}", "\r", "-", "+1",
];
const texts = [...COMMANDS];
for (let i = 0; i < 1500; i++) texts.push(dice.text(SHELL, 9));
for (let i = 0; i < 300; i++) texts.push(`cd ${dice.text(SHELL, 5)}`);
for (const text of texts) {
	await call("lex", [text], () => t.lexShellCommand(text).map(x => (x.kind === "word" ? [x.raw, x.value] : [x.raw])));
	await call("segments", [text], () => t.tokenizeShellSegments(text));
	await call("flat", [text], () => t.extractFlatShellCommandSegments(text).map(s => [s.text, s.pipedStdin]));
	await call("cd", [text], () => t.extractLeadingCdTarget(text));
	await call("word", [text], () => t.readShellWord(text) ?? null);
	await call("assign", [text], () => t.isShellEnvironmentAssignment(text));
	await call("bare", [text], () => t.withoutLeadingEnvironmentAssignments(text));
	await call("bareFoo", [text], () => t.withoutLeadingEnvironmentAssignments(text, name => name === "FOO" || name === "GOOS"));
}
await save("shell_tokens.txt");

// ---- arguments that a program runs

const ARGS = [
	"git", "env", "sudo", "timeout", "5", "nice", "time", "stdbuf", "exec", "busybox", "sh", "bash", "/bin/zsh", "python3", "python3.11", "node", "bun", "ruby", "perl", "php", "lua", "rg", "sort",
	"tar", "gtar", "find", "go", "deno", "cmd.exe", "pwsh", "powershell", "docker", "run", "test", "vet", "build", "clone", "fetch", "push", "rebase", "grep", "submodule", "bisect", "foreach",
	"xargs", "eval", "make", "jq", "-c", "-e", "-C", "-x", "-u", "-uroot", "-S", "-i", "-n", "-o", "+o", "-lc", "-ce", "-rf", "--", "-", "--eval", "--ev", "--eval=x", "--exec", "--pre", "--cwd",
	"--split-str", "--upload-pack=x", "--git-dir", "--config-env=x", "-toolexec", "-exec", "-execdir", "-File", "-enc", "/c", "/k", "xIf", "x=1", "=x", "a;b", "'x -c y'", "*", "-*", "[a]", "", "sh -c \"x\"",
	"--conditions", "-W", "ignore", "-vettool", "--to-com", "-d", "--tool", "--httpd",
];
for (let i = 0; i < 6000; i++) {
	const argv = Array.from({ length: 1 + dice.below(6) }, () => dice.pick(ARGS));
	const globs = argv.flatMap((_, k) => (dice.below(12) === 0 ? [k] : []));
	await call("runsCode", [argv, globs], () => hasReinterpretableExecutionArg(argv, globs));
}
await save("shell_arguments.txt");

// ---- bash.patterns

type Rule = [string, string, string[]?];
interface Config { patterns: Rule[]; compound?: boolean; env?: string[]; shell?: string; operator?: { patterns: Rule[]; env?: string[] } }
const LEGACY: Rule[] = [["echo *", "allow"], ["Write-Output *", "allow"], ["rm *", "deny"]];
const CONFIGS: Config[] = [
	{ patterns: [] },
	{ patterns: [["*", "allow"]] },
	{ patterns: [["*", "allow"]], compound: true },
	{ patterns: [["git *", "allow"], ["rm -rf *", "deny"], ["*", "prompt"]] },
	{ patterns: [["rm -rf /*", "deny"], ["*", "allow"]] },
	{ patterns: [["rm -rf /*", "deny"], ["*", "allow"]], compound: true },
	{ patterns: [["rm -rf *", "deny"], ["curl *", "prompt"], ["go test*", "allow"], ["bun run build:native*", "allow", ["CMAKE_GENERATOR"]]], env: ["GOOS", "GOARCH", "CGO_ENABLED", "CARGO_TARGET_DIR", "GOFIPS140"] },
	{ patterns: [["git status*", "allow"], ["go *", "allow"], ["bun run build:native*", "allow", ["CMAKE_GENERATOR"]]], env: ["GOWORK", "CARGO_TARGET_DIR"], compound: true },
	{ patterns: [["go test*", "allow"], ["git status*", "allow"], ["git diff*", "allow"], ["git add*", "allow"], ["git commit*", "allow"], ["rg *", "allow"], ["jq *", "allow"], ["cargo *", "allow"], ["go get*", "prompt"]], compound: true },
	{ patterns: [["curl *", "prompt"], ["rm -rf tmp/ok", "prompt"], ["rm -rf *", "deny"]] },
	{ patterns: [["*", "allow"]], compound: true, operator: { patterns: [["rm -rf *", "deny"], ["git push *", "prompt"], ["cmp * && rm *", "prompt"]] } },
	{ patterns: [["go test*", "allow"], ["LD_PRELOAD=*", "prompt"]], env: ["LD_PRELOAD"], operator: { patterns: [["go test*", "allow"], ["LD_PRELOAD=*", "prompt"]] } },
	{ patterns: [["cmp *", "allow"], ["rm -f protected", "prompt"], ["rm -f *", "allow"], ["echo *", "deny"], ["cmp * && rm *", "prompt"]], compound: true },
	{ patterns: [["*git* *push* *:main", "deny"], ["git *push*push", "deny"], ["FOO=1 git status", "deny"], ["FOO=1 make*", "allow"], ["git *", "allow", ["FOO"]], ["*", " PROMPT "]], compound: true },
	{ patterns: LEGACY, compound: true, shell: "cmd.exe" },
	{ patterns: LEGACY, compound: true, shell: "/usr/bin/fish" },
	{ patterns: [["*", "allow"]], shell: "cmd.exe" },
	{ patterns: LEGACY, compound: true, shell: "C:\\Program Files\\Git\\bin\\bash.exe" },
];
function settingsOf(patterns: Rule[], env: string[] | undefined, compound: boolean): Settings {
	return Settings.isolated({
		"bash.allowCompoundCommands": compound,
		...(env ? { "bash.allowedEnvVars": env } : {}),
		"bash.patterns": patterns.map(([match, approval, names]) => (names ? { match, approval, env: names } : { match, approval })),
	} as never);
}
const tools = CONFIGS.map(c => {
	const settings = settingsOf(c.patterns, c.env, c.compound === true);
	settings.getShellConfig = () => ({ shell: c.shell ?? "/bin/bash", args: ["-c"], env: {}, prefix: undefined }) as never;
	const operator = c.operator && settingsOf(c.operator.patterns, c.operator.env, c.compound === true);
	settings.grantAuthority = () => (operator ?? settings) as never;
	return new BashTool({ settings } as never);
});
for (let i = 0; i < CONFIGS.length; i++) {
	const c = CONFIGS[i]!;
	const rules = (p: Rule[]) => p.map(([match, approval, env]) => ({ match, approval, ...(env ? { env } : {}) }));
	await call("config", [i], () => ({
		patterns: rules(c.patterns), env: c.env ?? [], compound: c.compound === true, shell: c.shell ?? "/bin/bash",
		...(c.operator ? { operator: rules(c.operator.patterns), operatorEnv: c.operator.env ?? [] } : {}),
	}));
}
const PIECES = [
	"git status", "git diff --stat", "git push origin HEAD:main", "rm -rf /tmp/x", "rm -rf /", "rm -f a", "curl http://x", "echo hi", "echo \"a b\"", "go test ./...", "FOO=1 git status", "GOOS=linux go test", "cd /tmp",
	"cmp a b", "sh -c 'id'", "git -c a=b x", "sudo rm x", "$(rm -rf /tmp/v)", "> out", "2>&1", "| sh", "# c", "'unterminated", "[[ -f a ]]", "{ true; }", "(true)", "*.ts", "~/x", "${x}", "make build", "'cd' /tmp", "\\\n",
];
const JOINTS = [" && ", " && ", " && ", "; ", " | ", " || ", " & ", "\n", " "];
const commands = [...COMMANDS];
for (let i = 0; i < 700; i++) {
	let text = dice.pick(PIECES);
	for (let k = dice.below(4); k > 0; k--) text += dice.pick(JOINTS) + dice.pick(PIECES);
	commands.push(text);
}
const show = (d: unknown) => (typeof d === "string" ? { tier: d } : d);
for (const command of commands) await call("command", [command], () => 0);
for (let i = 0; i < CONFIGS.length; i++) {
	const approval = tools[i]!.approval as (args: unknown, ctx?: unknown, query?: unknown) => unknown;
	const all = await Promise.all(commands.map(async command => {
		try {
			const d = show(approval({ command })) as { tier: string; override?: boolean; policy?: string; reason?: string };
			return `${d.tier}${d.override ? "!" : ""}${d.policy ? ` ${d.policy}` : ""}${d.reason ? ` ${d.reason}` : ""}`;
		} catch (error) {
			return `error ${(error as Error).message}`;
		}
	}));
	await call("approval", [i], () => all);
	await call("details", [i], () => commands.map(command => tools[i]!.formatApprovalDetails({ command })).map(d => (d.length === 1 ? 0 : d)));
}
await save("bash_approval.txt");

// ---- the interceptor

const CUSTOM = [
	[{ pattern: "^\\s*git\\s+commit\\b", tool: "commit", message: "Use the commit tool instead." }],
	[{ pattern: "^git add file && git commit", tool: "commit", message: "whole" }, { pattern: "(", tool: "read", message: "broken" }, { pattern: "ECHO", flags: "iy", tool: "read", message: "sticky" }],
];
const names = ["write", "read", "grep", "bash", "edit", "glob", "commit"];
await call("rules", [0], () => DEFAULT_BASH_INTERCEPTOR_RULES);
await call("rules", [1], () => CUSTOM[0]);
await call("rules", [2], () => CUSTOM[1]);
for (const command of [...COMMANDS, ...texts.slice(COMMANDS.length, COMMANDS.length + 300)]) {
	for (const [i, rules] of [DEFAULT_BASH_INTERCEPTOR_RULES, ...CUSTOM].entries()) {
		const hit = checkBashInterception(command, names, rules as never);
		if (hit.block || i === 0) await call("intercept", [command, i], () => hit.message ?? null);
	}
}
await save("bash_interceptor.txt");

// ---- the decision

interface Spec { name: string; legacy?: string; approval?: unknown; targets?: string[]; reads?: string[]; details?: string[] }
const APPROVALS: unknown[] = [
	undefined, "read", "write", "exec", { tier: "exec", override: true, reason: "critical" }, { tier: "exec", override: true, policy: "deny", reason: "no" }, { tier: "write", policy: "allow" },
	{ tier: "read", policy: "prompt", reason: "look" }, { tier: "write", policy: "deny" }, { tier: "read", override: true, policy: "allow" }, { tier: "write", reason: "why" }, { tier: "write", reason: "" },
];
const POLICIES: Record<string, unknown>[] = [{}, { t: "allow" }, { t: "deny" }, { t: " Prompt " }, { t: "yes" }, { t: 1 }, { old: "allow" }, { old: "deny" }, { old: "prompt", t: "allow" }, { old: "deny", t: "maybe" }];
const TARGETS: (string[] | undefined)[] = [undefined, [], [`${cwd}/a.ts`], [`${cwd}/src/`], [`tree\0${cwd}/src/`], ["local://x"], [`${cwd}/a.ts`, `${cwd}/log`], [`${cwd}/a.ts`, `${cwd}/src/a.ts`], ["/x"], ["", "https://x"]];
const GRANTS: string[][] = [[], [`write\0${cwd}/`], [`read\0${cwd}/a.ts`], [`exec\0${cwd}/a.ts`, `exec\0${cwd}/log`], [`read\0tree\0${cwd}/src/`], ["exec\0local://x", "write\0/"], [`write\0${cwd}/src/`]];
const toolOf = (s: Spec) => ({
	name: s.name, legacyName: s.legacy, approval: s.approval, formatApprovalDetails: s.details && (() => s.details), approvalCacheTargets: s.targets && (() => s.targets), approvalRestrictionPaths: s.reads && (() => s.reads),
}) as never;
const MODES = ["always-ask", "always-ask-cached", "write", "yolo"] as const;
async function resolve(s: Spec, mode: (typeof MODES)[number], user: Record<string, unknown>, granted: string[], restricted: string[], args: unknown): Promise<void> {
	await call("resolve", [s, mode, user, granted, restricted, args], () => {
		const store = { present: (keys: readonly string[]) => new Set(keys.filter(k => granted.includes(k))) };
		const r = a.resolveApproval(toolOf(s), args, mode, user, store, restricted.length ? { restrictedFolders: restricted, cwd } : undefined);
		const scope = a.sessionApprovalScope(r, s.name);
		return {
			policy: r.policy, tier: r.tier, override: r.override, source: r.source, reason: r.reason, policyKey: r.policyKey, scope: scope?.key,
			answerable: a.extensionAnswerable(r, { hasUI: true, safetyChecks: false }), deny: r.policy === "deny" ? a.denyError(r, s.name).message : undefined,
		};
	});
}
for (const approval of APPROVALS) for (const mode of MODES) for (const user of POLICIES) await resolve({ name: "t", legacy: "old", approval }, mode, user, [], [], {});
for (const targets of TARGETS) for (const approval of ["read", "write", "exec", { tier: "write", reason: "why" }]) for (const granted of GRANTS) {
	await resolve({ name: "t", approval, targets }, "always-ask-cached", {}, granted, [], {});
}
const FOLDERS = [["src"], ["~/ws"], [`${cwd}/link`], ["/usr"], ["", " log "], [`${cwd}/none/deep`], ["/"], ["src2", "other"]];
const RESTRICTED: Spec[] = [
	{ name: "t", approval: "exec" }, { name: "t", approval: "exec", reads: [`${cwd}/src/a.ts`, "rel"] }, { name: "t", approval: "read", targets: [`${cwd}/src/a.ts`] }, { name: "t", approval: "read", targets: [`${cwd}/link/x`] },
	{ name: "t", approval: "read", targets: [`tree\0${cwd}/`] }, { name: "t", approval: "read", targets: ["local://x"] }, { name: "t", approval: { tier: "exec", policy: "deny" } }, { name: "t", approval: "read", targets: [`${cwd}/srcs/a`] },
];
for (const s of RESTRICTED) for (const folders of FOLDERS) for (const args of [{}, { cwd: "src" }, { cwd: "local://x" }, { cwd: " " }]) await resolve(s, "yolo", { t: "allow" }, [], folders, args);
for (const mode of MODES) for (const user of POLICIES) for (const tier of ["read", "write", "exec"] as const) {
	await call("avoids", [tier, mode, user], () => a.canToolAllowAvoidPrompt("t", tier, { settings: Settings.isolated({ "tools.approvalMode": mode, "tools.approval": user } as never) }));
}
for (const approvals of [[], ["read"], ["write", "read"], ["read", { tier: "exec", reason: "x" }, "write"], ["exec", { tier: "read", policy: "deny", reason: "ro" }], [{ tier: "write", policy: "allow" }]]) {
	await call("strictest", [approvals], () => show(a.strictestApproval(approvals as never)));
}

// ---- the question

const ARGUMENTS: unknown[] = [
	{}, null, [], { a: 1, b: [], c: {}, d: null, e: true, f: 1.5, g: -0, h: 1e21, i: "x\ty" }, { context: "some-context", resource: "apiVersion: v1\nkind: Pod\nmetadata:\n  name: probe" }, { scripts: ["1\n", "2\n"], enabled: true },
	{ script: "first\r\n\tsecond\rthird\u001b[2J\b\nlast" }, { script: "echo test\n".repeat(300) }, ["a", { b: ["c"] }], "text", 5, { long: "y".repeat(400) }, { "k\"\u0007": "\u{1f600}\u0000" }, { x: "\u{1f600}".repeat(1200) }, { command: "git status" },
];
const DETAILS: (string[] | undefined)[] = [
	undefined, ["Path: /tmp/out", "Content:\nsecret\nbody"], ["Command: git push"], ["Code:\n{\n  a\n}"], ["Arguments:\n[\n  1\n]", "x \ny"], ["Label:", "", "Label:\n"], ["Label:\none"],
	["Command:", "  \u2713 a (allowed: a)", "  ? b (requires approval)"], ["Command:", ...Array.from({ length: 7 }, (_, i) => `  \u2713 g${i}`), "  ? rm"], ["Command:", ...Array.from({ length: 9 }, (_, i) => `  ? g${i}`)],
	["Command:", ...Array.from({ length: 6 }, (_, i) => `  \u2713 g${i}`), "  ? rm", "  ? x", "  ? y", "  ? z"], ["Command:", ...Array.from({ length: 8 }, () => "  \u2713 g")],
];
async function ask(s: Spec, args: unknown, o: { reason?: string; appendix?: string[]; sessionSubject?: string; grants?: boolean }): Promise<void> {
	await call("prompt", [s, args, o], async () => {
		const p = await a.buildApprovalPrompt(toolOf(s), args, { ...o, sanitizeText: text => text.replaceAll("secret", "[..]") });
		return { ...p, labels: a.approvalChoiceLabels(p), text: a.formatApprovalPrompt(toolOf(s), args, o.reason) };
	});
}
for (const args of ARGUMENTS) for (const name of ["bash", "mcp__s__t"]) await ask({ name }, args, {});
for (const details of DETAILS) for (const approval of [undefined, "write"]) await ask({ name: "mcp__s__t", approval, details }, {}, { reason: approval ? undefined : "Critical", appendix: ["Checks:", "- c"], sessionSubject: "t" });
for (const targets of [...TARGETS.filter(t => t?.[0] !== "/x"), [`${cwd}/`], [`${cwd}/none/x`], ["/omb-none/x"], [`${cwd}/a.ts`, `${cwd}/b c`], [`${cwd}/dir/`, `${cwd}/dir/x`]]) await ask({ name: "read", approval: "read", details: ["Path: p"], targets }, {}, { grants: true });
for (const [text, n] of [["hello", 10], ["abcdefgh", 5], ["", 0], ["ab\u{1f600}c", 4], ["x".repeat(2001), undefined]] as const) await call("truncate", [text, n ?? null], () => a.truncateForPrompt(text, n));
for (const [p, limit] of [[cwd, 3], [`${cwd}/src`, 24], [`${cwd}/none`, 2], [`${cwd}/a.ts`, 2], [`${cwd}/app`, 0]] as const) await call("listing", [p, limit], async () => (await approvalFolderListing(p, limit)) ?? null);
for (const text of ["", " ", "a.ts", " a.ts", "/", "link/x", "dangling/y", "none/z/", "local:/x", "local://x", "https://x/y", "www.foo", "src/", "~/ws/a.ts", "@src/a.ts", "file:///usr/x", "../out", "a.ts:1-2"]) {
	await call("targetKey", [text], () => approvalTargetKey(cwd, text) ?? null);
}
const HOSTS = `https://example.com/x|http://localhost|http://localhost.|http://LOCALHOST:80/x|www.example.com|www.example.com:8080/x|www.example.com/x:1|http://10.0.0.1|http://127.1|http://0x7f.1|http://2130706433|http://192.168.1.1|http://192.169.1.1
http://172.15.0.1|http://172.16.0.1|http://172.31.9.9|http://172.32.0.1|http://169.254.169.254/latest|http://100.63.0.1|http://100.64.0.1|http://100.127.0.1|http://100.128.0.1|http://224.0.0.1|http://223.1.1.1|http://255.255.255.255
http://[::1]|http://[fe80::1]|http://[fc00::1]|http://[::ffff:127.0.0.1]|http://[2606:4700::1111]|http://intranet|http://a.local|http://a.internal|http://a.localhost|http://a.local.|http://a.internal..|https://user:pw@example.com|https://example.com@10.0.0.1/
http://1.2.3|http://1.2.3.4.5|http://\u0665.1.1.1|http://\u2460.com|https://ex%61mple.com|http://a b.com|http://|https:example.com|https:/example.com|HTTP://EXAMPLE.COM|http://%31%30.0.0.1|http://010.0.0.1|http://1.1.1.1.|http://\uff11\uff10.0.0.1`.split(/[\n|]/);
for (const url of HOSTS) await call("isPublic", [url], () => isApprovalPublicUrl(url));
await save("approval.txt");
process.exit(0);
