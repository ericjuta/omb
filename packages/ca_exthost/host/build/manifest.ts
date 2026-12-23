/** Hashes that tie the committed bundle to the files it was built from. */
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

export function sha256(data: string | Uint8Array): string {
	return crypto.createHash("sha256").update(data).digest("hex");
}

interface Manifest {
	readonly note: string;
	readonly files: Record<string, string>;
}

/** Everything that decides the bundle's bytes, and what the build writes. */
function trackedFiles(hostDir: string): string[] {
	const files = ["bun.lock", "upstream.json"];
	for (const dir of ["build", "src", "dist"]) {
		for (const entry of fs.readdirSync(path.join(hostDir, dir), { recursive: true, withFileTypes: true })) {
			if (!entry.isFile()) continue;
			const file = path.relative(hostDir, path.join(entry.parentPath, entry.name));
			if (file !== path.join("dist", "manifest.json")) files.push(file);
		}
	}
	return files.sort();
}

export function currentHashes(hostDir: string): Record<string, string> {
	return Object.fromEntries(trackedFiles(hostDir).map(file => [file, sha256(fs.readFileSync(path.join(hostDir, file)))]));
}

export function writeManifest(hostDir: string): void {
	const manifest: Manifest = {
		note: "Written by build/build.ts; checked by build/check.ts. Do not edit.",
		files: currentHashes(hostDir),
	};
	fs.writeFileSync(path.join(hostDir, "dist", "manifest.json"), `${JSON.stringify(manifest, null, "\t")}\n`);
}

/** What no longer matches the manifest; empty when the bundle is current. */
export function manifestProblems(hostDir: string): string[] {
	const { files } = JSON.parse(fs.readFileSync(path.join(hostDir, "dist", "manifest.json"), "utf8")) as Manifest;
	const now = currentHashes(hostDir);
	const problems: string[] = [];
	for (const file of new Set([...Object.keys(files), ...Object.keys(now)])) {
		if (files[file] === now[file]) continue;
		problems.push(files[file] === undefined ? `${file}: added` : now[file] === undefined ? `${file}: removed` : `${file}: changed`);
	}
	return problems.sort();
}
