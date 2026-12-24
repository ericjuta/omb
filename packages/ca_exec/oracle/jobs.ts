/** Records the names upstream gives to background jobs, and what it keeps of their output. */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import * as id from "@oh-my-pi/pi-coding-agent/async/job-id";
import { formatAsyncJobLabel } from "@oh-my-pi/pi-coding-agent/async/job-manager";
import { LineJournal } from "@oh-my-pi/pi-coding-agent/async/job-output";
import { Dice } from "../../ca_contract_data/oracle/calls";

const dice = new Dice(97);
const lines: string[] = [];
const say = (name: string, args: unknown[], result: unknown) => lines.push(`${name}\t${JSON.stringify(args)}\t${JSON.stringify(result) ?? "null"}`);

const words = [
	"git", "-C", "/w", "status", "cargo", "+nightly", "build", "run", "bun", "npm", "uv", "python3", "-m", "pytest", "./scripts/run-ci.sh", "a/b/foo.test.ts", "env", "-u", "X", "A=1", "timeout", "-s", "TERM", "30s", "5",
	"nice", "-n", "10", "sudo", "-E", "ionice", "-c", "2", "stdbuf", "-oL", "-o", "L", "nohup", "setsid", "time", "exec", "command", "caffeinate", "bash", "-lc", "sh", "'cd /tmp && npm run lint'", "\"make test\"", "for", "if", "{", "[[",
	"cd", "set", "-e", "export", "source", ".", "true", ":", "!", "&&", "||", ";", "|", "&", "\n", "#", "# note", "(", ")", ">", "2>&1", "&>", ">out", "2>/dev/null", "<<<", "\\\n", "\\", "'", "\"", "--", "--cwd", "https://x.io/a", "s/a/b/",
	"a=b", "$x", "`date`", "*.ts", "é", "Ünï", "一二", "make", "sleep", "0.5s", "12", "gh", "pr", "x.py", "/", "a_b-c", "verylongcommandnamehere", "deno", "task", "it's", "\t", "İ",
];
const commands = Array.from({ length: 4000 }, () => Array.from({ length: 1 + dice.below(9) }, () => dice.pick(words)).join(dice.pick([" ", " ", " ", "", "  "])));
for (const command of [...(JSON.parse(fs.readFileSync(path.join(import.meta.dir, "commands.json"), "utf8")) as string[]), ...commands]) {
	say("bash", [command], id.deriveBashJobSlug(command));
	if (dice.below(5) === 0) { const long = command.repeat(1 + dice.below(4)); say("label", [long], formatAsyncJobLabel(long)); }
}
const title = () => dice.text(["the", "of", "Parse", "JSON", " ", " ", "-", "_", "logs", "é", "42", "a", "and", "/", "averyveryverylongword", "."], 9);
for (let i = 0; i < 600; i++) {
	const text = title();
	say("text", [text], id.deriveTextSlug(text));
	say("eval", [text, true], id.deriveEvalJobSlug(text, "python"));
	say("slug", [text], id.sanitizeJobSlug(text) ?? null);
	const kind = dice.pick(["bash", "task", "eval", "extension"] as const);
	const command = dice.below(2) ? dice.pick(commands) : null;
	say("job", [kind, text, command], id.deriveJobSlug(kind, text, command ?? undefined));
}

// Pushes as [text, times]; then pages.
for (let i = 0; i < 400; i++) {
	const journal = new LineJournal();
	const pushes = Array.from({ length: 1 + dice.below(8) }, (): [string, number] => [
		dice.text(["a", "line", "\n", "\n", "\r", "\r\n", "\t", "\x1b[31m", "\x1b]0;t\x07", "é🌎", "\u0001", ...(dice.below(30) ? [] : ["\0"])], 8), dice.below(6) ? 1 : dice.pick([1000, 60_000, 300_000]),
	]);
	for (const [text, times] of pushes) journal.push(text.repeat(times));
	if (dice.below(3) === 0) journal.end();
	const { modified: _, ...info } = journal.info();
	const reads = [];
	for (let k = 0; k < 4; k++) {
		const request = { from: dice.below(2) ? 1 + dice.below(5) : Math.max(1, info.lines - dice.below(9)), max: dice.below(6), newest: dice.below(2) === 0 };
		const { clipped: _c, ...page } = journal.readLines(request);
		reads.push([request, { ...page, lines: page.lines.map(l => (l.length > 90 ? `${l.length} units` : l)) }]);
	}
	say("journal", [pushes, info.open, reads.map(r => r[0])], [info, reads.map(r => r[1])]);
}

await Bun.write(path.join(process.argv[2]!, "jobs.txt"), `${lines.join("\n")}\n`);
console.log(`jobs.txt: ${lines.length} calls`);
process.exit(0);
