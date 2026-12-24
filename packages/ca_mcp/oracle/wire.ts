/**
 * Records what upstream's manager, client and host say to `../fixtures/server.py`, and what its tools give, for
 * `live_tests.blood`, which does the same steps. `$S/upstream` is a copy of the oh-my-pi checkout with its packages. The
 * scratch home must be empty: a kept era or list saves upstream some of the requests.
 *
 * env -i PATH="$PATH" ORACLE_SCRATCH=$S HOME=$S/h XDG_CONFIG_HOME=$S/c XDG_DATA_HOME=$S/d XDG_STATE_HOME=$S/s XDG_CACHE_HOME=$S/x \
 *   bun --no-install wire.ts > ../fixtures/wire.json
 */
import "../../ca_discovery/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";

const SCRATCH = process.env.ORACLE_SCRATCH!;
const SRC = `${SCRATCH}/upstream/packages/coding-agent/src`;
// The modules come from a path that is known only at run time.
const { MCPManager } = await import(`${SRC}/mcp/manager.ts`);
const { disposeLocalMcpHost, localMcpHost } = await import(`${SRC}/mcp/host/local.ts`);
const SERVER = path.join(import.meta.dir, "../fixtures/server.py");
const work = path.join(SCRATCH, "project");
fs.mkdirSync(work, { recursive: true });

interface Tool {
	name: string;
	label: string;
	description: string;
	parameters: unknown;
	approval: unknown;
	strict: unknown;
	mcpToolName: string;
	execute(id: string, args: unknown, onUpdate: () => void, context: unknown): Promise<{ content: { text?: string }[]; details: unknown; isError?: boolean }>;
}

/** Ids differ between runs, the order of requests that run at the same time too. */
function told(log: string): string[] {
	const plain = (v: unknown): unknown => {
		if (Array.isArray(v)) return v.map(plain);
		if (typeof v !== "object" || v === null) return typeof v === "string" ? v.replaceAll(work, "@WORK@") : v;
		return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "id" || k === "requestId" || k === "progressToken" ? "@" : plain(x)]));
	};
	return fs.readFileSync(log, "utf8").trim().split("\n").map(line => JSON.stringify(plain(JSON.parse(line)))).sort();
}

const out: Record<string, unknown> = {};
for (const era of ["modern", "legacy"]) {
	const log = path.join(SCRATCH, `wire-${era}.jsonl`);
	fs.rmSync(log, { force: true });
	const manager = new MCPManager(work, undefined, undefined, localMcpHost());
	const context = { sessionManager: { getArtifactsDir: () => undefined, getCwd: () => work } };
	await manager.connectServers({ srv: { command: "python3", args: [SERVER, era, log, "odd", "ask"], env: { GIVEN: "yes" } } }, {}, undefined, 0);
	await manager.waitForStartup(0);
	for (let i = 0; i < 500 && !manager.getServerPrompts("srv")?.length; i++) await Bun.sleep(10);
	const tools: Tool[] = manager.getTools();
	const call = async (name: string, args: unknown) => {
		const tool = (manager.getTools() as Tool[]).find(t => t.mcpToolName === name);
		if (!tool) throw new Error(`no tool ${name}`);
		const result = await tool.execute("call", args, () => {}, context);
		return { content: result.content, details: result.details, isError: result.isError ?? false };
	};
	const results: Record<string, unknown> = {};
	for (const [name, args] of [["echo", { text: "hi ☃", note: "", i: "why" }], ["progress", { text: "" }], ["media", { text: "x" }], ["fail", { text: "x" }], ["structured", { text: "x" }]] as const) results[name] = await call(name, args);
	const variables = JSON.parse((await call("env", { text: "" })).content[0]?.text ?? "[]") as string[];
	const read = await manager.readServerResource("srv", "file:///a.txt");
	const prompt = await manager.executePrompt("srv", "greet", { who: "you" });
	const seen: Record<string, unknown> = {
		tools: tools.map(t => ({ name: t.name, label: t.label, description: t.description, parameters: t.parameters, approval: t.approval, strict: t.strict })),
		results, read, prompt, instructions: [...manager.getServerInstructions()], variables,
	};
	out[era] = seen;
	await manager.disconnectAll();
	await disposeLocalMcpHost();
	seen.told = told(log);
}
process.stdout.write(`${JSON.stringify(out).replaceAll(work, "@WORK@")}\n`);
process.exit(0);
