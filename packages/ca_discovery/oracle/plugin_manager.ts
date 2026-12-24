/**
 * Records what upstream's npm plugin manager does in sequences of commands, for `plugin_manager_tests.blood`: each
 * result or error, and all files at the end. Bun's package manager and the extension loader are stand-ins.
 *
 * Start it like `discovery.ts`:  bun --no-install plugin_manager.ts > ../fixtures/plugin_manager.jsonl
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
const SRC = `${process.env.UPSTREAM}/packages/coding-agent/src/extensibility`;

type Json = Record<string, any>;
const BUN = `
import * as fs from "node:fs";
const ROOT = ${JSON.stringify(ROOT)};
const read = f => JSON.parse(fs.readFileSync(f, "utf8"));
const write = (f, v) => fs.writeFileSync(f, JSON.stringify(v));
const done = (exitCode, stderr = "", stdout = "") => ({ exitCode, stdout, stderr });
/** \`npm/<name>/<version>\`, or \`repos/<user>/<repo>[@<ref>]\` for what has a colon. */
function find(spec) {
	if (spec.includes(":")) {
		const [url, ref] = spec.split("#");
		const dir = ROOT + "/repos/" + url.split(/[:/]/).slice(-2).join("/").replace(/\\.git$/, "") + (ref ? "@" + ref : "");
		if (!fs.existsSync(dir)) return undefined;
		return { dir, value: spec, lock: fs.existsSync(dir + "/REV") ? fs.readFileSync(dir + "/REV", "utf8") : "0" };
	}
	const at = spec.lastIndexOf("@");
	const name = at > 0 ? spec.slice(0, at) : spec;
	const all = ROOT + "/npm/" + name;
	if (!fs.existsSync(all)) return undefined;
	const version = at > 0 ? spec.slice(at + 1).replace("^", "") : fs.readdirSync(all).sort().at(-1);
	return fs.existsSync(all + "/" + version) ? { dir: all + "/" + version, value: "^" + version, lock: version } : undefined;
}
function place(cwd, found, only) {
	const name = only ?? read(found.dir + "/package.json").name;
	const to = cwd + "/node_modules/" + name;
	fs.rmSync(to, { recursive: true, force: true });
	fs.cpSync(found.dir, to, { recursive: true, verbatimSymlinks: true });
	const lock = fs.existsSync(cwd + "/bun.lock") ? read(cwd + "/bun.lock") : { packages: {} };
	lock.packages[name] = [name + "@" + found.lock];
	write(cwd + "/bun.lock", lock);
	return name;
}
export async function runBunCli(args, cwd) {
	fs.appendFileSync(ROOT + "/home/.omp/bun.log", args.join(" ") + "\\n");
	const words = args.filter(a => !a.startsWith("--"));
	const pkg = read(cwd + "/package.json");
	const deps = pkg.dependencies ?? {};
	if (args.includes("--production")) {
		if (deps.broken) return done(1, "no such package");
		for (const n of Object.keys(deps)) { fs.mkdirSync(cwd + "/node_modules/" + n, { recursive: true }); fs.writeFileSync(cwd + "/node_modules/" + n + "/args", args.join(" ")); }
		return done(0);
	}
	if (words[0] === "pm") return done(fs.existsSync(ROOT + "/nocache") ? 1 : 0, "no cache", ROOT + "/buncache\\n");
	if (words[0] === "uninstall") {
		if (words[1] === "stuck") return done(1, "stuck");
		if (deps[words[1]]) { delete deps[words[1]]; write(cwd + "/package.json", pkg); fs.rmSync(cwd + "/node_modules/" + words[1], { recursive: true, force: true }); }
		return done(0);
	}
	if (words[0] === "update") {
		const found = find(deps[words[1]]);
		if (!found || fs.existsSync(ROOT + "/noupdate")) return done(1, "cannot update");
		place(cwd, found, words[1]);
		return done(0);
	}
	if (words.length === 1) {
		for (const n of Object.keys(deps)) {
			if (fs.existsSync(cwd + "/node_modules/" + n)) continue;
			const found = find(String(deps[n]).includes(":") ? deps[n] : n + "@" + deps[n]);
			if (!found) return done(1, "nothing for " + n);
			place(cwd, found, n);
		}
		return done(0);
	}
	const found = find(words[1]);
	if (!found) return done(1, "404 " + words[1]);
	if (!fs.existsSync(found.dir + "/package.json")) return done(0);
	const name = place(cwd, found);
	pkg.dependencies = { ...deps, [name]: found.value };
	write(cwd + "/package.json", pkg);
	return done(0);
}`;
Bun.plugin({
	name: "stand-ins",
	setup(build) {
		build.onLoad({ filter: /plugins\/bun-cli\.ts$/ }, () => ({ loader: "ts", contents: BUN }));
		build.onLoad({ filter: /extensions\/loader\.ts$/ }, args => ({
			loader: "ts",
			contents: `${fs.readFileSync(args.path, "utf8").replace("export async function loadExtensions(", "async function realLoadExtensions(")}
void realLoadExtensions;
export async function loadExtensions(paths) {
	const { readFileSync } = await import("node:fs");
	return { extensions: [], errors: paths.filter(p => readFileSync(p, "utf8").includes("broken")).map(path => ({ path, error: "does not load" })) };
}`,
		}));
	},
});
const { PluginManager, validateSetting, parseSettingValue } = await import(`${SRC}/plugins/manager.ts`);
const { parsePluginSpec, formatPluginSpec, extractPackageName } = await import(`${SRC}/plugins/parser.ts`);
const { parseGitUrl } = await import(`${SRC}/plugins/git-url.ts`);

const at = (p: string) => (p.startsWith("/") ? p : `${ROOT}/${p}`);
interface Scenario {
	name: string;
	files?: Record<string, string>;
	links?: Record<string, string>;
	ops: Json[];
}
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
const shown = (p: any) => (p ? { name: p.name, version: p.version ?? "", path: p.path, manifest: p.manifest, enabledFeatures: p.enabledFeatures ?? null, enabled: Boolean(p.enabled) } : null);

async function run(op: Json): Promise<unknown> {
	const m = new PluginManager(`${ROOT}/home/p`);
	switch (op.op) {
		case "put":
			return put(op.files, op.links);
		case "remove":
			return fs.rmSync(at(op.path), { recursive: true, force: true });
		case "install":
			return shown(await m.install(op.spec, { force: op.force, dryRun: op.dryRun }));
		case "upgrade": {
			const u = await m.upgrade(op.name);
			return [u.from ?? null, shown(u.plugin), u.changed];
		}
		case "checkUpgrade":
			return await m.validateUpgrade(op.name);
		case "uninstall":
			return await m.uninstall(op.name);
		case "link":
			return shown(await m.link(op.path));
		case "get":
			return shown(await m.getPlugin(op.name, op.path ? { path: at(op.path) } : {}));
		case "list":
			return (await m.list()).map(shown);
		case "enable":
			return await m.setEnabled(op.name, op.enabled);
		case "features":
			return await m.getEnabledFeatures(op.name);
		case "setFeatures":
			return await m.setEnabledFeatures(op.name, op.features);
		case "settings":
			return await m.getPluginSettings(op.name);
		case "setSetting":
			return await m.setPluginSetting(op.name, op.key, op.value);
		case "deleteSetting":
			return await m.deletePluginSetting(op.name, op.key);
		case "doctor":
			return (await m.doctor({ fix: op.fix })).map((c: any) => [c.name, c.status, c.message.replace(/(runtime names for )(.*)/, (_: string, a: string, names: string) => a + names.split(", ").sort().join(", ")), c.fixed ?? null]);
		case "spec": {
			const s = parsePluginSpec(op.text);
			return [s, formatPluginSpec(s), extractPackageName(op.text)];
		}
		case "git": {
			const g = parseGitUrl(op.text);
			return g && [g.repo, g.host, g.path, g.ref ?? null];
		}
		case "setting":
			return [validateSetting(op.value, op.schema).error ?? null, typeof op.value === "string" ? (parseSettingValue(op.value, op.schema) ?? null) : null];
	}
	throw new Error(`no such operation: ${op.op}`);
}

const lines: string[] = [];
async function record(s: Scenario): Promise<void> {
	for (const entry of fs.readdirSync(ROOT)) {
		if (entry === "home") for (const inner of fs.readdirSync(`${ROOT}/home`)) fs.rmSync(`${ROOT}/home/${inner}`, { recursive: true, force: true });
		else fs.rmSync(`${ROOT}/${entry}`, { recursive: true, force: true });
	}
	for (const dir of ["home/.omp", "home/p", "tmp"]) fs.mkdirSync(at(dir), { recursive: true });
	put(s.files, s.links);
	const results: unknown[] = [];
	for (const op of s.ops) {
		try {
			results.push({ ok: (await run(op)) ?? null });
		} catch (e) {
			results.push({ error: (e as Error).message });
		}
	}
	lines.push(JSON.stringify({ ...s, results, end: snapshot() }).replaceAll(ROOT, "ROOT"));
}

// Specifiers, addresses and values
await record({
	name: "specifiers",
	ops: ["a", "a@1", "@s/a", "@s/a@1.2.3[f]", "a[*]", "a[]", "a[ ]", "a[x, y,,z ]", "a[x][y]", "a]x[", "a[", "npm:a@1", "NPM:@s/a@2", "@s", "@s/", "a@b@c", "a@", "", "[x]", "a[x]tail"].map(text => ({ op: "spec", text })),
});
const HOSTS = ["github.com", "gitlab.com", "bitbucket.org", "codeberg.org", "git.sr.ht", "www.github.com", "git.test", "localhost", "host", "GitHub.com", "git.test:8443"];
const PATHS = ["u/r", "u/r.git", "u/r#main", "u/r@v1", "u/r.git@v1#x", "g/s/r", "u", "u/r/", "u/r/-/tree", "u/r#%zz", "u/r#a%20b", "~u/r", "u/r@", "u/r?q=1"];
await record({
	name: "addresses",
	ops: [
		...HOSTS.flatMap(h => PATHS.flatMap(p => [`https://${h}/${p}`, `git:${h}/${p}`, `git@${h}:${p}`, `ssh://git@${h}/${p}`])),
		...["github", "gitlab", "bitbucket", "codeberg", "sourcehut", "srht", "GitHub", "gitea", "npm"].flatMap(h => PATHS.map(p => `${h}:${p}`)),
		"https://user:secret@github.com/u/r", "https://user:secret@git.test/u/r@v2", "http://user@git.test/u/r", "git+https://github.com/u/r.git", "git+ssh://git@git.test/u/r", "GIT+https://git.test/u/r", "git://git.test/u/r", "git:git@github.com:u/r", "git: github.com/u/r ", " https://github.com/u/r ", "HTTPS://github.com/u/r", "ftp://git.test/u/r", "a", "@s/a", "u/r", "./x", "file:../x", "git:", "https://", "https://github.com", "git:https://git.test/u/r", "https://git.test/ü/r", "https://bücher.test/u/r", "github.com/user/repo", "plugins.v2/my-plugin", "vendor/github.enterprise/tools", "github:", "git@github.com:user/repo@v1.0.0", "git:git@github.com:user/repo@v1.0.0", "git+ssh://git@github.com/user/repo", "@scope/pkg@1.2.3",
	].map(text => ({ op: "git", text })),
});
const SCHEMAS = [{ type: "string" }, { type: "number" }, { type: "number", min: 1, max: 2.5 }, { type: "boolean" }, { type: "enum", values: ["a", "1", "true"] }, {}];
const PLAIN = ["", "a", "1", "2.5", "3", " 4 ", "0x10", "1e2", "x1", "true", "yes", "no", "0"];
await record({ name: "settings of a schema", ops: SCHEMAS.flatMap(schema => [...PLAIN, 0, 1, 2.5, 3, true, false, null].filter(value => !(schema.type === "number" && value === "a") && !(schema.type === "number" && ["x1", "true", "yes", "no"].includes(value as string))).map(value => ({ op: "setting", value, schema }))) });

// Sequences of commands
const npm = (name: string, version: string, more: Json = {}, files: Record<string, string> = {}) => ({
	[`npm/${name}/${version}/package.json`]: JSON.stringify({ name, version, ...more }),
	...Object.fromEntries(Object.entries(files).map(([f, c]) => [`npm/${name}/${version}/${f}`, c])),
});
const repo = (dir: string, pkg: Json, files: Record<string, string> = {}) => ({ [`repos/${dir}/package.json`]: JSON.stringify(pkg), ...Object.fromEntries(Object.entries(files).map(([f, c]) => [`repos/${dir}/${f}`, c])) });
const P = "home/.omp/plugins";
const LIST = { op: "list" }, DOCTOR = { op: "doctor" }, FIX = { op: "doctor", fix: true };
const install = (spec: string, more: Json = {}) => ({ op: "install", spec, ...more });
const OMP = { omp: { features: { a: {}, b: { default: true } }, extensions: ["x.ts"] } };
const X = { "x.ts": "fine" };
await record({ name: "life of a package", files: { ...npm("one", "1.0.0", { ...OMP, description: "About one" }, X), ...npm("one", "1.1.0", OMP, X) }, ops: [LIST, DOCTOR, install("one@1.0.0"), LIST, DOCTOR, { op: "upgrade", name: "one" }, { op: "upgrade", name: "one" }, install("one[a]"), { op: "features", name: "one" }, install("one[z]"), install("one[]"), install("one[*]"), { op: "setFeatures", name: "one", features: ["b"] }, { op: "setFeatures", name: "one", features: ["q"] }, { op: "setFeatures", name: "one", features: null }, { op: "setFeatures", name: "none", features: [] }, { op: "enable", name: "one", enabled: false }, { op: "enable", name: "none", enabled: false }, LIST, { op: "upgrade", name: "one" }, { op: "setSetting", name: "one", key: "k", value: { v: 1 } }, { op: "setSetting", name: "other", key: "k", value: null }, { op: "settings", name: "one" }, { op: "deleteSetting", name: "one", key: "k" }, { op: "deleteSetting", name: "none", key: "k" }, { op: "settings", name: "one" }, { op: "setSetting", name: "one", key: "j", value: 5 }, { op: "uninstall", name: "one" }, LIST, { op: "uninstall", name: "one" }] });
await record({ name: "dry runs and bad names", ops: [install("one[a,b]", { dryRun: true }), install("one[*]", { dryRun: true }), install("github:u/r", { dryRun: true }), ...["a b", "a;b", "../x", "@s/../x", "a$(x)", "", "a/b", "github:u/r;x", "https://git.test/u/r`x`", "a@1 2", "a@>=1", "@s/a@^1", "a@latest<b"].flatMap(s => [install(s, { dryRun: true }), { op: "checkUpgrade", name: s }]), { op: "uninstall", name: "a b" }] });
await record({ name: "failures leave all as before", files: { ...npm("one", "1.0.0", OMP, X), ...npm("one", "2.0.0", OMP, { "x.ts": "broken" }), ...npm("one", "3.0.0", { omp: { extensions: ["gone.ts", "x.ts"] } }, { "x.ts": "broken" }), "npm/none/1.0.0/x": "", ...npm("fresh", "1.0.0", OMP, { "x.ts": "broken" }) }, ops: [install("one@1.0.0[a]"), { op: "upgrade", name: "one" }, install("one@2.0.0"), install("one@9"), install("one@1.0.0[none]"), LIST, install("fresh"), install("none"), LIST, DOCTOR] });
await record({ name: "a first install that fails", files: { ...npm("fresh", "1.0.0", OMP, { "x.ts": "broken" }) }, ops: [install("fresh"), LIST, install("absent"), DOCTOR] });
await record({ name: "repositories", files: { ...repo("u/r", { name: "ext", version: "1.0.0", pi: { extensions: [] } }, { REV: "aaa" }), ...repo("u/r@v2", { name: "ext", version: "2.0.0" }, { REV: "bbb" }), ...repo("g/other", { name: "other", version: "0.1.0" }), "buncache/x": "" }, ops: [install("github:u/r"), LIST, install("github:u/r"), { op: "put", files: repo("u/r", { name: "ext", version: "1.0.0" }, { REV: "ccc" }) }, { op: "upgrade", name: "ext" }, { op: "upgrade", name: "ext" }, install("github:u/r#v2"), install("git:github.com/u/r"), install("https://github.com/u/r#v2", { force: true }), install("https://user:secret@git.test/g/other"), install("git@git.test:g/other"), install("gitlab:g/other"), install("github:u/none"), LIST, { op: "upgrade", name: "other" }, { op: "uninstall", name: "ext" }, LIST] });
await record({ name: "an update of a repository that fails", files: { ...repo("u/r", { name: "ext", version: "1.0.0" }, { REV: "aaa" }), noupdate: "" }, ops: [install("github:u/r"), install("github:u/r"), { op: "put", files: { nocache: "" } }, { op: "upgrade", name: "ext" }, LIST] });
await record({ name: "linked directories", files: { "home/p/dev/package.json": JSON.stringify({ name: "dev", version: "0.0.1", omp: { extensions: ["x.ts"] } }), "home/p/dev/x.ts": "broken", "home/scoped/package.json": '{"name":"@s/dev"}', "home/nameless/package.json": "{}", "home/odd/package.json": '{"name":"a b"}', ...npm("dev", "1.0.0", OMP, X) }, ops: [{ op: "link", path: "./dev" }, { op: "link", path: `${ROOT}/home/scoped` }, { op: "link", path: "../nameless" }, { op: "link", path: "../odd" }, { op: "link", path: "none" }, LIST, DOCTOR, { op: "upgrade", name: "dev" }, { op: "checkUpgrade", name: "none" }, install("dev"), LIST, { op: "link", path: "dev" }, LIST, { op: "uninstall", name: "dev" }, { op: "remove", path: "home/scoped" }, LIST, DOCTOR, FIX, LIST] });
await record({ name: "a link is back after a failure", files: { "home/p/dev/package.json": JSON.stringify({ name: "dev", version: "0.0.1" }), ...npm("dev", "1.0.0", OMP, { "x.ts": "broken" }) }, ops: [{ op: "link", path: "dev" }, install("dev"), LIST] });
await record({ name: "local sources", files: { [`${P}/package.json`]: '{"dependencies":{"a":"file:../a","b":"LINK:b","c":"1"}}' }, ops: ["a", "b", "c", "d"].map(name => ({ op: "checkUpgrade", name })) });
await record({ name: "entries that are there twice", files: { ...npm("one", "1.0.0"), [`${P}/package.json`]: '{"name":"kept","dependencies":{"one":"^0.1.0","one@0.5.0":"","two":"1","one":"^0.2.0"}}' }, ops: [install("one"), install("npm:one@1.0.0")] });
await record({
	name: "project before user", files: { ...npm("one", "1.0.0"), "home/p/.omp/plugins/package.json": '{"dependencies":{"one":"1","mine":"1"}}', "home/p/.omp/plugins/node_modules/one/package.json": '{"name":"one","version":"5"}', "home/p/.omp/plugins/node_modules/mine/package.json": '{"name":"mine","version":"6"}', "home/p/.omp/plugin-overrides.json": '{"disabled":["off"],"features":{"one":["f"]},"settings":{"one":{"a":2}}}', "home/x/package.json": '{"name":"off","version":"1"}' },
	ops: [install("one"), { op: "get", name: "one" }, { op: "get", name: "mine" }, { op: "get", name: "none" }, { op: "get", name: "any", path: "home/x" }, { op: "setSetting", name: "one", key: "a", value: 1 }, { op: "setSetting", name: "one", key: "b", value: 1 }, { op: "settings", name: "one" }, LIST, { op: "put", files: { "home/p/.omp/plugins/omp-plugins.lock.json": '{"plugins":{"one":{"enabled":false}}}' } }, { op: "get", name: "one" }, { op: "link", path: "../x" }, LIST],
});
await record({
	name: "doctor", files: {
		[`${P}/package.json`]: '{"dependencies":{"plain":"1","gone":"^1.0.0","never":"1","full":"1","empty":"1","broken":"1","drift":"^1.0.0","stays":"^1.0.0"}}', ...npm("gone", "1.0.0", OMP, X), ...npm("drift", "1.0.0"), ...npm("stays", "3.0.0"),
		[`${P}/node_modules/plain/package.json`]: '{"name":"plain","version":"1"}', [`${P}/node_modules/full/package.json`]: JSON.stringify({ name: "full", version: "2", description: "All", omp: { tools: "t.ts", hooks: "h.ts", extensions: ["a.ts", "b.ts"], features: { x: {} } } }), [`${P}/node_modules/full/a.ts`]: "", [`${P}/node_modules/empty/x`]: "", [`${P}/node_modules/broken/package.json`]: "{", [`${P}/node_modules/drift/package.json`]: '{"name":"drift","version":"1.5.0"}', [`${P}/node_modules/stays/package.json`]: '{"name":"stays","version":"1.5.0"}',
		[`${P}/omp-plugins.lock.json`]: '{"plugins":{"full":{"version":"2","enabledFeatures":["x","y","z"],"enabled":true},"orphan":{"version":"1","enabled":true},"drift":{"version":"1.0.0"},"stays":{"version":"1.0.0"}},"settings":{"orphan":{"k":1}}}',
	},
	ops: [DOCTOR, FIX, DOCTOR],
});
const CACHE = `${P}/cache/plugins`;
const registry = (plugins: Json) => JSON.stringify({ version: 2, plugins });
const entry = (dir: string, version: string, more: Json = {}) => ({ scope: "user", installPath: `${ROOT}/${CACHE}/${dir}`, version, installedAt: "x", lastUpdated: "x", ...more });
await record({
	name: "doctor and marketplaces", files: {
		[`${P}/installed_plugins.json`]: registry({ "one@m": [entry("one", "1.0.0")], "two@m": [entry("two", "1.0.0")], "three@m": [entry("three", "1.0.0")], "four@m": [entry("four", "1.0.0")], "five@m": [entry("five", "1.0.0")], "six@m": [entry("six", "1.0.0", { scope: "project" })], "twin@m": [entry("twin", "1.0.0")], "twin@n": [entry("twin2", "1.0.0")] }),
		[`${CACHE}/one/package.json`]: '{"name":"one","dependencies":{"left":"1"}}', [`${CACHE}/two/package.json`]: '{"name":"@s/two","dependencies":{"broken":"1"}}', [`${CACHE}/three/x`]: "", [`${CACHE}/four/package.json`]: "{", [`${CACHE}/twin/package.json`]: '{"name":"twin"}', [`${CACHE}/twin2/package.json`]: '{"name":"twin"}', [`${P}/node_modules/three/x`]: "",
		[`${P}/omp-plugins.lock.json`]: '{"plugins":{"one":{"version":"1.0.0","enabled":true},"@s/two":{"version":"2.0.0"},"three":{"version":"1.0.0"},"four":{"version":"1.0.0"},"twin":{"version":"1.0.0"},"lost":{"version":"1.0.0"},"old":{"version":"0.1.0"}},"settings":{"lost":{"k":1},"old":{"k":1}}}',
	},
	links: { [`${P}/node_modules/twin`]: "/none" },
	ops: [LIST, DOCTOR, FIX, LIST, DOCTOR, { op: "remove", path: `${P}/node_modules/twin` }, { op: "put", files: { [`${P}/package.json`]: "{}" } }, FIX],
});
for (const [i, text] of ["{", "null", "[]", '{"dependencies":null}', '{"dependencies":[]}'].entries()) await record({ name: `package.json ${i}`, files: { ...npm("one", "1.0.0"), [`${P}/package.json`]: text }, ops: i < 2 ? [LIST] : [LIST, install("one"), DOCTOR] });
for (const [i, text] of ["{", "null", '{"plugins":{"one":null,"two":{"enabled":0}}}', '{"settings":{"one":{"a":1}},"more":1}'].entries()) await record({ name: `omp-plugins.lock.json ${i}`, files: { ...npm("one", "1.0.0"), ...npm("two", "1.0.0"), [`${P}/omp-plugins.lock.json`]: text }, ops: [LIST, install("one"), install("two"), LIST, { op: "settings", name: "one" }, { op: "enable", name: "two", enabled: true }] });
process.stdout.write(`${lines.join("\n")}\n`);
process.exit(0);
