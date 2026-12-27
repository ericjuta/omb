/**
 * Records which words upstream takes as a command instead of a prompt: the names in its table, and where a command line goes, for
 * every flag that upstream knows with a command behind it. See ../PARITY.md for how to run it.
 */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import { BOOLEAN_FLAGS, OPTIONAL_FLAGS, STRING_SETTERS } from "@oh-my-pi/pi-coding-agent/cli/flag-tables";
import { extractProfileFlags } from "@oh-my-pi/pi-coding-agent/cli/profile-bootstrap";
import { commands, reservedTopLevelWordMessage, resolveCliArgv } from "@oh-my-pi/pi-coding-agent/cli-commands";

/** The command, `""` for the normal start, `help` for what the runner answers itself, or why upstream stops. */
function route(argv: string[]): string {
	let rest: string[];
	try {
		rest = extractProfileFlags(argv).argv;
	} catch {
		return "!profile";
	}
	if (reservedTopLevelWordMessage(rest)) return "!reserved";
	const to = resolveCliArgv(rest);
	if ("error" in to) return "!error";
	if (["--help", "-h", "--version", "-v", "help"].includes(rest[0]!)) return "help";
	return to.argv.length === rest.length + 1 && to.argv.slice(1).every((word, i) => word === rest[i]) ? "" : to.argv[0]!;
}

const names = commands.flatMap(c => [c.name, ...(c.aliases ?? [])]);
const reserved = ["extensions", "list", "remove", "uninstall", "marketplace", "discover", "upgrade", "enable", "disable"];
const lines: string[][] = [[], ["help"], ["help", "stats"], ["--help", "stats"], ["-p", "--help", "stats"], ["@stats"], ["-", "stats"], ["", "stats"], ["Stats"], ["stats for today"], ["fix", "stats"], ["--model", "x", "fix", "stats"]];
for (const name of names) lines.push([name], [name, "x"], ["-p", name], ["--", name], ["-p", "--", name], ["--profile", "w", name], ["--profile=w", "-p", name], [name, "--profile", "w"]);
for (const word of reserved) lines.push([word], [word, "x"], [word, "x@y"], [word, "-p"], [word, "add", "x"], ["-p", word], ["--", word], ["--profile", "w", word]);
for (const flag of [...Object.keys(STRING_SETTERS), ...Object.keys(OPTIONAL_FLAGS), ...Object.keys(BOOLEAN_FLAGS), "--profile", "--alias", "--nope", "-z"]) {
	lines.push([flag, "stats"], [flag, "x", "stats"], [flag, "-p", "stats"], [flag, "", "stats"], [flag, "--", "stats"], [flag, "--profile", "w", "stats"], [flag, "--profile=w", "-p", "stats"], [flag, "x", "--alias", "w", "stats"]);
	if (flag.startsWith("--")) lines.push([`${flag}=x`, "stats"], [`${flag}=`, "stats"]);
}
const seen = new Set<string>();
const cases = lines.filter(l => !seen.has(JSON.stringify(l)) && seen.add(JSON.stringify(l))).map(l => ({ words: l, to: route(l) }));
fs.writeFileSync(process.env.OUT!, `{"names": ${JSON.stringify(names)},\n"reserved": ${JSON.stringify(reserved)},\n"cases": [\n${cases.map(c => JSON.stringify(c)).join(",\n")}\n]}\n`);
console.log(`${names.length} names, ${cases.length} command lines`);
