/** The build's changes to upstream: every one of them goes through this file and rules.ts. */
import * as fs from "node:fs";
import * as path from "node:path";
import { classMembers } from "./members";
import { pruneModule } from "./prune";
import { PROVIDER_MODULES_LEFT_OUT } from "./provider-rules";
import { DOCUMENTED_SUBPATHS, LATER_TEXTS, LIVE_CLASSES, MODULE_REPLACEMENTS, PRUNE } from "./rules";

/** What the build left out; written to dist/exports.json. */
export interface Report {
	/** Upstream file to exports that fail on use. */
	engine: Record<string, readonly string[]>;
	/** Upstream file to exports of provider implementations that fail on use. */
	provider: Record<string, readonly string[]>;
	/** Upstream file to exports left out because they pass for Claude Code; they fail on use. */
	disguise: Record<string, readonly string[]>;
	/** Upstream file to exports whose requests omb sends. */
	forwarded: Record<string, readonly string[]>;
	/** Upstream file to tool classes omb runs. */
	tools: Record<string, readonly string[]>;
	/** Import specifiers that fail on import; PARITY.md gives the reasons. */
	missing: string[];
	/** Import specifiers served from the bundle. */
	offered: string[];
}

/** Import specifiers served by dist/page-deps.js, and the export of src/page-deps.ts that holds each. */
const PAGE_DEPS: Readonly<Record<string, string>> = {
	"puppeteer-core": "core",
	"puppeteer-core/internal/common/CSSQueryHandler.js": "cssQueryHandler",
	"puppeteer-core/internal/common/GetQueryHandler.js": "queryHandler",
	"puppeteer-core/internal/util/Function.js": "functionUtil",
	"puppeteer-core/internal/revisions.js": "revisions",
	"axe-core/axe.min.js": "axe",
};

const LEGACY_MODULES = "omp-legacy-pi-modules";

export async function bundlePlugins(
	root: string,
	work: string,
	pin: { version: string; assets: Record<string, { path: string; sha256: string }> },
	report: Report,
	/** `ownObjects`: keep upstream's classes of the live objects (for upstream's tests). */
	options: { readonly ownObjects?: boolean } = {},
): Promise<Bun.BunPlugin[]> {
	const packages = path.join(root, "packages");
	const src = path.join(work, "src");
	const { collectBundledPiEntries, __renderLegacyPiVirtualModule } = await import(
		path.join(packages, "coding-agent/scripts/legacy-pi-virtual-module.ts")
	);
	const assets = new Map(Object.entries(pin.assets).map(([name, asset]) => [path.join(root, asset.path), { name, ...asset }]));
	const replacements = new Map(
		Object.entries(MODULE_REPLACEMENTS).map(([file, target]) => [path.join(packages, file), path.join(src, target)]),
	);
	for (const file of replacements.keys()) if (!fs.existsSync(file)) throw new Error(`rules.ts replaces a missing file: ${file}`);
	const texts = new Map(Object.entries(LATER_TEXTS).map(([file, target]) => [path.join(packages, file), path.join(src, target)]));
	for (const file of texts.keys()) if (!fs.existsSync(file)) throw new Error(`rules.ts replaces a missing text: ${file}`);
	const prunes = new Map(
		Object.entries(PRUNE)
			.filter(([file]) => !options.ownObjects || !Object.values(LIVE_CLASSES).includes(file))
			.map(([file, rule]) => [path.join(packages, file), rule]),
	);
	for (const file of prunes.keys()) if (!fs.existsSync(file)) throw new Error(`rules.ts prunes a missing file: ${file}`);

	const entries: Array<{ key: string; binding: string; importSpecifier: string }> = await collectBundledPiEntries();
	const offered = new Set(DOCUMENTED_SUBPATHS.map(name => `@oh-my-pi/pi-coding-agent/${name}`));
	// Upstream's list omits the package's top-level files, which its documents also import.
	for (const key of offered)
		if (!entries.some(e => e.key === key))
			entries.push({ key, binding: `bundledTop${key.replace(/[^a-zA-Z0-9]+/g, "_")}`, importSpecifier: key });
	const served = entries.filter(({ key }) =>
		key.startsWith("@oh-my-pi/pi-coding-agent/")
			? offered.has(key) || offered.has(key.replace(/\/index$/, ""))
			: !PROVIDER_MODULES_LEFT_OUT.test(key),
	);
	const missing = entries.filter(e => !served.includes(e));
	report.offered = served.map(e => e.key);
	report.missing = missing.map(e => e.key);

	return [
		{
			name: "omb-exthost",
			setup(build) {
				build.onResolve({ filter: new RegExp(`^${LEGACY_MODULES}$`) }, () => ({
					path: path.join(packages, "coding-agent", LEGACY_MODULES),
					namespace: "omb-legacy",
				}));
				build.onLoad({ filter: /.*/, namespace: "omb-legacy" }, () => ({
					loader: "ts",
					contents: __renderLegacyPiVirtualModule(served),
				}));
				build.onResolve({ filter: /^(?:puppeteer-core|axe-core)(?:\/|$)/ }, args => {
					if (args.importer === path.join(src, "page-deps.ts")) return undefined;
					const name = PAGE_DEPS[args.path];
					if (!name) throw new Error(`src/page-deps.ts does not offer ${args.path}, imported by ${args.importer}`);
					return { path: name, namespace: "omb-page-deps" };
				});
				build.onLoad({ filter: /.*/, namespace: "omb-page-deps" }, args => ({
					loader: "js",
					// CommonJS, so that nothing runs before the importing module does.
					contents: `module.exports = require(${JSON.stringify(path.join(src, "load-page-deps.ts"))}).pageDep(${JSON.stringify(args.path)});`,
				}));
				build.onResolve({ filter: /^omb-native-functions$/ }, () => ({ path: "functions", namespace: "omb-native" }));
				build.onLoad({ filter: /.*/, namespace: "omb-native" }, () => ({
					loader: "json",
					contents: JSON.stringify(nativeSurface(fs.readFileSync(path.join(packages, "natives/native/index.d.ts"), "utf8"))),
				}));
				// The package exports its .ts files only.
				build.onResolve({ filter: /\/ui\/extensions\/render-output$/ }, args =>
					args.importer.startsWith(src) ? { path: path.join(packages, "coding-agent/src/ui/extensions/render-output.tsx") } : undefined,
				);
				build.onResolve({ filter: /^omb-build$/ }, () => ({ path: "build", namespace: "omb-build" }));
				build.onLoad({ filter: /.*/, namespace: "omb-build" }, () => ({
					loader: "json",
					contents: JSON.stringify({
						upstream: pin.version,
						assets: Object.fromEntries(Object.entries(pin.assets).map(([name, asset]) => [name, asset.sha256])),
					}),
				}));
				build.onResolve({ filter: /^omb-live-members$/ }, () => ({ path: "members", namespace: "omb-members" }));
				build.onLoad({ filter: /.*/, namespace: "omb-members" }, () => ({
					loader: "json",
					contents: JSON.stringify(
						Object.fromEntries(Object.entries(LIVE_CLASSES).map(([name, file]) => [name, classMembers(path.join(packages, file), name)])),
					),
				}));
				build.onResolve({ filter: /^omb-engine$/ }, () => ({ path: path.join(src, "engine.ts") }));
				build.onResolve({ filter: /^omb-reply-port$/ }, () => ({ path: path.join(src, "reply-port.ts") }));
				// Text of omp's own commands, not of extensions; the notices are written beside the bundle.
				build.onResolve({ filter: /(?:THIRD-PARTY-NOTICES\.txt|\/CHANGELOG\.md|viewer\.generated\.json)$/ }, args => ({
					path: path.basename(args.path),
					namespace: "omb-empty",
				}));
				build.onLoad({ filter: /.*/, namespace: "omb-empty" }, () => ({ loader: "js", contents: 'export default "";' }));
				build.onLoad({ filter: /\.txt$/ }, args => {
					const text = texts.get(args.path);
					return text ? { loader: "text", contents: fs.readFileSync(text, "utf8") } : undefined;
				});
				build.onLoad({ filter: /\.json$/ }, args => {
					const asset = assets.get(args.path);
					if (!asset) return undefined;
					return {
						loader: "js",
						contents: `import { asset } from ${JSON.stringify(path.join(src, "asset.ts"))};\nexport default asset(${JSON.stringify(asset.name)}, ${JSON.stringify(asset.sha256)});`,
					};
				});
				build.onLoad({ filter: /packages\/[a-z-]+\/(?:src|native)\/.*\.(?:tsx?|js)$/ }, args => {
					const replacement = replacements.get(args.path);
					if (replacement) {
						return { loader: "ts", contents: `export * from ${JSON.stringify(replacement)};` };
					}
					const rule = prunes.get(args.path);
					if (!rule) return undefined;
					const result = pruneModule(args.path, rule, {
						engine: path.join(src, "engine.ts"),
						ai: path.join(src, "replace/ai.ts"),
						replaceDir: src,
					});
					const name = path.relative(packages, args.path);
					const refused = result.dropped.filter(e => !result.tools.includes(e) && !result.disguise.includes(e));
					if (refused.length > 0) report[rule.kind ?? "engine"][name] = refused;
					if (result.disguise.length > 0) report.disguise[name] = result.disguise;
					if (result.forwarded.length > 0) report.forwarded[name] = result.forwarded;
					if (result.tools.length > 0) report.tools[name] = result.tools;
					return { loader: args.path.endsWith("x") ? "tsx" : "ts", contents: result.source };
				});
			},
		},
	];
}

/** The addon's functions and classes by how they answer, read from its generated declarations. */
export function nativeSurface(declarations: string): { sync: string[]; async: string[]; classes: Record<string, Record<string, string[]>> } {
	const sync: string[] = [];
	const async: string[] = [];
	for (const [, name, rest] of declarations.matchAll(/^export declare function (\w+)([\s\S]*?)(?=^export |^\/\*\*|$(?![\s\S]))/gm))
		(/\): Promise</.test(rest!) ? async : sync).push(name!);
	const classes: Record<string, Record<string, string[]>> = {};
	for (const [, name, body] of declarations.matchAll(/^export declare class (\w+) \{\n([\s\S]*?)^\}/gm)) {
		const members = { sync: [] as string[], async: [] as string[], getters: [] as string[], staticSync: [] as string[], staticAsync: [] as string[] };
		for (const [, isStatic, getter, member, result] of body!.matchAll(/^  (static )?(get )?(\w+)\(.*\): (.*)$/gm)) {
			const kind = result!.startsWith("Promise<") ? "async" : "sync";
			if (getter) members.getters.push(member!);
			else if (isStatic) members[kind === "async" ? "staticAsync" : "staticSync"].push(member!);
			else members[kind].push(member!);
		}
		classes[name!] = members;
	}
	return { sync: sync.sort(), async: async.sort(), classes };
}
