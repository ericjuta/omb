/** Small made-up executables; the first four builders are those of upstream's `test/tools/binary-metadata.test.ts`. */
/** One __TEXT segment, one section and LC_MAIN; arm64 and x86_64 share the same layout. */
function macho(cpu = 0x0100000c): Buffer {
	const b = Buffer.alloc(512);
	b.writeUInt32LE(0xfeedfacf, 0);
	b.writeUInt32LE(cpu, 4);
	b.writeUInt32LE(cpu === 0x01000007 ? 3 : 0, 8);
	b.writeUInt32LE(2, 12);
	b.writeUInt32LE(2, 16);
	b.writeUInt32LE(176, 20);
	b.writeUInt32LE(0x200085, 24);
	b.writeUInt32LE(0x19, 32);
	b.writeUInt32LE(152, 36);
	b.write("__TEXT", 40);
	b.writeBigUInt64LE(0x100000000n, 56);
	b.writeBigUInt64LE(0x1000n, 64);
	b.writeBigUInt64LE(512n, 80);
	b.writeUInt32LE(5, 88);
	b.writeUInt32LE(5, 92);
	b.writeUInt32LE(1, 96);
	b.write("__text", 104);
	b.write("__TEXT", 120);
	b.writeBigUInt64LE(0x100000100n, 136);
	b.writeBigUInt64LE(16n, 144);
	b.writeUInt32LE(256, 152);
	b.writeUInt32LE(0x80000400, 168);
	b.writeUInt32LE(0x80000028, 184);
	b.writeUInt32LE(24, 188);
	b.writeBigUInt64LE(256n, 192);
	return b;
}

/** ELF64 with one load segment and a string-named .text section above 2^53. */
function elf(): Buffer {
	const b = Buffer.alloc(512);
	b.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
	b.writeUInt16LE(2, 16);
	b.writeUInt16LE(62, 18);
	b.writeUInt32LE(1, 20);
	b.writeBigUInt64LE(0x20000000000001n, 24);
	b.writeBigUInt64LE(64n, 32);
	b.writeBigUInt64LE(128n, 40);
	b.writeUInt16LE(64, 52);
	b.writeUInt16LE(56, 54);
	b.writeUInt16LE(1, 56);
	b.writeUInt16LE(64, 58);
	b.writeUInt16LE(3, 60);
	b.writeUInt16LE(1, 62);
	b.writeUInt32LE(1, 64);
	b.writeUInt32LE(5, 68);
	b.writeBigUInt64LE(0x20000000000001n, 80);
	b.writeBigUInt64LE(512n, 96);
	b.writeBigUInt64LE(4096n, 104);
	b.writeUInt32LE(1, 192);
	b.writeUInt32LE(3, 196);
	b.writeBigUInt64LE(320n, 216);
	b.writeBigUInt64LE(17n, 224);
	b.writeUInt32LE(11, 256);
	b.writeUInt32LE(1, 260);
	b.writeBigUInt64LE(6n, 264);
	b.writeBigUInt64LE(0x20000000000001n, 272);
	b.writeBigUInt64LE(352n, 280);
	b.writeBigUInt64LE(16n, 288);
	b.write("\0.shstrtab\0.text\0", 320);
	return b;
}

function pe(): Buffer {
	const b = Buffer.alloc(1024);
	b.write("MZ", 0);
	b.writeUInt32LE(128, 60);
	b.writeUInt32LE(0x4550, 128);
	b.writeUInt16LE(0x8664, 132);
	b.writeUInt16LE(1, 134);
	b.writeUInt16LE(240, 148);
	b.writeUInt16LE(0x2022, 150);
	b.writeUInt16LE(0x20b, 152);
	b.writeUInt32LE(0x1000, 168);
	b.writeBigUInt64LE(0x20000000000001n, 176);
	b.writeUInt32LE(0x2000, 208);
	b.writeUInt16LE(3, 220);
	b.write(".text", 392);
	b.writeUInt32LE(0x100, 400);
	b.writeUInt32LE(0x1000, 404);
	b.writeUInt32LE(512, 408);
	b.writeUInt32LE(512, 412);
	b.writeUInt32LE(0x60000020, 428);
	return b;
}

function universal(is64 = false): Buffer {
	const b = Buffer.alloc(1536);
	b.writeUInt32BE(is64 ? 0xcafebabf : 0xcafebabe, 0);
	b.writeUInt32BE(2, 4);
	for (const [i, cpu] of [0x01000007, 0x0100000c].entries()) {
		const at = 8 + i * (is64 ? 32 : 20);
		b.writeUInt32BE(cpu, at);
		b.writeUInt32BE(i === 0 ? 3 : 0, at + 4);
		if (is64) {
			b.writeBigUInt64BE(BigInt(512 + i * 512), at + 8);
			b.writeBigUInt64BE(512n, at + 16);
		} else {
			b.writeUInt32BE(512 + i * 512, at + 8);
			b.writeUInt32BE(512, at + 12);
		}
		macho(cpu).copy(b, 512 + i * 512);
	}
	return b;
}
/** A program of the old kind, whose start is in the registers of its thread. */
function threaded(): Buffer {
	const b = Buffer.alloc(216);
	b.writeUInt32LE(0xfeedfacf, 0);
	b.writeUInt32LE(0x01000007, 4);
	b.writeUInt32LE(2, 12);
	b.writeUInt32LE(1, 16);
	b.writeUInt32LE(184, 20);
	b.writeUInt32LE(5, 32);
	b.writeUInt32LE(184, 36);
	b.writeUInt32LE(4, 40);
	b.writeUInt32LE(42, 44);
	b.writeBigUInt64LE(0x100001234n, 176);
	return b;
}
/** 32 bits, the high byte first, with one segment and two sections. */
function elf32(): Buffer {
	const b = Buffer.alloc(400);
	b.set([0x7f, 0x45, 0x4c, 0x46, 1, 2, 1]);
	b.writeUInt16BE(1, 16);
	b.writeUInt16BE(20, 18);
	b.writeUInt32BE(1, 20);
	b.writeUInt32BE(0x80000001, 24);
	b.writeUInt32BE(52, 28);
	b.writeUInt32BE(96, 32);
	b.writeUInt16BE(52, 40);
	b.writeUInt16BE(32, 42);
	b.writeUInt16BE(1, 44);
	b.writeUInt16BE(40, 46);
	b.writeUInt16BE(2, 48);
	b.writeUInt16BE(1, 50);
	b.writeUInt32BE(1, 52);
	b.writeUInt32BE(0x80000000, 60);
	b.writeUInt32BE(400, 68);
	b.writeUInt32BE(0x1000, 72);
	b.writeUInt32BE(6, 76);
	b.writeUInt32BE(1, 136);
	b.writeUInt32BE(3, 140);
	b.writeUInt32BE(320, 152);
	b.writeUInt32BE(9, 156);
	b.write("\0.n\u00e9\u0085\0", 320);
	return b;
}
/** 32 bits, the high byte first, with one segment, one section and a thread. */
function macho32(): Buffer {
	const b = Buffer.alloc(400);
	b.writeUInt32BE(0xfeedface, 0);
	b.writeUInt32BE(18, 4);
	b.writeUInt32BE(2, 12);
	b.writeUInt32BE(2, 16);
	b.writeUInt32BE(156, 20);
	b.writeUInt32BE(1, 28);
	b.writeUInt32BE(124, 32);
	b.write("__TEXT", 36);
	b.writeUInt32BE(0x1000, 52);
	b.writeUInt32BE(0x1000, 56);
	b.writeUInt32BE(400, 64);
	b.writeUInt32BE(7, 68);
	b.writeUInt32BE(5, 72);
	b.writeUInt32BE(1, 76);
	b.write("__text", 84);
	b.write("__TEXT", 100);
	b.writeUInt32BE(0x1100, 116);
	b.writeUInt32BE(16, 120);
	b.writeUInt32BE(256, 124);
	b.writeUInt32BE(4, 152);
	b.writeUInt32BE(32, 156);
	b.writeUInt32BE(1, 160);
	b.writeUInt32BE(4, 164);
	return b;
}
function pe32(): Buffer {
	const b = pe();
	b.writeUInt16LE(0x14c, 132);
	b.writeUInt16LE(0x10b, 152);
	b.writeUInt32LE(0x400000, 180);
	return b;
}
/** Its counts are in the first section. */
function elfExtended(): Buffer {
	const b = elf();
	b.writeUInt16LE(0xffff, 56);
	b.writeUInt16LE(0, 60);
	b.writeUInt16LE(0xffff, 62);
	b.writeBigUInt64LE(3n, 160);
	b.writeUInt32LE(1, 168);
	b.writeUInt32LE(1, 172);
	return b;
}

export const BINARIES: Record<string, Buffer> = {
	elf: elf(), elf32: elf32(), elfExtended: elfExtended(), macho: macho(), macho32: macho32(), threaded: threaded(), pe: pe(), pe32: pe32(), universal: universal(), universal64: universal(true),
};
