/**
 * What each provider's model manager is made with, for a few configurations.
 *
 *     scripts/offline HOME=<scratch> OMP=<oh-my-pi checkout> bun packages/catalog/oracle/managers.ts
 */
import * as path from "node:path";
import { canonical, digest, upstream } from "./common";

for (const name of ["LITELLM_BASE_URL", "MODAL_BASE_URL", "OTARI_BASE_URL", "BIFROST_BASE_URL"]) delete process.env[name];
const { PROVIDER_DESCRIPTORS } = await upstream("provider-models/descriptors");
const lines: string[] = [];
const configs = [
	{}, { apiKey: "k1" }, { apiKey: "k1", baseUrl: "https://x.test/v1" }, { baseUrl: "https://x.test/" },
	{ authenticated: true }, { authenticated: true, baseUrl: "https://bedrock-runtime.us-west-2.amazonaws.com" },
	{ apiKey: "gw-eu-abc.def" }, { apiKey: "sk-sp-abcdef" }, { apiKey: "https://eu.api.otari.ai/api/v1|tk_1" },
];
for (const d of PROVIDER_DESCRIPTORS) {
	for (const config of configs) {
		const o = d.createModelManagerOptions(config);
		const isWorkspace = o.cacheProviderId?.startsWith("gitlab-duo-agent:");
		const seen = {
			cache: isWorkspace ? "gitlab-duo-agent:*" : (o.cacheProviderId ?? o.providerId),
			whole: o.dynamicModelsAuthoritative === true, input: o.dynamicInputAuthoritative === true,
			reasoning: o.dynamicReasoningAuthoritative === true, cost: o.dynamicCostAuthoritative === true,
			drop: o.dropCachedModelIdsOnStaticMismatch ?? [], headers: o.restorableHeaderFallback ?? null,
			published: o.modelsDev !== undefined, discover: o.fetchDynamicModels !== undefined,
			statics: o.staticModels?.length ?? null, rows: digest(o.staticModels?.map((m: any) => [m.id, m.api, m.baseUrl]) ?? null),
		};
		lines.push(`${d.providerId}\t${canonical(config)}\t${canonical(seen)}`);
	}
	const e = { default: d.defaultModel, open: d.allowUnauthenticated === true, env: d.catalogDiscovery?.envVars ?? null };
	lines.push(`${d.providerId}\tentry\t${canonical(e)}`);
}
await Bun.write(path.join(import.meta.dir, "../fixtures/managers.txt"), `${lines.join("\n")}\n`);
