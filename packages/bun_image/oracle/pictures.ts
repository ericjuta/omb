/**
 * Records what `Bun.Image` makes of pictures. Run with Bun 1.5.0:
 *
 *   bun packages/bun_image/oracle/pictures.ts packages/bun_image/fixtures/pictures.jsonl
 */
import { deflateSync, inflateSync } from "node:zlib";

type Pixel = (x: number, y: number) => [number, number, number, number];
const crc = (b: Uint8Array) => Bun.hash.crc32(b);

function chunk(type: string, data: Uint8Array): Buffer {
	const out = Buffer.alloc(data.length + 12);
	out.writeUInt32BE(data.length, 0);
	out.write(type, 4, "ascii");
	out.set(data, 8);
	out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
	return out;
}

export function png(w: number, h: number, pixel: Pixel, extra: Buffer[] = []): Buffer {
	const rows = Buffer.alloc((w * 4 + 1) * h);
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4);
	const head = Buffer.alloc(13);
	head.writeUInt32BE(w, 0);
	head.writeUInt32BE(h, 4);
	head.set([8, 6], 8);
	const magic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	return Buffer.concat([magic, chunk("IHDR", head), ...extra, chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

const wave: Pixel = (x, y) => [(x * 5 + y * 2) & 255, (x * x + 40) >> 3 & 255, (200 - y * 4) & 255, 255];
const glass: Pixel = (x, y) => [(x * 5) & 255, 90, (y * 6) & 255, (x * 7 + y * 3) & 255];

/** `bytes`, a JPEG, with an EXIF orientation. */
function turned(bytes: Uint8Array, orientation: number, big: boolean): Buffer {
	const t = Buffer.alloc(26);
	t.write(big ? "MM" : "II", 0, "ascii");
	const u16 = (v: number, at: number) => (big ? t.writeUInt16BE(v, at) : t.writeUInt16LE(v, at));
	const u32 = (v: number, at: number) => (big ? t.writeUInt32BE(v, at) : t.writeUInt32LE(v, at));
	u16(42, 2);
	u32(8, 4);
	u16(1, 8);
	u16(0x112, 10);
	u16(3, 12);
	u32(1, 14);
	u16(orientation, 18);
	const body = Buffer.concat([Buffer.from("Exif\0\0"), t]);
	const head = Buffer.from([0xff, 0xe1, 0, body.length + 2]);
	return Buffer.concat([bytes.subarray(0, 2), head, body, bytes.subarray(2)]);
}

/** An uncompressed GIF whose first picture is smaller than its screen. */
function smallFrameGif(): Buffer {
	const out = [...Buffer.from("GIF89a"), 8, 0, 6, 0, 0x91, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 9, 9, 9];
	out.push(0x2c, 2, 0, 1, 0, 3, 0, 2, 0, 0, 2);
	// Clear, then each index as a code of 3 bits, clearing again before the codes grow.
	const codes = [4, 0, 1, 4, 2, 0, 4, 1, 2, 5];
	let bits = 0;
	let held = 0;
	const data: number[] = [];
	for (const code of codes) {
		held |= code << bits;
		bits += 3;
		while (bits >= 8) {
			data.push(held & 255);
			held >>= 8;
			bits -= 8;
		}
	}
	data.push(held);
	out.push(data.length, ...data, 0, 0x3b);
	return Buffer.from(out);
}

function bmp(w: number, h: number): Buffer {
	const row = Math.ceil((w * 3) / 4) * 4;
	const out = Buffer.alloc(54 + row * h);
	out.write("BM", 0, "ascii");
	out.writeUInt32LE(out.length, 2);
	out.writeUInt32LE(54, 10);
	out.writeUInt32LE(40, 14);
	out.writeInt32LE(w, 18);
	out.writeInt32LE(h, 22);
	out.writeUInt16LE(1, 26);
	out.writeUInt16LE(24, 28);
	for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set([x * 9, y * 11, 77], 54 + y * row + x * 3);
	return out;
}

/** The start of a profile, which is all that is looked at. */
function profile(space: string): Buffer {
	const p = Buffer.alloc(200, 7);
	p.write(space, 16, "ascii");
	p.write("acsp", 36, "ascii");
	return p;
}
const iccp = (space: string) => chunk("iCCP", Buffer.concat([Buffer.from("x\0\0"), deflateSync(profile(space))]));

const photo = png(64, 40, wave);
const jpeg = await new Bun.Image(photo).jpeg({ quality: 92 }).bytes();
const inputs: [string, Uint8Array][] = [
	["png", photo],
	["png with alpha", png(40, 30, glass)],
	["png with a profile", png(20, 10, wave, [iccp("RGB ")])],
	["png with a gray profile", png(20, 10, wave, [iccp("GRAY")])],
	["jpeg", jpeg],
	["progressive jpeg", await new Bun.Image(photo).jpeg({ quality: 85, progressive: true }).bytes()],
	["jpeg with a profile", await new Bun.Image(png(20, 10, wave, [iccp("RGB ")])).jpeg().bytes()],
	["webp", await new Bun.Image(photo).webp({ quality: 80 }).bytes()],
	["webp with alpha", await new Bun.Image(png(40, 30, glass)).webp({ quality: 80 }).bytes()],
	["webp with a profile", await new Bun.Image(png(20, 10, wave, [iccp("RGB ")])).webp().bytes()],
	["lossless webp", await new Bun.Image(png(40, 30, glass)).webp({ lossless: true }).bytes()],
	["gif with a small picture", smallFrameGif()],
	["bmp", bmp(11, 7)],
	["cut png", photo.subarray(0, photo.length - 40)],
	["png with a hole", Buffer.concat([photo.subarray(0, 60), photo.subarray(90)])],
	["png header alone", photo.subarray(0, 24)],
	["text", Buffer.from("not a picture at all")],
	["tiff", Buffer.from("II*\0\x08\0\0\0\0\0\0\0\0\0\0\0")],
	["heic", Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1")],
];
for (let o = 1; o <= 8; o++) inputs.push([`jpeg turned ${o}`, turned(jpeg, o, o % 2 === 0)]);

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

/** The pixels, through a PNG that nothing filters or packs. */
async function rgba(image: Bun.Image): Promise<{ w: number; h: number; rgba: string }> {
	const b = Buffer.from(await image.png({ compressionLevel: 0 }).bytes());
	const w = b.readUInt32BE(16);
	const h = b.readUInt32BE(20);
	const n = b[25] === 6 ? 4 : 3;
	const data: Buffer[] = [];
	for (let at = 8; at < b.length; at += 12 + b.readUInt32BE(at)) {
		if (b.toString("ascii", at + 4, at + 8) === "IDAT") data.push(b.subarray(at + 8, at + 8 + b.readUInt32BE(at)));
	}
	const raw = inflateSync(Buffer.concat(data));
	const out = Buffer.alloc(w * h * 4, 255);
	for (let y = 0; y < h; y++) {
		if (raw[y * (w * n + 1)] !== 0) throw new Error("filtered");
		for (let x = 0; x < w; x++) for (let c = 0; c < n; c++) out[(y * w + x) * 4 + c] = raw[y * (w * n + 1) + 1 + x * n + c];
	}
	return { w, h, rgba: b64(out) };
}

const lines: string[] = [];
const attempt = async (work: () => Promise<unknown>) => {
	try {
		return await work();
	} catch (error) {
		return { error: (error as Error).message };
	}
};
for (const [name, bytes] of inputs) {
	const open = () => new Bun.Image(bytes);
	lines.push(
		JSON.stringify({
			name,
			input: b64(bytes),
			metadata: await attempt(() => open().metadata()),
			whole: await attempt(() => rgba(open())),
			small: await attempt(() => rgba(open().resize(9, 7))),
			large: await attempt(() => rgba(open().resize(50, 31))),
			nearest: await attempt(() => rgba(open().resize(13, 5, { filter: "nearest" }))),
			inside: await attempt(() => rgba(open().resize(12, 12, { fit: "inside", withoutEnlargement: true }))),
		}),
	);
}

// How large the files get. The pictures are made by the same formulas in the test.
const flat: Pixel = (x, y) => (x > 40 && x < 260 && y > 30 && y < 60 ? [30, 90, 200, 255] : [245, 245, 245, 255]);
const text: Pixel = (x, y) => (((x * 7) ^ (y * 13)) % 11 < 3 && y % 14 < 9 ? [20, 20, 20, 255] : [255, 255, 255, 255]);
const soft: Pixel = (x, y) => [
	Math.round(128 + 100 * Math.sin(x / 23) * Math.cos(y / 31)),
	Math.round(128 + 90 * Math.sin((x + y) / 41)),
	Math.round(128 + 80 * Math.cos(x / 17)),
	255,
];
const noise: Pixel = (x, y) => {
	const v = (Math.imul(x * 374761393 + y * 668265263, 1274126177) >>> 8) & 0xffffff;
	return [v & 255, (v >> 8) & 255, v >> 16, 255];
};
for (const [name, pixel] of Object.entries({ flat, text, soft, noise })) {
	const source = png(300, 200, pixel);
	const row: Record<string, unknown> = { size: name, png: (await new Bun.Image(source).png().bytes()).length };
	for (const quality of [80, 40]) {
		row[`jpeg${quality}`] = (await new Bun.Image(source).jpeg({ quality }).bytes()).length;
		row[`webp${quality}`] = (await new Bun.Image(source).webp({ quality }).bytes()).length;
	}
	lines.push(JSON.stringify(row));
}
await Bun.write(process.argv[2]!, `${lines.join("\n")}\n`);
