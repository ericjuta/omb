/** Shared by the oracles: they run upstream's own modules under Bun and record what they do. */
import * as path from "node:path";
import { withoutClaudeCode } from "./identity";

/** 2026-12-23T00:00:00Z. Prices depend on the date, so fixtures fix it. */
export const FIXED_NOW = 1_797_984_000_000;

export function upstream(module: string): Promise<any> {
	if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);
	const root = process.env.OMP;
	if (!root) throw new Error("Set OMP to an oh-my-pi checkout");
	return import(path.join(root, "packages/catalog/src", `${module}.ts`));
}

/** JSON with sorted keys, after `JSON.stringify` has dropped what it drops. */
export function canonical(value: unknown, asRecorded = false): string {
	const walk = (v: any): string => {
		if (Array.isArray(v)) return `[${v.map(walk).join(",")}]`;
		if (v !== null && typeof v === "object") {
			return `{${Object.keys(v)
				.sort()
				.map(key => `${JSON.stringify(key)}:${walk(v[key])}`)
				.join(",")}}`;
		}
		return JSON.stringify(v);
	};
	const text = JSON.stringify(value);
	return text === undefined ? "undefined" : walk(asRecorded ? JSON.parse(text) : withoutClaudeCode(JSON.parse(text)));
}

export const digest = (value: unknown) => Bun.hash(canonical(value)).toString(16);

/** A seeded generator (mulberry32), so that a fixture can be made again and varied. */
export function random(seed: number) {
	let state = seed >>> 0;
	const next = (n: number): number => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) % n;
	};
	return { next, pick: <T>(list: readonly T[]): T => list[next(list.length)], chance: (percent: number) => next(100) < percent };
}

/** Rows that borrow from a bundled model keep these; building the model derives them anew. */
const DERIVED = ["identity", "requiresGlyphTokenization", "toolSchemasInContext", "replaysCursorThinkingFromContent"];
export const withoutDerived = (value: unknown) => JSON.parse(JSON.stringify(value ?? null), function (this: any, key, v) {
	return DERIVED.includes(key) && "provider" in this ? undefined : v;
});
