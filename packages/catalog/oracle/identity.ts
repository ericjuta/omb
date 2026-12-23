/**
 * Upstream asks some services in the name of their own clients; omb asks in its own. Every oracle
 * passes what it records through `inOwnName`, so that a fixture holds what omb should send. The table
 * is by name and by the value that upstream sends: another value of the same name stays as it is.
 */
const VERSION = "19.8.11";
const AGENT = `omb/${VERSION}`;

/** Name (lower case), upstream's value, and omb's; without one omb leaves the name out. */
const TABLE: [name: string, theirs: RegExp, ours?: string][] = [
	["user-agent", /^(copilot\/1\.0\.82|KimiCLI\/1\.0|Cline\/3\.0\.58|Kiro-CLI|aws-sdk-rust\/.*|omp\/19\.8\.11)$/, AGENT],
	["x-amz-user-agent", /^aws-sdk-rust\//],
	["editor-version", /^copilot\/1\.0\.82$/, AGENT],
	["copilot-integration-id", /^copilot-developer-cli$/],
	["copilot-harness-id", /^copilot-sdk$/],
	["x-msh-platform", /^kimi_cli$/],
	["http-referer", /^https:\/\/cline\.bot$/],
	["x-title", /^Cline$/],
	["x-is-multiroot", /^false$/],
	["x-client-type", /^cline-sdk$/],
	["x-client-version", /^3\.0\.58$/],
	["x-platform", /^linux$/],
	["x-platform-version", /^3\.0\.54$/],
	["x-core-version", /^0\.0\.79$/],
	["x-cursor-client-type", /^cli$/, "omb"],
	["x-cursor-client-version", /./, VERSION],
	["originator", /^omp$/, "omb"],
	["idename", /^(devin-cli|chisel)$/, "omb"],
	["idetype", /^chisel$/],
	["ideversion", /^(3000\.12\.57|0\.0\.0-dev)$/, VERSION],
	["extensionname", /^chisel$/, "omb"],
	["extensionversion", /^(3000\.12\.57|0\.0\.0-dev)$/, VERSION],
];

/** The same in Devin's `Metadata`, field 1 of a request: ide 1 and 7, extension 12 and 2. */
function inDevinRequest(text: string): string {
	const bytes = Buffer.from(text.slice("base64:".length), "base64");
	const fields = (data: Buffer, change: (field: number, value: Buffer) => Buffer): Buffer => {
		const out: Buffer[] = [];
		for (let at = 0; at < data.length; ) {
			const tag = data[at]!;
			// The metadata comes first, and all of it is short; what follows stays.
			if ((tag & 7) !== 2 || data[at + 1]! > 127) return Buffer.concat([...out, data.subarray(at)]);
			const end = at + 2 + data[at + 1]!;
			const value = change(tag >> 3, data.subarray(at + 2, end));
			out.push(Buffer.from([tag, value.length]), value);
			at = end;
		}
		return Buffer.concat(out);
	};
	const ours: Record<number, string> = { 1: "omb", 7: VERSION, 12: "omb", 2: VERSION };
	const changed = fields(bytes, (field, value) => (field === 1 ? fields(value, (inner, old) => (ours[inner] ? Buffer.from(ours[inner]) : old)) : value));
	return `base64:${changed.toString("base64")}`;
}

/** A copy of JSON data with omb's identity in the place of the one that upstream sends. */
export function inOwnName(value: any): any {
	if (Array.isArray(value)) return value.map(inOwnName);
	if (typeof value === "string") return value.replaceAll('"origin":"KIRO_CLI"', '"origin":"omb"');
	if (value === null || typeof value !== "object") return value;
	const out: Record<string, unknown> = {};
	const devin = typeof value.url === "string" && value.url.endsWith("/GetCliModelConfigs");
	for (const [key, inner] of Object.entries(value)) {
		const name = key.toLowerCase();
		const entry = typeof inner === "string" ? TABLE.find(([known, theirs]) => known === name && theirs.test(inner)) : undefined;
		if (entry) {
			if (entry[2] !== undefined) out[key] = entry[2];
		} else if (name === "anthropic-beta" && typeof inner === "string") out[key] = inner.replace("claude-code-20250219,", "");
		else if (devin && key === "body" && typeof inner === "string" && inner.startsWith("base64:")) out[key] = inDevinRequest(inner);
		else out[key] = inOwnName(inner);
	}
	return out;
}
