// Writes `schema.blood`: the SQL that upstream's db.ts and rollup.ts build, taken from their source.
// `{B}` stands for the bucket expression and `{P}` for the table prefix of a query.
//   bun oracle/sql_texts.ts [path of oh-my-pi]     run in packages/stats
import * as os from "node:os";
import * as path from "node:path";

const upstream = process.argv[2] ?? path.join(os.homedir(), ".cache/omb/oh-my-pi");
const src = path.join(upstream, "packages/stats/src");
const db = await Bun.file(path.join(src, "db.ts")).text();
const rollup = await Bun.file(path.join(src, "rollup.ts")).text();

function between(text: string, start: string, end: string): string {
	const from = text.indexOf(start);
	const to = text.indexOf(end, from + start.length);
	if (from < 0 || to < 0) throw new Error(`not found: ${start}`);
	return text.slice(from + start.length, to);
}
const transpiler = new Bun.Transpiler({ loader: "ts" });
function run<T>(code: string, result: string): T {
	return new Function(`${transpiler.transformSync(code)}\nreturn ${result};`)() as T;
}

const unpriced = `function unpricedRequestSql${between(db, "export function unpricedRequestSql", "\n}\n")}\n}\n`;
const facts = rollup
	.slice(rollup.indexOf("const HOUR_MS"), rollup.indexOf("export function ensureRollupSchema"))
	.replaceAll("export ", "");
const aggregates = `const AGGREGATE_COLUMNS =${between(rollup, "const AGGREGATE_COLUMNS =", "`;")}\`;
const TOOL_AGGREGATE_COLUMNS =${between(rollup, "const TOOL_AGGREGATE_COLUMNS =", "`;")}\`;`;
// The statements `ensureRollupSchema` runs on a new database, in order.
const ensure = `function ensureRollupSchema${between(rollup, "export function ensureRollupSchema", "\n}\n")}\n}\n`;
type Texts = Record<string, string> & { statements: string[] };
const r = run<Texts>(
	`${unpriced}${facts}${aggregates}${ensure}
	const statements = [];
	ensureRollupSchema({
		run: sql => { statements.push(sql); },
		query: () => ({ get: () => undefined, run: () => {} }),
		transaction: fn => ({ immediate: fn }),
	});`,
	`{
		MESSAGE_DIMENSIONS, DIMENSIONS_OF: messageDimensions("{P}"), MESSAGE_FACTS: messageFacts("{B}", "{P}"), MESSAGE_ROLLUP_COLUMNS,
		TOOL_FACTS: toolFacts("{B}"), TOOL_ROLLUP_COLUMNS, TOOL_JOIN, SESSION_FACTS: sessionFacts("{P}"), SESSION_ROLLUP_COLUMNS,
		AGGREGATE_COLUMNS, TOOL_AGGREGATE_COLUMNS, statements,
	}`,
);
const upsertOf = (after: string, before: string): string => {
	const body = between(db, `export function ${after}`, "\n}\n");
	const helpers = [...body.matchAll(/\n\tconst (?:mergeColumns|coalesce|changed|fromDetails) = [\s\S]*?;(?=\n\t\w)/g)].map(m => m[0]).join("\n");
	return run<string>(`${helpers}\nconst upsert = ${between(body, "upsert: ", before).replace(/,\s*$/, "")};`, "upsert");
};
const created = r.statements.filter(s => !s.startsWith("DROP TABLE"));
const tables = created.find(s => s.includes("CREATE TABLE IF NOT EXISTS message_rollup"))!;
const triggers = created.filter(s => /TRIGGER/.test(s));
const seeds = created.filter(s => s !== tables && !triggers.includes(s));
const [hours, sessions, toolHours, oldToolHours] = seeds;

const texts: [string, string, string][] = [
	["SCHEMA_SQL", "Makes every table and index that is missing, and drops the indexes old versions made.", between(db, "// Create tables\n\tdatabase.run(`", "`);")],
	["USER_MESSAGES_SQL", "Makes the table of user messages again after a version with other columns was dropped.", between(db, 'database.run("DROP TABLE user_messages");\n\t\tdatabase.run(`', "`);")],
	["ROLLUP_SCHEMA_SQL", "Makes the tables of sums.", tables],
	["SEED_HOURS_SQL", "Marks every hour as out of date.", hours],
	["SEED_SESSIONS_SQL", "Marks every transcript as out of date.", sessions],
	["SEED_TOOL_HOURS_SQL", "Marks every hour from the first tool call to the last.", toolHours],
	["SEED_OLD_TOOL_HOURS_SQL", "Marks the hours of calls with nonsense times.", oldToolHours],
	["MESSAGE_DIMENSIONS", "What sums of requests are grouped by.", r.MESSAGE_DIMENSIONS],
	["DIMENSIONS_OF", "", r.DIMENSIONS_OF],
	["MESSAGE_FACTS", "The sums of a group of requests.", r.MESSAGE_FACTS],
	["MESSAGE_ROLLUP_COLUMNS", "", r.MESSAGE_ROLLUP_COLUMNS],
	["TOOL_FACTS", "The sums of a group of tool calls. A turn's tokens and cost are split evenly between its calls.", r.TOOL_FACTS],
	["TOOL_ROLLUP_COLUMNS", "", r.TOOL_ROLLUP_COLUMNS],
	["TOOL_JOIN", "", r.TOOL_JOIN],
	["SESSION_FACTS", "The sums of a transcript.", r.SESSION_FACTS],
	["SESSION_ROLLUP_COLUMNS", "", r.SESSION_ROLLUP_COLUMNS],
	["AGGREGATE_COLUMNS", "", r.AGGREGATE_COLUMNS],
	["TOOL_AGGREGATE_COLUMNS", "", r.TOOL_AGGREGATE_COLUMNS],
	["MESSAGES_UPSERT", "What a request read again changes.", upsertOf("insertMessageStats", "\n\t});")],
	["APPROVALS_UPSERT", "Fills in what an approval does not have yet.", upsertOf("upsertToolApprovals", "\n\t});")],
	["SHAPES_UPSERT", "Joins what the shape entry says with what the result's details say.", upsertOf("upsertSpotlightShapes", "\n\t});")],
];
let out = `/// The SQL of \`stats.db\`. omp uses the same file, and SQLite keeps the text of each statement, so
/// these are upstream's texts. Made by \`oracle/sql_texts.ts\`; do not edit.
namespace omb_stats
`;
const raw = (text: string) => {
	if (text.includes('"')) throw new Error("a quote in the SQL");
	return `r"${text}"`;
};
for (const [name, doc, text] of texts) out += `\n${doc ? `/// ${doc}\n` : ""}priv const ${name}: str = ${raw(text)}\n`;
out += `\n/// Drops and makes the triggers that mark an hour or a transcript as out of date.\npriv const TRIGGERS_SQL: [str; ${triggers.length}] = [\n${triggers.map(t => `    ${raw(t)},\n`).join("")}]\n`;
await Bun.write("schema.blood", out);
