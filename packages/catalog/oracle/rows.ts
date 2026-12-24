/**
 * Records what upstream says about rows beyond building them. `fixtures/rows.txt` has a kind, its
 * input as JSON and the result, as JSON or as its hash, on each line.
 *
 *     scripts/offline HOME=<scratch> OMP=<oh-my-pi checkout> bun packages/catalog/oracle/rows.ts [count] [seed] [file]
 */
import * as path from "node:path";
import { canonical, digest, FIXED_NOW, random, upstream } from "./common";
import { withoutClaudeCode } from "./identity";

Date.now = () => FIXED_NOW;
const models = await upstream("models");
const { resolveCatalogPolicy } = await upstream("compat/catalog-policy");
const window = await upstream("compat/context-window");
const endpoint = await upstream("compat/catalog-endpoint");
const limits = await upstream("compat/output-limits");
const size = await upstream("compat/request-size");
const side = await upstream("compat/side-turn-cache");
const carry = await upstream("compat/reasoning-carry");
const image = await upstream("compat/image-tokenization");
const collapse = await upstream("compat/collapse");
const thinking = await upstream("model-thinking");
const { resolveDelegationBias } = await upstream("compat/delegation");
const { resolveJudgmentImageInput } = await upstream("compat/judgment-images");
const { resolveJudgmentQuestionsMax } = await upstream("compat/judgment-questions");
const { resolvePromptCacheLookback } = await upstream("compat/prompt-cache-lookback");
const { isPromptCachePersistent } = await upstream("compat/prompt-cache-persistent");
const { promptCacheRefresh } = await upstream("compat/prompt-cache-refresh");
const { resolveRequestCompression } = await upstream("compat/request-compression");
const { resolveResponsesWebSocketPreference } = await upstream("compat/responses-websocket");
const { resolveThinkingReplayTokens } = await upstream("compat/thinking-replay");
const { hasModelScopedEffortLadder, resolveDiscoveryApi, resolveSamplingParameters } = await upstream("compat/resolve");

const count = Number(process.argv[2] ?? 300);
const { next, pick, chance } = random(Number(process.argv[3] ?? 11));
const file = process.argv[4] ?? path.join(import.meta.dir, "../fixtures/rows.txt");
const providers = models.getBundledProviders() as string[];
const rows = providers.flatMap(p => models.getBundledModels(p)) as any[];
const urls = [...new Set(rows.map(row => row.baseUrl))].filter(Boolean) as string[];
const efforts = ["minimal", "low", "medium", "high", "xhigh", "max", "persistent"];
const lines: string[] = [];
const orNull = (value: unknown) => value ?? null;
const attempt = (run: () => unknown) => {
	try {
		return orNull(run());
	} catch (error) {
		return `!${(error as Error).message}`;
	}
};

for (let i = 0; i < count; i++) {
	const row = pick(rows);
	const url = chance(50) ? row.baseUrl : pick(urls);
	const other = pick(rows);
	const picture = { width: 1 + next(chance(50) ? 5000 : 300), height: 1 + next(chance(50) ? 5000 : 300) };
	const rule = image.resolveImageTokenization(row);
	const details = [undefined, "low", "high", "original"];
	lines.push(["model", JSON.stringify([row.provider, row.id, url, other.provider, other.id, picture]), canonical({
		policy: digest(resolveCatalogPolicy(row)), window: orNull(window.resolveMaxContextWindow(row)), clamp: window.clampCodexContextWindow(row, 700000),
		endpoint: endpoint.isCatalogEndpointUrl(row, url), limit: limits.supportsOutputTokenLimit(row), headway: orNull(limits.outputFitHeadway(row)),
		images: [orNull(size.resolveImageCountBudget(row, true)), orNull(size.resolveImageCountBudget(row, false)), orNull(size.resolveInlineImageByteBudget(row, true)), orNull(size.resolveRequestBodyByteLimit(row, true))],
		audio: orNull(size.resolveDecodedAudioBudget(row)), side: [side.resolveSideTurnCache(row), side.canCacheTurnEndHandoff(row)],
		carry: attempt(() => [carry.portableReasoningIdentity(row.provider, row.api, row.id) !== undefined, carry.carriesReasoning({ provider: other.provider, api: other.api, model: row.id }, row)]),
		tokens: rule ? details.map(d => image.imageTokens(rule, picture, d)) : null, delivered: rule ? details.map(d => orNull(image.deliveredImageSize(rule, picture, d))) : null,
		bias: resolveDelegationBias(row), judge: orNull(resolveJudgmentImageInput(row)), questions: orNull(resolveJudgmentQuestionsMax(row)),
		lookback: orNull(resolvePromptCacheLookback(row)), persistent: isPromptCachePersistent(row), refresh: orNull(promptCacheRefresh(row)),
		encodings: orNull(resolveRequestCompression(row, url)?.encodings), websocket: resolveResponsesWebSocketPreference(row, true), replay: resolveThinkingReplayTokens(row),
		scoped: hasModelScopedEffortLadder(row), discovery: attempt(() => resolveDiscoveryApi(row, other.provider)), sampling: orNull(resolveSamplingParameters(row)),
		clamped: efforts.map(e => orNull(thinking.clampThinkingLevelForModel(row, e))), wire: [undefined, ...efforts].map(e => thinking.resolveWireModelId(row, e)),
		adaptive: efforts.map(e => attempt(() => thinking.mapEffortToAnthropicAdaptiveEffort(row, e))), google: efforts.map(e => attempt(() => thinking.mapEffortToGoogleThinkingLevel(e, row))),
		least: orNull(thinking.minimumSupportedEffort(row)), usual: orNull(thinking.defaultSupportedEffort(row)),
	})].join("\t"));
}

/** Lists as hosts send them: a model's tiers under ids of their own, beside collapsed rows. */
const marks = ["-thinking", "-low", "-medium", "-high", "-xhigh", "-max", "-none", "-minimal", "-low-fast", "-high-fast", "-extra-high", "-fast"];
const bases = ["cursor-grok-4.8", "grok-5", "gpt-5.6-luna", "claude-opus-5", "composer-3", "foo", "gemini-3.7-flash", "qwen3-next"];
// Fields of a built row that a spec has no place for.
const own = ["identity", "requiresGlyphTokenization", "toolSchemasInContext", "replaysCursorThinkingFromContent", "requiresCursorToolSchemaProjection", "requiresToolResultImageHoisting", "supportsAssistantPrefill"];
const strip = ({ compat, compatConfig, ...rest }: any) => {
	for (const key of own) delete rest[key];
	return { ...rest, compat: compatConfig };
};
for (let i = 0; i < count / 12; i++) {
	const list: any[] = [];
	const provider = chance(45) ? "cursor" : chance(50) ? "devin" : pick(providers);
	const listed = rows.filter(row => row.provider === provider);
	for (let n = 1 + next(3); n > 0; n--) {
		const collapsedRow = pick(listed);
		const base = chance(50) ? pick(bases) : collapsedRow.id;
		const template = strip(pick(listed));
		if (chance(60)) list.push(strip(structuredClone(collapsedRow)));
		if (chance(30)) list.push({ ...structuredClone(template), id: base, name: base });
		const routed = Object.values(collapsedRow.thinking?.effortRouting ?? {}) as string[];
		for (const id of [...routed.filter(() => chance(60)), ...marks.filter(() => chance(30)).map(mark => base + mark)]) {
			const row = { ...structuredClone(template), id, name: chance(50) ? id : `Name ${id.split("-").pop()}`, thinking: undefined, requestModelId: undefined, priorityLane: undefined };
			if (chance(20)) row.reasoning = false;
			if (chance(20) && provider === "cursor") row.cursorMaxMode = chance(50);
			if (chance(8)) row.contextWindow = 100000 + next(3);
			if (chance(8)) row.cost = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 };
			if (chance(10)) row.compactionModel = pick([`${provider}/${base}-high`, `${base}-thinking`, "none"]);
			list.push(row);
		}
	}
	const input = JSON.parse(JSON.stringify(list));
	lines.push(["collapse", JSON.stringify(withoutClaudeCode(input)), digest(collapse.collapseVariants(structuredClone(input)))].join("\t"));
	if (process.env.FULL) lines[lines.length - 1] = ["collapse", JSON.stringify(withoutClaudeCode(input)), canonical(collapse.collapseVariants(structuredClone(input)))].join("\t");
}
for (const provider of ["cursor", "devin", "google", "openai", "zz"]) {
	for (const name of ["opus", "GPT", "grok-5-high", "cursor-grok-4.8-medium", " claude-opus-5-low ", "codex", "gemini-3.7-flash", "grok-4.5", "none"]) {
		lines.push(["alias", JSON.stringify([provider, name]), canonical({
			family: orNull(collapse.reviewedVariantFamilyId(provider, name)), tier: collapse.isReviewedTierVariantWireId(provider, name), sources: collapse.reviewedCollapseTable(provider) ? collapse.getVariantAliasSources(provider, "cursor-grok-4.8").slice(0, 4) : null,
		})].join("\t"));
	}
}
await Bun.write(file, `${lines.join("\n")}\n`);
