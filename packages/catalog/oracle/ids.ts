/**
 * Records what upstream derives from ids, and what it charges. `fixtures/ids.txt` has a kind, its
 * input as JSON and the result as JSON on each line.
 *
 *     scripts/offline HOME=<scratch> OMP=<oh-my-pi checkout> bun packages/catalog/oracle/ids.ts [count] [seed] [file]
 */
import * as path from "node:path";
import { canonical, FIXED_NOW, random, upstream } from "./common";

const id = await upstream("identity/id");
const reference = await upstream("identity/reference");
const metrics = await upstream("identity/metrics");
const { getBundledModelReferenceIndex } = await upstream("identity/bundled");
const { preferredDialect } = await upstream("identity/dialect");
const { collapseVariantId, billingVariantPlain, frontierMarkerPlain, routingVariantPlain, classifyModel } = await upstream("compat/taxonomy");
const { resolveModelTokenizer } = await upstream("model-tokenizer");
const fireworks = await upstream("fireworks-model-id");
const cline = await upstream("cline-pass-model-id");
const behavior = await upstream("compat/behavior");
const { cleanModelName } = await upstream("utils");
const models = await upstream("models");

const count = Number(process.argv[2] ?? 400);
const { next, pick, chance } = random(Number(process.argv[3] ?? 7));
const file = process.argv[4] ?? path.join(import.meta.dir, "../fixtures/ids.txt");
const providers = models.getBundledProviders() as string[];
const rows = providers.flatMap(p => models.getBundledModels(p)) as any[];
const lines: string[] = [];
const record = (kind: string, input: unknown, output: unknown) =>
	lines.push([kind, JSON.stringify(input), output === undefined ? "null" : canonical(output)].join("\t"));
const orNull = (value: unknown) => value ?? null;

const fronts = ["[Kiro] ", "【官】", "[a][b] ", "vendor/", "@modal/", "us-gov.anthropic.", "global.", " ", "models/", "[x [y] ", "[] ", "GPT-"];
const backs = [":cloud", "-cloud", " [假流]", "-high", "-thinking", "-20251001", "-v1:0", ":0", "-2025-08-05", "-1017", "-free", ":tee", "-maas", "-xhigh", " [z]", "-fp8", "\u00a0", "-wm", "-search", "【", "-latest"];
function anId(): string {
	let out = pick(rows).id as string;
	if (chance(35)) out = pick(fronts) + out;
	if (chance(35)) out += pick(backs);
	if (chance(12)) out += pick(backs);
	if (chance(8)) out = out.toUpperCase();
	if (chance(8)) out = out.replaceAll("-", " ");
	return out;
}

const index = getBundledModelReferenceIndex();
for (let i = 0; i < count; i++) {
	const it = anId();
	const provider = chance(70) ? pick(providers) : "zz";
	const found = reference.resolveModelReference(it, index);
	record("id", [provider, it], {
		segments: id.getModelLikeIdSegments(it), alias: orNull(id.getScopedIdSuffixAlias(it)), brackets: id.getBracketStrippedModelIdCandidates(it),
		candidates: reference.getReferenceCandidateIds(it), reference: found ? `${found.provider}/${found.id}` : null,
		dialect: preferredDialect(it), collapse: collapseVariantId(provider, it), billing: orNull(billingVariantPlain(it)),
		frontier: orNull(frontierMarkerPlain(it)), routing: orNull(routingVariantPlain(provider, it)), identity: classifyModel(provider, it, { lenient: true }),
		tokenizer: orNull(resolveModelTokenizer(it, provider)), name: cleanModelName(it),
		wire: [fireworks.toFireworksPublicModelId(it), fireworks.toFireworksWireModelId(it), fireworks.toFirepassWireModelId(it), fireworks.toFireworksBaseModelId(it), cline.toClinePassWireModelId(it), cline.toClinePassPublicModelId(it)],
	});
}
const excluded = JSON.stringify(rows.length) && [...new Set([...providers, "wandb", "zz", "litellm"])];
for (const provider of excluded) {
	const own = rows.filter(row => row.provider === provider).map(row => row.id as string);
	const some = [...own.slice(0, 3), ...own.slice(-3), "gpt-5.6-sol", "composer-2.5", "grok-4.5", "x-tts", "text-embedding-3", "claude-fable-5", "anthropic/claude-opus-5", "nova-spark", "duo-chat-gpt-5-codex"];
	record("provider", [provider, some], {
		responses: some.map(m => behavior.isLikelyOpenAIResponsesId(m.toLowerCase())), quota: some.map(m => orNull(behavior.quotaTierFor(provider, m))),
		labels: behavior.quotaTierLabels(provider), offset: orNull(behavior.retryResetTimezoneOffsetFor(provider)), route: some.map(m => orNull(behavior.apiRouteFor(provider, m))),
		exact: behavior.apiRouteExactModelIds(provider), limits: some.map(m => orNull(behavior.modelLimitsFor(provider, m))),
		excluded: some.map(m => behavior.isExcludedModel(provider, m)), retired: behavior.isRetiredProvider(provider), bare: behavior.isBareIdReferenceProvider(provider),
		plan: some.map(m => orNull(behavior.planRequirementFor(provider, m))), peer: some.map(m => orNull(behavior.pricingPeerFor(provider, m))),
		cursor: some.map(m => behavior.cursorModelParameters(m).map((p: any) => ({ id: p.id, value: p.value }))),
	});
}
const scored = rows.filter(row => metrics.catalogMetricsOf(row));
const metricIndex = new metrics.CatalogMetricsIndex(scored.filter((_: unknown, i: number) => i % 2 === 0));
for (let i = 0; i < count; i++) {
	const row = { ...pick(rows) };
	if (chance(50)) row.id = anId();
	row.identity = classifyModel(row.provider, row.id, { lenient: true });
	const found = metricIndex.resolve(row);
	record("metrics", [row.provider, row.id], found ? { int: found.int, tps: found.tps } : null);
}
const priced = rows.filter(row => row.cost.timeBased || row.cost.longContext);
for (let i = 0; i < count; i++) {
	const row = chance(70) ? pick(priced) : pick(rows);
	const usage: any = { input: next(400000), output: next(9000), cacheRead: next(300000), cacheWrite: next(50000), totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
	if (chance(30)) usage.cttl = { ephemeral5m: next(20000), ephemeral1h: next(20000) };
	if (chance(20)) usage.orchestration = { input: next(1000), cacheRead: next(90000), output: next(100) };
	const at = FIXED_NOW + (next(2_000_000) - 1_000_000) * 60_000 + next(60_000);
	record("cost", [row.provider, row.id, usage, at], {
		cost: { ...models.calculateUsageCost(row.cost, structuredClone(usage), at) }, uncached: models.calculateUncachedInputCost(row.cost, usage.input, at),
		period: orNull(models.getTimeBasedPricingPeriod(row.cost, at)), next: orNull(models.getNextTimeBasedPricingTransition(row.cost, at)),
		rates: (({ input, output, cacheRead, cacheWrite }) => ({ input, output, cacheRead, cacheWrite }))(models.getEffectiveTokenCost(row.cost, at)),
	});
}
await Bun.write(file, `${lines.join("\n")}\n`);
