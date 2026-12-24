/**
 * Records what upstream makes of every bundled model. Each line of `fixtures/models.txt` is
 * `provider id decoded built`: hashes of the canonical JSON of the bundled row, and of
 * `buildModel(toModelSpec(row))` at a fixed time.
 *
 *     scripts/offline HOME=<scratch> OMP=<oh-my-pi checkout> bun packages/catalog/oracle/models.ts [--dump provider/id]
 */
import * as path from "node:path";
import { canonical, digest, FIXED_NOW, upstream } from "./common";

Date.now = () => FIXED_NOW;
const { getBundledModels, getBundledProviders } = await upstream("models");
const { buildModel } = await upstream("build");
const { toModelSpec } = await upstream("provider-models/bundled-references");

const dump = process.argv.indexOf("--dump");
const lines: string[] = [];
for (const provider of getBundledProviders()) {
	for (const model of getBundledModels(provider)) {
		const built = buildModel(toModelSpec(model));
		if (dump !== -1) {
			if (process.argv[dump + 1] === `${provider}/${model.id}`) console.log(`${canonical(model)}\n${canonical(built)}`);
			continue;
		}
		lines.push([provider, model.id, digest(model), digest(built)].join("\t"));
	}
}
if (dump === -1) await Bun.write(path.join(import.meta.dir, "../fixtures/models.txt"), `${lines.join("\n")}\n`);
