// Made-up tables for `record.ts`: about half follow one chart's shape, the rest mix columns freely.
export interface Table {
	header: string[];
	rows: string[][];
}

type Random = () => number;

/** mulberry32: the same tables on every run. */
export function seeded(seed: number): Random {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const NAMES = [
	"alpha", "beta", "gamma", "delta", "Explore", "Review", "openai/gpt-5.5:xhi", "anthropic/claude-opus:xhi", "glm new", "glm prior",
	"claude new", "claude prior", "sofa-base", "sofa-arm", "lamp-base", "lamp-shade", "Payroll (10 people, monthly)", "Cloud hosting — servers and storage for the whole team",
	"naïve café", "日本語の名前", "🚀 rocket", "`code_span`", "**Bold name**", "parse", "typecheck", "bundle", "link <T> & \"quotes\"", "~/.cache/dandy/vcpkg",
	"~/.omp/agent/sessions", "packages/coding-agent/src/auto-graph/chart-plan.ts", "V12X_DAEMON_THREAD_COUNT_FOR_TENV_DEV", "Sonnet 5.5", "Haiku 4.5", "GPT-5.5",
	"baseline", "current (shipped)", "ours (recommended)", "✅ Resolved", "❌ Remaining", "End-to-end wall", "Total", "Other", "rest", "Setup", "Run 1", "Run 2", "Run 3",
	"macOS arm64", "Linux x64", "A very long scenario name that has to wrap over two lines or be clipped", "x", "№5", "emoji 🎨 inside",
];
const LABELS = ["Name", "Model", "Scenario", "Step", "Category", "Status", "Bucket", "Config", "File", "", "Metric", "Location", "Agent", "Run", "Tool", "Phase", "Benchmark", "Line item"];
const MEASURES = [
	"Latency", "Cost", "Tokens", "Files", "Before", "After", "Baseline", "New", "p50", "p95", "p99", "max", "Total", "Share", "% of total", "Accuracy", "Pass rate", "Throughput",
	"Size", "RSS", "Lines", "Added", "Removed", "Wins", "Losses", "Speedup", "Δ", "Change", "Target", "Budget", "Offset", "Duration", "Requests/s", "Errors", "ok", "fail", "skipped",
	"Iter 1", "Iter 2", "Best (Iter 3)", "Now", "main", "branch", "v1", "v2", "stock", "patched", "Score", "Turns", "Price per task", "Wall (ms)", "Memory", "Mean", "median / max", "GOGC=400 (shipped)",
	"vs $200", "Input", "Output", "Cached", "xutf", "std", "Workers", "A long column heading that cannot fit on one line", "Leverage vs $200", "Q1", "Q2", "Jul", "Aug",
];

export function makeTables(count: number, seed: number): Table[] {
	const next = seeded(seed);
	const int = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
	const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
	const chance = (p: number) => next() < p;
	const some = <T>(items: readonly T[], n: number): T[] => {
		const left = [...items];
		const out: T[] = [];
		while (out.length < n && left.length) out.push(left.splice(Math.floor(next() * left.length), 1)[0]!);
		return out;
	};
	const names = (n: number) => {
		const out = some(NAMES, n);
		while (out.length < n) out.push(`item ${out.length}`);
		return out;
	};
	/** A size spread over `decades`. */
	const spread = (decades: number, least = 1) => least * 10 ** (next() * decades);
	const digits = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(int(0, 1)) : x.toFixed(int(0, 2)));
	const grouped = (x: number) => Math.round(x).toLocaleString("en-US");

	type Write = (x: number) => string;
	const WRITERS: Write[] = [
		grouped,
		x => String(Math.round(x)),
		x => `${digits(x)} ms`,
		x => `${digits(x)}s`,
		x => (x > 60 ? `${Math.floor(x / 60)}m ${Math.floor(x % 60)}s` : `${digits(x)} s`),
		x => `$${x.toFixed(2)}`,
		x => `~$${digits(x)}k`,
		x => `${digits(x)}%`,
		x => `${digits(x)} GB`,
		x => `${digits(x)} MiB`,
		x => `${digits(x)} KiB`,
		x => `${digits(x)}k`,
		x => `${digits(x)}M`,
		x => `${digits(x)}×`,
		x => `${digits(x)} tok/s`,
		x => `${digits(x)} µs`,
		x => `${digits(x)}G`,
		x => `${Math.round(x)} pass`,
		x => `€${digits(x)}`,
		x => digits(x),
	];
	const SENTINELS = ["—", "n/a", "TIMEOUT", "OOM", "pending", "✓", "✗", "MISS", "not measured", "2026-03-04", "v1.2.3", "3 / 4 / 9", "5/8", "~1,400w, nearly ready", "14:05", "1e400", "—", ""];
	const dress = (text: string): string => {
		const roll = next();
		if (roll < 0.05) return `**${text}**`;
		if (roll < 0.08) return `~${text}`;
		if (roll < 0.1) return `${text} ✅`;
		if (roll < 0.11) return `\`${text}\``;
		if (roll < 0.12) return `<${text}`;
		return text;
	};
	const column = (rows: number, write: Write, decades: number, noise = 0.08): string[] => {
		const least = spread(3);
		return Array.from({ length: rows }, () => {
			if (chance(noise)) return pick(SENTINELS);
			const x = spread(decades, least);
			const kind = next();
			if (kind < 0.02) return `${write(x)} ± ${digits(x / 10)}`;
			if (kind < 0.03) return `${write(x)} (${int(1, 99)}%)`;
			return dress(write(x));
		});
	};
	const table = (header: string[], columns: string[][]): Table => ({
		header,
		rows: columns[0]!.map((_, row) => columns.map(cells => cells[row]!)),
	});
	const day = (at: number) => new Date(Date.UTC(2026, 0, 1 + at)).toISOString().slice(0, 10);
	const labels = (n: number): string[] => {
		const roll = next();
		if (roll < 0.62) return names(n);
		if (roll < 0.7) return Array.from({ length: n }, (_, at) => day(at * 7));
		if (roll < 0.76) return Array.from({ length: n }, (_, at) => `Run ${at + 1}`);
		if (roll < 0.8) return Array.from({ length: n }, (_, at) => String(2 ** at));
		if (roll < 0.84) return Array.from({ length: n }, (_, at) => String(at + 1));
		if (roll < 0.88) return Array.from({ length: n }, (_, at) => `#${2230 + at * 3}`);
		if (roll < 0.94) return Array.from({ length: n }, (_, at) => `${pick(["glm", "claude", "gpt"])} · ${at}`);
		return Array.from({ length: n }, (_, at) => `Jan ${at + 1}`);
	};

	const free = (): Table => {
		const rows = pick([2, 3, 4, 4, 5, 5, 6, 7, 8, 9, 11, 13, 17, 22]);
		const width = pick([1, 1, 2, 2, 2, 3, 3, 4, 5, 6, 7]);
		const header = [pick(LABELS)];
		const columns = [labels(rows)];
		if (chance(0.2)) {
			header.push(pick(["Harness", "Arm", "Variant", "Group"]));
			const values = pick([["baseline", "bash", "http"], ["on", "off"], ["old", "new"], ["c4", "c8", "c16"]]);
			columns.push(Array.from({ length: rows }, (_, at) => values[at % values.length]!));
			const owner = names(Math.ceil(rows / values.length));
			columns[0] = Array.from({ length: rows }, (_, at) => owner[Math.floor(at / values.length)]!);
		}
		const shared = pick(WRITERS);
		const alike = chance(0.5);
		const decades = pick([0.2, 0.5, 1, 1.5, 2.5, 4]);
		for (const name of some(MEASURES, width)) {
			header.push(name);
			columns.push(column(rows, alike ? shared : pick(WRITERS), decades));
		}
		if (chance(0.15)) {
			header.push(pick(["Status", "Verdict", "Result"]));
			columns.push(Array.from({ length: rows }, () => pick(["ok", "FAIL", "pending", "✅", "⚠️ flaky", "—"])));
		}
		if (chance(0.12)) {
			header.push("Notes");
			columns.push(Array.from({ length: rows }, () => pick(["fine", "slower than expected because the cache was cold", "", "see #12"])));
		}
		if (chance(0.05)) columns.unshift(columns.pop()!), header.unshift(header.pop()!);
		const made = table(header, columns);
		if (chance(0.15)) made.rows.push(["Total", ...header.slice(1).map((_, at) => (at < width ? pick(WRITERS)(spread(3)) : ""))]);
		return made;
	};

	const shapes: Record<string, () => Table> = {
		sankey() {
			const states = some(["Queued", "Running", "Failed", "Done", "Paused", "Retry", "Archived"], 5);
			const rows = Array.from({ length: int(3, 9) }, () => [pick(states), pick(states), String(int(0, 400)), `${int(1, 90)} KB`]);
			if (chance(0.5)) return { header: ["From", "To", "Jobs", "Size"], rows };
			const verdicts = some(["supported", "contradicted", "insufficient", "unknown"], 3);
			return { header: ["Change", "Count"], rows: rows.map(row => [`${pick(verdicts)} → ${pick(verdicts)}`, row[2]!]) };
		},
		bullet() {
			const n = int(2, 9);
			const same = `≤ ${int(50, 300)} ms`;
			const one = chance(0.4);
			return table(
				["Check", pick(["Measured", "p50 / p99", "Actual"]), pick(["Target", "§6 budget", "Limit", "SLA"])],
				[
					names(n),
					Array.from({ length: n }, () => (chance(0.3) ? `${int(5, 90)} / ${int(91, 900)} ms` : `${int(5, 500)} ms`)),
					Array.from({ length: n }, () => (one ? same : pick([`≤ ${int(20, 300)} ms`, `≥ ${int(20, 300)} ms`, `${int(20, 99)}–${int(100, 200)} ms`, "—", "0 ms", `${int(10, 90)} ms`]))),
				],
			);
		},
		ladder() {
			const n = int(2, 10);
			const wide = chance(0.5);
			const base = Array.from({ length: n }, () => spread(2.5, 0.4));
			const up = [1, 1.3 + next(), 2.5 + next() * 3, 6 + next() * 30];
			if (!wide) return table(["API", "Latency p50 / p95", "Wall p50 / p95 (ms)"].slice(0, int(2, 3)), [names(n), base.map(x => `${digits(x)} / ${digits(x * up[1]!)} ms`), base.map(x => `${digits(x * 2)} / ${digits(x * 5)}`)]);
			const heads = pick([["p50", "p90", "p99", "max"], ["min", "median", "p95", "max"], ["Baseline p50", "Baseline p95", "Final p50", "Final p95"], ["TTFT p50", "p95", "p99", "p99.9"]]);
			return table(["Endpoint", ...heads], [names(n), ...up.map((f, at) => base.map(x => `${digits(x * f * (heads[2] === "Final p50" && at > 1 ? 0.3 : 1))} ms`))]);
		},
		change() {
			const n = int(3, 8);
			const units: Write[] = some(WRITERS, 4);
			const pairs = Array.from({ length: n }, (_, at) => {
				const x = spread(3);
				const write = units[at % units.length]!;
				return [write(x), write(x * 10 ** (next() * 2 - 1.4)), write(x * (0.7 + next()))];
			});
			const roll = next();
			if (roll < 0.35) return table(["Metric", "Before", "After"], [names(n), pairs.map(p => p[0]!), pairs.map(p => (chance(0.1) ? "none seen" : p[1]!))]);
			if (roll < 0.6) return table(["Metric", "Baseline → Now"], [names(n), pairs.map(p => `${p[0]} → ${p[1]}`)]);
			if (roll < 0.8) return table(["Case", "mean before → after", "p99 before → after"], [names(n), pairs.map(p => `${p[0]} → ${p[1]}`), pairs.map(p => `${p[0]} → ${p[2]}`)]);
			return table(["Task", "Baseline Turns", "Iter1 Turns", "Baseline Tokens In", "Iter1 Tokens In"], [names(n), ...[0, 1, 2, 3].map(at => Array.from({ length: n }, () => (at < 2 ? String(int(2, 60)) : grouped(spread(2, 900)))))]);
		},
		paired() {
			const n = int(2, 12);
			const write = pick(WRITERS);
			const least = spread(2);
			const decades = pick([0.3, 1, 3]);
			const heads = pick([["Before", "After"], ["old", "new"], ["xutf (MB/s)", "std (MB/s)"], ["build without cache", "build with cache"], ["Baseline", "Iter 20"]]);
			const a = Array.from({ length: n }, () => spread(decades, least));
			return table([pick(LABELS), ...heads], [names(n), a.map(x => dress(write(x))), a.map(x => write(x * (0.2 + next() * 1.1)))]);
		},
		slope() {
			const n = int(2, 11);
			const write = pick(WRITERS);
			return table(["Model", "Baseline", "Iter 1", "Iter 2", "Iter 3"].slice(0, int(4, 5)), [names(n), ...[0, 1, 2, 3].map(() => Array.from({ length: n }, () => write(int(2, 40)))).slice(0, 4)].slice(0, 5));
		},
		butterfly() {
			const n = int(2, 9);
			const heads = pick([["Added", "Removed"], ["Losses", "Wins"], ["Opened", "Closed"]]);
			return table(["Area", ...heads], [names(n), ...heads.map(() => Array.from({ length: n }, () => (chance(0.2) ? `~${int(1, 900)}` : grouped(spread(3)))))]);
		},
		histogram() {
			const bins = pick([["1", "2–5", "6–20", "21–100", "100+"], ["<1 ms", "1–10 ms", "10–100 ms", ">100 ms"], ["0–9", "10–19", "20–29", "30–39", "40–49", "50+"]]);
			const heads = some(["all time", "last 30 days", "Sessions", "Count"], int(1, 3));
			return table([pick(["Turns", "Latency", "Size"]), ...heads], [bins, ...heads.map((_, at) => bins.map(() => String(int(0, at ? 40 : 900))))]);
		},
		calendar() {
			const n = int(28, 420);
			const rows = Array.from({ length: n }, (_, at) => [day(at), chance(0.05) ? "TIMEOUT" : String(int(0, 40))]).filter(() => chance(0.93));
			return { header: ["Day", pick(["Commits", "Sessions"])], rows: chance(0.4) ? rows.reverse() : rows };
		},
		waterfall() {
			const n = int(3, 9);
			const sizes = Array.from({ length: n }, () => int(3, 90) / 10);
			const rows = names(n).map((name, at) => [name, `$${sizes[at]!.toFixed(1)}M`]);
			const sum = sizes.reduce((a, b) => a + b, 0);
			const roll = next();
			if (roll < 0.5) rows.push(["Total", `$${sum.toFixed(1)}M`]);
			else if (roll < 0.8) rows.push(["Hard cap", `$${(sum * (0.8 + next())).toFixed(1)}M`]);
			return { header: [pick(["Bucket", "Line item", "Step"]), "Amount"], rows };
		},
		timeline() {
			const n = int(3, 12);
			const sizes = Array.from({ length: n }, () => int(1, 200));
			const rows = names(n).map((name, at) => [name, String(sizes[at])]);
			if (chance(0.5)) {
				let start = 0;
				return { header: ["Part", "Offset", "Verts"], rows: rows.map(([name, size]) => [name!, String((start += Number(size)) - Number(size)), size!]) };
			}
			return { header: [pick(["Step", "CI stage", "Phase"]), "Duration"], rows: rows.map(([name, size]) => [name!, Number(size) > 60 ? `${Math.floor(Number(size) / 60)}m ${Number(size) % 60}s` : `${size}s`]) };
		},
		share() {
			const n = int(3, 24);
			const rows = names(n).map(name => [name, String(int(1, 900))]);
			const sum = rows.reduce((a, row) => a + Number(row[1]), 0);
			if (chance(0.4)) return { header: ["Status", "Count", "Share"], rows: rows.map(([name, x]) => [name!, x!, `${((100 * Number(x)) / sum).toFixed(1)}%`]) };
			if (chance(0.5)) return { header: ["Component", "Share"], rows: rows.map(([name, x]) => [name!, `${((100 * Number(x)) / sum).toFixed(1)}%`]) };
			return { header: ["Location", "Size"], rows: [...rows.map(([name, x]) => [name!, `${x} MB`]), ["Total", `${sum} MB`]] };
		},
		scatter() {
			const n = int(3, 16);
			return table(["Model", "Pass rate", "Cost"], [names(n), Array.from({ length: n }, () => (chance(0.08) ? "timed out" : `${int(0, 100)}%`)), Array.from({ length: n }, () => `$${spread(pick([0.5, 2.5]), 0.05).toFixed(2)}`)]);
		},
		stat() {
			const two = pick([["Collect (old)", "Stream (new)"], ["on", "off"], ["run a", "run b"]]);
			if (chance(0.5)) return table(["run", "wall", "Peak RSS", "Cost"].slice(0, int(2, 4)), [two, [`${int(1, 90)} s`, `${int(1, 90)} s`], [`${int(1, 900)} MiB`, `${int(1, 900)} MiB`], [`$${int(1, 90)}`, `$${int(1, 90)}`]]);
			return { header: ["Metric", "Before", "After"], rows: [["Wall time", `${int(1, 90)} s`, `${int(1, 90)} s`], ["Peak memory", `${int(1, 900)} MiB`, `${int(1, 900)} MiB`]] };
		},
		progress() {
			const n = int(3, 14);
			return table(["Suite", "Passed", "Partial"].slice(0, int(2, 3)), [names(n), Array.from({ length: n }, () => `${int(0, 48)}/48`), Array.from({ length: n }, () => `${int(0, 12)}/12`)]);
		},
		dots() {
			const n = int(3, 18);
			const heads = pick([["stock", "branch", "tsc-rs"], ["GOGC=100", "GOGC=400 (shipped)", "GOGC=800"], ["a", "b", "c", "d", "e"]]);
			const base = Array.from({ length: n }, () => spread(pick([1, 3])));
			const near = chance(0.5);
			return table(["App", ...heads], [names(n), ...heads.map(() => base.map(x => `${digits(x * (near ? 0.9 + next() * 0.2 : spread(1)))} s`))]);
		},
		range() {
			const n = int(3, 9);
			const cells = () => Array.from({ length: n }, () => { const x = spread(1.5, 2); return `$${x.toFixed(1)}k–${(x * (1.05 + next())).toFixed(1)}k`; });
			const roll = next();
			const spans = cells();
			if (roll < 0.35) return table(["Plan", "Value vs $200", "Estimate"], [names(n), spans, spans.map(s => `≈ $${(Number(/[\d.]+/.exec(s)![0]) * 1.02).toFixed(2)}k`)]);
			if (roll < 0.7) return table(["Plan", "Before", "After"], [names(n), spans, cells()]);
			return table(["Case", "Cost", "Tokens"], [names(n), spans, Array.from({ length: n }, () => { const x = int(5, 90); return `${x}k–${x + int(1, 60)}k`; })]);
		},
		stacked() {
			const n = int(3, 13);
			if (chance(0.5)) return table(["Suite", "ok", "fail", "skipped"].slice(0, int(3, 4)), [names(n), ...[0, 1, 2].map(at => Array.from({ length: n }, () => String(int(0, at ? 20 : 300))))]);
			const parts = [0, 1, 2].map(() => Array.from({ length: n }, () => int(100, 90000)));
			return table(["Model", "Cached", "Uncached input", "Output", "Total"], [names(n), ...parts.map(p => p.map(grouped)), parts[0]!.map((_, at) => grouped(parts.reduce((a, p) => a + p[at]!, 0)))]);
		},
		heatmap() {
			const n = int(3, 17);
			const width = int(4, 9);
			const write = pick(WRITERS);
			const decades = pick([0.2, 1, 3]);
			return table(["Task", ...some(["easy", "hard", "code", "math", "prose", "long", "short", "vision", "audio"], width)], [names(n), ...Array.from({ length: width }, () => column(n, write, decades, 0.03))]);
		},
		line() {
			const n = int(4, 26);
			const heads = some(["commits", "+lines", "sessions", "cost ($)", "tokens"], int(1, 4));
			const write = pick(WRITERS);
			return table([pick(["Date", "Week", "Workers"]), ...heads], [Array.from({ length: n }, (_, at) => (heads.length % 2 ? day(at * 3) : String((at + 1) * (at + 1)))), ...heads.map(() => column(n, write, pick([0.5, 2]), 0.04))]);
		},
		diverging() {
			const n = int(3, 12);
			return table(["Request", "Change (%)"], [names(n), Array.from({ length: n }, () => (chance(0.5) ? `+${spread(2).toFixed(1)}%` : `−${spread(pick([1, 3])).toFixed(1)}%`))]);
		},
		odd() {
			return pick<Table>([
				{ header: ["A"], rows: [["1"], ["2"]] },
				{ header: [], rows: [] },
				{ header: ["A", "B"], rows: [] },
				{ header: ["A", "B"], rows: [["x"], ["y", "3", "extra"], []] },
				{ header: ["", "doc", "lines", "", "doc", "lines"], rows: [["1", "a", "20", "4", "d", "50"], ["2", "b", "30", "5", "e", "60"], ["3", "c", "40", "", "", ""]] },
				{ header: ["Name", "Big"], rows: [["a", "1e300"], ["b", "1e-300"], ["c", "1e400"], ["d", "9e307"]] },
				{ header: ["Name", "Zero", "Same"], rows: ["a", "b", "c", "d", "e"].map(name => [name, "0", "5"]) },
				{ header: ["wire", "calls", "files"], rows: [["anthropic / chat / gemini → 3 wires", "12 / 9 / 4", "6 / 0 / 2"], ["other", "3", "4"], ["last", "8", "1"]] },
				{ header: ["Name", "V"], rows: Array.from({ length: 60 }, (_, at) => [`row ${at}`, String((at * 37) % 101)]) },
			]);
		},
	};
	const kinds = Object.keys(shapes);
	return Array.from({ length: count }, (_, at) => {
		if (at % 2) return free();
		const made = shapes[kinds[(at / 2) % kinds.length]!]!();
		return made;
	});
}
