// Records what upstream's drafts say and commit, in repositories made with `git`.
//
//   scripts/offline [NAME=value ..] bun --no-install <this file, inside of the installed omp 19.8.11> <file to write> <scratch directory>
//
// A step is an array; `drafts_tests.blood` takes the same steps. Ids of objects become numbers in the order in which they
// appear. Commits before the first write of an agent are from 2020 and later ones from 2099, so that no result depends on how
// fast the machine is. The dice are seeded.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { commitSelection } from "@oh-my-pi/pi-coding-agent/commit/selective/apply";
import { createDraft, type Draft } from "@oh-my-pi/pi-coding-agent/commit/selective/draft";
import { ChangeJournal } from "@oh-my-pi/pi-coding-agent/commit/selective/journal";

type Step = (string | null | boolean | string[] | Record<string, unknown>)[];
const [target, scratch] = process.argv.slice(2);
let seed = 20261227;
const dice = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
const cases: { name: string; steps: Step[]; said?: string[] }[] = [];
const story = (name: string, ...steps: Step[]) => cases.push({ name, steps });

const git = (...args: string[]): Step => ["git", ...args];
const see = (...args: string[]): Step => ["see", ...args];
const seed_ = (files: Record<string, string>): Step[] => [...Object.entries(files).map(([f, t]): Step => ["write", f, t]), git("add", "-A"), git("commit", "-q", "-m", "seed")];
const after: Step[] = [see("ls-tree", "-r", "HEAD"), see("status", "--porcelain"), see("diff", "--cached"), see("log", "-1", "--format=%B")];

const LOG = "# Changelog\n\n## [Unreleased]\n\n### Fixed\n\n- Fixed an old bug\n";
const user = LOG.replace("### Fixed\n\n", "### Fixed\n\n- Fixed the theme flicker\n");
const shared: Step[] = [
	...seed_({ "CHANGELOG.md": LOG, "a.ts": "export const a = 1;\n", "b.ts": "export const b = 1;\n" }),
	["write", "b.ts", "export const b = 2;\n"], git("add", "b.ts"), ["write", "CHANGELOG.md", user],
	["edit", "a.ts", "export const a = 2;\n", "Main"], ["edit", "CHANGELOG.md", user.replace("### Fixed\n\n", "### Fixed\n\n- Fixed /commit\n"), "Main"],
	["edit", "parser.ts", "export function parse() {}\n", "ParserFix", "Main"],
];
story("the user's staged and unstaged work stays", ...shared, ["draft", "d", {}], ["show", "d", null], ["show", "d", "CHANGELOG.md"], ["diff", "d"],
	["commit", "d", { subject: "fix: a", body: ["- one", "- two"], fixes: [12, "#13", "o/r#14"] }], ...after, see("diff"), ["draft", "e", {}]);
story("scopes", ...shared, ["draft", "a", { agents: "ParserFix" }], ["draft", "b", { agents: "self" }], ["draft", "c", { agents: "*" }], ["draft", "d", { agents: ["ParserFix", "Main"] }], ["draft", "e", { agents: "Nobody" }],
	["draft", "f", { agents: "ParserFix", running: ["ParserFix", "Main"] }], ["draft", "g", { agents: "self", running: ["ParserFix"] }], ["commit", "a", { subject: "feat: added parser" }], ...after);
story("a staged line and a line of another beside the agent's in one file", ...seed_({ "f.txt": "1\n2\n3\n4\n5\n6\n7\n8\n9\n" }), ["write", "f.txt", "1\nstaged\n2\n3\n4\n5\n6\n7\n8\n9\n"], git("add", "f.txt"),
	["write", "f.txt", "1\nstaged\n2\n3\n4\n5\n6\n7\nunstaged\n8\n9\n"], ["edit", "f.txt", "1\nstaged\n2\n3\n4\nmine\n5\n6\n7\nunstaged\n8\n9\n", "Main"], ["draft", "d", {}], ["show", "d", null],
	["commit", "d", { subject: "fix: mine" }], ...after, see("diff"));
const long = (...more: [number, string][]) => Array.from({ length: 30 }, (_, i) => [`${i + 1}\n`, ...more.filter(([at]) => at === i + 1).map(([, t]) => `${t}\n`)].join("")).join("");
story("the same with room between them", ...seed_({ "f.txt": long() }), ["write", "f.txt", long([2, "staged"])], git("add", "f.txt"), ["write", "f.txt", long([2, "staged"], [28, "unstaged"])],
	["edit", "f.txt", long([2, "staged"], [15, "mine"], [28, "unstaged"]), "Main"], ["draft", "d", {}], ["show", "d", null], ["commit", "d", { subject: "fix: mine" }], ...after, see("diff"), ["draft", "e", {}]);
story("choosing", ...shared, ["draft", "d", {}], ["take", "d", { path: "CHANGELOG.md" }], ["take", "d", { path: "CHANGELOG.md", units: ["1a"] }], ["take", "d", { path: "CHANGELOG.md", units: ["7"] }], ["drop", "d", { path: "a.ts" }], ["show", "d", "a.ts"],
	["take", "d", { grep: "flicker|b = 2" }], ["take", "d", { grep: "nothing like it" }], ["take", "d", { path: "*.ts" }], ["drop", "d", { path: "**" }], ["take", "d", { path: "x/none.ts" }], ["take", "d", { path: "none*" }], ["take", "d", {}], ["take", "d", { units: ["1"] }],
	["only", "d", ["a.ts", "zzz"]], ["take", "d", { path: "a.ts" }], ["only", "d", ["*.md", "none"]], ["only", "d", ["none"]], ["only", "d", []], ["show", "d", "none"], ["take", "d", { path: "**" }], ["diff", "d"], ["commit", "d", { subject: "all" }], ...after);
story("ambiguous ends of paths", ...seed_({ "a/x.txt": "1\n", "b/x.txt": "1\n", "b/y.txt": "1\n" }), ["edit", "a/x.txt", "2\n", "Main"], ["edit", "b/x.txt", "2\n", "Main"], ["edit", "b/y.txt", "2\n", "Main"], ["draft", "d", {}], ["drop", "d", { path: "x.txt" }], ["drop", "d", { path: "y.txt" }], ["diff", "d"]);
story("staged renames", ...seed_({ "a.txt": "one\ntwo\nthree\nfour\n" }), ["dir", "dir"], git("mv", "a.txt", "dir/a.txt"), ["edit", "dir/a.txt", "one\n2\nthree\nfour\n", "Main"], ["draft", "d", {}], ["take", "d", { path: "**" }], ["commit", "d", { subject: "refactor: moved" }], ...after);
story("nothing recorded", ...seed_({ "own.ts": "1\n", "user.ts": "1\n", "gone.ts": "1\n", "run.sh": "echo\n" }), ["edit", "own.ts", "2\n", "Main"], ["write", "user.ts", "2\n"], ["remove", "gone.ts"], ["write", "new.ts", "n\nm\n"], ["chmod", "run.sh", "755"],
	["draft", "d", {}], ["show", "d", "run.sh"], ["show", "d", "gone.ts"], ["show", "d", "new.ts"], ["take", "d", { path: "new.ts" }], ["take", "d", { path: "gone.ts" }], ["take", "d", { path: "run.sh" }], ["show", "d", null], ["commit", "d", { subject: "x" }], ...after);
story("a formatter goes over the agent's lines", ...seed_({ "lib.rs": "fn a() {}\n" }), ["edit", "lib.rs", "fn a() {}\nfn b( x:u8 ){}\nfn c( ){}\n", "Main"], ["write", "lib.rs", "fn a() {}\nfn b(x: u8) {}\nfn c() {}\n"],
	["draft", "d", {}], ["show", "d", null], ["take", "d", { path: "lib.rs", units: ["1"] }], ["commit", "d", { subject: "feat: b" }], ...after);
story("others wrote below and above", ...seed_({ "f.txt": "a\nb\nc\nd\ne\nf\ng\nh\n" }), ["edit", "f.txt", "a\nB\nc\nd\ne\nf\ng\nh\n", "Other"], ["edit", "f.txt", "a\nB!\nc\nd\ne\nf\ng\nH\n", "Main"], ["draft", "d", {}], ["show", "d", "f.txt"], ["commit", "d", { subject: "x" }], ["take", "d", { path: "f.txt", units: ["1"] }], ["commit", "d", { subject: "y" }], ...after);
story("no commit yet", ["edit", "first.txt", "first\n", "Main"], ["edit", "second.txt", "second", "Main"], ["draft", "d", {}], ["drop", "d", { path: "second.txt" }], ["commit", "d", { subject: "feat: a", amend: true }], ["commit", "d", { subject: "feat: first" }], ...after, ["draft", "e", {}], ["commit", "e", { subject: "x", amend: true }], ...after);
story("whole files", ...seed_({ "logo.bin": "a\0b", "keep.bin": "\0", "note.txt": "x\n", "link": "plain\n" }), ["bytes", "logo.bin", Buffer.from("a\0c").toString("hex")], ["bytes", "latin.txt", Buffer.from([0xe9, 10]).toString("hex")], ["remove", "link"], ["link", "link", "note.txt"], ["link", "fresh", "../outside"],
	["edit", "logo.bin", "a\0d", "Main"], ["draft", "d", {}], ["show", "d", null], ["show", "d", "link"], ["take", "d", { path: "logo.bin", units: ["2"] }], ["take", "d", { path: "logo.bin", units: ["1"] }], ["take", "d", { path: "fresh" }], ["take", "d", { path: "link" }], ["take", "d", { path: "latin.txt" }],
	["bytes", "logo.bin", Buffer.from("later\0").toString("hex")], ["diff", "d"], ["commit", "d", { subject: "assets" }], ...after);
story("HEAD moves", ...seed_({ "a.ts": "1\n", "b.ts": "1\n", "c.ts": "1\n" }), ["edit", "a.ts", "2\n", "Main"], ["draft", "d", {}], ["draft", "e", {}], ["write", "b.ts", "2\n"], git("commit", "-q", "-m", "other", "--only", "b.ts"), ["commit", "d", { subject: "x", amend: true }], ["commit", "d", { subject: "fix: a" }], ...after,
	["commit", "e", { subject: "again" }], see("log", "--format=%s"));
story("a commit took the agent's lines", ...seed_({ "a.ts": "1\n2\n3\n" }), ["edit", "a.ts", "1\nx\n2\n3\n", "Main"], git("commit", "-qam", "took it"), ["edit", "a.ts", "1\nx\n2\n3\ny\n", "Main"], ["draft", "d", {}], ["show", "d", "a.ts"], ["commit", "d", { subject: "y" }], ...after);
story("amend", ...seed_({ "a.txt": "a\n", "b.txt": "b\n" }), ["edit", "a.txt", "a\n1\n", "Main"], ["edit", "b.txt", "b\n1\n", "Main"], ["draft", "d", {}], ["commit", "d", { subject: "feat: a and b" }], ["edit", "a.txt", "a\n1\n2\n", "Main"], ["draft", "e", {}], ["commit", "e", { subject: "feat: both", amend: true }], ...after);
story("nothing to commit", ...seed_({ "a.txt": "a\n", "b.txt": "b\n" }), ["draft", "d", {}], ["commit", "d", { subject: "x" }], ["write", "b.txt", "2\n"], git("add", "b.txt"), ["draft", "e", {}], ["commit", "e", { subject: "x" }], ["commit", "e", { subject: "ci: rerun", allowEmpty: true }], ...after, ["commit", "e", { subject: "" }]);
story("a repository inside", ...seed_({ "a.txt": "a\n" }), ["write", "sub/x.txt", "x\n"], git("-C", "sub", "init", "-q", "-b", "main"), git("-C", "sub", "add", "-A"), git("-C", "sub", "-c", "user.name=n", "-c", "user.email=e", "commit", "-qm", "s"), ["draft", "d", {}], ["commit", "d", { subject: "x" }]);
story("a merge in progress", ...seed_({ "a.txt": "a\n" }), git("checkout", "-qb", "side"), ["write", "s.txt", "s\n"], git("add", "-A"), git("commit", "-qm", "side"), git("checkout", "-q", "main"), ["write", "m.txt", "m\n"], git("add", "-A"), git("commit", "-qm", "main"), git("merge", "-q", "--no-commit", "--no-ff", "side"),
	["edit", "a.txt", "b\n", "Main"], ["draft", "d", {}], ["commit", "d", { subject: "x" }], see("status", "--porcelain"));
story("names that git quotes", ...seed_({ "ä b.txt": "1\n", "q\"t.txt": "1\n" }), ["edit", "ä b.txt", "2\n", "Main"], ["edit", "q\"t.txt", "2\n", "Main"], ["edit", "new\tx", "2", "Main"], ["draft", "d", {}], ["diff", "d"], ["commit", "d", { subject: "x" }], ...after);
story("line ends of git", ...seed_({ "n.txt": "one\ntwo\nthree\n" }), git("config", "core.autocrlf", "true"), ["write", "n.txt", "one\r\ntwo\r\nthree\r\n"], ["edit", "n.txt", "one\r\n2\r\nthree\r\n", "Main"], ["draft", "d", {}], ["show", "d", "n.txt"], ["commit", "d", { subject: "x" }], ...after);
story("hooks", ...seed_({ "a.txt": "a\n" }), ["write", ".git/hooks/pre-commit", "#!/bin/sh\necho no >&2\nexit 1\n"], ["chmod", ".git/hooks/pre-commit", "755"], ["edit", "a.txt", "b\n", "Main"], ["draft", "d", {}], ["commit", "d", { subject: "x" }], see("log", "--format=%s"), ["commit", "d", { subject: "x", noVerify: true }], ...after);
story("a hook rewrites the message and adds a line", ...seed_({ "a.txt": "a\n", "o.txt": "o\n" }), ["write", "o.txt", "p\n"], git("add", "o.txt"), ["write", ".git/hooks/pre-commit", "#!/bin/sh\necho formatted > a.txt\ngit add a.txt\n"], ["chmod", ".git/hooks/pre-commit", "755"], ["write", ".git/hooks/commit-msg", "#!/bin/sh\nprintf 'fix: other\\n\\nbody\\n' > \"$1\"\n"], ["chmod", ".git/hooks/commit-msg", "755"],
	["edit", "a.txt", "b\n", "Main"], ["draft", "d", {}], ["commit", "d", { subject: "x" }], ...after);
story("a lost journal", ...seed_({ "a.txt": "a\nb\n" }), ["edit", "a.txt", "a\nB\n", "Main"], ["journal", '"sum":"[^"]*"', '"sum":"-"'], ["draft", "d", {}], ["show", "d", null], ["take", "d", { path: "a.txt" }], ["commit", "d", { subject: "x" }], ...after);
story("no journal", ...seed_({ "a.txt": "a\n" }), ["edit", "a.txt", "b\n", "Main"], ["draft", "d", { journal: false }], ["take", "d", { path: "a.txt" }], ["commit", "d", { subject: "two\nlines" }], ["commit", "d", { subject: " x ", body: "text" }], ...after);
story("a linked directory", ...seed_({ "real/a.txt": "a\n" }), ["link", "way", "real"], ["edit", "way/a.txt", "b\n", "Main"], ["draft", "d", {}], ["take", "d", { path: "**" }], ["commit", "d", { subject: "x" }], ...after);
story("long lists and lines", ...seed_({ "a.txt": "a\n" }), ...Array.from({ length: 15 }, (_, i): Step => ["write", `n${String(i).padStart(2, "0")}.txt`, "x\n"]), ["edit", "a.txt", `${"é😀".repeat(100)}\n`, "Main"], ["draft", "d", {}], ["show", "d", "a.txt"], ["drop", "d", { path: "a.txt" }]);
story("a submodule", ["dir", "m"], git("-C", "m", "init", "-q", "-b", "main"), git("-C", "m", "config", "user.name", "n"), git("-C", "m", "config", "user.email", "e"), ["write", "m/c.txt", "1\n"], git("-C", "m", "add", "-A"), git("-C", "m", "commit", "-qm", "one"), ["write", "u.txt", "o\n"], git("add", "u.txt", "m"), git("commit", "-qm", "seed"),
	["write", "m/c.txt", "2\n"], git("-C", "m", "commit", "-qam", "two"), ["edit", "g.txt", "g\n", "Main"], ["draft", "d", {}], ["show", "d", "m"], ["take", "d", { path: "m" }], ["diff", "d"], ["commit", "d", { subject: "x" }], ...after);

story("modes that the disk does not keep", ...seed_({ "run.sh": "a\n", "b.txt": "b\n" }), git("config", "core.fileMode", "false"), git("update-index", "--chmod=+x", "run.sh"), git("commit", "-qm", "x"), ["edit", "run.sh", "a\nb\n", "Main"], ["chmod", "b.txt", "755"], ["edit", "b.txt", "b\nc\n", "Main"], ["write", "n.sh", "n\n"], ["chmod", "n.sh", "755"],
	["draft", "d", {}], ["take", "d", { path: "n.sh" }], ["commit", "d", { subject: "x" }], ...after);
story("a link that is a plain file here", ...seed_({ "a.txt": "a\n" }), ["link", "l", "a.txt"], git("add", "-A"), git("commit", "-qm", "link"), git("config", "core.symlinks", "false"), ["remove", "l"], ["write", "l", "b.txt"], ["draft", "d", {}], ["take", "d", { path: "l" }], ["commit", "d", { subject: "x" }], ...after);
story("a filter of the repository", ...seed_({ ".gitattributes": "*.up filter=up\n" }), git("config", "filter.up.clean", "tr a-z A-Z"), git("config", "filter.up.smudge", "cat"), ["edit", "x.up", "abc\n", "Main"], ["bytes", "y.up", "6100"], ["draft", "d", {}], ["show", "d", "x.up"], ["take", "d", { path: "y.up" }], ["commit", "d", { subject: "x" }], ...after, see("show", "HEAD:x.up"));

// Several agents and a user change files whose lines repeat.
const WORDS = ["a", "b", "c", "", "}", "x"];
for (let n = 0; n < 45; n++) {
	const names = ["f", "g/h"];
	const now = new Map<string, string[]>(names.map(f => [f, Array.from({ length: 4 + dice(8) }, () => WORDS[dice(6)])]));
	const text = (l: string[]) => (l.length === 0 ? "" : `${l.join("\n")}${dice(6) ? "\n" : ""}`);
	const steps = seed_(Object.fromEntries([...now].map(([f, l]) => [f, text(l)])));
	for (let k = 3 + dice(6); k > 0; k--) {
		const f = names[dice(2)];
		const lines = [...now.get(f)!];
		for (let m = 1 + dice(2); m > 0; m--) lines.splice(dice(lines.length + 1), dice(3), ...Array.from({ length: dice(3) }, () => WORDS[dice(6)]));
		now.set(f, lines);
		const who = dice(5);
		if (who === 0) steps.push(["write", f, text(lines)]);
		else steps.push(["edit", f, text(lines), ...(who < 3 ? ["Main"] : who === 3 ? ["Child", "Main"] : ["Other"])]);
		if (dice(8) === 0) steps.push(git("add", f));
		if (dice(9) === 0) steps.push(git("add", "-A"), git("commit", "-q", "--allow-empty", "-m", "meanwhile"));
	}
	steps.push(["draft", "d", dice(4) === 0 ? { agents: "Other" } : {}], ["show", "d", null], ["take", "d", { path: names[dice(2)], units: [`${1 + dice(2)}${["", "a", "b"][dice(3)]}`] }], ["take", "d", { grep: WORDS[dice(6)] || "^$" }]);
	if (dice(2)) steps.push(["drop", "d", { path: names[dice(2)], units: ["1"] }]);
	steps.push(["diff", "d"], ["commit", "d", { subject: `random ${n}` }], ...after, see("diff"), ["draft", "e", {}]);
	story(`random ${n}`, ...steps);
}

const base = { PATH: "/usr/bin:/bin", HOME: "/nonexistent/omb-home", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };
Object.assign(process.env, base);
for (const c of cases) {
	const top = fs.realpathSync(fs.mkdtempSync(path.join(scratch, "draft-")));
	const root = `${top}/w`;
	fs.mkdirSync(root);
	const journal = new ChangeJournal(`${top}/j`);
	let date = "2020-01-01T00:00:00Z";
	const run = (args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8", env: { ...base, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
	for (const args of [["init", "-q", "-b", "main"], ["config", "user.name", "Test User"], ["config", "user.email", "test@example.com"], ["config", "core.autocrlf", "false"]]) run(args);
	const drafts = new Map<string, Draft>();
	const said: string[] = [];
	const place = (f: unknown) => `${root}/${f}`;
	const put = (f: unknown, data: string | Uint8Array) => { fs.mkdirSync(path.dirname(place(f)), { recursive: true }); fs.writeFileSync(place(f), data); };
	for (const [kind, ...a] of c.steps) {
		try {
			if (kind === "git") { const r = run(a as string[]); if (r.status !== 0) throw new Error(`git ${a.join(" ")}: ${r.stderr}`); }
			else if (kind === "see") said.push(run(a as string[]).stdout);
			else if (kind === "write") put(a[0], a[1] as string);
			else if (kind === "bytes") put(a[0], Buffer.from(a[1] as string, "hex"));
			else if (kind === "dir") fs.mkdirSync(place(a[0]), { recursive: true });
			else if (kind === "remove") fs.rmSync(place(a[0]));
			else if (kind === "chmod") fs.chmodSync(place(a[0]), Number.parseInt(a[1] as string, 8));
			else if (kind === "link") fs.symlinkSync(a[1] as string, place(a[0]));
			else if (kind === "journal") fs.writeFileSync(`${top}/j/changes.jsonl`, fs.readFileSync(`${top}/j/changes.jsonl`, "utf8").replace(new RegExp(a[0] as string, "g"), a[1] as string));
			else if (kind === "edit") {
				date = "2099-01-01T00:00:00Z";
				const before = fs.existsSync(place(a[0])) ? fs.readFileSync(place(a[0]), "utf8") : null;
				put(a[0], a[1] as string);
				journal.recordChange({ agent: a[2] as string, parent: a[3] as string | undefined, tool: "edit", path: place(a[0]), before, after: a[1] as string });
				await journal.flush();
			} else if (kind === "draft") {
				const how = a[1] as { agents?: string | string[]; running?: string[]; journal?: boolean };
				const d = await createDraft({ cwd: root, journal: how.journal === false ? null : journal, caller: "Main", agents: how.agents, isRunning: id => how.running?.includes(id) ?? false });
				drafts.set(a[0] as string, d);
				said.push(d.summary());
			} else {
				const d = drafts.get(a[0] as string);
				if (!d) throw new Error("no draft");
				if (kind === "show") said.push(d.show((a[1] as string | null) ?? undefined));
				if (kind === "diff") said.push(d.diff());
				if (kind === "take") said.push(`${d.take(a[1] as object)}\n${d.summary()}`);
				if (kind === "drop") said.push(`${d.drop(a[1] as object)}\n${d.summary()}`);
				if (kind === "only") said.push(`${d.only(a[1] as string[])}\n${d.summary()}`);
				if (kind === "commit") { const o = await commitSelection(d, a[1] as never, {}); said.push(JSON.stringify([o.sha, o.subject, o.paths, o.parent, o.amended ?? null, o.indexNotes])); }
			}
		} catch (e) {
			if (kind === "git") throw e;
			said.push(`! ${(e as Error).message}`);
		}
	}
	const ids = new Map<string, number>();
	c.said = said.map(s => s.replaceAll(root, "<ROOT>").replace(/\b(?:[0-9a-f]{40}|[0-9a-f]{10})\b/g, id => {
		const key = id.slice(0, 10);
		if (!ids.has(key)) ids.set(key, ids.size + 1);
		return `<${id.length === 40 ? "id" : "short"} ${ids.get(key)}>`;
	}));
	fs.rmSync(top, { recursive: true });
}
fs.writeFileSync(target, `[\n${cases.map(c => JSON.stringify(c)).join(",\n")}\n]\n`);
const left = fs.readdirSync(scratch).filter(f => f.startsWith("draft-"));
console.log(`${cases.length} stories, ${cases.reduce((n, c) => n + c.said!.length, 0)} answers, ${cases.flatMap(c => c.said!).filter(s => s.startsWith("! ")).length} refusals, ${fs.statSync(target).size} bytes, left ${left}`);
