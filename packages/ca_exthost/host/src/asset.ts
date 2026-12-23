/** Upstream data files omb already carries, read from it instead of being bundled twice. */
import { createHash } from "node:crypto";
import { callSync } from "./host";

/** The parsed JSON of asset `name`; throws when omb's bytes are not the ones the bundle was built with. */
export function asset(name: string, sha256: string): any {
	const { text } = callSync("asset", { name, sha256 }) as { text: string };
	const actual = createHash("sha256").update(text).digest("hex");
	if (actual !== sha256) throw new Error(`Asset ${name} from omb has SHA-256 ${actual}, but this host was built with ${sha256}`);
	return JSON.parse(text);
}
