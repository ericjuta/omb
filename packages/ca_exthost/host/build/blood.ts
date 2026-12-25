/**
 * Writes ../host_data.blood: the bundle and the data files it asks for, packed, because Blood cannot embed files.
 *
 *   bun build/blood.ts [--check]
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { deflateSync } from "node:zlib";
import { sha256 } from "./manifest";
import { hostDir, pin } from "./tree";

const target = path.join(hostDir, "../host_data.blood");
const catalog = path.join(hostDir, "../../catalog");
const files: [constant: string, file: string][] = [
	["HOST_JS", path.join(hostDir, "dist/host.js")],
	["MODELS_JSON", path.join(catalog, "models.json")],
	["RULES_JSON", path.join(catalog, "rules.json")],
];

let text = `/// The extension host's program and the data files it asks for: Base64 of a zlib stream, because Blood cannot embed files.
/// Written by \`host/build/blood.ts\`; do not edit.
namespace omb_ca_exthost

/// The Bun that the bundle was built and tested with.
const HOST_BUN: str = ${JSON.stringify(pin.bun)}
`;
for (const [constant, file] of files) {
	const bytes = fs.readFileSync(file);
	const asset = pin.assets[path.basename(file)];
	if (asset && asset.sha256 !== sha256(bytes)) throw new Error(`${path.basename(file)} differs from the hash in upstream.json`);
	text += `
const ${constant}_BYTES: u64 = ${bytes.length}
const ${constant}_SHA256: str = "${sha256(bytes)}"
const ${constant}: str = "${deflateSync(bytes, { level: 9 }).toString("base64")}"
`;
}
if (process.argv.includes("--check")) {
	if (!fs.existsSync(target) || fs.readFileSync(target, "utf8") !== text) {
		console.error("host_data.blood is out of date; run build/blood.ts");
		process.exit(1);
	}
	console.log("host_data.blood matches the bundle.");
} else {
	fs.writeFileSync(target, text);
	console.log(`host_data.blood ${Buffer.byteLength(text)} bytes`);
}
