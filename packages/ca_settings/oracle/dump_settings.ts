// Writes every setting upstream registers, in settings-panel order, with its default, panel data and
// the name of its handle. Copy with offline_only.ts into upstream's packages/coding-agent and run it there:
//   <omb>/scripts/offline HOME=<scratch> bun dump_settings.ts <out.json>
import "./offline_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { orderedSettings } from "./src/config/all-settings";
import { Setting } from "./src/config/registry";

const source = fs.readFileSync("src/config/all-settings.ts", "utf8");
const handles = new Map<string, { name: string; domain: string }>();
for (const match of source.matchAll(/from "([^"]+)"/g)) {
	const file = path.resolve("src/config", match[1] as string);
	if (!file.endsWith("settings") && !file.endsWith("policy")) continue;
	const domain = path.relative("src", file);
	const walk = (value: unknown, name: string) => {
		if (value instanceof Setting) handles.set(value.id, handles.get(value.id) ?? { name, domain });
		else if (name.startsWith("cfg") && typeof value === "object" && value?.constructor === Object)
			for (const [key, member] of Object.entries(value)) walk(member, `${name}.${key}`);
	};
	const module: Record<string, unknown> = await import(file);
	for (const [name, value] of Object.entries(module)) walk(value, name);
}
// Functions cannot be written down: `true` says there is one.
const plain = (value: unknown): unknown => {
	if (typeof value === "function") return true;
	if (Array.isArray(value)) return value.map(plain);
	if (typeof value === "object" && value !== null)
		return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, plain(member)]));
	return value;
};
const rows = orderedSettings().map(setting => ({
	...(plain(setting.definition) as Record<string, unknown>),
	handle: handles.get(setting.id)?.name ?? "",
	domain: handles.get(setting.id)?.domain ?? "",
}));
await Bun.write(process.argv[2] as string, `[\n${rows.map(row => JSON.stringify(row)).join(",\n")}\n]\n`);
console.log(rows.length, "settings");
