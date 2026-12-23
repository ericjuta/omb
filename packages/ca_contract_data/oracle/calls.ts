/** Records calls of upstream's functions: name, arguments and result, one call on each line. */
export class Calls {
	readonly lines: string[] = [];
	add(name: string, args: unknown[], result: unknown): void {
		this.lines.push(`${name}\t${JSON.stringify(args)}\t${JSON.stringify(result) ?? "null"}`);
	}
	/** Calls `f` and records what it returns, or the message of what it throws. */
	call<A extends unknown[]>(name: string, f: (...args: A) => unknown, ...args: A): void {
		const given = JSON.parse(JSON.stringify(args)) as unknown[];
		let result: unknown;
		try {
			result = f(...args);
		} catch (error) {
			result = { error: (error as Error).message };
		}
		this.add(name, given, result);
	}
	async write(path: string): Promise<void> {
		const text = this.lines.join("\n").replaceAll(process.env.HOME!, "/home/user");
		await Bun.write(path, `${text}\n`);
		console.log(`${path.split("/").pop()}: ${this.lines.length} calls`);
	}
}

/** Repeatable random numbers. */
export class Dice {
	#state: number;
	constructor(seed: number) {
		this.#state = seed;
	}
	below(n: number): number {
		this.#state = (Math.imul(this.#state, 1103515245) + 12345) & 0x7fffffff;
		return (this.#state >>> 8) % n;
	}
	pick<T>(from: readonly T[]): T {
		return from[this.below(from.length)]!;
	}
	text(pieces: readonly string[], most: number): string {
		let out = "";
		for (let n = this.below(most + 1); n > 0; n--) out += this.pick(pieces);
		return out;
	}
}
