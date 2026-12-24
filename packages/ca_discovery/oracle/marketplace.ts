/**
 * Records what upstream's marketplace manager does in sequences of commands, for `marketplace_tests.blood`: each
 * result or error, and all files at the end. Git, Bun and the network are stand-ins that copy or write files here.
 *
 * Start it like `discovery.ts`:  bun --no-install marketplace.ts > ../fixtures/marketplace.jsonl
 */
import "./scratch_only";
import * as fs from "node:fs";
import * as path from "node:path";

const ROOT = path.join(process.env.ORACLE_SCRATCH!, "root");
if (process.env.HOME !== `${ROOT}/home` || process.env.TMPDIR !== `${ROOT}/tmp`) throw new Error("HOME and TMPDIR must be in ORACLE_SCRATCH/root");
fs.rmSync(ROOT, { recursive: true, force: true });
fs.mkdirSync(`${ROOT}/home`, { recursive: true });
fs.mkdirSync(`${ROOT}/tmp`, { recursive: true });
process.chdir(`${ROOT}/home`);
const SRC = `${process.env.UPSTREAM}/packages/coding-agent/src/extensibility/plugins`;

/** `https://git.test/<dir>` and `https://github.com/<dir>.git` are directories below `ROOT/repos`. */
function clone(url: string, dir: string, options: { refName?: string; sha?: string }): Promise<void> {
	const name = url.replace(/^https:\/\/(git\.test|github\.com)\//, "").replace(/\.git$/, "");
	const from = `${ROOT}/repos/${name}`;
	if (!fs.existsSync(from) || options.refName === "gone") return Promise.reject(new Error(`no repository ${url}`));
	fs.cpSync(from, dir, { recursive: true, verbatimSymlinks: true });
	if (options.sha) fs.writeFileSync(`${dir}/CHECKED_OUT`, options.sha);
	return Promise.resolve();
}
const real = await import("@oh-my-pi/pi-natives/vcs").catch(() => ({}));
Bun.plugin({
	name: "stand-ins",
	setup(build) {
		build.module("@oh-my-pi/pi-natives/vcs", () => ({ exports: { ...real, clone }, loader: "object" }));
		build.onLoad({ filter: /plugins\/bun-cli\.ts$/ }, () => ({
			loader: "ts",
			contents: `import * as fs from "node:fs";
export async function runBunCli(args, cwd) {
	const names = Object.keys(JSON.parse(fs.readFileSync(cwd + "/package.json", "utf8")).dependencies ?? {});
	if (names.includes("broken")) return { exitCode: 1, stdout: "", stderr: "no such package" };
	for (const n of names) { fs.mkdirSync(cwd + "/node_modules/" + n, { recursive: true }); fs.writeFileSync(cwd + "/node_modules/" + n + "/args", args.join(" ")); }
	return { exitCode: 0, stdout: "", stderr: "" };
}`,
		}));
	},
});
globalThis.fetch = (async (url: string) => {
	const file = `${ROOT}/web/${new URL(String(url)).pathname}`;
	return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response("", { status: 404, statusText: "Not Found" });
}) as any;
const { MarketplaceManager, classifyVersionChange } = await import(`${SRC}/marketplace/manager.ts`);
const { classifySource, parseMarketplaceCatalog } = await import(`${SRC}/marketplace/fetcher.ts`);
const types = await import(`${SRC}/marketplace/types.ts`);
const { isValidVersionForCache } = await import(`${SRC}/marketplace/cache.ts`);
const { writePluginRuntimeConfig } = await import(`${SRC}/runtime-config.ts`);
void writePluginRuntimeConfig;

type Json = Record<string, any>;
interface Scenario {
	name: string;
	files?: Record<string, string>;
	links?: Record<string, string>;
	noProject?: boolean;
	ops: Json[];
}
const at = (p: string) => (p.startsWith("/") ? p : `${ROOT}/${p}`);
function put(files: Record<string, string> | undefined, links: Record<string, string> | undefined): void {
	for (const file in files) {
		fs.mkdirSync(path.dirname(at(file)), { recursive: true });
		fs.writeFileSync(at(file), files[file]!);
	}
	for (const link in links) {
		fs.mkdirSync(path.dirname(at(link)), { recursive: true });
		fs.symlinkSync(links[link]!, at(link));
	}
}

function snapshot(): string[] {
	const out: string[] = [];
	const walk = (dir: string) => {
		for (const name of fs.readdirSync(dir).sort((a, b) => (a < b ? -1 : 1))) {
			if (name === "logs") continue;
			const p = `${dir}/${name}`;
			const s = fs.lstatSync(p);
			const shown = p.slice(ROOT.length + 1);
			if (s.isSymbolicLink()) out.push(`${shown} -> ${fs.readlinkSync(p)}`);
			else if (s.isDirectory()) {
				out.push(`${shown}/`);
				walk(p);
			} else out.push(`${shown}${s.mode & 0o100 ? "*" : ""}${s.mode & 0o077 ? "" : " (private)"}: ${fs.readFileSync(p, "utf8")}`);
		}
	};
	for (const dir of ["home/.omp", "home/p/.omp", "tmp"]) if (fs.existsSync(at(dir))) walk(at(dir));
	return out;
}

async function run(op: Json, m: any): Promise<unknown> {
	const at_ = op.scope;
	const options = { force: op.force, scope: op.scope };
	switch (op.op) {
		case "put":
			return put(op.files, op.links);
		case "remove":
			return fs.rmSync(at(op.path), { recursive: true, force: true });
		case "add":
			return await m.addMarketplace(op.source);
		case "removeMarketplace":
			return await m.removeMarketplace(op.name);
		case "update":
			return op.name ? await m.updateMarketplace(op.name) : await m.updateAllMarketplaces();
		case "refresh":
			return await m.refreshStaleMarketplaces();
		case "marketplaces":
			// Members that omp does not know stay in the file.
			return (await m.listMarketplaces()).map((e: any) => ({ ...e, kept: undefined }));
		case "available":
			return (await m.listAvailablePlugins(op.name)).map((p: any) => p.name);
		case "install":
			return await m.installPlugin(op.name, op.marketplace, options);
		case "check":
			return await m.validateInstallPlugin(op.name, op.marketplace, options);
		case "uninstall":
			return await m.uninstallPlugin(op.id, at_, { dryRun: op.dryRun });
		case "enable":
			return await m.setPluginEnabled(op.id, op.enabled, at_);
		case "list":
			return (await m.listInstalledPlugins()).map((s: any) => [s.id, s.scope, s.shadowedBy === "project", s.entries.map((e: any) => [e.installPath, e.version, e.enabled !== false])]);
		case "versions":
			return (await m.listCatalogVersions()).map((v: any) => [v.pluginId, v.scope, v.from, v.to ?? null, v.declared]);
		case "updates":
			return (await m.checkForUpdates()).map((u: any) => [u.pluginId, u.scope, u.from, u.to]);
		case "upgrade":
			return at_ || op.one ? await m.upgradePlugin(op.id, at_) : await m.upgradePluginAcrossScopes(op.id);
		case "preview":
			return (await m.previewUpgradePlugin(op.id, at_)).map((r: any) => [r.scope, r.from ?? null, r.to ?? null, r.change ?? null]);
		case "upgradeAll":
			return (await m.upgradeAllPlugins()).map((u: any) => [u.pluginId, u.scope, u.from, u.to]);
		case "previewAll":
			return (await m.previewUpgradeAllPlugins()).map((u: any) => [u.pluginId, u.scope, u.from, u.to]);
		case "classify":
			return classifySource(op.source);
		case "change":
			return classifyVersionChange(op.from, op.to);
		case "catalog": {
			const c = parseMarketplaceCatalog(op.text, "catalog.json");
			return c;
		}
		case "id":
			return [types.parsePluginId(op.id), types.isValidNameSegment(op.id), isValidVersionForCache(op.id)];
	}
	throw new Error(`no such operation: ${op.op}`);
}

const TIMES = /"(\d{4}-\d\d-\d\dT[\d:.]+Z)"/g;
const lines: string[] = [];
async function record(s: Scenario): Promise<void> {
	for (const entry of fs.readdirSync(ROOT)) {
		if (entry === "home") for (const inner of fs.readdirSync(`${ROOT}/home`)) fs.rmSync(`${ROOT}/home/${inner}`, { recursive: true, force: true });
		else fs.rmSync(`${ROOT}/${entry}`, { recursive: true, force: true });
	}
	for (const dir of ["home/.omp/plugins", "home/p", "tmp"]) fs.mkdirSync(at(dir), { recursive: true });
	put(s.files, s.links);
	const plugins = `${ROOT}/home/.omp/plugins`;
	const m = new MarketplaceManager({
		marketplacesRegistryPath: `${ROOT}/home/.omp/marketplaces.json`,
		installedRegistryPath: `${plugins}/installed_plugins.json`,
		projectInstalledRegistryPath: s.noProject ? undefined : `${ROOT}/home/p/.omp/plugins/installed_plugins.json`,
		marketplacesCacheDir: `${plugins}/cache/marketplaces`,
		pluginsCacheDir: `${plugins}/cache/plugins`,
	});
	const results: unknown[] = [];
	for (const op of s.ops) {
		try {
			results.push({ ok: (await run(op, m)) ?? null });
		} catch (e) {
			results.push({ error: (e as Error).message });
		}
	}
	const now = new Date().toISOString().slice(0, 10);
	const text = JSON.stringify({ ...s, results, end: snapshot() });
	lines.push(text.replaceAll(ROOT, "ROOT").replace(/(\\*")(\d{4}-\d\d-\d\d)T[\d:.]+Z(\\*")/g, (all, a, day, b) => (day === now ? `${a}NOW${b}` : all)));
}
void TIMES;

function prng(seed: number): (n: number) => number {
	let s = seed;
	return n => {
		s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
		return Math.floor((s / 0x80000000) * n);
	};
}
const random = prng(4711);
const pick = <T>(from: readonly T[]): T => from[random(from.length)]!;
const chance = (percent: number) => random(100) < percent;
const catalog = (name: string, plugins: unknown[], more: Json = {}) => JSON.stringify({ name, owner: { name: "O" }, plugins, ...more });

// Names, sources, versions and catalogs (types, cache, fetcher and registry tests)
await record({
	name: "names",
	ops: ["a@b", "a", "@b", "a@", "a@b@c", "@s/p@m", "a.b@c-d", "-a@b", "a@b-", "A@B", "1.0.0", "1..2", "../x", "", "x".repeat(64), "x".repeat(65), "1.0.0+build_1-x", "v 1", `${"x".repeat(64)}@${"y".repeat(64)}`].map(id => ({ op: "id", id })),
});
await record({
	name: "sources",
	ops: ["https://a.test/x.json", "https://a.test/x.json?y", "https://a.test/x", "http://[", "http://a.test/x.JSON", "git@github.com:a/b", "ssh://a/b", "a/b", "A-1/b_c.d", "a_b/c", "a/b/c", "./x", "~/x", "~x", "/x", "C:\\x", "C:/x", "\\\\s\\x", "x", "", "../x", "a/", "github:a/b", "a/b#c", "file:///x"].map(source => ({ op: "classify", source })),
});
const VERSIONS = ["1.0.0", "1.0.1", "1.10.0", "v1.0.0", "1.0.0-beta.1", "1.0.0-beta.10", "1.0.0+b", "abc", "abcdef1", "1.0", "1", "", "2024.01.02", "1.0.0.1", " 1.0.0", "1.0.0-", "0.0.0", "1.x", "1.0.0 beta", "01.0.0", "main"];
await record({ name: "versions", ops: VERSIONS.flatMap(from => VERSIONS.map(to => ({ op: "change", from, to }))) });
const ODD = ["1.0.x", "x", "*", "X.1", "1.*", "1.0.0beta", "1.0.0beta.1", "v 1.0.0", "V1.0.0", "vv1.0.0", "=1.0.0", ">=1.0.0", "^1.0.0", "~1.0.0", "1.0.0-beta+b", "1.0.0-beta_1", "1.0.0-01", "1.0.0-1", "1.0.0-a.b.c", "1..0", "1.0.", "1.", ".1", "-1.0.0", "1.0.0\n", "\t1.0.0", "1.0.0 || 2.0.0", "1.0 beta", "1 2", "1-beta", "1.0-beta", "1.0.0+", "4294967295.0.0", "4294967296.0.0", "99999999999999999999.0.0", "1.0.0-", "1.0.0-+b", "1.x.3", "1a", "1.0a", "a1.0.0", "é", "1.0.0é", "1.0.0/x", "latest", "1,0,0", "1.0.0-beta 2", "1.0.0--1", "  ", "v", "v1", "1.0.0.", "1.0.0-beta..1"];
const TAGS = ["a", "b", "a.1", "a.2", "a.10", "a.b", "1", "2", "10", "a1", "a2", "a10", "01", "A", "a-b", "a.1.1", "", "a_b", "9", "beta", "beta2", "beta10", "rc.1", "0"].map(tag => `1.0.0-${tag}`);
const change = (from: string, to: string) => ({ op: "change", from, to });
await record({ name: "odd versions", ops: [...ODD.flatMap(o => ["0.9.0", "1.0.0-beta.1", "1.0.0", "1.0.5", "1.5.0", "1.99999.0", "2.0.0"].map(v => change(v, o))), ...TAGS.flatMap(a => TAGS.map(b => change(a, b)))] });
const GOOD = { name: "p", source: "./p" };
await record({
	name: "catalogs",
	ops: ["{", "[]", "null", "{}", '{"name":"a b"}', '{"name":"a"}', '{"name":"a","owner":[]}', '{"name":"a","owner":{}}', '{"name":"a","owner":{"name":"x"}}', '{"name":"a","owner":{"name":"x"},"plugins":{}}',
		catalog("a", [GOOD, { ...GOOD, name: "P" }, { name: "q", source: "q" }, { name: "r" }, { name: "s", source: 5 }, { name: "t", source: { source: "github" } }, { name: "u", source: { source: "github", repo: "a/b" } }, { name: "v", source: { source: "url", url: "" } }, { name: "w", source: { source: "git-subdir", url: "a/b" } }, { name: "x", source: { source: "git-subdir", url: "a/b", path: "c" } }, { name: "y", source: { source: "npm", package: "z" } }, { name: "z", source: { source: "odd" } }, null, 5, { source: "./x" }, { name: "a b", source: "./x" }, { name: "l", source: [] }], { extra: { kept: 1 } }),
		catalog("a", [{ name: "q", source: "q" }, { name: "r", source: "a/b" }, { name: "s", source: ".." }, { name: "t", source: "/x" }], { metadata: { pluginRoot: "./plugins" } }), catalog("a", [{ name: "q", source: "q" }], { metadata: { pluginRoot: "" } }), catalog("a", [{ name: "q", source: "q" }], { metadata: { pluginRoot: 5 } }),
	].map(text => ({ op: "catalog", text })),
});

// Sequences of commands
const M1 = "home/m1", M2 = "home/m2", USER = "home/.omp/plugins/installed_plugins.json", PROJECT = "home/p/.omp/plugins/installed_plugins.json";
const CATALOG = ".claude-plugin/marketplace.json";
const plugin = (dir: string, version?: string, more: Record<string, string> = {}, pkg?: Json) => ({
	[`${dir}/skills/s/SKILL.md`]: `v${version}`, ...(version ? { [`${dir}/.claude-plugin/plugin.json`]: JSON.stringify({ name: "x", version }) } : {}), ...(pkg ? { [`${dir}/package.json`]: JSON.stringify(pkg) } : {}), ...more,
});
const basic = (version = "1.0.0", pkg?: Json) => ({ [`${M1}/${CATALOG}`]: catalog("m1", [{ name: "one", source: "./plugins/one" }]), ...plugin(`${M1}/plugins/one`, version, {}, pkg) });
const ADD = { op: "add", source: "~/m1" }, INSTALL = { op: "install", name: "one", marketplace: "m1" }, LIST = { op: "list" };
await record({ name: "life of a plugin", files: basic(), ops: [ADD, ADD, { op: "marketplaces" }, { op: "available" }, { op: "available", name: "none" }, { op: "check", ...INSTALL, op2: 1 }, INSTALL, INSTALL, LIST, { op: "enable", id: "one@m1", enabled: false }, LIST, { ...INSTALL, force: true }, LIST, { op: "uninstall", id: "one@m1", dryRun: true }, { op: "uninstall", id: "one@m1" }, { op: "uninstall", id: "one@m1" }, { op: "removeMarketplace", name: "m1" }, { op: "removeMarketplace", name: "m1" }].map(o => (o.op2 ? { op: "check", name: "one", marketplace: "m1" } : o)) });
await record({ name: "both scopes", files: basic(), ops: [ADD, INSTALL, { ...INSTALL, scope: "project" }, LIST, { op: "uninstall", id: "one@m1" }, { op: "enable", id: "one@m1", enabled: false, scope: "project" }, LIST, { op: "upgrade", id: "one@m1", one: true }, { op: "put", files: plugin(`${M1}/plugins/one`, "2.0.0") }, { op: "versions" }, { op: "updates" }, { op: "preview", id: "one@m1" }, { op: "previewAll" }, { op: "upgrade", id: "one@m1", scope: "user" }, LIST, { op: "upgradeAll" }, LIST, { op: "uninstall", id: "one@m1", scope: "user" }, { op: "uninstall", id: "one@m1", scope: "user" }, { op: "uninstall", id: "one@m1" }] });
await record({ name: "no project", noProject: true, files: basic(), ops: [ADD, { ...INSTALL, scope: "project" }, INSTALL, LIST, { op: "uninstall", id: "one@m1", scope: "project" }] });
await record({ name: "version of the package", files: { [`${M1}/${CATALOG}`]: catalog("m1", [{ name: "one", source: "./one" }, { name: "two", source: "./two", version: "3.0.0" }, { name: "three", source: "./three" }, { name: "bad", source: "./one", version: "../x" }]), ...plugin(`${M1}/one`, undefined, {}, { name: "@scope/one", version: "4.5.6" }), ...plugin(`${M1}/two`), ...plugin(`${M1}/three`) }, ops: [ADD, INSTALL, { ...INSTALL, name: "two" }, { ...INSTALL, name: "three" }, { ...INSTALL, name: "bad" }, { op: "versions" }, { op: "updates" }, LIST] });
await record({ name: "a package changes its name", files: basic("1.0.0", { name: "Foo", version: "1" }), ops: [ADD, INSTALL, { ...INSTALL, scope: "project" }, { op: "put", files: { "home/.omp/plugins/omp-plugins.lock.json": '{"plugins":{"Foo":{"version":"1.0.0","enabledFeatures":["x"],"enabled":true}},"settings":{"Foo":{"k":1}}}', [`${M1}/plugins/one/package.json`]: '{"name":"foo"}' } }, { ...INSTALL, force: true }, LIST] });
await record({ name: "names that are taken", files: { ...basic("1.0.0", { name: "taken" }), "home/.omp/plugins/package.json": '{"dependencies":{"Taken":"*"}}', "home/p/.omp/plugins/omp-plugins.lock.json": '{"plugins":{"taken":{"enabled":true}}}' }, ops: [ADD, { op: "check", name: "one", marketplace: "m1" }, INSTALL, { ...INSTALL, scope: "project" }] });
await record({ name: "two plugins of one name", files: { ...basic("1.0.0", { name: "same" }), [`${M1}/${CATALOG}`]: catalog("m1", [{ name: "one", source: "./plugins/one" }, { name: "two", source: "./plugins/one" }]) }, ops: [ADD, INSTALL, { ...INSTALL, name: "two" }] });
for (const pkg of ["../x", "@a", "a/b", ".hidden", "node_modules", "@s/x", "x".repeat(215), "a b", "@s/.x"]) await record({ name: `package name ${pkg.slice(0, 20)}`, files: basic("1.0.0", { name: pkg }), ops: [ADD, INSTALL] });
await record({ name: "dependencies", files: basic("1.0.0", { name: "one", dependencies: { left: "1" } }), ops: [ADD, INSTALL, { op: "put", files: { [`${M1}/plugins/one/package.json`]: '{"dependencies":{"broken":"1"}}' } }, { ...INSTALL, force: true }, { op: "put", files: { [`${M1}/plugins/one/package.json`]: "{" } }, { ...INSTALL, force: true }, LIST] });
await record({
	name: "servers in the catalog", files: { [`${M1}/${CATALOG}`]: catalog("m1", [{ name: "one", source: "./one", lspServers: { a: { command: "x" } }, dapAdapters: "./dap.yaml" }, { name: "two", source: "./two", lspServers: "../one/x" }, { name: "three", source: "./one", lspServers: "gone.json" }, { name: "four", source: "./one", lspServers: "lsp.json", dapAdapters: { b: 1 } }]), ...plugin(`${M1}/one`, "1.0.0", { [`${M1}/one/dap.yaml`]: "a: 1", [`${M1}/one/lsp.json`]: "{}" }), ...plugin(`${M1}/two`, "1.0.0") },
	ops: [ADD, INSTALL, { op: "check", name: "two", marketplace: "m1" }, { ...INSTALL, name: "two" }, { ...INSTALL, name: "three" }, { ...INSTALL, name: "four" }],
});
await record({
	name: "places of plugins", files: { [`${M1}/${CATALOG}`]: catalog("m1", [{ name: "bare", source: "bare" }, { name: "old", source: "./old" }, { name: "out", source: "./../out" }, { name: "gone", source: "./gone" }, { name: "link", source: "./link" }, { name: "behind", source: "./file/x" }], { metadata: { pluginRoot: "./sub" } }), [`${M1}/file`]: "", ...plugin(`${M1}/sub/file/x`, "1.0.0"), ...plugin(`${M1}/sub/bare`, "1.0.0"), ...plugin(`${M1}/sub/old`, "1.0.0"), ...plugin("home/out", "1.0.0") }, links: { [`${M1}/link`]: "../out" },
	ops: [ADD, ...["bare", "old", "out", "gone", "link", "behind"].map(name => ({ ...INSTALL, name }))],
});
const GIT = [{ name: "url", source: { source: "url", url: "https://git.test/r1" } }, { name: "sha", source: { source: "url", url: "https://git.test/r1", sha: "0123456789abcdef" } }, { name: "hub", source: { source: "github", repo: "o/r2" }, version: "7.0.0" }, { name: "below", source: { source: "git-subdir", url: "o/r2", path: "pkg/a" } }, { name: "above", source: { source: "git-subdir", url: "o/r2", path: "../a" } }, { name: "missing", source: { source: "git-subdir", url: "o/r2", path: "none" } }, { name: "linked", source: { source: "git-subdir", url: "o/r2", path: "out" } }, { name: "npm", source: { source: "npm", package: "x" } }, { name: "ref", source: { source: "url", url: "https://git.test/r1", ref: "gone" } }];
const REPOS = { ...plugin("repos/r1", undefined, { "repos/r1/README": "r" }), ...plugin("repos/o/r2", "1.0.0"), ...plugin("repos/o/r2/pkg/a", "2.0.0") };
await record({ name: "plugins from Git", files: { [`${M1}/${CATALOG}`]: catalog("m1", GIT), ...REPOS }, links: { "repos/o/r2/out": "/" }, ops: [ADD, ...GIT.flatMap(({ name }) => [{ op: "check", name, marketplace: "m1" }, { ...INSTALL, name }]), { op: "versions" }, { op: "updates" }] });
await record({
	name: "marketplace from Git", files: { [`repos/o/mk/.omp-plugin/marketplace.json`]: catalog("mk", [{ name: "one", source: "./one" }]), ...plugin("repos/o/mk/one", "1.0.0"), "repos/none/x": "", "web/c.json": catalog("web", [{ name: "one", source: "./one" }, { name: "hub", source: { source: "github", repo: "o/mk" } }]), "web/bad.json": "x" },
	ops: [{ op: "add", source: "o/mk" }, { op: "add", source: "https://git.test/o/mk" }, { op: "add", source: "https://git.test/none" }, { op: "add", source: "https://git.test/absent" }, { op: "add", source: "https://a.test/c.json" }, { op: "add", source: "https://a.test/d.json" }, { op: "add", source: "https://a.test/bad.json" }, { op: "add", source: "./none" }, { op: "add", source: "x y" }, { ...INSTALL, marketplace: "mk" }, { ...INSTALL, marketplace: "web" }, { ...INSTALL, name: "hub", marketplace: "web" }, { op: "put", files: { "repos/o/mk/.omp-plugin/marketplace.json": catalog("mk", [{ name: "two", source: "./one" }]) } }, { op: "update", name: "mk" }, { op: "available", name: "mk" }, { op: "put", files: { "repos/o/mk/.omp-plugin/marketplace.json": catalog("renamed", []) } }, { op: "update", name: "mk" }, { op: "update" }, { op: "update", name: "none" }, { op: "marketplaces" }],
});
await record({ name: "names that differ in case", files: { ...basic(), [`${M2}/${CATALOG}`]: catalog("M1", []) }, ops: [ADD, { op: "add", source: "~/m2" }] });
await record({
	name: "old catalogs", files: { ...basic(), "home/.omp/marketplaces.json": JSON.stringify({ version: 1, marketplaces: [{ name: "m1", sourceType: "local", sourceUri: `${ROOT}/${M1}`, catalogPath: "~/.omp/plugins/cache/marketplaces/m1/marketplace.json", addedAt: "2020-01-01T00:00:00.000Z", updatedAt: "2020-01-01T00:00:00.000Z", kept: 1 }, { name: "odd", sourceType: "local", sourceUri: "/none", catalogPath: "/none", addedAt: "x", updatedAt: "x" }, { name: "gone", sourceType: "local", sourceUri: `${ROOT}/none`, catalogPath: "/none", addedAt: "x", updatedAt: "2020-01-01T00:00:00.000Z" }] }), "home/.omp/plugins/cache/marketplaces/.tmp-clone-1000000000000-abc/x": "", "home/.omp/plugins/cache/marketplaces/.tmp-clone-9999999999999-abc/x": "", "home/.omp/plugins/cache/marketplaces/.tmp-clone-1/x": "" },
	ops: [{ op: "refresh" }, { op: "marketplaces" }, INSTALL],
});
for (const [i, text] of ["{", "[]", "null", '{"version":2,"marketplaces":[]}', '{"version":1,"marketplaces":{}}'].entries()) await record({ name: `broken marketplaces.json ${i}`, files: { ...basic(), "home/.omp/marketplaces.json": text }, ops: [{ op: "marketplaces" }, ADD] });
for (const [i, text] of ["{", "[]", '{"plugins":{}}', '{"version":7,"plugins":{},"more":1}', '{"version":2,"plugins":{"one@m1":[]}}', '{"version":2,"plugins":{"weird":[{"installPath":"/x","version":"1"}]}}'].entries()) await record({ name: `broken installed_plugins.json ${i}`, files: { ...basic(), [USER]: text }, ops: [ADD, LIST, INSTALL, LIST, { op: "versions" }, { op: "enable", id: "weird", enabled: false }, { op: "uninstall", id: "weird" }] });
for (const [i, text] of ["{", "null", "[]", '{"plugins":{"one":{"enabled":false,"enabledFeatures":["a"],"x":1}}}', '{"settings":{"one":{"a":1}}}'].entries()) await record({ name: `omp-plugins.lock.json ${i}`, files: { ...basic(), "home/.omp/plugins/omp-plugins.lock.json": text }, ops: [ADD, INSTALL, { op: "enable", id: "one@m1", enabled: true }, { op: "uninstall", id: "one@m1" }] });
await record({
	name: "another project uses the cache", files: { ...basic(), "home/q/.omp/plugins/installed_plugins.json": "", "home/.omp/plugins/project_registries.json": "" },
	ops: [ADD, INSTALL, { op: "put", files: { "home/q/.omp/plugins/installed_plugins.json": `{"version":2,"plugins":{"one@m1":[{"installPath":"${ROOT}/home/.omp/plugins/cache/plugins/m1___one___1.0.0"}]}}`, "home/.omp/plugins/project_registries.json": `{"version":1,"registries":["${ROOT}/home/q/.omp/plugins/installed_plugins.json","${ROOT}/home/gone/installed_plugins.json",5]}` } }, { op: "uninstall", id: "one@m1" }, INSTALL, { op: "put", files: { "home/q/.omp/plugins/installed_plugins.json": '{"version":2,"plugins":{}}' } }, { op: "uninstall", id: "one@m1" }],
});

const PLUGINS = ["one", "two"];
for (let n = 0; n < 50; n++) {
	const market = (dir: string, name: string): Record<string, string> => {
		const out: Record<string, string> = {};
		const all: unknown[] = [];
		for (const p of PLUGINS) {
			if (chance(12)) continue;
			all.push({ name: p, source: `./${p}`, ...(chance(30) ? { version: pick(["1.0.0", "1.1.0", "2.0.0"]) } : {}), ...(chance(15) ? { lspServers: { x: 1 } } : {}) });
			Object.assign(out, plugin(`${dir}/${p}`, chance(65) ? pick(["1.0.0", "1.1.0", "2.0.0", "main"]) : undefined, chance(20) ? { [`${dir}/${p}/run.sh`]: "x" } : {}, chance(50) ? { name: pick([p, p, "shared", "@s/n", p.toUpperCase()]), version: "0.9.0" } : undefined));
		}
		out[`${dir}/${CATALOG}`] = catalog(name, all);
		return out;
	};
	const ops: Json[] = [ADD];
	if (chance(60)) ops.push({ op: "add", source: `${ROOT}/${M2}` });
	const scope = () => pick(["user", "user", "project", undefined]);
	const mk = () => pick(["m1", "m1", "m2"]);
	const id = () => `${pick(PLUGINS)}@${mk()}`;
	for (let i = 5 + random(8); i >= 0; i--)
		ops.push(
			pick<() => Json>([
				() => ({ op: "install", name: pick(PLUGINS), marketplace: mk(), scope: scope(), force: chance(40) }), () => ({ op: "install", name: pick(PLUGINS), marketplace: mk(), scope: scope(), force: chance(40) }), () => ({ op: "install", name: pick(PLUGINS), marketplace: "m1", scope: scope() }), () => ({ op: "check", name: pick(PLUGINS), marketplace: mk(), scope: scope(), force: chance(60) }),
				() => ({ op: "uninstall", id: id(), scope: scope(), dryRun: chance(20) }), () => ({ op: "enable", id: id(), scope: scope(), enabled: chance(40) }), () => ({ op: "put", files: market(M1, "m1") }), () => ({ op: "update", name: "m1" }), () => ({ op: "upgradeAll" }), () => ({ op: "previewAll" }), () => ({ op: "versions" }), () => ({ op: "updates" }),
				() => ({ op: "upgrade", id: id(), scope: scope(), one: chance(30) }), () => ({ op: "preview", id: id(), scope: scope() }), () => LIST, () => ({ op: "removeMarketplace", name: "m2" }),
			])(),
		);
	ops.push(LIST);
	await record({ name: `random commands ${n}`, files: { ...market(M1, "m1"), ...market(M2, "m2") }, ops });
}
process.stdout.write(`${lines.join("\n")}\n`);
process.exit(0);
