// Records what upstream's small modules answer. `small_tests.blood` compares.
// Copy with offline_only.ts into upstream's packages/coding-agent and run it there:
//   <omb>/scripts/offline HOME=<scratch> bun small.ts <out.jsonl> [rounds]
import "./offline_only";
import { closestEndpointType } from "./src/config/provider-endpoint-type";
import { canonicalKeyId } from "./src/config/keybindings/key-id";
import { KeybindingsManager } from "./src/config/keybindings/keybindings";
import { listKeyId, selectKeyId } from "./src/config/keybindings/matchers";
import { SpaceHoldGesture, tspHoldKey } from "./src/config/keybindings/space-hold";
import { expandPromptTemplate, templateDescription } from "./src/config/prompt-templates";
import { parseModelSpeed } from "./src/config/service-tier";
import { parseCommandArgs, substituteArgs } from "./src/utils/command-args";

const rounds = Number(process.argv[3] ?? 60);
const rows: unknown[] = [];
let state = 0x1234567;
function rnd(n: number): number {
	state ^= state << 13;
	state ^= state >>> 17;
	state ^= state << 5;
	return (state >>> 0) % n;
}
const pick = <T>(xs: readonly T[]): T => xs[rnd(xs.length)] as T;
const text = (parts: readonly string[], n: number) => Array.from({ length: rnd(n) + 1 }, () => pick(parts)).join("");
const attempt = (f: () => unknown) => {
	try {
		return f() ?? null;
	} catch (e) {
		return { error: (e as Error).message };
	}
};
const row = (kind: string, args: unknown[], f: () => unknown) => rows.push([kind, args, attempt(f)]);

const globs = ["*", "**", "?", "/", "a", "b", "gpt", "-", ".", "[ab]", "[^a]", "[!b]", "[a-c]", "{a,b}", "{a,b*,}", "{gpt,{a,b}}", "\\*", "**/", "/**"];
for (let i = 0; i < rounds * 20; i++) {
	const g = (rnd(12) === 0 ? "!" : "") + text(globs, 5);
	const t = text(["a", "b", "c", "/", "gpt", "-", ".", "*"], 6);
	row("glob", [g, t], () => new Bun.Glob(g).match(t));
}
const names = ["vllm", "sglang", "ollama", "llama.cpp", "mlx", "tensorrt", "trt", "lm", "studio", "openai", "litellm", "aphrodite", "tgi"];
for (let i = 0; i < rounds * 3; i++) {
	const s = pick(names).split("");
	for (let k = rnd(3); k > 0; k--) s.splice(rnd(s.length + 1), rnd(2), pick(["x", "-", "_", "L", ""]));
	const v = (rnd(4) === 0 ? `${pick(names)}-` : "") + s.join("");
	row("endpoint", [v], () => closestEndpointType(v));
}
const mods = ["ctrl+", "Shift+", "alt+", "super+", "shift+"];
const keys = ["a", "P", "up", "PageUp", "enter", "return", "esc", "escape", "+", "?", "space", "f5", "tab", "backspace", "delete", "del", "Home", "", "é", "1"];
const chord = () => text([...mods, ""], 3) + pick(keys);
for (let i = 0; i < rounds * 3; i++) {
	const c = chord();
	row("key", [c], () => canonicalKeyId(c));
	const h = pick(["ctrl+", "alt+", "", ""]) + pick(["shift+", "super+", ""]) + pick(["space", "+", "pageUp", "pageDown", "a"]);
	row("tsp", [h], () => tspHoldKey(h));
}
const actions = ["tui.select.up", "tui.select.down", "tui.select.confirm", "tui.select.cancel", "app.message.followUp", "app.message.dequeue", "app.live.toggle", "app.interrupt", "unknown.action"];
for (let i = 0; i < rounds; i++) {
	const config: Record<string, any> = {};
	for (let n = rnd(5); n >= 0; n--) config[pick(actions)] = rnd(3) ? pick([chord(), "ctrl+q", "shift+up", "enter"]) : [pick(["ctrl+q", "up"]), chord()].slice(rnd(3));
	const ids = ["up", "down", "enter", "escape", "ctrl+q", "tab", "ctrl+c", "pageUp"];
	row("keymap", [config, ids], () => {
		const m = KeybindingsManager.inMemory(config);
		const all = m.resolvedBindings() as Record<string, unknown>;
		return [Object.fromEntries(actions.filter(a => a in all).map(a => [a, all[a]])), m.conflicts(), ids.map(k => selectKeyId(k as any, m)), ids.map(k => listKeyId(k as any, m))];
	});
}
for (let i = 0; i < rounds * 2; i++) {
	let clock = 0;
	const real = performance.now;
	performance.now = () => clock;
	const steps: unknown[] = [];
	const answers: unknown[] = [];
	let events: unknown[] = [];
	let enabled = true;
	let hosted = false;
	const g = new SpaceHoldGesture(n => events.push(["untype", n]));
	g.keys = ["space", "f8"];
	g.handler = { enabled: () => enabled, hosted: () => hosted, onStart: () => events.push("start"), onEnd: () => events.push("end") } as any;
	const base = 20 + rnd(110);
	for (let k = 0; k < 14; k++) {
		// Below the release time, so that upstream's timer never matters.
		clock += pick([base, base, base, base + rnd(12), base + rnd(60), 200]);
		if (rnd(25) === 0) enabled = !enabled;
		if (rnd(40) === 0) hosted = !hosted;
		const key = pick(["space", "space", "space", "space", "space", "space", "space", "f8", "a"]);
		const typed = key === "space" ? 1 : 0;
		events = [];
		const use = g.process(key, typed);
		if (use === "type" && typed) g.recordTyped(typed);
		steps.push([clock, key, typed, enabled, hosted]);
		answers.push([use, events]);
	}
	events = [];
	g.dispose();
	performance.now = real;
	rows.push(["hold", steps, answers]);
}
const bits = ["a", "bc", " ", " ", "  ", "'", '"', "\\", "$1", "$@", "$ARGUMENTS", "$2", "$@[2:1]", "$@[2]", "$@[0:]", "$", "\t", "\n", "é", "--x=", "$10", "$@["];
for (let i = 0; i < rounds * 4; i++) {
	const s = text(bits, 9);
	row("args", [s], () => parseCommandArgs(s));
	row("strict", [s], () => parseCommandArgs(s, { strict: true } as any));
	const list = Array.from({ length: rnd(4) }, () => text(bits, 3));
	row("substitute", [s, list], () => substituteArgs(s, list));
	const content = text([...bits, "{{ args[0] }}", "{{arguments}}", "{{ ARGUMENTS }}", '{{ arguments | default("none") }}', "Do it.", "{% if args %}y{% endif %}", "\n"], 5);
	const call = pick(["/t", "/t ", "/u ", "t "]) + text(bits, 5);
	row("expand", [content, call], () => expandPromptTemplate(call, [{ name: "t", description: "", content, source: "x" }]));
	const body = text(["\n", " ", "line", "word ".repeat(13), "日本語".repeat(9), "🎉".repeat(12)], 4);
	const given = pick(["", "", "given"]);
	row("description", [given, body], () => templateDescription(given, body));
}
// The cases of upstream's own tests.
for (const v of ["aphrodite", "TRT-LLM", "vLLM", "llama_cpp", "vllm-nightly", "acme-sglang", "mlx", "sgalng", "tgi", "ollama-vllm", "lm"]) row("endpoint", [v], () => closestEndpointType(v));
for (const s of ["a b c", '"first arg" second', "'first arg' second", '"double" \'single\' "double again"', "", "a  b   c", "a\tb\tc", '"" " "', "$100 @user #tag", "日本語 🎉 café", '"line1\nline2" second',
	'"quoted \\"text\\""', "fix the user's login bug", "don't break it", 'demo -- tool --config="path with spaces"', '--model="model selector"', "--config='path with spaces'", "'tis the season", 'say "hi there',
	"'don't stop' now", 'Button "onClick handler" "disabled support"']) row("args", [s], () => parseCommandArgs(s));
for (const [s, list] of [["Test: $@[2]", ["a", "b", "c"]], ["Test: $@[2:2]", ["a", "b", "c", "d"]], ["Test: $@[3:]", ["a", "b", "c", "d"]], ["Test: $@[5:]", ["a", "b"]], ["Test: $@[0:]", ["a", "b"]],
	["Test: $@", ["foo", "bar", "baz"]], ["Test: $ARGUMENTS", ["foo", "bar", "baz"]], ["$ARGUMENTS", ["$1", "$ARGUMENTS"]], ["$@", ["$100", "$1"]], ["$ARGUMENTS and $ARGUMENTS", ["a", "b"]],
	["$1 $2 $3 $4 $5", ["a", "b"]], ["$1 $2", ["line1\nline2", "tab\tthere"]], ["$1$2", ["a", "b"]], ["$0", ["a", "b"]], ["$1.5", ["a"]], ["pre$ARGUMENTS", ["a", "b"]], ["$ARGUMENTS", ["  leading  ", "trailing  "]],
	["Price: \\$100", []], ["$1: $@ ($ARGUMENTS)", ["first", "second", "third"]], ["Create component $1 with features: $ARGUMENTS", ["Button", "onClick handler", "disabled support"]],
	["Instruction: $1", ["check $@ and $ARGUMENTS", "extra"]], ["Result: $1", ["value with $2", "nested"]]] as [string, string[]][]) row("substitute", [s, list], () => substituteArgs(s, list));
for (const [content, call] of [["Do something.", "/t sample input text"], ["Do: $ARGUMENTS", "/t sample input text"], ["Do: {{arguments}}", "/t sample input text"], ['{{ arguments | default("none") }}', "/t none"],
	["{{ args[0] }}", "/t none"], ["Shell: $1\nExpression: {{ args[0] }}", "/t '{{ missing }} {% if x %} $1'"], ["", "/t none"], ["Do something.", "/t"], ["Do something.\n", "/t sample"]] as const)
	row("expand", [content, call], () => expandPromptTemplate(call, [{ name: "t", description: "", content, source: "x" }]));
for (const s of ["fast", "FAST", " slow ", "ultra", "ultrafast", "std", "standard", "default", "none", "priority", "flex", "", "x", "normal", "off"]) row("speed", [s], () => parseModelSpeed(s));
await Bun.write(process.argv[2] as string, `${rows.map(r => JSON.stringify(r)).join("\n")}\n`);
