/** The committed bundle: it belongs to the sources beside it and names nobody's machine. */
import { expect, test } from "bun:test";
import * as fs from "node:fs";
import * as path from "node:path";
import { manifestProblems } from "../build/manifest";
import { DISGUISE_STRINGS } from "../build/provider-rules";
import { hostDir } from "./fake-omb";

test("was built from these sources, rules and lock file", () => {
	expect(manifestProblems(hostDir)).toEqual([]);
});

test("is under the size limit and carries licence notices", () => {
	expect(fs.statSync(path.join(hostDir, "dist/host.js")).size).toBeLessThan(10_000_000);
	const notices = fs.readFileSync(path.join(hostDir, "dist/THIRD-PARTY-NOTICES.txt"), "utf8");
	for (const name of ["puppeteer-core", "axe-core", "@babel/parser"]) expect(notices).toContain(name);
});

test("contains nothing that passes for a provider's own client", () => {
	for (const file of ["host.js", "page-deps.js"]) {
		const text = fs.readFileSync(path.join(hostDir, "dist", file), "utf8");
		expect(DISGUISE_STRINGS.filter(string => text.includes(string))).toEqual([]);
	}
});
