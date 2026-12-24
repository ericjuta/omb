/**
 * Encodes random messages of every Cursor and Devin type with upstream's codec, and records what it
 * makes of them and of damaged copies.
 *
 *     scripts/offline HOME=<scratch> OMP=<oh-my-pi checkout> bun packages/catalog/oracle/protocols.ts [rounds] [seed] [file]
 *
 * Lines: `M <type> <wire> <wire read and written again, or !> <JSON>` and
 * `V <JSON> <wire>`, `D <damaged value wire> <JSON, or !>`.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { random } from "./common";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const rounds = Number(process.argv[2] ?? 1);
const { next, pick, chance } = random(Number(process.argv[3] ?? 1));
const file = process.argv[4] ?? path.join(import.meta.dir, "../fixtures/protocols.txt");
const discovery = path.join(process.env.OMP!, "packages/catalog/src/discovery");

// The descriptors are private to `pb`, so a copy of the module also lists them.
const copy = await mkdtemp(path.join(tmpdir(), "protocols-"));
const codec = await Bun.file(path.join(discovery, "protobuf.ts")).text();
const opening = "): MessageCodec<T> {\n\tlet compiled";
if (!codec.includes(opening)) throw new Error("protobuf.ts has changed");
await Bun.write(
	path.join(copy, "protobuf.ts"),
	codec
		.replace(opening, "): MessageCodec<T> {\n\tdeclared.push({ typeName, fields, get codec() { return codec; } });\n\tlet compiled")
		.replace("const textEncoder", "export const declared: any[] = [];\nconst textEncoder")
		.replace('"@oh-my-pi/pi-utils/bytes"', JSON.stringify(path.join(process.env.OMP!, "packages/utils/src/bytes.ts")))
		.replace('"@oh-my-pi/pi-utils"', JSON.stringify(path.join(process.env.OMP!, "packages/utils/src/type-guards.ts"))),
);
const pb = await (async () => {
	for (const name of ["cursor", "devin"])
		await Bun.write(path.join(copy, `${name}-proto.ts`), await Bun.file(path.join(discovery, `${name}-proto.ts`)).text());
	return import(path.join(copy, "protobuf.ts"));
})();
const schemas: Record<string, any> = {};
for (const name of ["cursor", "devin"]) {
	const module = await import(path.join(copy, `${name}-proto.ts`));
	for (const key in module)
		if (key.endsWith("Schema")) schemas[`${name}.${key.slice(0, -6)}`] = module[key];
}
await rm(copy, { recursive: true });
const byCodec = new Map(pb.declared.map((d: any) => [d.codec, d]));

const TEXTS = ["", "a", "hello \"w\"\n", "é😀", "7", "42", "007", "x_y", "\u0000\u2028"];
const scalar = (kind: string): unknown => {
	switch (kind) {
		case "bool": return chance(60);
		case "bytes": return new Uint8Array(Array.from({ length: next(5) }, () => next(256)));
		case "double": return pick([0, -0, 1.5, -2e-9, 1e21, 123456789.125, next(1000)]);
		case "float": return pick([0, 0.5, Math.fround(0.1), Math.fround(-3e30), next(1000)]);
		case "enum": return pick([0, 1, 2, 7, -1, 400]);
		case "int32": return pick([0, 1, -1, 127, 128, 2147483647, -2147483648, next(100000)]);
		case "int64": return pick([0n, 1n, -1n, 9223372036854775807n, -9223372036854775808n, BigInt(next(100000))]);
		case "uint64": return pick([0n, 1n, 18446744073709551615n, BigInt(next(100000))]);
		case "uint32": return pick([0, 1, 300, 4294967295, next(100000)]);
		default: return pick(TEXTS);
	}
};
function message(codec: any, depth: number): any {
	const out: any = {};
	const value = (d: any) => (d.kind === "message" ? message(d.T(), depth + 1) : scalar(d.kind));
	for (const f of (byCodec.get(codec) as any).fields) {
		if (chance(35)) continue;
		if (f.kind === "oneof") {
			const v: any = pick(f.variants);
			if (v.kind === "message" && depth > 3) continue;
			out[f.name] = { case: v.name, value: value(v) };
		} else if (f.kind === "map") {
			if (typeof f.V === "function" && depth > 3) continue;
			out[f.name] = {};
			for (let i = next(4); i > 0; i--) out[f.name][pick(TEXTS)] = typeof f.V === "function" ? message(f.V(), depth + 1) : scalar(f.V);
		} else if (f.kind === "message" && depth > 3) continue;
		else out[f.name] = f.repeat ? Array.from({ length: next(3) }, () => value(f)) : value(f);
	}
	if (chance(15)) out.$unknown = [{ no: 900 + next(9), wireType: 0, data: new Uint8Array([200, 1]) }, { no: 950, wireType: 2, data: new Uint8Array([2, 65, 66]) }];
	return codec.create(out);
}
const hex = (b: Uint8Array) => b.toHex() || "-";
const lines: string[] = [];
const record = (name: string, wire: Uint8Array) => {
	try {
		const back = schemas[name](wire);
		lines.push(`M\t${name}\t${hex(wire)}\t${hex(schemas[name](back))}\t${JSON.stringify(schemas[name].toJson(back))}`);
	} catch {
		lines.push(`M\t${name}\t${hex(wire)}\t!\t`);
	}
};
const damage = (wire: Uint8Array) => {
	const bad = wire.slice(0, chance(40) ? next(wire.length + 1) : wire.length);
	for (let i = 1 + next(2); i > 0 && bad.length > 0; i--) bad[next(bad.length)] = next(256);
	return bad;
};
const LIMIT = 1500;
for (let round = 0; round < rounds; round++)
	for (const name in schemas) {
		let wire = schemas[name](message(schemas[name], 0));
		for (let i = 0; i < 20 && wire.length > LIMIT; i++) wire = schemas[name](message(schemas[name], 2));
		if (wire.length > LIMIT) continue;
		record(name, wire);
		if (wire.length > 0 && chance(rounds > 1 ? 100 : 30)) record(name, damage(wire));
	}
const json = (depth: number): any => {
	const kind = next(depth > 3 ? 4 : 6);
	if (kind === 0) return null;
	if (kind === 1) return chance(50);
	if (kind === 2) return pick([0, -1, 1.5, 1e21, 5e-324, next(9999)]);
	if (kind === 3) return pick(TEXTS);
	if (kind === 4) return Array.from({ length: next(4) }, () => json(depth + 1));
	return Object.fromEntries(Array.from({ length: next(4) }, () => [pick(TEXTS), json(depth + 1)]));
};
for (let i = 0; i < 150 * rounds; i++) {
	const value = json(0);
	const wire = pb.encodeJsonValue(value);
	lines.push(`V\t${JSON.stringify(value)}\t${hex(wire)}`);
	const bad = damage(wire);
	try {
		lines.push(`D\t${hex(bad)}\t${JSON.stringify(pb.decodeJsonValue(bad))}`);
	} catch {
		lines.push(`D\t${hex(bad)}\t!`);
	}
}
await Bun.write(file, `${lines.join("\n")}\n`);
