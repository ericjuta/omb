/** Fails when dist/ no longer belongs to the sources, lock file or rules beside it. Needs no checkout and no network. */
import * as path from "node:path";
import { manifestProblems } from "./manifest";

const problems = manifestProblems(path.resolve(import.meta.dir, ".."));
if (problems.length > 0) {
	console.error(`The committed bundle is out of date; run build/build.ts:\n${problems.map(p => `  ${p}`).join("\n")}`);
	process.exit(1);
}
console.log("The bundle matches its sources.");
