/**
 * Cuts one upstream module down to the exports the extension host keeps.
 *
 * Kept declarations are copied verbatim, with every local declaration they reach. Each other
 * runtime export stays importable and fails when it is used (see src/engine.ts), so an extension
 * that only names one still loads. Imports nobody uses any more are dropped with their modules.
 */
import * as fs from "node:fs";
import { createRequire } from "node:module";
import type * as Babel from "@babel/parser";

export interface PruneRule {
	/** Exports to replace; `*` matches any run of characters. Everything else is kept. */
	readonly drop?: readonly string[];
	/** Exports to keep, instead of `drop`: everything else is replaced. */
	readonly keep?: readonly string[];
	/** Export name to a module (relative to src/) that provides it. */
	readonly replace?: Readonly<Record<string, string>>;
	/** Export name to the expression that provides it; `ai` is src/replace/ai.ts. */
	readonly values?: Readonly<Record<string, string>>;
	/** Which error a dropped export throws: omp's engine (default) or its provider implementations. */
	readonly kind?: "engine" | "provider";
	/** Dropped exports that only serve to pass for a provider's own client. */
	readonly disguise?: readonly string[];
	/** Members of classes, object constants and objects a function returns, by the name of either, to new source; empty removes one. */
	readonly members?: Readonly<Record<string, Readonly<Record<string, string>>>>;
	/** `tool` turns dropped `*Tool` classes into proxies of omb's own tools. */
	readonly tools?: boolean;
	/** `export * from` specifiers to drop. */
	readonly dropStars?: readonly string[];
	/** Exact text changes made first; each must match once. */
	readonly edits?: ReadonlyArray<readonly [from: string, to: string]>;
	/** Declarations the file keeps to itself that the host imports. */
	readonly expose?: readonly string[];
	/** Source that takes the place of a declaration the file does not export. */
	readonly locals?: Readonly<Record<string, string>>;
	/** Source added at the end, with access to the file's own declarations. */
	readonly append?: string;
	/** Why, for PARITY.md's reader. */
	readonly reason: string;
}

export interface PruneResult {
	readonly source: string;
	readonly dropped: readonly string[];
	readonly disguise: readonly string[];
	/** Exports with a stand-in that omb answers. */
	readonly forwarded: readonly string[];
	readonly tools: readonly string[];
}

interface Node {
	readonly type: string;
	readonly start: number;
	readonly end: number;
	readonly [key: string]: any;
}

function matcher(patterns: readonly string[]): (name: string) => boolean {
	const all = patterns.map(p => new RegExp(`^${p.split("*").map(RegExp.escape).join(".*")}$`));
	return name => all.some(re => re.test(name));
}

function patternNames(node: Node | null): string[] {
	if (!node) return [];
	switch (node.type) {
		case "Identifier":
			return [node.name];
		case "ObjectPattern":
			return node.properties.flatMap((p: Node) => patternNames(p.type === "RestElement" ? p.argument : p.value));
		case "ArrayPattern":
			return node.elements.flatMap((e: Node | null) => patternNames(e));
		case "AssignmentPattern":
			return patternNames(node.left);
		case "RestElement":
			return patternNames(node.argument);
	}
	return [];
}

function declaredNames(node: Node): string[] {
	if (node.type === "VariableDeclaration") return node.declarations.flatMap((d: Node) => patternNames(d.id));
	return node.id?.type === "Identifier" ? [node.id.name] : [];
}

/** Every identifier-like name below `node`; more than the free names, never fewer. */
function mentioned(node: unknown, out: Set<string>): void {
	if (Array.isArray(node)) {
		for (const item of node) mentioned(item, out);
		return;
	}
	if (typeof node !== "object" || node === null) return;
	const n = node as Node;
	if (n.type === "Identifier" || n.type === "JSXIdentifier") out.add(n.name);
	for (const key in n) {
		if (key === "loc" || key.endsWith("Comments") || key === "extra" || key === "errors") continue;
		const value = n[key];
		if (typeof value === "object" && value !== null) mentioned(value, out);
	}
}

const TYPE_ONLY = new Set(["TSInterfaceDeclaration", "TSTypeAliasDeclaration", "TSDeclareFunction"]);

function isTypeOnly(node: Node): boolean {
	return TYPE_ONLY.has(node.type) || node.declare === true;
}

/** `source` with the members `rule` names replaced. */
function changeMembers(file: string, source: string, body: readonly Node[], members: NonNullable<PruneRule["members"]>): string {
	const changes: Array<[start: number, end: number, text: string]> = [];
	for (const [owners, table] of Object.entries(members)) {
		const isOwner = matcher([owners]);
		const missing = new Set(Object.keys(table));
		for (const statement of body) {
			const node = (statement.type === "ExportNamedDeclaration" ? statement.declaration : statement) as Node | null;
			if (!node) continue;
			const holders: Node[][] = [];
			if (node.type === "ClassDeclaration" && isOwner(node.id.name)) holders.push(node.body.body);
			if (node.type === "VariableDeclaration")
				for (const { id, init } of node.declarations)
					if (init?.type === "ObjectExpression" && isOwner(id.name)) holders.push(init.properties);
			if (node.type === "FunctionDeclaration" && isOwner(node.id.name))
				for (const inner of node.body.body)
					if (inner.type === "ReturnStatement" && inner.argument?.type === "ObjectExpression") holders.push(inner.argument.properties);
			for (const member of holders.flat()) {
				if (!member.key) continue;
				const name = member.key.type === "PrivateName" ? `#${member.key.id.name}` : member.key.name;
				if (!Object.hasOwn(table, name)) continue;
				missing.delete(name);
				changes.push([member.start, member.end, table[name]!]);
			}
		}
		if (missing.size > 0) throw new Error(`${file}: no member ${[...missing].join(", ")} in ${owners}`);
	}
	for (const [start, end, text] of changes.sort((a, b) => b[0] - a[0])) source = source.slice(0, start) + text + source.slice(end);
	return source;
}

export function pruneModule(file: string, rule: PruneRule, helpers: { engine: string; ai: string; replaceDir: string }): PruneResult {
	const require = createRequire(file);
	const { parse } = require("@babel/parser") as typeof Babel;
	let source = fs.readFileSync(file, "utf8");
	for (const [from, to] of rule.edits ?? []) {
		if (source.split(from).length !== 2) throw new Error(`${file}: expected one match of ${JSON.stringify(from)}`);
		source = source.replace(from, () => to);
	}
	if ((rule.append || rule.edits) && !rule.drop && !rule.keep && !rule.replace && !rule.values && !rule.members)
		return { source: `${source}\n${rule.append ?? ""}\n`, dropped: [], disguise: [], forwarded: [], tools: [] };
	const parseBody = (): Node[] =>
		parse(source, {
			sourceType: "module",
			plugins: file.endsWith("x") ? ["typescript", "jsx", "explicitResourceManagement"] : ["typescript", "explicitResourceManagement"],
		}).program.body as unknown as Node[];
	let body = parseBody();
	if (rule.members) {
		source = changeMembers(file, source, body, rule.members);
		body = parseBody();
	}
	const dropMatch = matcher(rule.drop ?? []);
	const keepMatch = rule.keep ? matcher(rule.keep) : undefined;
	const isDisguise = matcher(rule.disguise ?? []);
	const exportNames = new Set<string>();
	const wanted = (name: string): boolean =>
		exportNames.add(name) &&
		rule.replace?.[name] === undefined &&
		rule.values?.[name] === undefined &&
		!isDisguise(name) &&
		(keepMatch ? keepMatch(name) : !dropMatch(name));

	/** Local declarations by name. */
	const locals = new Map<string, Node>();
	const imports: Node[] = [];
	const kept = new Set<Node>();
	const reexports: string[] = [];
	const dropped: string[] = [];
	const roots = new Set<string>();
	const localExports: Array<{ local: string; exported: string }> = [];
	const toolNames = new Map<string, string>();

	for (const statement of body) {
		if (statement.type === "ImportDeclaration") {
			imports.push(statement);
			continue;
		}
		if (statement.type === "ExportAllDeclaration") {
			if (statement.exportKind !== "type" && !rule.dropStars?.includes(statement.source.value))
				reexports.push(source.slice(statement.start, statement.end));
			continue;
		}
		if (statement.type === "ExportNamedDeclaration") {
			if (statement.exportKind === "type") continue;
			const declaration = statement.declaration as Node | null;
			if (declaration) {
				if (isTypeOnly(declaration)) {
					for (const name of declaredNames(declaration)) locals.set(name, statement);
					continue;
				}
				for (const name of declaredNames(declaration)) {
					locals.set(name, statement);
					// A tool file also exports helpers whose names end in "Tool".
					const helper = rule.tools === true && declaration.type !== "ClassDeclaration";
					if (helper || wanted(name)) roots.add(name);
					else dropped.push(name);
					if (rule.tools && /Tool$/.test(name)) {
						const text = source.slice(statement.start, statement.end);
						const tool = /^\t(?:readonly |static )*name(?:: [^=\n]+)? = "([a-z_]+)"/m.exec(text)?.[1];
						if (tool) toolNames.set(name, tool);
					}
				}
				continue;
			}
			for (const specifier of statement.specifiers as Node[]) {
				if (specifier.exportKind === "type") continue;
				const exported: string = specifier.exported.name ?? specifier.exported.value;
				if (!wanted(exported)) {
					dropped.push(exported);
					continue;
				}
				if (statement.source) {
					const from = JSON.stringify(statement.source.value);
					reexports.push(
						specifier.type === "ExportNamespaceSpecifier"
							? `export * as ${exported} from ${from};`
							: `export { ${specifier.local.name} as ${exported} } from ${from};`,
					);
				} else {
					localExports.push({ local: specifier.local.name, exported });
					roots.add(specifier.local.name);
				}
			}
			continue;
		}
		if (statement.type === "ExportDefaultDeclaration") throw new Error(`${file}: default export in a pruned module`);
		for (const name of declaredNames(statement)) locals.set(name, statement);
	}

	// A pattern that matches nothing is about an upstream that has changed.
	for (const pattern of [...(rule.keep ?? []), ...(rule.drop ?? []), ...(rule.disguise ?? []), ...Object.keys(rule.values ?? {})])
		if (!rule.tools && ![...exportNames].some(matcher([pattern]))) throw new Error(`${file}: no export matches ${pattern}`);
	for (const name of rule.expose ?? []) {
		if (!locals.has(name)) throw new Error(`${file}: no declaration ${name} to expose`);
		roots.add(name);
		localExports.push({ local: name, exported: name });
	}
	const uses = new Set<string>();
	const pending = [...roots];
	while (pending.length > 0) {
		const name = pending.pop()!;
		if (uses.has(name)) continue;
		uses.add(name);
		const statement = locals.get(name);
		if (!statement || kept.has(statement) || rule.locals?.[name] !== undefined) continue;
		kept.add(statement);
		const names = new Set<string>();
		mentioned(statement, names);
		for (const other of names) if (!uses.has(other)) pending.push(other);
	}

	const out: string[] = [];
	for (const statement of imports) {
		if (statement.importKind === "type") continue;
		const specifiers = (statement.specifiers as Node[]).filter(s => uses.has(s.local.name));
		if (specifiers.length === 0) continue;
		out.push(source.slice(statement.start, statement.end));
	}
	const forwarded = dropped.filter(name => rule.values?.[name] !== undefined);
	const stubbed = dropped.filter(name => rule.replace?.[name] === undefined && rule.values?.[name] === undefined);
	const usesAi = [...Object.values(rule.values ?? {}), ...Object.values(rule.members ?? {}).flatMap(table => Object.values(table))];
	if (usesAi.some(text => /\bai\./.test(text))) out.push(`import * as ai from ${JSON.stringify(helpers.ai)};`);
	for (const name of forwarded) out.push(`export const ${name}: any = ${rule.values![name]};`);
	const droppedSet = new Set(dropped);
	const tools: string[] = [];
	if (stubbed.length > 0 || rule.members) {
		out.push(`import { engineExport as __ombEngine, providerExport as __ombProvider, disguiseExport as __ombDisguise, toolProxy as __ombTool } from ${JSON.stringify(helpers.engine)};`);
	}
	for (const [name, module] of Object.entries(rule.replace ?? {})) {
		if (!droppedSet.has(name)) throw new Error(`${file}: no export ${name} to replace`);
		out.push(`import { ${name} } from ${JSON.stringify(`${helpers.replaceDir}/${module}`)};\nexport { ${name} };`);
	}
	for (const name of stubbed) {
		const tool = toolNames.get(name);
		if (tool) tools.push(name);
		const value = tool ? `__ombTool(${JSON.stringify(name)}, ${JSON.stringify(tool)})` : `${isDisguise(name) ? "__ombDisguise" : rule.kind === "provider" ? "__ombProvider" : "__ombEngine"}(${JSON.stringify(name)})`;
		// `/* @__PURE__ */`: an unused stand-in must not keep anything alive.
		out.push(`export const ${name}: any = /* @__PURE__ */ ${value};`);
	}
	for (const statement of body) {
		if (!kept.has(statement)) continue;
		const text = source.slice(statement.start, statement.end);
		// Kept as a helper of something wanted, yet itself dropped: the stand-in owns the exported name.
		const own = statement.type === "ExportNamedDeclaration" ? declaredNames(statement.declaration) : [];
		if (own.some(name => droppedSet.has(name)) && !isTypeOnly(statement.declaration)) continue;
		out.push(text);
	}
	for (const [name, text] of Object.entries(rule.locals ?? {})) {
		if (!locals.has(name)) throw new Error(`${file}: no declaration ${name} to change`);
		if (uses.has(name)) out.push(text);
	}
	for (const { local, exported } of localExports) out.push(`export { ${local} as ${exported} };`);
	out.push(...reexports);
	if (rule.append) out.push(rule.append);
	return { source: `${out.join("\n")}\n`, dropped: stubbed, disguise: stubbed.filter(isDisguise), forwarded, tools };
}
