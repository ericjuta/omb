/** Records what upstream's judges ask, read and refuse, against a scripted fetch. See ../PARITY.md for how to run it. */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import { createNativeJudge, renderJudgmentPrompt, TextJudge, type JudgmentRequest, type TextPrompt } from "@oh-my-pi/pi-ai";
import { calculateCost, getBundledModel } from "@oh-my-pi/pi-catalog/models";

const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
/** 300 times 300 points, all black. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAASwAAAEsAQAAAABRBrPYAAAAIklEQVR42u3BMQEAAADCoPVPbQo/oAAAAAAAAAAAAAAAeBkttAABAZVTBAAAAABJRU5ErkJggg==";
const ONE_POINT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const picture = { type: "image" as const, data: PNG, mimeType: "image/PNG" };
const noul = { type: "noul", instructions: "Is it <good>?" };
const three = {
	good: { type: "noul", instructions: "Is it good?", criteria: { true: "it helps", false: "it harms" } },
	kind: { type: "choice", instructions: "Which kind?", criteria: { bug: "something broken", feature: null } },
	size: { type: "score", instructions: "How large?", criteria: ["tiny", "medium", "huge"] },
};
const state = { title: "Übergröße & <b>", nested: { list: [1, 2.5, "x: y", null, true], empty: {} }, note: null, count: 3 };

type Answer = { status?: number; headers?: Record<string, string>; body: unknown };
interface Case { name: string; model: string; key?: string; state: unknown; questions: Record<string, any>; images?: any[]; answers: Answer[] }

const usage = { input_tokens: 100, output_tokens: 7 };
/** An answer to `questions` as each API gives it. */
function answered(api: string, questions: Record<string, any>, more: Record<string, unknown> = {}): unknown {
	const ids = Object.keys(questions);
	const portable = ids.every(id => /^[A-Za-z0-9_-]{1,64}$/.test(id));
	const byPlace = api === "google-decisions" || (!portable && ["openrouter-decisions", "stencil-systemone", "ollama-systemone"].includes(api));
	const plain = (q: any) =>
		q.type === "noul" ? { type: "noul", noul: 0.75 }
			: q.type === "choice" ? { type: "choice", choice: "bug", probabilities: { bug: 0.9, feature: 0.1 }, confidence: 0.8, legend: "x" }
			: q.type === "score" ? { type: "score", score: 1.25, probabilities: { "0": 0.1, "1": 0.55, "2": 0.35 }, confidence: 0.5 }
			: { type: "box", box: { top: 0.1, bottom: 0.9, left: 0.25, right: 0.5 }, confidence: 0.6 };
	if (api === "openai-decisions") {
		const answers = ids.map(name => {
			const q = questions[name], a: any = plain(q);
			const list = (p: Record<string, number>) => Object.entries(p).map(([value, probability]) => ({ value: q.type === "score" ? Number(value) : value, probability }));
			return q.type === "noul" ? { type: "predicate", name, probability: 0.75 } : { ...a, name, ...(a.probabilities ? { probabilities: list(a.probabilities) } : {}) };
		});
		return { model: "gpt-served", answers, usage: { prompt_tokens: 100, completion_tokens: 7 }, ...more };
	}
	const answers = Object.fromEntries(ids.map((id, i) => [byPlace ? `q${i}` : id, plain(questions[id])]));
	const body = { answers, model: "served-1", usage: api === "google-decisions" ? { total_input_tokens: 100, total_output_tokens: 7 } : usage, ...more };
	return api === "workers-ai-systemone" ? { result: body, success: true, errors: [] } : body;
}

const JUDGES: [string, string][] = [
	["cloudflare-workers-ai/@cf/cloudflare/clef", "workers-ai-systemone"], ["google/gemini-decision-1", "google-decisions"], ["liquid/d1.2", "liquid-systemone"], ["nace/drex-max-v1.1", "nace-systemone"],
	["ollama-cloud/clef:27b", "ollama-systemone"], ["openai/gpt-6-luna-decisions", "openai-decisions"], ["openrouter/baseten/bison-1", "openrouter-decisions"], ["stencil/jev-1.16.0", "stencil-systemone"],
	["subq/subq-snap-1.3", "subq-systemone"], ["typesafe/jev-latest", "typesafe"], ["opencode-zen/jev-1.13", "typesafe"],
];
const cases: Case[] = [];
const cloudflare = JSON.stringify({ token: "cf-token", accountId: "acc1" });
for (const [model, api] of JUDGES) {
	const key = api === "workers-ai-systemone" ? cloudflare : "key-1";
	const add = (name: string, questions: Record<string, any>, more: Partial<Case> = {}) =>
		cases.push({ name: `${model}: ${name}`, model, key, state, questions, answers: [{ body: answered(api, questions) }], ...more });
	add("three questions", three);
	add("a text", { good: noul }, { state: "only a text" });
	add("ids that are not portable", { "is it good?": noul, "ü": three.kind });
	add("an image", { good: noul }, { images: [picture] });
	add("an image beside a list", { good: noul }, { state: ["a", 1], images: [{ ...picture, detail: "original" }] });
	add("a box", { where: { type: "box", instructions: "Find it", image: 0 } }, { images: [picture] });
	add("many questions", Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`n${i}`, noul])), { answers: [] });
}
const T = "typesafe/jev-latest", O = "openrouter/baseten/bison-1", A = "openai/gpt-6-luna-decisions", C = "cloudflare-workers-ai/@cf/cloudflare/clef";
const one = (name: string, model: string, answers: Answer[], more: Partial<Case> = {}) => cases.push({ name, model, key: model === C ? cloudflare : "key-1", state: "s", questions: { good: noul }, answers, ...more });
one("a refusal", O, [{ body: { answers: { good: { type: "refusal" } }, usage: { input_tokens: 5, output_tokens: 0, cost: 0.25 } } }]);
one("a refusal of OpenAI", A, [{ body: { answers: [{ type: "refusal", name: "good" }], usage } }]);
one("a price of its own", O, [{ body: { answers: { good: { type: "noul", noul: 0 } }, usage: { input_tokens: 5, output_tokens: 1, cost: 0.125 } } }]);
one("out of range", T, [{ body: { answers: { good: { type: "noul", noul: 1.5 } }, usage } }]);
one("no answer", T, [{ body: { answers: {}, usage } }]);
one("another kind of answer", T, [{ body: { answers: { good: { type: "score", score: 1 } }, usage } }]);
one("no judgment at all", T, [{ body: { hello: 1 } }]);
one("the bare form of a proxy", C, [{ body: { answers: { good: { type: "noul", noul: 1 } }, usage } }]);
one("a token without an account", C, [], { key: "only-a-token" });
one("busy, then fine", T, [{ status: 429, headers: { "retry-after": "0" }, body: { error: { message: "slow", code: "busy" } } }, { body: { answers: { good: { type: "noul", noul: 0.5 } }, usage } }]);
one("busy for good", T, [429, 503, 500].map(status => ({ status, headers: { "retry-after": "0" }, body: { error: { message: "slow", type: "busy" } } })));
one("not found", T, [{ status: 404, body: { error: { message: "model not found", code: "model_not_found" } } }]);
one("no gateway key", T, [{ status: 502, body: { error: { message: "none left", code: "upstream_credentials_exhausted" } } }]);
one("a gateway with another model", T, [{ headers: { "x-bifrost-routing-info-requested-model": "jev-latest", "x-bifrost-routing-info-provider": "openai", "x-bifrost-routing-info-model": "gpt-9" }, body: { answers: { good: { type: "noul", noul: 1 } }, usage } }]);
one("a gateway with the same model", T, [{ headers: { "x-bifrost-routing-info-requested-model": "jev-latest", "x-bifrost-routing-info-provider": "openai", "x-bifrost-routing-info-model": "jev-latest" }, body: { answers: { good: { type: "noul", noul: 1 } }, usage } }]);
one("a box without its image", T, [], { questions: { where: { type: "box", instructions: "x", image: 1 } }, images: [picture] });
one("a wrong type of image", T, [], { images: [{ ...picture, mimeType: "image/webp" }] });
one("too many images", C, [], { images: [picture, picture, picture, picture, picture] });
one("images for a model without eyes", "opencode-zen/jev-1.13", [], { images: [picture] });
one("a picture that is too small", T, [], { images: [{ ...picture, data: ONE_POINT }] });
one("no base64", T, [], { images: [{ ...picture, data: "??" }] });
one("a media URL for Nace", "nace/drex-max-v1.1", [{ body: { answers: { good: { type: "noul", noul: 1 } }, usage } }], { state: { a: ["see data:image/png;name=x;base64,AAAA here", "data:text/plain;base64,AAAA"] } });

const out: string[] = [];
for (const c of cases) {
	const slash = c.model.indexOf("/");
	const model = getBundledModel(c.model.slice(0, slash) as never, c.model.slice(slash + 1) as never) as any;
	const requests: unknown[] = [], served: unknown[] = [];
	const queue = [...c.answers];
	const scripted = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
		const headers: Record<string, string> = {};
		for (const [name, value] of new Headers(init?.headers)) headers[name] = value;
		const body = String(init?.body).replaceAll(uuid, "<uuid>");
		requests.push({ url: String(url), headers, body: JSON.parse(body) });
		// "many questions" is answered as it is asked, whatever the size of its parts.
		const parsed = JSON.parse(body);
		const asked = Array.isArray(parsed.questions) ? Object.fromEntries(parsed.questions.map((q: any) => [q.name, noul])) : Object.fromEntries(Object.keys(parsed.questions).map(k => [k, noul]));
		let next = queue.shift();
		if (!next) next = { body: model.api === "google-decisions" ? { answers: Object.fromEntries(Object.keys(asked).map(k => [k, { type: "noul", noul: 0.75 }])), usage: { total_input_tokens: 100 } } : answered(model.api, asked) };
		served.push({ status: next.status ?? 200, headers: next.headers ?? {}, body: JSON.stringify(next.body) });
		return new Response(JSON.stringify(next.body), { status: next.status ?? 200, headers: next.headers });
	};
	let partial: unknown = null, said: unknown;
	try {
		const judge = createNativeJudge(model, { apiKey: c.key!, fetch: scripted as never });
		const r = await judge.judge({ state: c.state, questions: c.questions, ...(c.images ? { images: c.images } : {}) } as JudgmentRequest, { priceUsage: u => calculateCost(model, u), onPartialUsage: u => { partial = { input: u.input, output: u.output, cost: u.cost.total }; } });
		said = { model: r.model, answers: r.answers, usage: { input: r.usage.input, output: r.usage.output, cost: r.usage.cost.total }, route: r.gatewayRoute ?? null };
	} catch (e) {
		said = { error: (e as Error).name, message: (e as Error).message };
	}
	const { answers: _, ...asked } = c;
	out.push(JSON.stringify({ kind: "native", ...asked, served, requests, said, partial }));
}

// ---- in words ----
const replies: [string, Record<string, any>, string[]][] = [
	["yes", { good: three.good }, ["Yes, because it is good. No doubt."]],
	["no word", { good: three.good }, ["perhaps", "still perhaps", "TRUE"]],
	["never a word", { good: three.good }, ["a", "b", "c"]],
	["a label inside a word", { kind: three.kind }, ["debug? No: feature.", "x"]],
	["the longer label", { e: { type: "choice", instructions: "?", criteria: { high: null, "high effort": null, xhigh: "most" } } }, ["high effort, not xhigh"]],
	["wide letters", { e: { type: "choice", instructions: "?", criteria: { "größe": null, "𝒜": null } } }, ["die GRÖßE 𝒜"]],
	["a level", { size: three.size }, ["v2, 1.5, then 7 and 2."]],
	["no level", { size: three.size }, ["9", "none", "x3"]],
	["three lines", three, ["Sure:\n- `good`: yes\n* kind = bug\n  size - 2\nkind: feature"]],
	["a line is missing", three, ["good: yes\nkind: bug", "good: yes\nkind: bug\nsize: 0"]],
];
for (const [name, questions, texts] of replies) {
	const prompts: TextPrompt[] = [];
	const queue = [...texts];
	const judge = new TextJudge({ api: "a", provider: "p", model: "m", parseRetries: 2, complete: async p => { prompts.push(p); return { text: queue.shift() ?? "" }; } });
	let said: unknown;
	try { said = { answers: (await judge.judge({ state, questions } as JudgmentRequest)).answers }; } catch (e) { said = { error: (e as Error).name, message: (e as Error).message }; }
	out.push(JSON.stringify({ kind: "text", name, state, questions, texts, prompts, said }));
}
for (const s of ["a <text> & more", { "": 1, "not a tag": "x\"y'", ok: ["a", { b: "- c" }] }, [1, "2"], {}, { t: true, n: -0, f: 1e21, l: [], o: {} }]) {
	out.push(JSON.stringify({ kind: "prompt", state: s, prompt: renderJudgmentPrompt({ state: s, questions: { good: noul } } as JudgmentRequest) }));
}
fs.writeFileSync(process.argv[2]!, out.join("\n") + "\n");
