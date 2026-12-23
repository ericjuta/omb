/** Hashes that tie the committed files to what they were built from. */
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

export const MANIFEST = "dist/manifest.json";

export function sha256(data: Uint8Array): string {
	return crypto.createHash("sha256").update(data).digest("hex");
}

/** Hashes of what decides the output. Names are relative to `client/`. */
export function sourceHashes(clientDir: string): Record<string, string> {
	const files = ["bun.lock", "upstream.json", ...fs.readdirSync(path.join(clientDir, "build")).map(name => `build/${name}`)];
	return hashes(files.sort().map(file => [file, fs.readFileSync(path.join(clientDir, file))]));
}

export function hashes(files: Iterable<[string, Uint8Array]>): Record<string, string> {
	return Object.fromEntries([...files].map(([file, bytes]) => [file, sha256(bytes)]));
}
