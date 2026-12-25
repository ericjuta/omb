/**
 * Records the tool `todo`, and the reading of the forms of the tool `ask` (`tools/todo.ts`, `tools/html-form/*`, `tools/ask.ts`).
 * The forms are those of upstream's own tests and some more.
 *
 * <omb>/scripts/offline .. bun ask_todo.ts <upstream>/packages/coding-agent/test/tools <omb>/packages/ca_contract_data/fixtures/ask_todo.json
 */
import "./scratch_only";
import * as data from "@oh-my-pi/pi-coding-agent/tools/html-form/data";
import { type FormBlock, type FormSpan, parseHtmlForm } from "@oh-my-pi/pi-coding-agent/tools/html-form/parse";
import { AskTool, recoverAskHtml } from "@oh-my-pi/pi-coding-agent/tools/ask";
import { getLatestTodoPhasesFromEntries, markdownToPhases, phasesToMarkdown, TodoTool } from "@oh-my-pi/pi-coding-agent/tools/todo";
import { type } from "@oh-my-pi/omptype";

const [tests, out] = process.argv.slice(2) as [string, string];
const spans = (list: readonly FormSpan[]): string => list.map(s => (s.style ? `{${s.style}:${s.text}}` : s.text)).join("");
const block = (b: FormBlock): unknown[] => {
	switch (b.kind) {
		case "text": return [b.heading ? "heading" : "text", spans(b.spans)];
		case "list": return [b.ordered ? "ol" : "ul", ...b.items.map(spans)];
		case "pre": return ["pre", b.text];
		case "table": return ["table", b.headerRows, ...b.rows.map(row => row.map(spans).join("|"))];
		case "image": return ["image", b.src, b.alt];
		case "svg": return ["svg", b.alt];
		case "mermaid": return ["mermaid", b.source];
		case "field": {
			const f = b.field;
			return f.kind === "choice"
				? [f.select ? "select" : "group", f.name, f.multi, f.other, f.required, spans(f.label), ...f.options.map(o => `${o.checked ? "*" : ""}${o.disabled ? "-" : ""}${o.value}=${spans(o.label)}`)]
				: ["field", f.name, f.type, f.multiline, f.required, spans(f.label), f.value, f.placeholder, f.min ?? null, f.max ?? null, f.pattern ?? null, f.minLength ?? null, f.maxLength ?? null];
		}
	}
};

const htmls = new Set<string>();
for (const name of ["html-form.test.ts", "ask.test.ts"]) {
	const source = await Bun.file(`${tests}/${name}`).text();
	for (const m of source.matchAll(/`([^`]*<[a-z][^`]*)`|'([^'\n]*<[a-z][^'\n]*)'|"([^"\n]*<[a-z][^"\n]*)"/g)) {
		const html = m[1] ?? m[2] ?? m[3] ?? "";
		if (!html.includes("${") && html.length < 4000) htmls.add(html);
	}
}
for (const html of [
	"", "<form>", "<p>no form <b>at</b> all",
	"<form><p>Which\n  database?<br> Take   one</p><label><input type=radio name=db value=a checked>A <code>x</code></label><label><input type=radio name=db value=b>B</label><p>After</p></form>",
	"<form><label for=q>Number</label><input id=q type=number name=n min=1 max=9 value=3 required><input type=hidden name=h value=v><input type=submit><textarea name=t rows=2 maxlength=5>\nabc</textarea></form>",
	"<form><booldeck yes=Fix no=Ignore><card name=a><p>One?</p><ul><li>x<li>y</ul></card><card no='Not now' name=b><img src=a.png alt='A picture'></card><card>none</card></booldeck></form>",
]) htmls.add(html);

const forms = [...htmls].map(html => {
	const form = parseHtmlForm(html);
	const questions = data.fieldQuestions(form);
	const defaults = data.defaultFormData(form);
	return {
		html,
		sections: form.sections.map(s => [s.fieldset, spans(s.title), ...s.blocks.map(block)]),
		hidden: form.hidden,
		cards: form.cards.map(c => [c.name, c.yes, c.no, data.cardQuestion(c), ...c.blocks.map(block)]),
		questions: form.fields.map(f => questions.get(f) ?? null),
		defaults,
		answers: data.formAnswers(form, defaults),
		errors: form.fields.map(f => data.fieldError(f, defaults[f.name]) ?? null),
	};
});

const texts = ["", " ", "5", "0", "12", "1e1", "abc", "a@b", "https://x.test/a", "x y"];
const checks = [
	"<input name=a type=number min=1 max=9>", "<input name=a type=email required>", "<input name=a type=url>", "<input name=a pattern='[a-c]+' minlength=2>", "<input name=a pattern='['>", "<textarea name=a maxlength=2 required></textarea>", "<input name=a type=date>",
].map(html => {
	const [field] = parseHtmlForm(html).fields;
	return { html, texts, errors: texts.map(t => data.fieldError(field!, t) ?? null), values: texts.map(t => (field!.kind === "text" ? data.textValue(field!, t) : null)) };
});

const asks: unknown[] = [];
const ask = new AskTool({ hasUI: true, settings: undefined } as never);
for (const html of [
	"<form><fieldset><legend>Q</legend><input type=radio name=a value=1><input type=radio name=b value=2></fieldset><fieldset><input type=radio name=c><input type=radio name=d></fieldset></form>",
	"<form><booldeck><card name=a>x</card><card>y</card><card name=a>z</card></booldeck><input name=f></form>", "<form><p>hi</p></form>", "<form><input></form>",
]) {
	const r = await ask.execute("c", { html }, undefined, undefined, { hasUI: true, ui: {} } as never);
	asks.push({ html, text: (r.content[0] as { text: string }).text, isError: r.isError ?? false });
}
const recovered = ["<form>x</form>", { html: "h" }, { html: 1 }, {}, { questions: [] }, { questions: [{ id: "a&b", question: "Q <1>?", options: [{ label: "x", description: "d" }, "y"], recommended: 1 }, { question: "Free?", multi: true }, { question: "Many", multi: true, options: ["a"] }] }, { questions: [{}] }]
	.map(args => ({ args, html: recoverAskHtml(args) ?? null }));

const todo: unknown[] = [];
let phases: never[] = [];
let file: string | undefined = "/s.jsonl";
const tool = new TodoTool({ getTodoPhases: () => phases, setTodoPhases: (next: never[]) => void (phases = next), getSessionFile: () => file } as never);
const run = async (args: unknown): Promise<void> => {
	const r = await tool.execute("c", args as never);
	todo.push({ args, text: (r.content[0] as { text: string }).text, details: r.details, isError: r.isError ?? false });
};
for (const args of [
	{ op: "view" }, { op: "done", task: "x" }, { op: "append" }, { op: "append", items: ["one", "two"] }, { op: "append", items: ["one"] }, { op: "append", items: ["three", "three"] },
	{ op: "append", items: ["later"], phase: "Next" }, { op: "append", items: ["blank"], phase: "  " }, { op: "done", task: "one" }, { op: "start", task: "later" }, { op: "start", task: ["one", "two"] }, { op: "start" },
	{ op: "done", task: "task-1" }, { op: "done", task: "nothing" }, { op: "done", task: "two; later" }, { op: "view" }, { op: "drop", phase: "Tasks" }, { op: "drop", phase: "Nope" }, { op: "drop" }, { op: "rm", task: ["one"] }, { op: "rm", phase: "Tasks" }, { op: "rm" },
	{ op: "done", items: ["later"] }, { op: "init" }, { op: "init", items: [] }, { op: "init", items: ["a", "a"] }, { op: "init", list: [{ phase: "P", items: ["a"] }, { phase: "P", items: ["b", "a"] }] },
	{ op: "init", list: [{ phase: "Investigate", items: ["Read config", "Reproduce"] }, { phase: "", items: ["Patch, parser", "Test\nit"] }] }, { op: "done", task: "Patch, parser" }, { op: "done", task: "Read config, Reproduce" }, { op: "view" }, { op: "done", task: "none known" },
	{ op: "init", items: ["{\"phase\":\"x\"}", "ok"] }, { op: "init", tasks: ["x"] }, { op: "append", tasks: 1, name: 2 }, { op: "what" }, { op: "view", items: [] }, { op: "init", list: [{ phase: "x", items: [] }] }, { op: "done", task: 5 },
	{ list: [{ phase: "R", items: ["r"] }] }, { items: ["s"], phase: "R" }, { items: ["t"] }, { task: "r" }, {}, [], "x", { op: "{\"op\":\"init\",\"items\":[\"m\",\"n\"]}" }, { op: "{not", items: ["x"] }, { op: "init", list: [], items: ["flat"], phase: "Named" },
	{ op: "append", items: ["1", "2", "3", "4", "5", "6"] }, { op: "done", task: "9" }, { op: "done", phase: "Named" }, { op: "view" },
]) {
	if (todo.length === 40) file = undefined;
	await run(args);
}
const branch = [
	{ type: "message", id: "a", message: { role: "toolResult", toolName: "todo", details: { op: "init", phases: [{ name: "A", tasks: [{ content: "x", status: "blocked" }] }] } } },
	{ type: "message", id: "b", message: { role: "toolResult", toolName: "todo", details: { op: "view", phases: [] } } },
	{ type: "message", id: "c", message: { role: "toolResult", toolName: "todo", isError: true, details: { op: "done", phases: [] } } },
	{ type: "message", id: "d", message: { role: "toolResult", toolName: "bash", details: { phases: [] } } },
];
const latest = getLatestTodoPhasesFromEntries(branch as never);
const markdown = [
	"# A\n- [ ] x\n- [x] y\n  more\n  \\# no heading\n* [/] z\n- [-] w\n", "- [ ] loose\nwhat\n- [?] q\n- [ ]\n## B ##\n+ \\[X\\] esc\n",
].map(md => { const r = markdownToPhases(md); return { md, ...r, again: phasesToMarkdown(r.phases) }; });

const schemaOf = (t: { parameters: unknown }): unknown => (t.parameters as ReturnType<typeof type>).toJsonSchema();
await Bun.write(out, `${JSON.stringify({
	forms, checks, asks, recovered, todo, latest, markdown,
	tools: { ask: { description: ask.description, schema: schemaOf(ask as never) }, todo: { description: tool.description, schema: schemaOf(tool as never) } },
}, null, 1)}\n`);
console.log(forms.length, "forms,", todo.length, "calls of todo");
process.exit(0);
