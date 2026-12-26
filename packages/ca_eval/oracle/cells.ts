/** Records what omp's `eval` makes of the cells in `cells.json`: `cells.ts <cells.json> <file to write>`. */
import "./scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { disposeAllKernelSessions } from "@oh-my-pi/pi-coding-agent/eval/py/executor";
import { EvalTool } from "@oh-my-pi/pi-coding-agent/tools/eval";

const [list, target] = [path.resolve(process.argv[2]), path.resolve(process.argv[3])];
const work = path.join(process.env.ORACLE_SCRATCH as string, "work");
fs.mkdirSync(work, { recursive: true });
fs.writeFileSync(path.join(work, "script.py"), "loaded = 'yes'\nprint('from a file')\n");
fs.writeFileSync(path.join(work, "with space.py"), "print('spaced')\n");
fs.writeFileSync(path.join(work, "notes.txt"), "one\ntwo\nthree\n");
fs.writeFileSync(path.join(work, "mine.py"), "value = 7\n");
fs.writeFileSync(path.join(work, "script.ts"), "const loaded: string = 'yes';\nprint('from a file')\n");
fs.writeFileSync(path.join(work, "mine.ts"), "export const value: number = 7;\n");
process.chdir(work);

const sessions: Record<string, unknown>[][] = JSON.parse(fs.readFileSync(list, "utf8"));
const lines: string[] = [];
/** Long texts and lists by their ends, so that the file stays small. */
const short = (value: unknown): unknown => {
	if (typeof value === "string") return value.length > 2000 ? `${value.slice(0, 800)}<${value.length}>${value.slice(-800)}` : value;
	if (Array.isArray(value)) return (value.length > 12 ? [...value.slice(0, 3), `<${value.length}>`, ...value.slice(-3)] : value).map(short);
	if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, short(v)]));
	return value;
};
/** A cell of JavaScript has a name that is never the same. */
const plain = (text: string) => text.replace(/js-cell-[\w-]+\.js/g, "js-cell.js").replaceAll(work, "$R").replaceAll(process.env.ORACLE_SCRATCH as string, "$S");
for (const [number, cells] of sessions.entries()) {
	const tool = new EvalTool({ cwd: work, hasUI: false, settings: Settings.isolated({ "eval.js": sessions[0][0].language === "js" }), getSessionFile: () => null, getSessionSpawns: () => null, getEvalSessionId: () => `s${number}` } as never);
	for (const [index, { stop, ...cell }] of cells.entries()) {
		const user = new AbortController();
		if (stop) setTimeout(() => user.abort(), stop as number);
		let said: unknown;
		try {
			const result = await tool.execute(`call-${number}-${index}`, cell as never, user.signal, undefined);
			const shown = result.details?.cells?.[0];
			said = {
				content: result.content.map(b => (b.type === "text" ? b.text : `<${(b as { mimeType: string }).mimeType}>`)), isError: result.isError ?? null, notice: result.details?.notice ?? null, detailsError: result.details?.isError ?? null,
				output: shown?.output, exitCode: shown?.exitCode ?? null, status: shown?.status, title: shown?.title ?? null, code: shown?.code, events: shown?.statusEvents ?? null, elided: shown?.statusEventsElided ?? null, views: shown?.views ?? null,
				truncation: result.details?.meta?.truncation ?? null,
			};
		} catch (error) {
			said = { failed: (error as Error).message };
		}
		lines.push(plain(JSON.stringify({ session: number, args: cell, stop, said: short(said) })));
	}
}
fs.writeFileSync(target, `${lines.join("\n")}\n`);
await disposeAllKernelSessions();
process.exit(0);
