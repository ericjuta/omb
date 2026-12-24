// Records upstream's answers for the tables in `tables.jsonl` and for generated ones.
//
//   scripts/offline TZ=UTC bun packages/ca_charts/fixtures/record.ts <oh-my-pi checkout> [<directory for the full texts>]
//
// `cases.jsonl` holds one line per table: its cells, and a SHA-256 of each text that `cases_tests.blood` writes again.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { plugin } from "bun";
import { makeTables, seeded, type Table } from "./generate";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const [checkout, full] = process.argv.slice(2);
if (!checkout) throw new Error("usage: record.ts <oh-my-pi checkout> [<directory>]");
// The checkout has no `node_modules`: the two packages the planner imports come from their sources.
const packages = join(checkout, "packages");
plugin({
	name: "omp-sources",
	setup(build) {
		build.onResolve({ filter: /^@oh-my-pi\/pi-(?:ai|utils)$/ }, args => ({ path: args.path, namespace: "omp" }));
		build.onLoad({ filter: /.*/, namespace: "omp" }, args => ({
			loader: "ts",
			contents: args.path.endsWith("ai")
				? `export * from ${JSON.stringify(join(packages, "ai/src/judgment/question-file.ts"))}; export { tokenUsage } from ${JSON.stringify(join(packages, "ai/src/judgment/types.ts"))};`
				: `export * as prompt from ${JSON.stringify(join(packages, "utils/src/prompt.ts"))};`,
		}));
	},
});
const source = join(checkout, "packages/coding-agent/src/auto-graph");
const T = await import(join(source, "table-data.ts"));
const P = await import(join(source, "chart-plan.ts"));
const S = await import(join(source, "chart-svg.ts"));
const J = await import(join(source, "planner.ts"));

const q = (x: unknown) => (x === undefined || x === null ? "-" : typeof x === "string" ? JSON.stringify(x.toWellFormed()) : String(x));
const list = (xs: readonly unknown[] | undefined) => (xs ? `[${xs.map(q).join(",")}]` : "-");

export function analysisText(t: any): string {
	const lines = [`label=${q(t.label?.index)} measures=${list(t.measures.map((c: any) => c.index))} rows=${list(t.rows)} totals=${list(t.totals)}`];
	const c = t.composition;
	lines.push(c ? `composition=${q(c.whole)} ${list(c.parts)} ${c.exact}` : "composition=-");
	for (const x of t.columns) {
		lines.push([x.index, q(x.header), x.role, q(x.dim), q(x.unit), x.mixed, x.scores, list(x.statuses), x.constant, x.signedShare, x.arrowShare, q(x.restates)].join(" "));
		for (const y of x.cells)
			lines.push(
				y.kind === "number"
					? `  ${y.value} ${y.dim} ${q(y.unit)} ${y.fit} ${y.approx} ${y.signed} ${y.emphasis} ${q(y.text)} ${q(y.figure)} ${q(y.to)} ${q(y.toFigure)} ${q(y.upper)} ${q(y.denominator)} ${q(y.error)} ${list(y.values)}`
					: `  ${y.kind} ${y.emphasis} ${q(y.text)}`,
			);
	}
	return lines.join("\n");
}

const record = (r: Record<string, unknown> | undefined) => `{${Object.entries(r ?? {}).map(([k, v]) => `${k}:${v}`).join(",")}}`;

export function planText(p: any): string {
	if (!p) return "none";
	return [
		`kind=${p.kind} label=${q(p.label)} qualifiers=${list(p.qualifiers ?? [])} group=${q(p.group)} series=${list(p.series)} baselines=${list(p.baselines)}`,
		`transpose=${p.transpose} shading=${q(p.shading)} reference=${p.reference ? `${p.reference.column}:${q(p.reference.value)}` : "-"} order=${p.order ? `${p.order.column}:${p.order.direction}` : "-"}`,
		`whole=${q(p.whole)} normalize=${q(p.normalize)} offsets=${q(p.offsets)} limit=${q(p.limit)} target=${q(p.target)} destination=${q(p.destination)}`,
		`polarity=${record(p.polarity)} rowPolarity=${record(p.rowPolarity)} rivals=${q(p.rivals)} focus=${list(p.focus ?? [])} status=${q(p.status)} title=${q(p.title)}`,
	].join("\n");
}

const KINDS = ["bar", "paired", "grouped", "line", "calendar", "heatmap", "multiples", "scorecard", "share", "treemap", "diverging", "scatter", "change", "progress", "stacked", "timeline", "waterfall", "sankey", "dots", "range", "slope", "butterfly", "bullet", "ladder", "histogram", "stat"];

function svgText(t: any, plan: any): string {
	const spec = plan && P.buildChart(t, plan);
	if (!spec) return "none";
	return `${P.hasEnoughValues(spec)} ${P.worthCharting(spec)}\n${S.renderChartSvg(spec).toWellFormed()}`;
}

const facts = (t: any, plan: any) =>
	[P.tableTakeaways(t, plan), P.tableTakeaways(t, plan, ["rows", "columns"], "table")].map(all => all.map((f: any) => `${q(f.key)} ${q(f.text)} ${f.striking}`).join("\n")).join("\n--\n");

/** The chart of every kind over every measure, with the marks and settings a judge could ask for. */
function forced(t: any): string {
	const out: string[] = [];
	const series = t.measures.map((c: any) => c.index);
	if (!series.length) return "none";
	const naming = P.guessNaming(t, t.label);
	for (const [at, kind] of KINDS.entries()) {
		const base: any = { kind, label: t.label?.index, ...naming, series, transpose: false };
		const lead = series[at % series.length];
		const plan = {
			...base,
			...P.guessMeaning(t, base),
			rivals: (["rows", "columns", undefined] as const)[at % 3],
			order: at % 4 === 1 ? { column: lead, direction: at % 8 === 1 ? "descending" : "ascending" } : undefined,
			shading: (["shared", "series", "row"] as const)[at % 3],
			transpose: at % 7 === 3,
			reference: t.label && at % 5 === 0 ? { column: t.label.index, value: t.label.cells[t.rows[0]].text } : undefined,
			whole: at % 2 ? t.composition?.whole : undefined,
			normalize: at % 6 === 2 ? true : undefined,
			focus: at % 4 === 2 ? [t.rows[0]] : [],
			title: at % 3 === 0 ? "alpha is 6.3× more than beta (12 ms), and the title goes on long enough that it has to wrap over to the second line of the header" : undefined,
		};
		out.push(`${kind}: ${svgText(t, plan)}`);
	}
	return out.join("\n");
}

/** What a judge would be asked, and the charts it could choose among under made-up answers. */
function judged(t: any, table: Table, seed: number): string {
	const guess = P.planChart(t);
	if (!guess) return "none";
	const markdown = [table.header, table.header.map(() => "---"), ...table.rows].map(cells => `| ${cells.join(" | ")} |`).join("\n");
	const request = { markdown, table: t, guess };
	const questions = J.readingQuestions(request);
	const next = seeded(seed);
	const answers: Record<string, any> = {};
	for (const [id, question] of Object.entries<any>(questions)) {
		if (question.type === "noul") {
			if (next() < 0.85) answers[id] = { type: "noul", noul: Math.round((id === "worth" ? 0.3 + next() * 0.7 : next()) * 100) / 100 };
			continue;
		}
		const options = Object.keys(question.criteria);
		const weights = options.map(() => next() ** 4 + 0.001);
		const sum = weights.reduce((a, b) => a + b, 0);
		const probabilities = Object.fromEntries(options.map((o, i) => [o, Math.round((1000 * weights[i]!) / sum) / 1000]));
		const choice = options.reduce((a, b) => (probabilities[b]! > probabilities[a]! ? b : a));
		if (next() < 0.8) answers[id] = { type: "choice", choice, probabilities, confidence: 0.5 };
	}
	const out = [String(P.shouldJudge(t, guess)), JSON.stringify(questions).toWellFormed()];
	const charts = J.candidateCharts(request, answers);
	for (const c of charts) out.push(planText(c.plan), q(c.description), q(c.headline?.key), c.takeaways.map((f: any) => `${q(f.key)} ${q(f.text)}`).join("\n"), svgText(t, c.plan));
	out.push(JSON.stringify(J.chartQuestions(charts)).toWellFormed(), JSON.stringify(J.chartQuestions(charts, "chart")).toWellFormed());
	for (let round = 0; round < 3 && charts.length; round++) {
		const keys = [..."ABCDEFGHIJ".slice(0, charts.length), "none"];
		const probabilities = Object.fromEntries(keys.map(k => [k, Math.round(next() * 100) / 100]));
		const choice = keys.reduce((a, b) => (probabilities[b]! > probabilities[a]! ? b : a));
		const picks: Record<string, any> = { chart: { type: "choice", choice, probabilities, confidence: 0.5 } };
		for (const [at, c] of charts.entries()) {
			const facts = [...c.takeaways.map((f: any) => f.key), "none"];
			const odds = Object.fromEntries(facts.map((k: string) => [k, Math.round(next() * 100) / 100]));
			picks[`title${keys[at]}`] = { type: "choice", choice: facts[Math.floor(next() * facts.length)], probabilities: odds, confidence: 0.5 };
		}
		out.push(planText(J.chosenChart(charts, picks, answers)));
	}
	return out.join("\n");
}

if (import.meta.main) {
	const upstream: Table[] = readFileSync(join(import.meta.dir, "tables.jsonl"), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line));
	const tables = [...upstream, ...makeTables(640, 20261223)];
	const hash = (text: string) => createHash("sha256").update(text).digest("hex");
	const lines = tables.map(({ header, rows }, at) => {
		const t = T.analyzeTable(header, rows);
		const plan = P.planChart(t);
		const texts: Record<string, string> = {
			table: analysisText(t),
			plan: planText(plan),
			svg: svgText(t, plan),
			facts: plan ? facts(t, plan) : "none",
			forced: forced(t),
			judged: judged(t, { header, rows }, at + 1),
		};
		if (full) {
			mkdirSync(full, { recursive: true });
			for (const [name, text] of Object.entries(texts)) writeFileSync(join(full, `${at}.${name}`), text);
		}
		return JSON.stringify({ header, rows, ...Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, hash(v)])) });
	});
	writeFileSync(join(import.meta.dir, "cases.jsonl"), `${lines.join("\n")}\n`);
	console.log(`${tables.length} tables, ${upstream.length} of them from upstream's tests`);
}
