/**
 * Random work on upstream's package, for `suite.ts` to record beside upstream's own tests: made-up texts for the
 * functions that read text, and long runs on a store. The numbers are the same every time.
 */
import { it } from "bun:test";
import { encode } from "@oh-my-pi/pi-mnemopi/core/aaak";
import { BeamMemory } from "@oh-my-pi/pi-mnemopi/core/beam";
import { clipRecallContent, parseQueryTime } from "@oh-my-pi/pi-mnemopi/core/beam/recall";
import { Mnemopi } from "@oh-my-pi/pi-mnemopi/core/memory";
import { EpisodicGraph } from "@oh-my-pi/pi-mnemopi/core/episodic-graph";
import { heuristicExtractFacts, parseExtractedFactCategories } from "@oh-my-pi/pi-mnemopi/core/extraction";
import { classifyIntent } from "@oh-my-pi/pi-mnemopi/core/query-intent";
import { getSynonyms } from "@oh-my-pi/pi-mnemopi/core/synonyms";
import { extractTemporal, parseNlDate } from "@oh-my-pi/pi-mnemopi/core/temporal-parser";
import { computeFactId } from "@oh-my-pi/pi-mnemopi/core/veracity-consolidation";

const clock = (globalThis as unknown as { ombClock: { now: number } }).ombClock;
let seed = Number(process.env.RANDOM_SEED ?? "7") >>> 0;
function below(n: number): number {
	seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
	return Math.floor((seed / 2 ** 32) * n);
}
const one = <T>(items: readonly T[]): T => items[below(items.length)] as T;
const chance = (percent: number) => below(100) < percent;

const WORDS = `the a is was are not never always I you we Alice Bob Carol Project Atlas Zürich Ångström São Paulo deploy deployment deployed deploys server servers
database data_store data-store API apis v2.1 2.4.1 version 3.2 release released 42 7,5 100ms 12 GB 3 days 20 % rows 15 commits prefer prefers like likes hate use uses using
runs owns depends on coffee tea bug bugs fix fixed login error timeout yesterday today tomorrow last week next month monday friday in 3 weeks 2 days ago 2026-01-31 2026-12-24
03/04/2026 march 5th morning evening because and but or which great awful love terrible office at home from until since between 10:30 PM deadline meeting launch decided chose
approved must should important current currently latest previous old legacy 東京 会議 データベース 部署 データ 배포 서버 서울 café naïve ΟΔΟΣ ß İstanbul 🔐 👩‍💻 it's don't we'll my name is work at live in`.split(/\s+/);
const ENDS = [". ", ", ", "! ", "? ", "; ", "\n", " | ", " - ", " ", " ", " ", " ", " ", " ", " ", " ", " "];
function text(words: number): string {
	let out = "";
	for (let i = 0; i < words; i++) out += one(WORDS) + (i + 1 < words ? one(ENDS) : chance(40) ? "." : "");
	return out;
}
const day = (offset: number) => new Date(clock.now + offset * 86_400_000).toISOString();

for (let round = 0; round < 6; round++) {
	it(`reads random texts ${round}`, () => {
		const graph = new EpisodicGraph({ dbPath: ":memory:" });
		for (let i = 0; i < 25; i++) {
			const some = text(1 + below(30));
			const when = chance(50) ? day(-below(400)) : `2026-0${1 + below(9)}-1${below(10)}`;
			classifyIntent(some);
			heuristicExtractFacts(some);
			encode(some);
			getSynonyms(one(WORDS));
			extractTemporal(some, when);
			parseNlDate(text(1 + below(4)), when);
			clipRecallContent(some, below(80), text(1 + below(4)));
			graph.extractGist(some, "m1");
			graph.extractFacts(some, "m1");
			parseExtractedFactCategories(
				one([some, JSON.stringify({ facts: [some, 7, { fact: text(4) }], instructions: text(5), kg: [[one(WORDS), one(WORDS), text(3)], { subject: text(1), predicate: "is", object: text(2) }] }), `\`\`\`json\n["${text(5).replace(/["\n]/g, " ")}"]\n\`\`\``, `1. ${text(6)}\n- ${text(7)}`]),
			);
			computeFactId(one(WORDS), one(WORDS), some);
			try {
				parseQueryTime(one(["2026-02-30", "2026-01-31", "2026-01-31T10:00:00", "2026-01-31 10:00+02:00", "x", day(-3)]));
			} catch {}
		}
		graph.close?.();
	});
}

for (let round = 0; round < 14; round++) {
	it(`works on a store ${round}`, async () => {
		process.env.MNEMOPI_NO_EMBEDDINGS = "1";
		const beam = new BeamMemory({
			sessionId: "s1", dbPath: ":memory:", authorId: one([null, "ada"]), config: { workingMemoryLimit: one([5, 1000]), maxEpisodeChars: one([200, 100_000]) },
			proactiveLinking: round % 2 === 0, polyphonicRecall: round % 3 === 0, enhancedRecall: round % 4 === 1,
		});
		const ids: string[] = [];
		const id = () => (ids.length && chance(90) ? one(ids) : "missing");
		for (let i = 0; i < 45; i++) {
			switch (one(["remember", "remember", "remember", "remember", "batch", "recall", "recall", "recall", "enhanced", "facts", "update", "invalidate", "forget", "sleep", "facts2", "wait", "context", "get", "degrade", "memoria"])) {
				case "remember":
					ids.push(
						beam.remember(text(2 + below(25)), {
							...(chance(40) ? { importance: below(11) / 10 } : {}), ...(chance(30) ? { source: one(["user", "tool", "conversation"]) } : {}),
							...(chance(30) ? { scope: one(["session", "global"]) } : {}), ...(chance(40) ? { veracity: one(["stated", "inferred", "tool", "false", "true", "odd"]) } : {}),
							...(chance(40) ? { timestamp: day(-below(60)) } : {}), ...(chance(15) ? { validUntil: day(below(20) - 5) } : {}), ...(chance(30) ? { extractEntities: true } : {}),
							...(chance(30) ? { memoryType: one(["fact", "preference"]) } : {}), ...(chance(15) ? { embedText: text(4) } : {}), ...(chance(20) ? { metadata: { a: below(5), b: text(1) } } : {}),
						}),
					);
					break;
				case "batch": ids.push(...beam.rememberBatch([{ content: text(5) }, { content: text(6), importance: 0.9 }], chance(50) ? { veracity: "tool" } : {})); break;
				case "recall":
					await beam.recall(text(1 + below(6)), 1 + below(8), {
						...(chance(20) ? { includeWorking: false } : {}), ...(chance(20) ? { fromDate: day(-below(40)).slice(0, 10) } : {}), ...(chance(20) ? { toDate: day(-below(10)).slice(0, 10) } : {}),
						...(chance(20) ? { temporalWeight: 0.5, temporalHalflife: 48 } : {}), ...(chance(20) ? { queryTime: day(-below(30)) } : {}), ...(chance(20) ? { useMmr: true } : {}), ...(chance(20) ? { useIntent: true } : {}),
						...(chance(10) ? { useSynonyms: false } : {}), ...(chance(20) ? { contentPreviewChars: below(60) } : {}), ...(chance(10) ? { veracity: "stated" } : {}),
					});
					break;
				case "enhanced": await beam.recallEnhanced(text(1 + below(5)), 1 + below(6), chance(50) ? { includeFacts: true } : {}); break;
				case "facts": beam.factRecall(text(1 + below(4)), 1 + below(10)); break;
				case "facts2": beam.extractAndStoreFacts(text(20), i, id()); break;
				case "update": beam.updateWorking(id(), chance(80) ? text(6) : null, chance(50) ? 0.8 : null); break;
				case "invalidate": beam.invalidate(id(), chance(30) ? id() : null); break;
				case "forget": beam.forgetWorking(id()); break;
				case "sleep": chance(50) ? beam.sleep(chance(20)) : beam.sleepAllSessions(chance(20)); break;
				case "wait": clock.now += below(40) * 86_400_000; break;
				case "context": beam.getContext(1 + below(10)); break;
				case "get": beam.get(id()); break;
				case "degrade": beam.degradeEpisodic(chance(30)); break;
				case "memoria": beam.memoriaRetrieve(one(["when did ", "what is ", "in what order ", ""]) + text(3)); break;
			}
		}
		beam.exportToDict();
		beam.getMemoriaStats();
		beam.health();
		beam.close();
		delete process.env.MNEMOPI_NO_EMBEDDINGS;
	});
}

/** A direction that depends on the first letters of the words, so that texts with common words are close. */
function vector(of: string): number[] {
	const out = [0, 0, 0, 0, 0, 0];
	for (const word of of.toLowerCase().split(/\s+/)) out[(word.codePointAt(0) ?? 0) % 6]! += 1;
	return out;
}

for (let round = 0; round < 8; round++) {
	it(`works on a store with models ${round}`, async () => {
		const memory = new Mnemopi({
			sessionId: "s1", dbPath: ":memory:", polyphonicRecall: round % 2 === 0, enhancedRecall: round % 3 === 0, proactiveLinking: round % 4 < 2,
			embeddings: { model: "made-up", provider: async function* (texts: readonly string[]) { yield texts.map(vector); } },
			llm: {
				enabled: true,
				complete: async () =>
					one([
						JSON.stringify({ facts: [text(4), text(5)], preferences: [text(3)], instructions: [text(3)], timelines: [`2026-01-31 ${text(3)}`], kg: [[one(WORDS), "is", text(2)]] }),
						JSON.stringify([text(6)]), "NO_FACTS", "", `1. ${text(6)}`,
					]),
			},
		} as ConstructorParameters<typeof Mnemopi>[0]);
		await memory.flushExtractions();
		const ids: string[] = [];
		const id = () => (ids.length && chance(90) ? one(ids) : "missing");
		for (let i = 0; i < 35; i++) {
			switch (one(["remember", "remember", "remember", "remember", "recall", "recall", "enhanced", "enhanced", "again", "update", "forget", "sleep", "wait"])) {
				case "remember": ids.push(memory.remember(text(2 + below(20)), { extract: chance(50), extractEntities: chance(30), veracity: one(["stated", "inferred"]), scope: one(["session", "global"]) })); break;
				case "recall": await memory.recall(text(1 + below(6)), 1 + below(8)); break;
				case "enhanced": await memory.recallEnhanced(text(1 + below(4)), 1 + below(6), chance(50) ? { includeFacts: true } : {}); break;
				case "again": for (const query of [text(3)]) { await memory.recallEnhanced(query, 5); await memory.recallEnhanced(query, 5); await memory.recallEnhanced(`${query} the`, 5); } break;
				case "update": memory.update(id(), text(6)); break;
				case "forget": memory.forget(id()); break;
				case "sleep": memory.sleep(); break;
				case "wait": clock.now += below(3) * 86_400_000; break;
			}
			await memory.flushExtractions();
		}
		memory.getStats();
		memory.close();
	});
}
