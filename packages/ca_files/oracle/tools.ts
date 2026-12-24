/** Records what upstream's own file tools answer. See ../PARITY.md for how to run it. */
import "../../ca_contract_data/oracle/scratch_only";
import { Database } from "bun:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";
import { resetSettingsForTest, Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { EditTool } from "@oh-my-pi/pi-coding-agent/edit";
import { LocalProtocolHandler } from "@oh-my-pi/pi-coding-agent/internal-urls/local-protocol";
import { AstEditTool } from "@oh-my-pi/pi-coding-agent/tools/ast-edit";
import { AstGrepTool } from "@oh-my-pi/pi-coding-agent/tools/ast-grep";
import { GlobTool } from "@oh-my-pi/pi-coding-agent/tools/glob";
import { GrepTool } from "@oh-my-pi/pi-coding-agent/tools/grep";
import { ReadTool } from "@oh-my-pi/pi-coding-agent/tools/read";
import { WriteTool } from "@oh-my-pi/pi-coding-agent/tools/write";
import type { ToolSession } from "@oh-my-pi/pi-coding-agent/tools";
import { type Entry, SCENARIOS } from "./scenarios";

const out = process.argv[2]!;
const root = path.join(process.env.HOME!, "w");
const DAY_MS = 86_400_000;

function put(file: string, entry: Entry): void {
	if (typeof entry === "object" && "dir" in entry) return void fs.mkdirSync(file, { recursive: true });
	fs.mkdirSync(path.dirname(file), { recursive: true });
	if (typeof entry === "string") fs.writeFileSync(file, entry);
	else if ("base64" in entry) fs.writeFileSync(file, Buffer.from(entry.base64, "base64"));
	else if ("sql" in entry) {
		const db = new Database(file);
		db.exec(entry.sql);
		db.close();
	} else if ("text" in entry) fs.writeFileSync(file, entry.text);
	else if ("link" in entry) fs.symlinkSync(entry.link, file);
	else fs.writeFileSync(file, Array.from({ length: entry.lines }, (_, i) => `${entry.prefix ?? "line"} ${i + 1}${"x".repeat(entry.pad ?? 0)}${entry.eol ?? "\n"}`).join(""));
}
/** Everything three days old, the deepest first, so that listings are the same in every run. */
function age(dir: string, at: Date): void {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) age(path.join(dir, e.name), at);
	for (const e of fs.readdirSync(dir)) fs.lutimesSync(path.join(dir, e), at, at);
	fs.utimesSync(dir, at, at);
}

const lines: string[] = [];
for (const s of SCENARIOS) {
	fs.rmSync(root, { recursive: true, force: true });
	const cwd = path.join(root, "ws");
	fs.mkdirSync(cwd, { recursive: true });
	for (const [name, entry] of Object.entries(s.tree)) put(path.join(cwd, name), entry);
	const now = Date.now();
	age(cwd, new Date(now - 3 * DAY_MS));
	for (const [name, entry] of Object.entries(s.tree)) {
		if (typeof entry === "object" && "days" in entry) fs.utimesSync(path.join(cwd, name), new Date(now - entry.days * DAY_MS), new Date(now - entry.days * DAY_MS));
	}
	resetSettingsForTest();
	await Settings.init({ inMemory: true, cwd });
	const artifacts = path.join(root, "artifacts");
	const pending: { id: string; run: (input: unknown) => Promise<unknown> }[] = [];
	const queue = {
		registerPendingInvoker: (id: string, _tool: string, run: (input: unknown) => Promise<unknown>) => { if (!pending.some(p => p.id === id)) pending.push({ id, run }); },
		removePendingInvoker: (id: string) => { const at = pending.findIndex(p => p.id === id); if (at >= 0) pending.splice(at, 1); },
	};
	/** Carries out what was staged last. */
	const resolve = {
		async execute() {
			const last = pending.at(-1);
			if (!last) throw new Error("nothing is staged");
			const result = (await last.run({ action: "apply", reason: "x" })) as { details?: { sourceResultDetails?: unknown } };
			return { ...result, details: result.details?.sourceResultDetails };
		},
	};
	// What a program does for its session: links on the screen find the files behind `local://` through it.
	LocalProtocolHandler.setOverride({ getArtifactsDir: () => artifacts, getSessionId: () => "s" });
	const session = {
		getToolChoiceQueue: () => queue,
		cwd, hasUI: false, enableLsp: false, getSessionFile: () => path.join(root, "session.jsonl"), getSessionSpawns: () => "*",
		getArtifactsDir: () => artifacts, getSessionId: () => "s", localProtocolOptions: { getArtifactsDir: () => artifacts, getSessionId: () => "s" },
		settings: Settings.isolated(s.settings ?? {}),
	} as unknown as ToolSession;
	// A model that sees, and repeats what it was asked.
	const seeing = { id: "eyes", name: "eyes", provider: "test", api: "openai-responses", baseUrl: "https://example.com", input: ["text", "image"], reasoning: false };
	if (s.vision) Object.assign(session, { modelRegistry: { getAvailable: () => [seeing], resolver: () => async () => "test-key" } });
	const reply = async (_model: unknown, context: { messages: { content: { mimeType?: string; text?: string }[] }[] }) => {
		const [picture, question] = context.messages[0]!.content;
		return { role: "assistant", stopReason: "stop", usage: { cost: { total: 0 } }, content: [{ type: "text", text: `${picture!.mimeType}: ${question!.text}` }] };
	};
	const tools = { read: new ReadTool(session, reply as never), write: new WriteTool(session), edit: new EditTool(session), grep: new GrepTool(session), glob: new GlobTool(session), ast_grep: new AstGrepTool(session), ast_edit: new AstEditTool(session), resolve };
	const plain = (text: string) => text.replaceAll(cwd, "@WS@").replaceAll(root, "@ROOT@");
	const steps: unknown[] = [];
	for (const [i, step] of s.steps.entries()) {
		const record: Record<string, unknown> = { ...step };
		try {
			const result = await (tools[step.tool] as ReadTool).execute(`call-${i}`, JSON.parse(JSON.stringify(step.args).replaceAll("@WS@", cwd)) as { path: string });
			const { displayContent: shown, oldText: _old, newText: _new, ...details } = (result.details ?? {}) as Record<string, unknown>;
			record.texts = result.content.map(b => (b.type === "text" ? plain(b.text) : `<${b.type}>`));
			if (result.isError) record.isError = true;
			if (step.tool === "grep" && typeof shown === "string") details.display = shown;
			record.details = JSON.parse(plain(JSON.stringify(details)));
		} catch (error) {
			record.thrown = plain((error as Error).message);
		}
		steps.push(record);
	}
	const files: Record<string, string | null> = {};
	for (const name of s.show ?? []) {
		const file = path.join(cwd, name);
		files[name] = fs.existsSync(file) ? `${(fs.statSync(file).mode & 0o111).toString(8)}:${fs.lstatSync(file).isSymbolicLink() ? "link" : "file"}:${fs.readFileSync(file).toString("base64")}` : null;
	}
	lines.push(JSON.stringify({ name: s.name, settings: s.settings ?? {}, tree: s.tree, steps, files }));
}
fs.writeFileSync(out, `${lines.join("\n")}\n`);
console.log(`${lines.length} scenarios, ${SCENARIOS.reduce((n, s) => n + s.steps.length, 0)} steps`);
process.exit(0);
