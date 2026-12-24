/**
 * Makes documents, whole and damaged, and records what upstream's converters make of them.
 *
 *   scripts/offline HOME="$S" UPSTREAM=<omp checkout> ORACLE=<documents-oracle> bun --no-install documents.ts <kind> <count> <seed>
 *
 * Run it in an empty scratch directory. `kind` is xml, documents, lines or hpatch. One JSON line for each case.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { plugin } from "bun";

if (!Bun.spawnSync({ cmd: [process.env.OMB_OFFLINE ?? "scripts/offline", "--check"], stdout: "inherit", stderr: "inherit" }).success) process.exit(2);

const { UPSTREAM, ORACLE, HOME } = process.env;
if (!UPSTREAM || !ORACLE || !HOME || os.homedir() !== HOME || process.cwd() !== fs.realpathSync(HOME)) throw new Error("run this with scripts/offline in a scratch HOME");
const utils = path.join(UPSTREAM, "packages/utils/src");

// ── upstream's Rust code, one question at a time ──

const child = Bun.spawn([ORACLE], { stdin: "pipe", stdout: "pipe", stderr: "inherit" });
const reader = child.stdout.getReader();
const decoder = new TextDecoder();
let pending = "";
async function ask(question: object): Promise<any> {
	child.stdin.write(`${JSON.stringify(question)}\n`);
	child.stdin.flush();
	for (;;) {
		const end = pending.indexOf("\n");
		if (end >= 0) {
			const line = pending.slice(0, end);
			pending = pending.slice(end + 1);
			return JSON.parse(line);
		}
		const { value, done } = await reader.read();
		if (done) throw new Error("the Rust oracle ended");
		pending += decoder.decode(value, { stream: true });
	}
}
(globalThis as any).__ask = ask;

plugin({
	name: "upstream",
	setup(build) {
		build.onResolve({ filter: /^@oh-my-pi\/pi-utils\/ar$/ }, () => ({ path: path.join(utils, "ar/index.ts") }));
		build.onResolve({ filter: /^@oh-my-pi\/pi-utils\/docx$/ }, () => ({ path: path.join(utils, "docx.ts") }));
		build.onResolve({ filter: /^@oh-my-pi\/(pi-utils|pi-natives)$/ }, a => ({ path: a.path, namespace: "stand-in" }));
		build.onLoad({ filter: /.*/, namespace: "stand-in" }, () => ({
			loader: "js",
			contents: `
				export const renderHtml = html => globalThis.__ask({ op: "render", html });
				export const pdfToMarkdown = async () => { throw new Error("no PDF here"); };
				export const prompt = { render: text => text };
				export const toError = e => e instanceof Error ? e : new Error(String(e));
			`,
		}));
	},
});
const { Markit } = await import(path.join(UPSTREAM, "packages/coding-agent/src/markit/registry.ts"));
const { encodeArchive } = await import(path.join(utils, "ar/index.ts"));

// ── chance ──

let state = 0;
function random(): number {
	state = (state + 0x6d2b79f5) | 0;
	let t = Math.imul(state ^ (state >>> 15), 1 | state);
	t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const below = (n: number) => Math.floor(random() * n);
const chance = (p: number) => random() < p;
const pick = <T>(items: readonly T[]): T => items[below(items.length)]!;
const many = <T>(most: number, make: (i: number) => T): T[] => Array.from({ length: below(most + 1) }, (_, i) => make(i));

const WORDS = ["", " ", "a", "Total", "00123", "1e3", "x | y", "é", "漢字", "𝄞", "  two ", "&amp;", "&lt;b&gt;", "&#65;", "&#x1F600;", "line\nbreak", "cr\r\nlf", "tab\there", "<![CDATA[<raw> & ]]>", "<!-- note -->", "<?pi data?>", "\u00a0", "*star*", "_u_", "[l](x)", "# h", "&quot;q&apos;", "a]]b"];
const words = () => many(3, () => pick(WORDS)).join("");
const attr = () => pick(["", "a", "Plot 1", "é &amp; b", "x&#10;y", "&lt;", "00", "漢"]);

// ── XML ──

const SNIPPETS = ["<", ">", "&", "\"", "'", "/>", "</a>", "<a>", "<b:c x='1'>", "<!DOCTYPE a [", "]>", "<!ENTITY e 'v'>", "&e;", "%p;", "<!--", "-->", "--", "<![CDATA[", "]]>", "<?", "?>", "\u0000", "\u0001", "\uFFFE", "\uFFFF", "\u0085", "é", "𝄞", "=", " ", "\n", "\r", "xml", ":", "-", "1", ";", "&#0;", "&#x110000;", "&#55;", "&#xD800;", "&undefined;", "\u007f", "~", "#", "[", "(", ")", "|", "*", "SYSTEM", "'"];

function dtd(): string {
	const wild = chance(0.4);
	const good = ["<!ENTITY e 'text'>", "<!ENTITY f \"<b x='1'>in</b>\">", "<!ENTITY g '&f;&#38;amp;'>", "<!ENTITY e '&#60;b/>'>", "<!ENTITY g SYSTEM 'x.ent'>", "<!ENTITY % p '<!ENTITY g \"from p\">'>", "<!ENTITY % q SYSTEM 'x.dtd'>", "%p;", "%q;", "<!ELEMENT a ((b,c)+|d*)>", "<!ELEMENT b (#PCDATA|b)*>", "<!ATTLIST a z CDATA 'z  z' y NMTOKENS '  d  e '>", "<!ATTLIST b x (on|off) #IMPLIED z ID #FIXED 'f'>", "<!ATTLIST a xmlns CDATA 'urn:one'>", "<!NOTATION n PUBLIC 'n'>", "<!-- c -->", "<?pi x?>"];
	const decls = many(6, () =>
		!wild ? pick(good) : pick([
			() => `<!ENTITY ${pick(["e", "f", "g"])} ${pick(["'text'", "\"<b>in</b>\"", "'&f;&#38;'", "'&#60;b/>'", "SYSTEM 'x.ent'", "PUBLIC 'p' 's'", "SYSTEM 'pic' NDATA gif", "'<b>'", "'</b>'", "'a\tb\nc'", "'&e;'"])}>`,
			() => `<!ENTITY % ${pick(["p", "q"])} ${pick(["'<!ENTITY g \"from p\">'", "'<!ELEMENT a ANY>'", "SYSTEM 'x.dtd'", "'%q;'", "'<!ENTITY'", "\"<!ATTLIST a z CDATA 'zz'>\"", "'(b|c)'", "' '", "']'", "'&#37;q;'"])}>`,
			() => pick(["%p;", "%q;", "%none;"]),
			() => `<!ELEMENT ${pick(["a", "b", "x:y"])} ${pick(["ANY", "EMPTY", "(#PCDATA)", "(#PCDATA|b)*", "(#PCDATA|b)", "(b,c?)", "(b|c,d)", "((b,c)+|d*)", "(b (c))", "(#PCDATA,b)", "(b ?)", "()", "(b|#PCDATA)", "%p;"])}>`,
			() => `<!ATTLIST ${pick(["a", "b"])} ${pick(["x", "y", "z"])} ${pick(["CDATA", "NMTOKENS", "ID", "(on|off)", "NOTATION (n)", "NUMBER", "(1 | 2)", "()"])} ${pick(["#IMPLIED", "#REQUIRED", "'  d  e '", "#FIXED 'f'", "'&e;'", "\"<\"", "#FIXED", "'a' 'b'"])}>`,
			() => `<!NOTATION n ${pick(["SYSTEM 'n'", "PUBLIC 'n'", "PUBLIC 'n' 'm'", "PUBLIC '{'", "'n'"])}>`,
			() => pick(["<!-- c -->", "<?pi x?>", "<!--a--b-->", "<![INCLUDE[", "<!DOCTYPE a>", " ", "junk"]),
		])(),
	).join(pick(["", "\n", " "]));
	const external = pick(["", "", "", " SYSTEM 'a.dtd'", " PUBLIC '-//X//Y' 'a.dtd'", " PUBLIC 'only'", "SYSTEM 'a'"]);
	return `<!DOCTYPE a${external}${chance(0.9) ? ` [${decls}]` : ""}>`;
}

function element(depth: number): string {
	const name = pick(["a", "b", "x:y", "o:b", "é", "a.b-1", "_"]);
	const attributes = many(3, () => ` ${pick(["x", "y", "z", "x:q", "xmlns", "xmlns:x", "xmlns:o", "r:id", "xmlns:r", "xmlnsz:k"])}${chance(0.98) ? pick(["=", "=", " = "]) : ""}${chance(0.98) ? pick(["'u'", "\"v\"", "'urn:one'", "'urn:two'", "'urn:one'", "' s  p\t'", "'&amp;&#9;'", "'a>b=\"c\"'"]) : pick(["1", "'&e;'", "\"<\""])}`).join("");
	const content = depth > 3 ? "" : many(4, () => (chance(0.5) ? element(depth + 1) : chance(0.9) ? words() : pick(["&e;", "&f;", "&g;"]))).join("");
	return content || chance(0.6) ? `<${name}${attributes}>${content}</${name}${pick(["", "", "", " "])}>` : `<${name}${attributes}/>`;
}

function xmlText(): string {
	const good = ["", "", "<?xml version='1.0'?>", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n", "<?xml version='1.7' standalone='no' ?>"];
	const odd = ["<?xml version='1.0' encoding='latin1'?>", "<?xml version='1.0' encoding='UTF-16'?>", "<?xml version='1.1' standalone='no' ?>", "<?xml version='2.0'?>", "<?xml encoding='UTF-8'?>", "<?xml version='1.0' encoding='EUC-JP'?>", " <?xml version='1.0'?>", "<?xml version='1.0' standalone='maybe'?>", "<?xml?>"];
	let text = pick(chance(0.9) ? good : odd);
	if (chance(0.4)) text += dtd();
	text += element(0) + (chance(0.9) ? pick(["", "\n<!-- end -->", "<?pi?>"]) : pick(["<b/>", "text", "&e;"]));
	for (let i = chance(0.3) ? 1 + below(2) : 0; i > 0; i--) {
		const at = below(text.length + 1);
		text = text.slice(0, at) + pick(SNIPPETS) + text.slice(at + below(3));
	}
	return text;
}

function encodeText(text: string): Buffer {
	const kind = below(30);
	if (kind === 0) return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
	if (kind === 1) return Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, "utf16le").swap16()]);
	if (kind === 2) return Buffer.from(text, "utf16le");
	if (kind === 3) return Buffer.from(text, "latin1");
	if (kind === 4) return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)]);
	const bytes = Buffer.from(text);
	if (kind === 5 && bytes.length) bytes[below(bytes.length)] = below(256);
	return bytes;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** An element without what upstream's converters never look at: comments and processing instructions. */
function plain(node: any): any {
	const children: any[] = [];
	for (const child of node.children) {
		if (typeof child === "string" && typeof children.at(-1) === "string") children.push(children.pop() + child);
		else if (typeof child === "string") children.push(child);
		else if ("name" in child) children.push(plain(child));
	}
	return [node.name, Object.entries(node.attributes), children];
}

// ── documents ──

const OFFICE = "http://schemas.openxmlformats.org";
const REL = `${OFFICE}/officeDocument/2006/relationships`;
type Parts = Array<[string, string | Uint8Array]>;

function relationships(items: Array<[string, string, string]>): string {
	return `<Relationships xmlns="${OFFICE}/package/2006/relationships">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
}

function xlsx(): Parts {
	const p = pick(["", "", "x:"]);
	const ns = p ? `xmlns:x="${OFFICE}/spreadsheetml/2006/main"` : `xmlns="${OFFICE}/spreadsheetml/2006/main"`;
	const e = (name: string, content: string, attributes = "") => `<${p}${name}${attributes}>${content}</${p}${name}>`;
	const rich = () => (chance(0.6) ? e("t", words()) : many(3, () => e("r", chance(0.9) ? e("t", words()) : "")).join(""));
	const cell = () =>
		pick([
			() => e("c", e("v", pick(["0", "1", "2", " 1 ", "1.0", "0x1", "1e0", "-1", "99", "", "a", "1.5"])), " t='s'"),
			() => e("c", e("is", rich()), " t='inlineStr'"),
			() => e("c", e("v", pick(["0", "1", "true"])), " t='b'"),
			() => e("c", e("f", "A1+1") + e("v", pick(["42.5", "0.1", "1E+20", words()])), " r='B2'"),
			() => e("c", e("v", words()), " t='str'"),
			() => `<${p}c/>`,
		])();
	const sheets = 1 + below(3);
	const parts: Parts = [];
	if (chance(0.8)) parts.push(["xl/sharedStrings.xml", e("sst", many(4, () => e("si", rich())).join(""), ` ${ns}`)]);
	const list = Array.from({ length: sheets }, (_, i) => `<${p}sheet${chance(0.95) ? ` name="${attr()}"` : ""} sheetId="${i + 1}" ${pick(["r", "r", "r", "rel"])}:id="rId${chance(0.95) ? i + 1 : 9}"/>`);
	if (chance(0.97)) parts.push(["xl/workbook.xml", e("workbook", e("sheets", list.join("")), ` ${ns} xmlns:r="${REL}" xmlns:rel="${REL}"`)]);
	parts.push(["xl/_rels/workbook.xml.rels", relationships(Array.from({ length: sheets }, (_, i) => [`rId${i + 1}`, "worksheet", `${pick(["", "", "/xl/"])}worksheets/sheet${i + 1}.xml`]))]);
	for (let i = 1; i <= sheets; i++) {
		if (chance(0.95)) parts.push([`xl/worksheets/sheet${i}.xml`, e("worksheet", e("sheetData", many(5, () => e("row", many(5, cell).join(""))).join("")), ` ${ns}`)]);
	}
	return parts;
}

function pptx(): Parts {
	const ns = `xmlns:p="${OFFICE}/presentationml/2006/main" xmlns:a="${OFFICE}/drawingml/2006/main" xmlns:r="${REL}"`;
	const paragraph = () => `<a:p>${many(3, () => (chance(0.9) ? `<a:r><a:t>${words()}</a:t></a:r>` : "<a:r/><a:br/>")).join("")}</a:p>`;
	const shape = () => `<p:sp>${pick(["", "", '<p:nvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr>'])}<p:txBody>${many(3, paragraph).join("")}</p:txBody></p:sp>`;
	const picture = () => `<p:pic>${pick([`<p:nvPicPr><p:cNvPr name="${attr()}"/></p:nvPicPr>`, `<p:nvSpPr><p:cNvPr name="${attr()}"/></p:nvSpPr>`, ""])}<p:blipFill><a:blip r:embed="${pick(["p1", "p2", "p3", "none", ""])}"/></p:blipFill></p:pic>`;
	const table = () => `<p:graphicFrame><a:graphic><a:graphicData><a:tbl>${many(4, () => `<a:tr>${many(4, () => (chance(0.8) ? `<a:tc><a:txBody>${many(2, paragraph).join("")}</a:txBody></a:tc>` : "<a:tc/>")).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
	const tree = (root: string, make: () => string) => `<p:${root} ${ns}><p:cSld><p:spTree>${many(6, make).join("")}</p:spTree></p:cSld></p:${root}>`;
	const count = 1 + below(12);
	const small = () => 1 + below(count);
	const parts: Parts = [];
	if (chance(0.97)) parts.push(["ppt/presentation.xml", `<p:presentation ${ns}>${chance(0.7) ? `<p:sldIdLst>${many(4, () => `<p:sldId id="256" r:id="s${small()}"/>`).join("")}</p:sldIdLst>` : ""}</p:presentation>`]);
	if (chance(0.95)) parts.push(["ppt/_rels/presentation.xml.rels", relationships(Array.from({ length: count }, (_, i) => [`s${i + 1}`, "slide", `${pick(["", "", "/ppt/", "./x/../"])}slides/slide${i + 1}.xml`]))]);
	const shown = [...new Set(many(4, small))];
	for (const i of shown) {
		parts.push([`ppt/slides/slide${i}.xml`, tree("sld", () => pick([shape, shape, picture, table])())]);
		if (chance(0.9)) {
			parts.push([
				`ppt/slides/_rels/slide${i}.xml.rels`,
				relationships([["p1", "image", "../media/one.png"], ["p2", "image", "../media/two"], ["p3", "image", pick(["../media/gone.jpg", "/ppt/media/one.png", "../../../top.gif"])], ["n", pick(["notesSlide", "slideLayout"]), "../notesSlides/notesSlide1.xml"]]),
			]);
		}
	}
	parts.push(["ppt/media/one.png", "PNG one"], ["ppt/media/two", "two"], ["top.gif", "GIF"]);
	if (chance(0.8)) parts.push(["ppt/notesSlides/notesSlide1.xml", tree("notes", shape)]);
	return parts;
}

const HTML = ["<p>Text</p>", "<h1>Title &amp; more</h1>", "<ul><li>a</li><li>b<ol><li>c</li></ol></li></ul>", "<script>if (a < b) x();</script>", "<SCRIPT type='x'>y</SCRIPT >", "<style>p { }</style>", "<style>open", "<table><tr><th>a</th><td>b</td></tr></table>", "<img src='data:image/png;base64,AAAA' alt='x'>", "<a href='b.xhtml#c'>link</a>", "<pre>  code\n</pre>", "é漢 ", "<blockquote>q</blockquote>", "<b>bold</b> <i>it</i>", "<br/>", "<hr>", "</p>", "<!-- c -->"];

function epub(): Parts {
	const dc = pick(["dc", "dc", "d"]);
	const chapters = 1 + below(4);
	const meta = many(6, () => `<${dc}:${pick(["title", "creator", "creator", "language", "publisher", "date", "description"])}>${words()}</${dc}:${"X"}>`).map(line => line.replace("X", line.match(/:(\w+)>/)![1]!));
	const directory = pick(["OPS/", "OPS/", "", "a/b/"]);
	const parts: Parts = [["mimetype", "application/epub+zip"]];
	if (chance(0.97)) parts.push(["META-INF/container.xml", `<container${pick(["", ' xmlns="urn:oasis:names:tc:opendocument:xmlns:container"'])}><rootfiles>${chance(0.97) ? `<rootfile full-path="${directory}book.opf"/>` : ""}</rootfiles></container>`]);
	const item = (i: number) => `<item id="c${i}" href="${chance(0.95) ? `c${i}.xhtml` : ""}"/>`;
	parts.push([`${directory}book.opf`, `<package${pick(["", ' xmlns="http://www.idpf.org/2007/opf"'])} xmlns:${dc}="http://purl.org/dc/elements/1.1/"><metadata>${meta.join("")}</metadata><manifest>${Array.from({ length: chapters }, (_, i) => item(i)).join("")}</manifest><spine>${many(5, () => `<itemref idref="c${below(chapters + 1)}"/>`).join("")}</spine></package>`]);
	for (let i = 0; i < chapters; i++) if (chance(0.95)) parts.push([`${directory}c${i}.xhtml`, `<html><body>${many(6, () => pick(HTML)).join(pick(["", "\n"]))}</body></html>`]);
	return parts;
}

function docx(): Parts {
	const ns = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:a="${OFFICE}/drawingml/2006/main" xmlns:pic="${OFFICE}/drawingml/2006/picture"`;
	const clean = () => many(3, () => pick(["a", "Total", "00123", "x | y", "é", "漢字", "  two ", "&amp;", "&lt;b&gt;", "*star*", "[l](x)", "![no](data:x)", "![a", "]"])).join("");
	const on = (name: string) => (chance(0.2) ? `<w:${name}/>` : "");
	const run = () => `<w:r><w:rPr>${on("b")}${on("i")}${on("strike")}${chance(0.1) ? '<w:rStyle w:val="Strong"/>' : ""}</w:rPr>${pick([() => `<w:t xml:space="preserve">${clean()}</w:t>`, () => `<w:t>${clean()}</w:t>`, () => "<w:br/>", () => "<w:tab/>", () => `<w:drawing><wp:docPr xmlns:wp="w" descr="${attr()}"/><a:blip r:embed="${pick(["i1", "i2", "i3", "i9"])}"/></w:drawing>`, () => `<w:footnoteReference w:id="${pick(["1", "2", "7"])}"/>`])()}</w:r>`;
	const paragraph = () => `<w:p><w:pPr>${chance(0.4) ? `<w:pStyle w:val="${pick(["Heading1", "Heading2", "Odd", "List"])}"/>` : ""}${chance(0.3) ? `<w:numPr><w:ilvl w:val="${below(3)}"/><w:numId w:val="${below(3)}"/></w:numPr>` : ""}</w:pPr>${many(4, () => (chance(0.85) ? run() : `<w:hyperlink r:id="l1">${run()}</w:hyperlink>`)).join("")}</w:p>`;
	const table = () => `<w:tbl>${many(3, () => `<w:tr>${many(3, () => `<w:tc><w:tcPr>${pick(["", "", '<w:gridSpan w:val="2"/>', "<w:vMerge/>", '<w:vMerge w:val="restart"/>'])}</w:tcPr>${paragraph()}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
	const parts: Parts = [["[Content_Types].xml", `<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="svg" ContentType="image/svg+xml"/></Types>`]];
	if (chance(0.97)) parts.push(["word/document.xml", `<w:document ${ns}><w:body>${many(7, () => (chance(0.8) ? paragraph() : table())).join("")}</w:body></w:document>`]);
	parts.push(["word/_rels/document.xml.rels", relationships([["i1", "image", "media/one.png"], ["i2", "image", "media/two.jpeg"], ["i3", "image", "media/three.svg"], ["i9", "image", "media/gone.png"], ["l1", "hyperlink", "https://example.com/a?b=1&amp;c=2"]])]);
	if (chance(0.8)) parts.push(["word/styles.xml", `<w:styles ${ns}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="List"><w:name w:val="List"/><w:basedOn w:val="Odd"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style><w:style w:type="character" w:styleId="Strong"><w:name w:val="Strong"/></w:style></w:styles>`]);
	if (chance(0.8)) parts.push(["word/numbering.xml", `<w:numbering ${ns}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`]);
	if (chance(0.8)) parts.push(["word/footnotes.xml", `<w:footnotes ${ns}><w:footnote w:id="1">${paragraph()}</w:footnote><w:footnote w:id="2">${paragraph()}</w:footnote></w:footnotes>`]);
	parts.push(["word/media/one.png", "one"], ["word/media/two.jpeg", "two"], ["word/media/three.svg", "<svg/>"]);
	return parts;
}

function damageText(text: string): string {
	const at = below(text.length + 1);
	return pick([() => text.slice(0, at), () => text.slice(0, at) + pick(SNIPPETS) + text.slice(at), () => text.slice(0, at) + text.slice(at + 1 + below(4))])();
}

async function documentCase() {
	const extension = pick([".xlsx", ".pptx", ".epub", ".docx"]);
	const parts = { ".xlsx": xlsx, ".pptx": pptx, ".epub": epub, ".docx": docx }[extension]!();
	if (chance(0.2)) {
		const part = pick(parts);
		if (typeof part[1] === "string") part[1] = damageText(part[1]);
	}
	let bytes = Buffer.from(await encodeArchive("zip", parts));
	if (chance(0.06)) bytes = Buffer.from(bytes.subarray(0, below(bytes.length)));
	else if (chance(0.06)) bytes[below(bytes.length)] ^= 1 << below(8);
	const withImages = chance(0.4);
	const answer: any = { kind: "document", extension, bytes: bytes.toString("base64") };
	if (withImages) answer.images = true;
	try {
		const { markdown, title } = await new Markit().convert(bytes, { extension, imageDir: withImages ? "img" : undefined });
		answer.markdown = markdown;
		if (title !== undefined) answer.title = title;
	} catch (error) {
		answer.error = message(error);
	}
	if (withImages && fs.existsSync("img")) {
		answer.files = fs.readdirSync("img", { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => path.join(f.parentPath, f.name)).sort().map(f => [f, fs.readFileSync(f, "utf8")]);
		fs.rmSync("img", { recursive: true });
	}
	return answer;
}

function xmlCase() {
	const bytes = encodeText(xmlText());
	const answer: any = { kind: "xml", bytes: bytes.toString("base64") };
	try {
		answer.tree = plain(Bun.XML.parse(bytes, { compact: false }));
	} catch (error) {
		answer.error = message(error);
	}
	return answer;
}

// ── patterns and patches ──

const PIECES = ["a", "b", "\\d+", "\\w", ".", "[a-c]", "[^x]", "é", "\\s", "^", "$", "\\b", "x*", "(?:ab|b)", "(?i)A", "𝄞", "\\S+", "|", "?", "+", "{2}"];
function pattern(depth = 0): string {
	return Array.from({ length: 1 + below(4) }, () => (depth < 2 && chance(0.4) ? `(${pick(["", "?:", `?P<n${below(3)}>`, `?<m${below(9)}>`])}${pattern(depth + 1)})${pick(["", "", "?", "*", "+?"])}` : pick(PIECES))).join("");
}
async function lineCase() {
	const patterns = many(4, () => pattern());
	const line = () => many(12, () => pick(["a", "b", "c", "ab", "12", "7", " ", "é", "𝄞", "x", "_", "漢", "\t", "\r", "A"])).join("");
	const text = many(5, line).join(pick(["\n", "\r\n", "\n\n"])) + (chance(0.1) ? "é".repeat(70) + "𝄞ab12" : "");
	return { kind: "lines", patterns, text, ...(await ask({ op: "lines", patterns, text })) };
}

function packUint(value: number, tag = 0, tagBits = 0): number[] {
	const out = [value % 128];
	for (value = Math.floor(value / 128); value > 0; value = Math.floor(value / 128)) out.unshift((value % 128) | 128);
	const limit = 128 >> tagBits;
	if ((out[0]! & 127) >= limit) out.unshift(0);
	if (tagBits) out[0] = (tag << (8 - tagBits)) | (out.length > 1 ? limit : 0) | (out[0]! & (limit - 1));
	return out;
}

/** A patch with chosen covers, and the new file it gives. */
function makePatch(old: Buffer): { patch: Buffer; size: number } {
	const covers: Array<{ oldPos: number; gap: number; length: number }> = [];
	for (let i = below(8); i > 0; i--) {
		const oldPos = below(old.length + 1);
		const length = Math.min(old.length - oldPos, 1 + below(200));
		if (length > 0) covers.push({ oldPos, gap: chance(0.5) ? below(40) : 0, length });
	}
	covers.push({ oldPos: 0, gap: below(300), length: 0 });
	const data: number[] = [];
	let oldEnd = 0;
	let size = 0;
	let left = covers;
	let largest = 0;
	while (left.length) {
		const batch = left.slice(0, 1 + below(4));
		left = left.slice(batch.length);
		const codes: number[] = [];
		const gaps: number[] = [];
		let covered = 0;
		for (const { oldPos, gap, length } of batch) {
			codes.push(...packUint(Math.abs(oldPos - oldEnd), oldPos < oldEnd ? 1 : 0, 1), ...packUint(gap), ...packUint(length));
			for (let i = 0; i < gap; i++) gaps.push(below(256));
			if (length) oldEnd = oldPos + length;
			covered += length;
			size += gap + length;
		}
		const runs: number[] = [];
		for (let zeros = true; covered > 0; zeros = !zeros) {
			const run = Math.min(covered, chance(0.1) ? 0 : 1 + below(60));
			runs.push(...packUint(run));
			if (!zeros) for (let i = 0; i < run; i++) runs.push(below(256));
			covered -= run;
		}
		largest = Math.max(largest, codes.length + runs.length);
		data.push(...packUint(codes.length), ...packUint(runs.length), ...codes, ...runs, ...gaps);
	}
	const packed = chance(0.5) ? Bun.zstdCompressSync(Buffer.from(data)) : undefined;
	const zstd = packed !== undefined && packed.length <= data.length;
	const head = [...Buffer.from(`HDIFFSF20&${zstd ? "zstd" : ""}\0`), ...packUint(size), ...packUint(old.length), ...packUint(covers.length), ...packUint(largest), ...packUint(data.length), ...packUint(zstd ? packed.length : 0)];
	return { patch: Buffer.concat([Buffer.from(head), zstd ? packed : Buffer.from(data)]), size };
}

async function patchCase() {
	const old = Buffer.from(Array.from({ length: below(600) }, () => (chance(0.5) ? 65 : below(256))));
	let { patch, size } = makePatch(old);
	const damage = below(5);
	if (damage === 0) patch[below(patch.length)] ^= 1 << below(8);
	if (damage === 1) patch = patch.subarray(0, below(patch.length));
	if (chance(0.05)) size += 1;
	const question = { old: old.toString("base64"), patch: patch.toString("base64"), size };
	return { kind: "hpatch", ...question, ...(await ask({ op: "hpatch", ...question })) };
}

const [kind, count, seed] = process.argv.slice(2);
const make = { xml: xmlCase, documents: documentCase, lines: lineCase, hpatch: patchCase }[kind!];
if (!make) throw new Error(`unknown kind ${kind}`);
const out: string[] = [];
for (let i = 0; i < Number(count); i++) {
	state = Math.imul(Number(seed) + 1, 1_000_003) + i;
	out.push(`${JSON.stringify(await make())}\n`);
}
await Bun.write(Bun.stdout, out.join(""));
child.stdin.end();
await child.exited;
