// Random texts, made the same way by `random_text` in `random_tests.blood`: a change here needs the same
// change there.

export class Rng {
	constructor(private state: number) {}
	below(n: number): number {
		let x = this.state;
		x ^= x << 13;
		x ^= x >>> 17;
		x ^= x << 5;
		this.state = x;
		return (x >>> 0) % n;
	}
	pick(list: string[]): string {
		return list[this.below(list.length)];
	}
}

const lists: Record<string, string[]> = {};
for (const line of (await Bun.file(new URL("../fixtures/words.txt", import.meta.url)).text()).split("\n")) {
	if (line === "") continue;
	const [name, ...words] = line.split("|");
	lists[name] = words.map(word => word.replace(/\\u\{([0-9a-f]+)\}/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16))));
}
const { code, space, digit, emoji, special, word, join } = lists;

function scalar(c: number): string {
	return String.fromCodePoint(c >= 0xd800 && c < 0xe000 ? 0xfffd : c);
}

function mixed(rng: Rng): string {
	switch (rng.below(8)) {
		case 0:
			return scalar(rng.below(0x80));
		case 1:
			return scalar(0x20 + rng.below(4));
		case 2:
			return scalar(rng.below(0x250));
		case 3:
			return scalar(0x4e00 + rng.below(0x100));
		case 4:
			return scalar(0x1f300 + rng.below(0x100));
		case 5:
			return scalar(0x300 + rng.below(0x70));
		case 6:
			return scalar([9, 10, 13, 32][rng.below(4)]);
		default:
			// The planes that have most scripts more often than the empty ones.
			return scalar(rng.below(rng.below(2) === 0 ? 0x3000 : 0x110000));
	}
}

export function randomText(rng: Rng): string {
	const kind = rng.below(10);
	let out = "";
	if (kind === 0) {
		for (let n = 1 + rng.below(40); n > 0; n--) out += scalar(rng.below(0x110000));
	} else if (kind === 1) {
		const bytes = new Uint8Array(1 + rng.below(120));
		for (let i = 0; i < bytes.length; i++) bytes[i] = rng.below(3) === 0 ? rng.below(256) : rng.below(2) === 0 ? 0x80 + rng.below(0x80) : 0xe0 + rng.below(4);
		out = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
	} else if (kind === 2) {
		for (let n = 1 + rng.below(80); n > 0; n--) out += mixed(rng);
	} else if (kind === 3) {
		for (let n = 1 + rng.below(30); n > 0; n--) out += rng.pick(code) + (rng.below(3) === 0 ? " " : "");
	} else if (kind === 4) {
		for (let n = 1 + rng.below(60); n > 0; n--) out += rng.below(6) === 0 ? rng.pick(word) : rng.pick(space);
	} else if (kind === 5) {
		for (let n = 1 + rng.below(40); n > 0; n--) out += rng.pick(digit);
	} else if (kind === 6) {
		for (let n = 1 + rng.below(12); n > 0; n--) out += rng.pick(emoji) + (rng.below(4) === 0 ? rng.pick(word) : "");
	} else if (kind === 7) {
		for (let n = 1 + rng.below(10); n > 0; n--) out += rng.pick(special) + (rng.below(2) === 0 ? rng.pick(join) + rng.pick(word) : "");
	} else if (kind === 8) {
		for (let n = 1 + rng.below(30); n > 0; n--) out += rng.pick(word) + rng.pick(join);
	} else {
		// Pieces that are long.
		const unit = rng.pick([word, space, code, digit, emoji, special][rng.below(6)]);
		out = rng.pick(word) + unit.repeat(1 + rng.below(rng.below(8) === 0 ? 700 : 60)) + rng.pick(join) + rng.pick(word);
	}
	return out;
}
