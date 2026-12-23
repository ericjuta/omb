/** Repeatable random choices for the generators. */
let state = 20261224;

/** From 0 to `n` - 1. */
export function pick(n: number): number {
	state = (Math.imul(state, 1103515245) + 12345) >>> 0;
	return (state >>> 8) % n;
}

export const one = <T>(from: readonly T[]): T => from[pick(from.length)]!;
export const maybe = <T>(value: T): T | undefined => (pick(2) === 0 ? value : undefined);
export const some = <T>(from: readonly T[], most: number): T[] => Array.from({ length: pick(most + 1) }, () => one(from));
