/**
 * Builds dist/ and ../client_data*.blood from the pinned upstream commit. See ../README.md.
 *
 *   bun build/build.ts [--upstream <checkout>] [--tree <directory for the prepared copy>]
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { bundle } from "./bundle";
import { clientDir, prepareTree } from "./tree";

const tree = prepareTree();
try {
	const files = await bundle(tree);
	fs.rmSync(path.join(clientDir, "dist"), { recursive: true, force: true });
	fs.mkdirSync(path.join(clientDir, "dist"));
	for (const [name, bytes] of files) {
		fs.writeFileSync(path.join(clientDir, name), bytes);
		console.log(`${name} ${bytes.length} bytes`);
	}
} finally {
	tree.dispose();
}
