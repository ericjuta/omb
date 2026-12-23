/**
 * What JavaScript objects do, for `json_object_tests.blood`: `bun json_objects.ts > fixtures/json_objects.tsv`.
 * One line per object: the text it is read from, what is done to it, what each step gives, and the text it ends as.
 */
import { one, pick } from "./random";

const NAMES = [
	"type", "a", "b", "c", "name", "properties", "10", "9", "0", "1", "17", "01", "-1", "1.5", "4294967294", "4294967295", "4294967296", "42949672940", "1e3", " 1", "", "é", "𝄞", "a\"b", "x\ny",
	...Array.from({ length: 60 }, (_, i) => `field_${i}`),
	...Array.from({ length: 12 }, (_, i) => String(i * 7)),
];

for (let i = 0; i < 150; i++) {
	const names = i % 4 === 0 ? NAMES : NAMES.slice(0, 12 + pick(14));
	const members = Array.from({ length: pick(i % 4 === 0 ? 70 : 10) }, (_, n) => `${JSON.stringify(one(names))}:${n}`);
	const text = `{${members.join(",")}}`;
	const object = JSON.parse(text) as Record<string, unknown>;
	const steps: unknown[][] = [];
	const seen: unknown[] = [];
	for (let n = pick(i % 4 === 0 ? 80 : 14); n > 0; n--) {
		const name = one(names);
		switch (pick(5)) {
			case 0:
			case 1: {
				const value = one<unknown>([n, "v", null, [1], { z: 1 }]);
				object[name] = value;
				steps.push(["set", name, value]);
				break;
			}
			case 2:
				steps.push(["remove", name]);
				seen.push(object[name] ?? null);
				delete object[name];
				break;
			case 3:
				steps.push(["get", name]);
				seen.push(Object.hasOwn(object, name) ? object[name] : "none");
				break;
			default:
				if (Object.hasOwn(object, name)) object[name] = [object[name]];
				steps.push(["change", name]);
		}
	}
	console.log([text, JSON.stringify(steps), JSON.stringify(seen), JSON.stringify(object)].join("\t"));
}
