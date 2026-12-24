/** Records what upstream makes of `@path` in a prompt. See ../PARITY.md for how to run it. */
import "../../ca_contract_data/oracle/scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";
import { EditStore } from "@oh-my-pi/pi-natives";
import { extractFileMentions, generateFileMentionMessages } from "@oh-my-pi/pi-coding-agent/utils/file-mentions";

const cwd = path.join(process.env.HOME!, "mentions");
fs.rmSync(cwd, { recursive: true, force: true });
/** `text` `times` over; or the bytes in base64. */
type Entry = { base64: string } | { text: string; times?: number };
const TREE: Record<string, Entry> = {
	"src/config.ts": { text: "export const x = 1;" }, "a.txt": { text: "one\ntwo\n" }, "empty.txt": { text: "" }, "crlf.txt": { text: "a\r\nb\r\n" }, "bom.txt": { text: "\ufeffa\nb" }, "blank.txt": { text: "\n\n" },
	"My Folder/my file.png": { text: "image content" }, "Silver.ttf": { base64: "AAEAAAAMT1M=" }, "blob.bin": { base64: "TVr//sDA" }, "long.txt": { text: "row\n", times: 4000 }, "wide.txt": { text: "ä", times: 40000 },
	"fat.txt": { text: `${"x".repeat(120)}\n`, times: 900 }, "wide-second.txt": { text: `short\n${"y".repeat(60000)}` }, "big.txt": { text: "0123456789abcdef\n", times: 330000 }, "bad.pdf": { text: "no document" },
	"bad.docx": { text: "no document" }, "odd [1].txt": { text: "odd" }, "ü.txt": { text: "umlaut" }, "deep/x/y.txt": { text: "y" },
	"dot.png": { base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" }, "cut.png": { base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ" },
};
for (const [name, e] of Object.entries(TREE)) {
	const file = path.join(cwd, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, "base64" in e ? Buffer.from(e.base64, "base64") : e.text.repeat(e.times ?? 1));
}
fs.mkdirSync(path.join(cwd, "none"));
fs.mkdirSync(path.join(cwd, "many"));
for (let i = 0; i < 503; i++) fs.writeFileSync(path.join(cwd, "many", `f${i}`), "");
/** Everything three days old, the deepest first, since listings show ages. */
function age(dir: string, at: Date): void {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const file = path.join(dir, e.name);
		if (e.isDirectory()) age(file, at);
		else fs.utimesSync(file, at, at);
	}
	fs.utimesSync(dir, at, at);
}
age(cwd, new Date(Date.now() - 3 * 86_400_000 - 60_000));
const PROMPTS = [
	"", "@", "@@", "@a.txt", "see @a.txt.", "(@a.txt), [@src/config.ts] {@a.txt} <@b.txt> \"@c.txt\" '@d.txt' `@e.txt`", "mail me@a.txt", "@a.txt@src", "@\"My Folder/my file.png\" and @'My Folder/my file.png'", "@\"unclosed a.txt", "@'", "@\"\"", "@\" a.txt \"",
	"@s:unknown, @S:unknown, @s: and @\"s:unknown\" with @real.txt", "@./s:unknown", "@local://x and @vault://n", "@m:opus @chat:x", "@a.txt!?", "@...", "@[a.txt]", "ä@a.txt", "\u00a0@a.txt", "\u2003@ü.txt\u2003x", "a\n@a.txt\n", "@a.txt\u0000", "@\"a\n.txt\"", "@~", "@/",
	"😀@a.txt 😀 @ü.txt😀", "@`a.txt`", "@{a}", "@a.txt, @a.txt", "x@\"a.txt @b\" @c", "@\"a.txt\"@b",
];
const NAMES = [...Object.keys(TREE), "src", "deep", "none", "many", "missing", "missing/", "a.txt/", "local://x", "", "./a.txt", "src/../a.txt", "odd\\ [1].txt", "a.txt:1-2", "\u0000"];
const files: unknown[] = [];
for (const name of NAMES) {
	for (const tags of [false, true]) {
		const [message] = await generateFileMentionMessages([name], cwd, { useHashLines: tags, snapshotStore: tags ? new EditStore() : undefined });
		files.push({ name, tags, file: message?.role === "fileMention" ? message.files[0] : null });
	}
}
fs.writeFileSync(process.argv[2]!, `${JSON.stringify({ tree: TREE, prompts: PROMPTS.map(text => ({ text, found: extractFileMentions(text) })), files })}\n`);
console.log(`${files.length} files`);
process.exit(0);
