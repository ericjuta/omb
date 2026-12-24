/**
 * Records every call that upstream's own tests make of the secret functions.
 *
 * S=<empty scratch directory>; mkdir -p $S/home; cp packages/ca_secrets/oracle/*.ts packages/ca_contract_data/oracle/{scratch_only,no_checks}.ts $S; cd $S
 * echo '{"private":true,"dependencies":{"@oh-my-pi/pi-coding-agent":"19.8.11"}}' > package.json && bun install
 * env -i PATH="$PATH" ORACLE_SCRATCH=$S HOME=$S/home TMPDIR=$S XDG_CONFIG_HOME=$S/home/c XDG_DATA_HOME=$S/home/d XDG_STATE_HOME=$S/home/s \
 *   XDG_CACHE_HOME=$S/home/h bun record_tests.ts <upstream checkout> upstream_tests.jsonl
 *
 * It copies the tests to the scratch directory and runs them without their checks: upstream's answers are the fixture.
 */
import "./scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { instrument } from "./instrument";
import { flush, save } from "./recorder";

const TESTS = ["secrets-obfuscator", "secrets-fast-paths", "secrets-prefilter", "secrets-provider-stream"];
const [checkout, out] = process.argv.slice(2) as [string, string];
const scratch = process.env.ORACLE_SCRATCH!;
instrument(scratch);
const root = path.join(scratch, "recorded-tests");
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(root);
const shim = path.join(scratch, "no_checks.ts");
// One line for each test.
const source = fs.readFileSync(shim, "utf8").replace("await body(() => {});", "await body(() => {}); (globalThis as any).__flush?.(name);").replace("for (const { body, scopes: around } of now)", "for (const { name, body, scopes: around } of now)");
fs.writeFileSync(shim, source);
(globalThis as any).__flush = flush;
const { run } = await import("./no_checks");
for (const test of TESTS) {
	const text = fs.readFileSync(path.join(checkout, "packages/coding-agent/test", `${test}.test.ts`), "utf8")
		.replaceAll('"bun:test"', JSON.stringify(shim))
		.replace(/"(?:\.\.\/)+src\/([^"]+)"/g, (_, module: string) => JSON.stringify(`@oh-my-pi/pi-coding-agent/${module}`));
	const file = path.join(root, `${test}.test.ts`);
	fs.writeFileSync(file, text);
	await import(file);
	console.log(`${test}: ${await run()}`);
	flush("outside a test");
}
console.log(`${save(out)} tests with calls`);
process.exit(0);
