/**
 * Records what upstream makes of the general options for Anthropic models.
 *
 *     cd <oh-my-pi checkout>/packages/ai
 *     <omb>/scripts/offline HOME=<scratch> XDG_CONFIG_HOME=<scratch>/c XDG_DATA_HOME=<scratch>/d XDG_STATE_HOME=<scratch>/s XDG_CACHE_HOME=<scratch>/h SCRATCH=<scratch> RECORD=1 bun --preload <omb>/packages/ai_anthropic/oracle/record-preload.ts <omb>/packages/ai_anthropic/oracle/simple.ts > <omb>/packages/ai_anthropic/fixtures/simple.txt
 */

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const from = (path: string) => import(`${process.cwd()}/${path}`);
const { streamSimple } = await from("src/stream.ts");
const { getBundledModels } = await from("../catalog/src/models.ts");

let mapped: any;
(globalThis as any).__recorded.stream = (_run: any, model: any, _context: any, options: any) => {
	mapped = { model, options };
	throw new Error("recorded");
};
const LEVELS = [undefined, "minimal", "low", "medium", "high", "xhigh", "max"];
const MORE: any[] = [{}, { maxTokens: 500 }, { maxTokens: 30000 }, { disableReasoning: true }, { hideThinkingSummary: true, thinkingTitles: true }, { thinkingTitles: true }, { thinkingProgressUpdates: true }, { thinkingBudgets: { high: 2000, low: 0, medium: 900 } }, { cacheReplay: true, maxTokens: 700 }, { toolChoice: "required" }, { toolChoice: { type: "function", name: "read" } }, { forceReasoningOff: true, maxTokens: 9 }];
const seen = new Set<string>();
const context = { messages: [{ role: "user", content: "hi", timestamp: 1 }] };
const ids = getBundledModels("anthropic").filter((m: any) => m.api === "anthropic-messages");
for (const m of ids) for (const reasoning of LEVELS) for (const more of MORE) {
	mapped = undefined;
	const simple = { ...more, ...(reasoning ? { reasoning } : {}) };
	let error: string | undefined;
	try { await streamSimple(m, context, { ...simple, apiKey: "sk-ant-api03-test", fetch: async () => new Response("") }).result(); } catch (e) { error = String((e as any)?.message ?? e); }
	const o = mapped?.options;
	const got = o ? { maxTokens: o.maxTokens, thinkingEnabled: o.thinkingEnabled, thinkingBudgetTokens: o.thinkingBudgetTokens, effort: o.effort, toolChoice: o.toolChoice, thinkingDisplay: o.thinkingDisplay, requestModelId: o.requestModelId } : null;
	const key = JSON.stringify([{ ...m, id: "", name: "", cost: 0, identity: 0, compat: 0, contextWindow: 0, releaseDate: 0 }.maxTokens, m.thinking, m.reasoning, simple]);
	if (seen.has(key)) continue;
	seen.add(key);
	console.log(JSON.stringify({ id: m.id, simple, got, error: got ? undefined : error }));
}
