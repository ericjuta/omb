/**
 * Records calls of the functions that this package ports: addresses, rules, capabilities, context usage, tool names, schemas and search.
 *
 * <omb>/scripts/offline .. bun calls_of_upstream.ts <omb>/packages/ca_contract_api/fixtures
 */
import "./scratch_only";
import { effectiveReserveTokens, resolveThresholdTokens } from "@oh-my-pi/pi-agent-core/compaction";
import * as capability from "@oh-my-pi/pi-coding-agent/capability";
import "@oh-my-pi/pi-coding-agent/capability/mcp";
import { bucketRules } from "@oh-my-pi/pi-coding-agent/capability/rule-buckets";
import * as rule from "@oh-my-pi/pi-coding-agent/capability/rule";
import * as events from "@oh-my-pi/pi-coding-agent/extensibility/shared-events";
import { extractUriScheme, parseInternalUrl } from "@oh-my-pi/pi-coding-agent/internal-urls/parse";
import { mcpToolNameParts } from "@oh-my-pi/pi-coding-agent/mcp/tool-names";
import * as usage from "@oh-my-pi/pi-coding-agent/session/context-usage";
import * as names from "@oh-my-pi/pi-coding-agent/tools/builtin-names";
import { jtdToJsonSchema } from "@oh-my-pi/pi-coding-agent/tools/jtd-to-json-schema";
import { jtdToTypeScript } from "@oh-my-pi/pi-coding-agent/tools/jtd-to-typescript";
import { clampTimeout, resolveLspTimeouts, TOOL_TIMEOUTS } from "@oh-my-pi/pi-coding-agent/tools/tool-timeouts";
import { fuzzyHits, fuzzyMatch, fuzzyRank } from "@oh-my-pi/pi-coding-agent/utils/fuzzy";
import { Calls, Dice } from "./calls";

const out = process.argv[2]!;
/** Fixtures keep a small part of the calls. `ORACLE_TIMES=8` records about as many as were compared once. */
const times = Number(process.env.ORACLE_TIMES ?? 1);
const some = <T>(dice: Dice, of: number, make: () => T): T | undefined => (dice.below(of) === 0 ? make() : undefined);
const list = <T>(dice: Dice, most: number, make: () => T): T[] => Array.from({ length: dice.below(most + 1) }, make);

// ---- addresses ----------------------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(1);
	const parts = ["skill", "SKILL", "local", "ssh", "http", "file", ":", "://", ":/", "//", "/", "a", "plugin:name", "Host", "@", "user@h", ":2222", "%20", "%zz", "..", ".", "?q=foo.bar", "&b=1", "#frag", " ", "é", "😀", "\\", "1-20", "[::1]", "x.md", "+", "%E2%82%AC", "\t", "\n"];
	const read = (text: string) => {
		const u = parseInternalUrl(text);
		return [u.protocol, u.rawHost, u.rawPathname ?? null, u.rawHref ?? null, u.href, u.host, u.hostname, u.pathname, u.search, u.hash, u.searchParams.get("q")];
	};
	const fixed = ["skill://my-skill/a/b?q=1#x", "agent://output_id?q=foo.bar", "local://", "local:///a", "ssh://alice%40prod:22/~/x", "issue://3", "pr://3/diff", "omp://x.md:1-20", "mcp://srv/res?x=%2F", "vault://_/", "c:\\x", "a:b", "", "http://EXAMPLE.com:80/a/../b", "https://é.com/ü?ö#ä", "skill://a b/c d", "SKILL://My-Skill"];
	for (const text of [...fixed, ...Array.from({ length: 800 * times }, () => dice.pick(["skill://", "ssh://", "local://", "http://", ""]) + dice.text(parts, 6))]) {
		// Bun gives an address with a user and no path the path "/", though only http and its like have one.
		if (!/^(?!https?:)[^:/]*:\/\/[^/?#]*@[^/?#]*[?#]/i.test(text)) calls.call("parseInternalUrl", read, text);
		calls.call("extractUriScheme", (t: string) => extractUriScheme(t) ?? null, text);
	}
	await calls.write(`${out}/urls.txt`);
}

// ---- rules --------------------------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(2);
	const agents = ["scout", "Scout", "foreman-{A , b}", "for*", "*", "[a-c]x", "!main", "main", " sub ", "a,b", "{x,y}z", "?ub", "", "tool:edit(*.{ts,tsx})", "a\\*", "**", "x/y"];
	const field = () => dice.pick<unknown>([undefined, null, 3, true, "", dice.pick(agents), list(dice, 3, () => dice.pick<unknown>([...agents, 4, null])), `${dice.pick(agents)}, ${dice.pick(agents)}`]);
	for (let i = 0; i < 200 * times; i++) {
		const value = field();
		calls.call("parseRuleAgents", (v: unknown) => rule.parseRuleAgents(v) ?? null, value === undefined ? null : value);
		const patterns = some(dice, 8, () => null) === null ? null : (rule.parseRuleAgents(value) ?? null);
		calls.call("ruleAppliesToAgent", (p: string[] | null, n: string | null) => rule.ruleAppliesToAgent({ agents: p ?? undefined }, n ?? undefined), patterns, dice.pick([null, "main", "sub", " Scout", "foreman-a", "foreman-b", "ax", "xz", "a*", "x/y", ""]));
	}
	const conditions = ["*.rs", "src/**/*.ts", "a.*b", "(?i)foo", "(?ims)a.b", "(?x)a", "(?im)^x$", "foo|bar", "[ab]", "{a,b}", "?", " *.md ", "console\\.log", "(?=[\\s\\S]*a)(?=[\\s\\S]*b)", "(?=[\\s\\S]*?a)", "(", "a{2,1}", "(?<n>a)\\k<n>", "", "\\d+", "**/*.{a,b}", "*.a b"];
	const texts = ["foo", "FOO bar", "a\nb", "ab", "console.log(1)", "x\n12", "", "a.b"];
	for (const c of conditions) {
		calls.call("compileRuleCondition", (p: string, t: string[]) => {
			try {
				return t.map(x => rule.compileRuleCondition(p).test(x));
			} catch {
				return "refused";
			}
		}, c, texts);
	}
	const conditionField = () => dice.pick<unknown>([undefined, null, 5, "", dice.pick(conditions), list(dice, 3, () => dice.pick<unknown>([...conditions, 1]))]);
	for (let i = 0; i < 250 * times; i++) {
		const front = JSON.parse(JSON.stringify({
			condition: conditionField(), ttsr_trigger: some(dice, 4, conditionField), ttsrTrigger: some(dice, 4, conditionField),
			astCondition: some(dice, 3, conditionField), question: some(dice, 3, () => dice.pick<unknown>(["", "  ", " is it? ", 7])), scope: some(dice, 2, field),
		})) as Record<string, unknown>;
		calls.call("parseRuleConditionAndScope", (f: Record<string, unknown>) => {
			const r = rule.parseRuleConditionAndScope(f as never);
			return [r.condition ?? null, r.astCondition ?? null, r.question ?? null, r.scope ?? null];
		}, front);
	}
	for (let i = 0; i < 200 * times; i++) {
		const rules = Array.from({ length: 1 + dice.below(5) }, (_, n) => ({
			name: dice.pick(["r", "s", "t", " u"]) + n, provider: dice.pick(["builtin-defaults", "native"]), condition: some(dice, 3, () => list(dice, 1, () => "x")) ?? null,
			question: some(dice, 6, () => "q") ?? null, alwaysApply: some(dice, 2, () => dice.below(2) === 0) ?? null, description: some(dice, 2, () => dice.pick(["d", ""])) ?? null,
			agents: some(dice, 4, () => [dice.pick(["main", "s*"])]) ?? null,
		}));
		const options = { disabledRules: list(dice, 2, () => dice.pick(["r0", " s1 ", "t2", "", "u0"])), builtinRules: dice.below(3) !== 0, agentName: some(dice, 2, () => dice.pick(["main", "scout"])) ?? null, replace: dice.below(3) === 0 };
		const accepted = rules.filter(() => dice.below(3) !== 0).map(r => r.name);
		calls.call("bucketRules", (given: typeof rules, o: typeof options, accepts: string[]) => {
			const manager = { addRule: (r: { name: string }) => accepts.includes(r.name), replaceRules: (all: { name: string }[]) => new Set(all.map(r => r.name).filter(n => accepts.includes(n))) };
			const full = given.map(r => ({ name: r.name, path: "/r", content: "", condition: r.condition ?? undefined, question: r.question ?? undefined, alwaysApply: r.alwaysApply ?? undefined, description: r.description ?? undefined, agents: r.agents ?? undefined, _source: { provider: r.provider, providerName: "", path: "/r", level: "user" } }));
			const b = bucketRules(full as never, manager as never, { disabledRules: o.disabledRules, builtinRules: o.builtinRules, agentName: o.agentName ?? undefined, replaceTtsrRules: o.replace });
			return [b.rulebookRules.map(r => r.name), b.alwaysApplyRules.map(r => r.name)];
		}, rules, options, accepted);
	}
	await calls.write(`${out}/rules.txt`);
}

// ---- capabilities -------------------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(3);
	const registered = capability.getCapability("mcps")!;
	const all = ["p0", "p1", "p2", "p3"];
	for (let i = 0; i < 200 * times; i++) {
		const providers = all.slice(0, 1 + dice.below(4)).map(id => ({
			id, displayName: id.toUpperCase(), priority: dice.pick([5, 50, 50, 100]), error: some(dice, 8, () => "broken") ?? null, warnings: list(dice, 1, () => "careful"),
			items: list(dice, 4, () => ({ name: dice.pick(["a", "b", "c", "d", ""]), command: dice.pick(["", "x", "x", "y", "z"]), use: dice.pick(["keep", "keep", "keep", "keep", "drop", "suppress", "inactive"]) })),
		}));
		const options = {
			providers: some(dice, 6, () => list(dice, 3, () => dice.pick(all))) ?? null, exclude: list(dice, 1, () => dice.pick(all)), includeDisabledProviders: dice.below(4) === 0,
			includeInvalid: dice.below(4) === 0, includeDisabled: dice.below(2) === 0, disabledItems: list(dice, 2, () => `mcp:${dice.pick(["a", "b", "c"])}`), off: list(dice, 1, () => dice.pick(all)),
		};
		const given = JSON.parse(JSON.stringify([providers, options])) as unknown[];
		(registered.providers as unknown[]).length = 0;
		for (const p of providers) {
			capability.registerProvider("mcps", {
				id: p.id, displayName: p.displayName, description: "", priority: p.priority,
				load: async () => {
					if (p.error) throw new Error(p.error);
					return { items: p.items.map(x => ({ name: x.name, command: x.command || undefined, use: x.use, _source: { provider: p.id, providerName: "", path: `/${p.id}/${x.use}`, level: "user" } })), warnings: p.warnings } as never;
				},
			} as never);
		}
		capability.setDisabledProviders(options.off);
		// The path of an item says what is to be done with it, so that the port can read it there too.
		type Item = { name: string; command?: string; _shadowed?: boolean; _source: { provider: string; path: string } };
		const use = (source: { path: string }) => source.path.split("/")[2];
		const result = await capability.loadCapability<Item>("mcps", {
			cwd: process.env.HOME!, providers: options.providers ?? undefined, excludeProviders: options.exclude, includeDisabledProviders: options.includeDisabledProviders,
			includeInvalid: options.includeInvalid, includeDisabled: options.includeDisabled, disabledExtensions: options.disabledItems,
			filter: x => use(x._source) !== "drop", suppress: x => use(x._source) === "suppress", isSourceDisabled: source => use(source) === "inactive",
		} as never);
		const show = (x: Item) => `${x._source.provider} ${x.name} ${x.command ?? ""}`;
		calls.add("loadCapability", given, [result.items.map(show), result.all.map(x => [show(x), x._shadowed === true]), result.warnings.map(w => w.replace("Error: ", "")), result.providers]);
	}
	await calls.write(`${out}/capabilities.txt`);
}

// ---- context usage ------------------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(4);
	const tokenizer = { countTokens: (text: string | string[]) => (Array.isArray(text) ? text : [text]).reduce((n, t) => n + t.length, 0), countMessages: () => 0 };
	const blocks = ["abcdefghij", "klmnopqrst", "xx", ""];
	for (let i = 0; i < 150 * times; i++) {
		const built = list(dice, 3, () => dice.pick(blocks));
		const prompt = built.map(b => (dice.below(4) === 0 ? dice.pick(blocks) : b)).concat(list(dice, 1, () => "tail"));
		const sources: { id: string; kind: string; label: string; block: number; start: number; end: number }[] = [];
		built.forEach((b, block) => {
			let at = 0;
			while (at < b.length && dice.below(3) !== 0) {
				const start = at + dice.below(3);
				const end = Math.min(b.length, start + 1 + dice.below(4));
				if (start >= end) break;
				sources.push({ id: `${block}:${start}`, kind: dice.pick(["skills", "instruction-files"]), label: "l", block, start, end });
				at = end;
			}
		});
		if (dice.below(2)) sources.reverse();
		calls.call("computeNonMessageBreakdown", (p: string[], b: string[], s: typeof sources) => {
			const r = usage.computeNonMessageBreakdown({ systemPrompt: p, systemPromptSources: { blocks: b, sources: s } } as never, tokenizer as never);
			const left = usage.claimPromptSources(p, { blocks: b, sources: s } as never).left.map(x => x.id);
			return [r.skillsTokens, r.instructionFilesTokens, r.toolsTokens, r.systemContextTokens, r.systemPromptTokens, left];
		}, prompt, built, sources);
		const window = dice.pick([0, 1000, 8192, 200000, 1000000]);
		const settings = { enabled: dice.below(5) !== 0, strategy: dice.pick(["off", "summary", "summary"]), thresholdPercent: dice.pick([-1, 50, 80, 100]), thresholdTokens: dice.pick([-1, -1, 700, 150000]), reserveTokens: dice.pick([undefined, 100, 16384]) };
		const limits = { enabled: settings.enabled, off: settings.strategy === "off", threshold: resolveThresholdTokens(window, settings as never), reserve: effectiveReserveTokens(window, settings as never) };
		if (!Number.isFinite(limits.threshold) || !Number.isFinite(limits.reserve)) continue;
		const lead = some(dice, 2, () => dice.pick([0, 100, 20000])) ?? null;
		calls.add("computeCompactionBoundaries", [limits, window, lead], usage.computeCompactionBoundaries(settings as never, window, lead ?? undefined));
		const tokens = { skillsTokens: dice.below(500), instructionFilesTokens: dice.below(500), systemToolsTokens: dice.below(3000), systemContextTokens: dice.below(500), systemPromptTokens: dice.below(2000), messagesTokens: dice.below(150000) };
		const used = Object.values(tokens).reduce((a, b) => a + b, 0) + (dice.below(2) ? 0 : dice.below(1000));
		const b = usage.computeContextBreakdown({ model: { contextWindow: window }, agent: { tokenizer }, getContextBreakdown: () => ({ ...tokens, usedTokens: used }) } as never, { compaction: settings, sourceRevision: 0 } as never);
		calls.add("computeContextBreakdown", [tokens, used, window, limits], [b.categories.map(c => [c.label, c.tokens]), b.usedTokens, b.autoCompactBufferTokens, b.freeTokens, b.thresholdTokens ?? null]);
	}
	await calls.write(`${out}/usage.txt`);
}

// ---- tools --------------------------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(5);
	const words = ["Bash", "bash", "Read", "exec", "mcp__a__b", "MCP__x", "Task", "WebSearch", "web_search", "grep", "Glob", "Edit", "MultiEdit", "TodoWrite", "", "foo", "Foo-Bar", "search", "find", ...names.BUILTIN_TOOL_NAMES, ...names.HIDDEN_TOOL_NAMES];
	for (const w of words) {
		calls.call("normalizeToolName", names.normalizeToolName, w);
		calls.call("normalizeClaudeCodeToolName", names.normalizeClaudeCodeToolName, w);
	}
	for (let i = 0; i < 80 * times; i++) {
		const some_ = list(dice, 7, () => dice.pick(words));
		calls.call("normalizeToolNames", (n: string[]) => names.normalizeToolNames(n), some_);
		calls.call("presentationOrder", (n: string[], b: string[]) => names.presentationOrder(n, new Set(b)), some_, list(dice, 5, () => dice.pick(words)));
		calls.call("mcpToolNameParts", (a: string, b: string) => mcpToolNameParts(a, b), dice.text(["srv", "My-", "_", "1", ".", "é", " ", "A"], 5), dice.text(["get", "srv", "_", "2", "/", "X", "srv_"], 5));
	}
	for (const tool of Object.keys(TOOL_TIMEOUTS)) {
		for (const asked of [null, 0, 0.5, 4, 30, 299, 301, 9999]) {
			for (const most of [null, 0, 10, 100]) calls.call("clampTimeout", (t: string, a: number | null, m: number | null) => clampTimeout(t as never, a ?? undefined, m ?? undefined), tool, asked, most);
		}
	}
	for (const asked of [null, 1, 40, 500]) for (const wait of [1, 20, 60, 900]) for (const most of [null, 0, 30]) {
		const r = resolveLspTimeouts(asked ?? undefined, wait, most ?? undefined);
		calls.add("resolveLspTimeouts", [asked, wait, most], Object.values(r).sort((a, b) => b - a));
	}
	const verdict = () => JSON.parse(JSON.stringify({ block: some(dice, 6, () => true), reason: some(dice, 4, () => "why"), input: some(dice, 3, () => ({ a: dice.below(9) })), additionalContext: some(dice, 2, () => dice.pick(["one", "two", " ", ""])) })) as Record<string, unknown>;
	for (let i = 0; i < 80 * times; i++) {
		calls.call("joinToolCallResults", (all: Record<string, unknown>[]) => {
			const joined = { additionalContext: [] as string[] };
			for (const one of all) {
				if (one.block) return one;
				events.accumulateToolCallResult(joined, one);
			}
			return events.buildAggregatedToolCallResult(undefined, joined) ?? {};
		}, list(dice, 4, verdict));
	}
	await calls.write(`${out}/tools.txt`);
}

// ---- JTD ----------------------------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(6);
	const types = ["boolean", "string", "timestamp", "float32", "float64", "int8", "uint8", "int16", "uint16", "int32", "uint32", "object", "integer", "array"];
	const schema = (depth: number): unknown => {
		const deep = (): unknown => (depth <= 0 ? { type: dice.pick(types) } : schema(depth - 1));
		const map = () => Object.fromEntries(list(dice, 3, () => [dice.pick(["a", "b", "kind", "foo-bar", "ref", "type", "$x", "long_name_of_a_member"]), deep()]));
		const form = dice.pick<() => Record<string, unknown>>([
			() => ({ type: dice.pick(types) }), () => ({ enum: list(dice, 3, () => dice.pick(["x", "y", 'q"'])) }), () => ({ elements: deep() }), () => ({ values: deep() }),
			() => ({ properties: map() }), () => ({ optionalProperties: map() }), () => ({ properties: map(), optionalProperties: map() }), () => ({ discriminator: "kind", mapping: map() }),
			() => ({ ref: "node" }), () => ({}), () => ({ type: "object", properties: map(), required: ["a"] }), () => ({ type: "array", items: deep() }), () => ({ anyOf: list(dice, 2, deep) }),
			() => ({ $defs: map(), oneOf: list(dice, 2, deep) }), () => ({ not: deep(), default: deep() }),
		])();
		if (dice.below(6) === 0) form.nullable = dice.below(3) !== 0;
		if (dice.below(8) === 0) form.metadata = { any: 1 };
		if (dice.below(10) === 0) form.description = "d";
		return form;
	};
	for (let i = 0; i < 300 * times; i++) {
		const s = schema(3);
		calls.call("jtdToJsonSchema", jtdToJsonSchema, s);
		calls.call("jtdToTypeScript", jtdToTypeScript, s);
	}
	await calls.write(`${out}/jtd.txt`);
}

/** Upstream can mark the first half of an emoji. The port marks all of it. */
function wholeCharacters(label: string, query: string): [number, number][] | null {
	const ranges: [number, number][] = [];
	for (const [start, end] of fuzzyHits(label, query) ?? []) {
		const to = /[\ud800-\udbff]/.test(label[end - 1]!) ? end + 1 : end;
		const last = ranges.at(-1);
		if (last && last[1] === start) last[1] = to;
		else ranges.push([start, to]);
	}
	return ranges.length > 0 ? ranges : null;
}

// ---- search -------------------------------------------------------------------------------------
{
	const calls = new Calls();
	const dice = new Dice(7);
	const parts = ["image", "provider", "Image", "HTTPServer", "gpt4", "4gpt", "claude", "-", "_", " ", " ", ".", "foo", "Bar", "f", "b", "x2", "é", "É", "ß", "İ", "日本", "😀", "Σ", "re", "s", "/", "1"];
	for (let i = 0; i < 1200 * times; i++) {
		const query = dice.text(parts, 4);
		const text = dice.text(parts, 9);
		calls.call("fuzzyMatch", fuzzyMatch, query, text);
		if (i % 3 === 0 && !text.includes("İ")) calls.call("fuzzyHits", wholeCharacters, text, query);
		if (i % 9 === 0) {
			const items = Array.from({ length: 6 }, () => dice.text(parts, 6));
			calls.call("fuzzyRank", (all: string[], q: string) => fuzzyRank(all.map((t, n) => ({ t, n })), q, x => x.t).map(r => [r.item.n, r.score]), items, query);
		}
	}
	await calls.write(`${out}/fuzzy.txt`);
}
process.exit(0);
