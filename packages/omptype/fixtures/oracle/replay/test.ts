import * as bt from "bun:test";
import { log } from "./core";
export * from "bun:test";
// The tests read the clock; a fixed one makes the recording reproducible.
bt.setSystemTime(new Date("2026-01-02T03:04:05.006Z"));
const groups: string[] = [];
let current = "";
export const describe: any = (name: string, fn: () => void) => bt.describe(name, () => { groups.push(name); fn(); groups.pop(); });
describe.each = (bt.describe as any).each;
const run = (name: string, fn: any) => { const full = [...groups, name].join(" > "); return [name, function (this: any, ...a: any[]) { log.push({ name: full, events: [] }); return fn(...a); }] as const; };
export const it: any = (name: string, fn: any) => { const [n, f] = run(name, fn); bt.it(n, () => f()); };
it.each = (rows: any[]) => (name: string, fn: any) => rows.forEach((row, i) => { const args = Array.isArray(row) ? row : [row]; let k = 0; const n = name.replace(/%[sdj]|%p/g, () => String(args[k++])); const [nn, f] = run(n, fn); bt.it(`${nn} #${i}`, () => f(...args)); });
it.skip = (bt.it as any).skip;
export const test = it;
