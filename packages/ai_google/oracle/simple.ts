/**
 * Records what upstream makes of the general options for Google models.
 *
 *     cd <scratch>/upstream/packages/ai
 *     <omb>/scripts/offline <as in record-preload.ts> RECORD=1 bun --preload <omb>/packages/ai_google/oracle/record-preload.ts <omb>/packages/ai_google/oracle/simple.ts > <omb>/packages/ai_google/fixtures/simple.txt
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
const MORE: any[] = [
	{}, { maxTokens: 500 }, { maxTokens: 30000 }, { disableReasoning: true }, { hideThinkingSummary: true, serviceTier: "flex" }, { thinkingBudgets: { high: 2000, low: 0, medium: -1, max: 900 } },
	{ toolChoice: "required" }, { toolChoice: { type: "function", name: "read" } }, { toolChoice: { type: "tool", name: "" } }, { forceReasoningOff: true, maxTokens: 9 }, { thinkingBudgets: { low: 5000 }, maxTokens: 1 },
];
const seen = new Set<string>();
const context = { messages: [{ role: "user", content: "hi", timestamp: 1 }] };
const PROVIDERS = ["google", "google-vertex", "google-ai-ultra", "ollama", "ollama-cloud"];
const APIS = ["google-generative-ai", "google-vertex", "google-interactions", "ollama-chat"];
const all = PROVIDERS.flatMap(p => { try { return getBundledModels(p); } catch { return []; } }).filter((m: any) => APIS.includes(m.api));
for (const m of all) for (const reasoning of LEVELS) for (const more of MORE) {
	mapped = undefined;
	const simple = { ...more, ...(reasoning ? { reasoning } : {}) };
	let error: string | undefined;
	try { await streamSimple(m, context, { ...simple, apiKey: "test-key", fetch: async () => new Response("") }).result(); } catch (e) { error = String((e as any)?.message ?? e); }
	const o = mapped?.options;
	const got = o ? { maxTokens: o.maxTokens, thinking: o.thinking, thinkingLevel: o.thinkingLevel, hideThinkingSummary: o.hideThinkingSummary, toolChoice: o.toolChoice, serviceTier: o.serviceTier, reasoning: o.reasoning, disableReasoning: o.disableReasoning } : null;
	const key = JSON.stringify([m.api, m.maxTokens, m.thinking, m.reasoning, simple]);
	if (seen.has(key)) continue;
	seen.add(key);
	console.log(JSON.stringify({ provider: m.provider, id: m.id, simple, got, error: got ? undefined : error?.replaceAll(m.id, "<id>") }));
}
